package deploy

import (
	"context"
	"errors"
	"fmt"
	"io"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/portdock/portdock/internal/docker"
	"github.com/portdock/portdock/internal/executor"
	"github.com/portdock/portdock/internal/kube"
	"github.com/portdock/portdock/internal/proxy"
	"github.com/portdock/portdock/internal/registry"
	"github.com/portdock/portdock/internal/store"
)

// Applications on Kubernetes. A cluster is a server whose executor is a
// *kube.Cluster; an application deployed to it becomes, in the server's
// namespace:
//
//   - a Secret with its variables, one per deployment, so a version that is
//     rolled back keeps the variables it started with;
//   - a Deployment, whose rolling update replaces the health check and traffic
//     switch PortDock does itself on Docker: new pods must be ready before the
//     old ones stop;
//   - a Service named after the resource (pd-<uuid>) and one named after the
//     application, the equivalent of the network aliases on Docker;
//   - an Ingress for its domains, with certificates from cert-manager;
//   - a PersistentVolumeClaim per volume.
//
// The image is built as on Docker, on a Docker server (the application's build
// server, or the one PortDock runs on), and pushed to the application's
// registry, where the cluster pulls it.

const (
	// labelEnv marks the Secrets holding variables, labelAlias the Service
	// named after the application.
	labelEnv   = "portdock.env"
	labelAlias = "portdock.alias"
)

func clusterOf(x executor.Executor) (*kube.Cluster, bool) {
	c, ok := x.(*kube.Cluster)
	return c, ok
}

// kubeTarget returns the cluster among the servers of an application (nil
// when they are all Docker servers).
func kubeTarget(targets []target) (*kube.Cluster, error) {
	var cluster *kube.Cluster
	for _, t := range targets {
		if c, ok := clusterOf(t.x); ok {
			cluster = c
		}
	}
	if cluster != nil && len(targets) > 1 {
		return nil, errors.New("an application on a Kubernetes cluster runs on that cluster only: remove its additional servers (the cluster spreads the replicas over its nodes)")
	}
	return cluster, nil
}

// noAnswerHint explains a pod that never answered its health check on port
// within seconds: most often the application listens on another port, which
// the image may declare (exposed, from EXPOSE).
func noAnswerHint(port, seconds int, exposed []int) string {
	if len(exposed) > 0 && !slices.Contains(exposed, port) {
		return fmt.Sprintf("Nothing answered on port %d within %d s, and the image declares port %s (EXPOSE): set the application's port to %d in Configuration → Network, then deploy again.",
			port, seconds, joinPorts(exposed), exposed[0])
	}
	return fmt.Sprintf("Nothing answered on port %d within %d s: check that the application listens on that port, on all interfaces (0.0.0.0, not 127.0.0.1), or change its port in Configuration → Network. An application that starts slowly needs a longer health check timeout.",
		port, seconds)
}

// ClusterRegistry is the registry an application built from Git, without a
// registry of its own, pushes to on the cluster srv: the cluster's registry,
// where the cluster then pulls it. 0 when there is none, or when the
// application does not build (a prebuilt image chooses its registry itself).
func ClusterRegistry(app store.Application, srv store.Server) int64 {
	if app.RegistryID != 0 || !srv.IsKubernetes() || srv.KubeRegistryID == 0 {
		return 0
	}
	if app.SourceType == "image" {
		return 0
	}
	return srv.KubeRegistryID
}

// CheckKubeApp refuses the settings an application cannot have on a
// Kubernetes cluster.
func CheckKubeApp(app store.Application) error {
	if app.BuildPack == "compose" && app.PreviewEnabled {
		return errors.New("pull request previews of Docker Compose applications are not available on Kubernetes: turn them off or choose a Docker server")
	}
	return nil
}

// kubeBuildTarget is the Docker server that builds (and scans) the images of
// an application running on a cluster.
func (e *Engine) kubeBuildTarget(ctx context.Context, app store.Application) (target, error) {
	id := app.BuildServerID
	if id == 0 || id == app.ServerID {
		if err := e.db.QueryRowContext(ctx, "SELECT id FROM servers WHERE is_local = 1 AND kind != ? ORDER BY id LIMIT 1", store.KindKubernetes).Scan(&id); err != nil {
			return target{}, errors.New("no Docker server to build the image on: choose a build server for the application")
		}
	}
	x, srv, err := e.pool.ForID(ctx, id)
	if err != nil {
		return target{}, fmt.Errorf("connect to build server: %w", err)
	}
	if !docker.IsDocker(x) {
		return target{}, errors.New("the build server of the application must be a Docker server")
	}
	return target{x: x, srv: srv}, nil
}

func kubeLabels(uuid, kind string) map[string]string {
	return map[string]string{docker.LabelManaged: "true", docker.LabelKind: kind, docker.LabelResource: uuid}
}

// kubeName is the name of the Deployment, Service and Ingress of an
// application (pr 0) or of one of its pull request previews.
func kubeName(uuid string, pr int) string {
	if pr == 0 {
		return kube.AppName(uuid)
	}
	return fmt.Sprintf("%s-pr%d", kube.AppName(uuid), pr)
}

// kubeSelector identifies the pods of an application's Deployment (pr 0) or
// of a preview's. Pods of its jobs carry the resource label too but not this
// one, so the Service never sends them traffic.
func kubeSelector(uuid string, pr int) map[string]string {
	return map[string]string{docker.LabelResource: uuid, docker.LabelPR: strconv.Itoa(pr)}
}

func withLabels(base map[string]string, kv ...string) map[string]string {
	out := make(map[string]string, len(base)+len(kv)/2)
	for k, v := range base {
		out[k] = v
	}
	for i := 0; i+1 < len(kv); i += 2 {
		out[kv[i]] = kv[i+1]
	}
	return out
}

func kubeAppLabels(uuid string, pr int) map[string]string {
	return withLabels(kubeLabels(uuid, "application"), docker.LabelPR, strconv.Itoa(pr))
}

// secretKeyRe is what Kubernetes accepts as the key of a Secret.
var secretKeyRe = regexp.MustCompile(`^[-._a-zA-Z0-9]+$`)

// serviceNameRe is a name a Service can have (and other pods can resolve).
var serviceNameRe = regexp.MustCompile(`^[a-z]([-a-z0-9]{0,61}[a-z0-9])?$`)

// kubePorts lists the ports of the application's container: its own first
// (the one probed), then those its domains target.
func kubePorts(app store.Application, routes []proxy.DomainRoute) []int {
	var ports []int
	add := func(p int) {
		if p <= 0 {
			return
		}
		for _, have := range ports {
			if have == p {
				return
			}
		}
		ports = append(ports, p)
	}
	add(app.Port)
	for _, r := range routes {
		add(r.Port)
	}
	return ports
}

// kubeIngress renders the Ingress of an application or of a preview, with
// what enforces its access protection before it (nil without domains). The
// Ingress is the last object; keep names the protection objects in use.
func (e *Engine) kubeIngress(ctx context.Context, c *kube.Cluster, srv store.Server, app store.Application, pr int, routes []proxy.DomainRoute, notef func(string, ...any)) (objects []kube.Object, keep map[string]bool, err error) {
	if len(routes) == 0 {
		return nil, nil, nil
	}
	name, labels := kubeName(app.UUID, pr), kubeAppLabels(app.UUID, pr)
	rs := make([]kube.Route, 0, len(routes))
	var redirects, custom bool
	for _, r := range routes {
		if r.Port <= 0 {
			return nil, nil, fmt.Errorf("the domain %s has no port: set the port the application listens on", r.Host)
		}
		svc := name
		if r.Service != "" { // a service of a compose application
			svc = kubeComposeName(app.UUID, r.Service)
		}
		rs = append(rs, kube.Route{Host: r.Host, Path: r.Path, Service: svc, Port: r.Port, TLS: r.HTTPS})
		redirects = redirects || (r.WWW != "" && r.WWW != "none")
		custom = custom || r.Cert == "custom"
	}
	access, err := e.accessFor(ctx, c, srv, app, name, labels)
	if err != nil {
		return nil, nil, err
	}
	if notef != nil {
		if redirects {
			notef("⚠ www redirects are not applied on Kubernetes yet: add both names as domains.")
		}
		if custom {
			notef("⚠ Uploaded certificates are not used on Kubernetes yet: the ingress controller's certificate is served.")
		}
		if srv.KubeClusterIssuer == "" {
			for _, r := range rs {
				if r.TLS {
					notef("ℹ No cert-manager issuer is set for this cluster: HTTPS domains use the ingress controller's default certificate.")
					break
				}
			}
		}
		for _, n := range access.notes {
			notef("%s", n)
		}
		if len(access.objects) > 0 || len(access.annotations) > 0 {
			notef("🔒 Access protection is enforced by the ingress controller.")
		}
	}
	var middlewares []string
	if ref := e.kubeRedirect(ctx, c, srv, rs, notef); ref != "" {
		middlewares = append(middlewares, ref) // first: HTTP goes to HTTPS before anything else
	}
	middlewares = append(middlewares, access.middlewares...)
	ing := kube.Ingress(name, labels, rs, kube.IngressOptions{Class: srv.KubeIngressClass, Issuer: srv.KubeClusterIssuer,
		Middlewares: middlewares, Annotations: access.annotations})
	return append(access.objects, ing), access.keep, nil
}

// kubeRedirect sends HTTP requests to the domains of an Ingress to HTTPS when
// every one of them has HTTPS and the ingress controller is Traefik, with a
// middleware of the namespace; it returns the middleware's reference, or ""
// (ingress-nginx redirects to HTTPS by itself when an Ingress has TLS).
func (e *Engine) kubeRedirect(ctx context.Context, c *kube.Cluster, srv store.Server, rs []kube.Route, notef func(string, ...any)) string {
	if c == nil || len(rs) == 0 {
		return ""
	}
	for _, r := range rs {
		if !r.TLS {
			return "" // a plain HTTP domain must keep answering on HTTP
		}
	}
	if e.ingressController(ctx, c, srv) != "traefik" {
		return ""
	}
	ref, err := c.EnsureHTTPSRedirect(ctx)
	if err != nil {
		if notef != nil {
			notef("⚠ HTTP is not redirected to HTTPS: %v", err)
		}
		return ""
	}
	return ref
}

// kubePublish applies the Ingress of an application or of a preview, or
// removes it when it has no domain or one that cannot be served as asked;
// then it removes the protection objects it no longer uses.
func (e *Engine) kubePublish(ctx context.Context, c *kube.Cluster, srv store.Server, app store.Application, pr int, routes []proxy.DomainRoute, notef func(string, ...any)) (published bool, err error) {
	name := kubeName(app.UUID, pr)
	objects, keep, err := e.kubeIngress(ctx, c, srv, app, pr, routes, notef)
	if err != nil || len(objects) == 0 {
		// No domain left, or one that must not be served: nothing is published.
		if derr := c.DeleteNamed(ctx, "ingress", name); derr != nil && err == nil {
			err = derr
		}
		e.tidyAccess(ctx, c, app.UUID, pr, nil)
		return false, err
	}
	if err := c.Apply(ctx, objects...); err != nil {
		return false, err
	}
	e.tidyAccess(ctx, c, app.UUID, pr, keep)
	return true, nil
}

// kubeApplyRoutes applies the domains of a deployed application without a
// deployment: its Services and its Ingress, and those of its previews (their
// domains carry the protection too).
func (e *Engine) kubeApplyRoutes(ctx context.Context, c *kube.Cluster, srv store.Server, app store.Application, routes []proxy.DomainRoute) error {
	if app.BuildPack == "compose" {
		return e.kubeComposeApplyRoutes(ctx, c, srv, app, routes)
	}
	name := kube.AppName(app.UUID)
	exists, err := c.DeploymentExists(ctx, name)
	if err != nil {
		return err
	}
	var errs []error
	if exists { // otherwise routes are applied by the first deployment
		if err := c.Apply(ctx, e.kubeServices(ctx, c, app, 0, kubePorts(app, routes), nil)...); err != nil {
			errs = append(errs, err)
		}
		if _, err := e.kubePublish(ctx, c, srv, app, 0, routes, nil); err != nil {
			errs = append(errs, err)
		}
	}
	for _, pr := range e.kubePreviews(ctx, c, app.UUID) {
		if _, err := e.kubePublish(ctx, c, srv, app, pr, e.previewRoutes(app, srv, pr), nil); err != nil {
			errs = append(errs, fmt.Errorf("preview #%d: %w", pr, err))
		}
	}
	return errors.Join(errs...)
}

// kubePreviews lists the pull requests of app that have a preview deployed.
func (e *Engine) kubePreviews(ctx context.Context, c *kube.Cluster, uuid string) []int {
	values, err := c.LabelValues(ctx, "deployment", docker.LabelResource+"="+uuid+","+docker.LabelPR+"!=0", docker.LabelPR)
	if err != nil {
		return nil
	}
	var out []int
	for _, v := range values {
		if n, err := strconv.Atoi(v); err == nil && n > 0 && !slices.Contains(out, n) {
			out = append(out, n)
		}
	}
	sort.Ints(out)
	return out
}

// kubeServices renders the Services of an application: pd-<uuid>, and one
// named after the application when no other resource of the namespace
// answers to that name. A preview has only its own (pd-<uuid>-pr<N>).
func (e *Engine) kubeServices(ctx context.Context, c *kube.Cluster, app store.Application, pr int, ports []int, notef func(string, ...any)) []kube.Object {
	if len(ports) == 0 {
		return nil
	}
	name, labels, sel := kubeName(app.UUID, pr), kubeAppLabels(app.UUID, pr), kubeSelector(app.UUID, pr)
	objects := []kube.Object{kube.Service(name, labels, sel, ports)}
	alias := proxy.SafeName(app.Name)
	if pr != 0 || alias == name || !serviceNameRe.MatchString(alias) {
		return objects
	}
	owner, exists, err := c.Label(ctx, "service", alias, docker.LabelResource)
	switch {
	case err != nil:
	case exists && owner != app.UUID:
		if notef != nil {
			notef("ℹ Another resource of the namespace is already reachable as %q: other applications reach this one as %q.", alias, name)
		}
	default:
		objects = append(objects, kube.Service(alias, withLabels(labels, labelAlias, "true"), sel, ports))
	}
	return objects
}

// kubeDeploy rolls image out as the new version of the application on c, or
// of the preview of a pull request (its own Deployment, Service and Ingress,
// with one pod and its own volumes).
func (j *job) kubeDeploy(ctx context.Context, c *kube.Cluster, srv store.Server, image string, pullAlways bool) error {
	app, d, e, log := j.app, j.d, j.e, j.log
	pr := d.PRNumber
	name := kubeName(app.UUID, pr)
	labels := kubeAppLabels(app.UUID, pr)

	// A protection the ingress controller cannot enforce fails before anything changes.
	if len(j.routes) > 0 {
		if _, err := e.accessFor(ctx, c, srv, app, name, labels); err != nil {
			return err
		}
	}
	if app.CanaryPercent > 0 && pr == 0 {
		log.Printf("ℹ Canary deployments are not available on Kubernetes yet: pods are replaced one by one, each only once the new one is ready.")
	}
	if strings.TrimSpace(app.PortsMapping) != "" {
		log.Printf("⚠ Host port mappings do not apply on Kubernetes and are ignored.")
	}
	if strings.TrimSpace(app.CustomDockerOptions) != "" || strings.TrimSpace(app.CustomLabels) != "" {
		log.Printf("⚠ Custom Docker options and labels do not apply on Kubernetes and are ignored.")
	}

	replicas := max(app.Replicas, 1)
	if pr > 0 {
		replicas = 1
	}
	w := kube.Workload{
		Name: name, Selector: kubeSelector(app.UUID, pr), Labels: labels,
		PodLabels: map[string]string{docker.LabelDeployment: d.UUID},
		Image:     image, PullAlways: pullAlways, Replicas: replicas,
		Ports: kubePorts(app, j.routes), HealthPath: app.HealthCheckPath, StartupSeconds: max(app.HealthCheckTimeout, 10),
	}
	var err error
	if w.CPU, err = kube.CPUQuantity(app.CPULimit); err != nil {
		return err
	}
	if w.Memory, err = kube.MemoryQuantity(app.MemoryLimit); err != nil {
		return err
	}
	var scale *autoscale
	if pr == 0 {
		scale = kubeAutoscale(app)
	}
	if scale != nil {
		if err := j.prepareAutoscale(ctx, c, &w, *scale); err != nil {
			return err
		}
	}
	switch {
	case app.StartCommand == "" || app.BuildPack == "nixpacks":
	case app.SourceType == "image":
		// Prebuilt images: arguments of the image's entrypoint, as on Docker.
		if w.Args, err = executor.SplitArgs(app.StartCommand); err != nil {
			return fmt.Errorf("start command: %w", err)
		}
	default:
		w.Command = []string{"sh", "-c", app.StartCommand}
	}

	log.Step("Preparing the cluster")
	// Variables: a Secret of this deployment.
	env := map[string]string{}
	for k, v := range j.runtimeVars(ctx) {
		if !secretKeyRe.MatchString(k) {
			log.Printf("⚠ Variable %q is left out: on Kubernetes names may hold letters, digits, '_', '-' and '.'.", k)
			continue
		}
		env[k] = v
	}
	w.EnvSecret = fmt.Sprintf("%s-env-%d", name, d.ID)
	first := []kube.Object{kube.Secret(w.EnvSecret, withLabels(labels, labelEnv, "true"), env)}

	// Registry credentials, for the cluster to pull the image.
	if j.reg != nil {
		user, pass, err := registry.Credentials(ctx, *j.reg, e.box.MustDecrypt(j.reg.Password))
		if err != nil {
			return err
		}
		if user != "" || pass != "" {
			log.Mask(pass)
			w.PullSecret = kube.PullSecretName(j.reg.ID)
			first = append(first, kube.PullSecret(w.PullSecret, map[string]string{docker.LabelManaged: "true"}, j.reg.Host, user, pass))
		}
	}

	// Persistent storage: claims are created once and then left alone. A
	// preview has volumes of its own, removed with it.
	vols, err := e.db.Volumes(ctx, app.ID)
	if err != nil {
		return fmt.Errorf("load volumes: %w", err)
	}
	if len(vols) > 0 {
		have := map[string]bool{}
		names, err := c.Names(ctx, "persistentvolumeclaim", docker.LabelResource+"="+app.UUID)
		if err != nil {
			return fmt.Errorf("list the volumes: %w", err)
		}
		for _, n := range names {
			have[n] = true
		}
		size := srv.KubeVolumeSize
		if size == "" {
			size = DefaultKubeVolumeSize
		}
		for _, v := range vols {
			if v.HostPath != "" {
				if pr > 0 {
					continue // as on Docker, previews never mount directories of the server
				}
				return fmt.Errorf("volume %s mounts a directory of the server, which a Kubernetes cluster does not have: use a volume without a server path", v.Name)
			}
			claim := kube.ClaimName(app.UUID, v.Name)
			if pr > 0 {
				claim = fmt.Sprintf("%s-pr%d", claim, pr)
			}
			if !have[claim] {
				first = append(first, kube.Claim(claim, withLabels(kubeLabels(app.UUID, "application"), docker.LabelVolume, v.Name, docker.LabelPR, strconv.Itoa(pr)), size, srv.KubeStorageClass))
				log.Printf("Creating volume %s (%s).", v.Name, size)
			}
			w.Mounts = append(w.Mounts, kube.Mount{Claim: claim, Path: v.MountPath, ReadOnly: v.ReadOnly})
		}
		if len(w.Mounts) > 0 {
			log.Printf("Persistent storage: %d volume(s). The previous version stops before the new one starts, because they cannot share a volume across nodes.", len(w.Mounts))
		}
	}
	if err := c.Apply(ctx, first...); err != nil {
		return fmt.Errorf("prepare the cluster: %w", err)
	}
	// Whatever happens next, a Secret no version uses must not stay behind.
	rolledOut := false
	defer func() {
		if !rolledOut {
			cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
			defer cancel()
			_ = c.DeleteNamed(cleanup, "secret", w.EnvSecret)
		}
	}()

	if app.PreDeployCommand != "" {
		log.Step("Pre-deploy command")
		pre := w
		pre.Labels, pre.PodLabels = kubeLabels(app.UUID, "job"), nil
		pre.Command, pre.Args, pre.Mounts = []string{"sh", "-c", app.PreDeployCommand}, nil, nil
		pre.CPURequest = ""
		if err := c.RunJob(ctx, kube.Job(fmt.Sprintf("%s-pre-%d", name, d.ID), pre, 30*time.Minute), 30*time.Minute, log); err != nil {
			return fmt.Errorf("pre-deploy command failed: %w", err)
		}
	}

	log.Step("Starting new version")
	existed, err := c.DeploymentExists(ctx, name)
	if err != nil {
		return err
	}
	objects := append([]kube.Object{kube.Deployment(w)}, e.kubeServices(ctx, c, app, pr, w.Ports, log.Printf)...)
	if err := c.Apply(ctx, objects...); err != nil {
		return fmt.Errorf("apply the deployment: %w", err)
	}

	log.Step("Health check")
	if len(w.Ports) == 0 {
		log.Printf("The application has no port: pods count as ready once they run.")
	} else if w.HealthPath != "" {
		log.Printf("Probing %s on port %d of each pod (up to %ds).", w.HealthPath, w.Ports[0], w.StartupSeconds)
	} else {
		log.Printf("Probing port %d of each pod (up to %ds).", w.Ports[0], w.StartupSeconds)
	}
	newPods := kube.Selector(map[string]string{docker.LabelResource: app.UUID, docker.LabelDeployment: d.UUID})
	timeout := time.Duration(w.StartupSeconds+60)*time.Second*time.Duration(w.Replicas) + 5*time.Minute
	if err := c.Rollout(ctx, name, newPods, timeout, log); err != nil {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Minute)
		defer cancel()
		c.PodProblems(cleanup, newPods, log)
		if existed {
			if uerr := c.RolloutUndo(cleanup, name); uerr != nil {
				log.Printf("⚠ Could not return to the previous version: %v", uerr)
			} else {
				log.Printf("Previous version keeps running.")
			}
		} else {
			_ = c.DeleteNamed(cleanup, "deployment", name)
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if errors.Is(err, kube.ErrNoAnswer) && len(w.Ports) > 0 {
			hint := noAnswerHint(w.Ports[0], w.StartupSeconds, j.exposed)
			log.Printf("⚠ %s", hint)
			return fmt.Errorf("the new version did not become ready: %w. %s", err, hint)
		}
		return fmt.Errorf("the new version did not become ready: %w", err)
	}
	rolledOut = true
	log.Printf("Health check passed: %s running the new version.", plural(w.Replicas, "pod"))

	// The new version serves: what follows finishes even if the deployment is cancelled.
	ctx = context.WithoutCancel(ctx)
	published, err := e.kubePublish(ctx, c, srv, app, pr, j.routes, log.Printf)
	if err != nil {
		return fmt.Errorf("update routing: %w", err)
	}
	if published {
		log.Printf("Routing %d domain(s) to the new version.", len(j.routes))
	}
	if pr == 0 {
		j.applyAutoscale(ctx, c, scale)
	}
	j.kubeTidy(ctx, c, w.EnvSecret)

	if app.PostDeployCommand != "" {
		log.Step("Post-deploy command")
		if err := c.Exec(ctx, name, log, "sh", "-c", app.PostDeployCommand); err != nil {
			log.Printf("⚠ post-deploy command failed: %v", err)
		}
	}
	for _, r := range j.routes {
		log.Printf("🌐 Live at %s", urlOf(r))
	}
	return nil
}

// autoscale is the range of pods a cluster keeps an application in.
type autoscale struct{ min, max, cpu int }

// kubeAutoscale returns the autoscaling of app (nil when it has a fixed number of pods).
func kubeAutoscale(app store.Application) *autoscale {
	lo := max(app.Replicas, 1)
	if app.AutoscaleMax <= lo {
		return nil
	}
	cpu := app.AutoscaleCPU
	if cpu <= 0 {
		cpu = 70
	}
	return &autoscale{min: lo, max: app.AutoscaleMax, cpu: cpu}
}

// defaultCPURequest is what each pod of an autoscaled application without a
// CPU limit asks for: the autoscaler measures CPU use as a share of it.
const defaultCPURequest = "100m"

// prepareAutoscale sets what the pods of an autoscaled application need: a
// CPU request to measure against, and the number of pods the autoscaler
// chose, so a deployment does not reset it.
func (j *job) prepareAutoscale(ctx context.Context, c *kube.Cluster, w *kube.Workload, s autoscale) error {
	if w.CPU == "" {
		w.CPURequest = defaultCPURequest
	}
	current, err := c.Replicas(ctx, w.Name)
	if err != nil {
		return fmt.Errorf("read the number of pods: %w", err)
	}
	if current > 0 {
		w.Replicas = min(max(current, s.min), s.max)
	}
	return nil
}

// applyAutoscale creates, updates or removes the autoscaler of the deployed
// application.
func (j *job) applyAutoscale(ctx context.Context, c *kube.Cluster, s *autoscale) {
	name, log := kube.AppName(j.app.UUID), j.log
	if s == nil {
		if err := c.DeleteNamed(ctx, "horizontalpodautoscaler", name); err != nil && !kube.IsForbidden(err) {
			log.Printf("⚠ Could not remove the autoscaler: %v", err)
		}
		return
	}
	if err := c.Apply(ctx, kube.Autoscaler(name, kubeAppLabels(j.app.UUID, 0), s.min, s.max, s.cpu)); err != nil {
		log.Printf("⚠ Autoscaling is not set up: %v", err)
		return
	}
	request := "the CPU limit"
	if strings.TrimSpace(j.app.CPULimit) == "" {
		request = defaultCPURequest + " (no CPU limit set)"
	}
	log.Printf("Autoscaling: %d to %d pods, adding pods while they use more than %d%% of %s on average.", s.min, s.max, s.cpu, request)
	if !c.HasResource(ctx, "pods.metrics.k8s.io") {
		log.Printf("⚠ The cluster has no metrics API (metrics-server): the autoscaler cannot measure CPU and keeps %s.", plural(s.min, "pod"))
	}
}

// DefaultKubeVolumeSize is the size of an application volume on a cluster
// that does not set one.
const DefaultKubeVolumeSize = "5Gi"

// kubeTidy removes what earlier deployments left: the Secrets of variables
// other than the current and the previous one, and a Service named after a
// name the application no longer has.
func (j *job) kubeTidy(ctx context.Context, c *kube.Cluster, current string) {
	uuid, pr := j.app.UUID, strconv.Itoa(j.d.PRNumber)
	if names, err := c.Names(ctx, "secret", docker.LabelResource+"="+uuid+","+docker.LabelPR+"="+pr+","+labelEnv+"=true"); err == nil {
		for _, n := range staleEnvSecrets(names, current) {
			_ = c.DeleteNamed(ctx, "secret", n)
		}
	}
	if j.d.PRNumber != 0 {
		return
	}
	alias := proxy.SafeName(j.app.Name)
	if names, err := c.Names(ctx, "service", docker.LabelResource+"="+uuid+","+labelAlias+"=true"); err == nil {
		for _, n := range names {
			if n != alias {
				_ = c.DeleteNamed(ctx, "service", n)
			}
		}
	}
}

// staleEnvSecrets picks, among the Secrets of variables of an application
// (named …-env-<deployment id>), those to delete: all but current and the
// newest other one, which the previous version still reads.
func staleEnvSecrets(names []string, current string) []string {
	id := func(n string) int {
		v, _ := strconv.Atoi(n[strings.LastIndexByte(n, '-')+1:])
		return v
	}
	var others []string
	for _, n := range names {
		if n != current {
			others = append(others, n)
		}
	}
	sort.Slice(others, func(a, b int) bool { return id(others[a]) > id(others[b]) })
	if len(others) <= 1 {
		return nil
	}
	return others[1:]
}

// recordKubeVersion saves the deployment as a version. The registry keeps the
// image; a prebuilt image is pinned to the digest the cluster pulled, so the
// version stays what it was when its tag moves.
func (j *job) recordKubeVersion(ctx context.Context, c *kube.Cluster, image string) {
	e, app := j.e, j.app
	if app.SourceType == "image" {
		sel := kube.Selector(map[string]string{docker.LabelResource: app.UUID, docker.LabelDeployment: j.d.UUID})
		if pinned := c.ImageDigest(ctx, sel); pinned != "" {
			image = pinned
		}
	}
	n := e.nextVersionNumber(ctx, app.ID)
	v := store.AppVersion{ApplicationID: app.ID, Number: n, DeploymentID: j.d.ID, CommitSHA: j.d.CommitSHA, CommitMessage: j.d.CommitMessage, Branch: j.d.Branch, Image: image}
	if err := e.insertVersion(ctx, &v); err != nil {
		j.log.Printf("⚠ could not record the version: %v", err)
		return
	}
	j.d.VersionID = v.ID
	j.log.Printf("📦 Version %s saved (%s).", versionTag(n), image)
	e.pruneVersions(ctx, app, v.ID)
}

// kubeAppAction starts (scales up), stops (scales to zero) or restarts the
// pods of an application. It reports whether the application is deployed.
func (e *Engine) kubeAppAction(ctx context.Context, c *kube.Cluster, app store.Application, action string) (bool, error) {
	if app.BuildPack == "compose" {
		return e.kubeComposeAction(ctx, c, app, action)
	}
	name := kube.AppName(app.UUID)
	exists, err := c.DeploymentExists(ctx, name)
	if err != nil || !exists {
		return false, err
	}
	switch action {
	case "stop":
		return true, c.Scale(ctx, name, 0)
	case "start":
		err = c.Scale(ctx, name, max(app.Replicas, 1))
	case "restart":
		err = c.Restart(ctx, name)
	default:
		return true, fmt.Errorf("unknown action %q", action)
	}
	if err != nil {
		return true, err
	}
	// So the status read right after reflects the pods that came up.
	wait, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	_ = c.RolloutStatus(wait, name, time.Minute, io.Discard)
	return true, nil
}

// kubeRemoveApp deletes everything of an application but its volumes.
func kubeRemoveApp(ctx context.Context, c *kube.Cluster, uuid string) error {
	if err := c.Delete(ctx, []string{"ingress", "service", "deployment", "job", "secret", "configmap", "pod"}, docker.LabelResource+"="+uuid); err != nil {
		return err
	}
	// Kinds older installations may not be allowed to touch: nothing of them to remove.
	for _, kind := range []string{"horizontalpodautoscaler", kube.MiddlewareKind} {
		if err := c.Delete(ctx, []string{kind}, docker.LabelResource+"="+uuid); err != nil && !kube.IsForbidden(err) && !strings.Contains(err.Error(), "the server doesn't have a resource type") {
			return err
		}
	}
	return nil
}

// kubeRemovePreview deletes the preview of a pull request: its Deployment,
// Service, Ingress, protection, variables and volumes.
func kubeRemovePreview(ctx context.Context, c *kube.Cluster, uuid string, pr int) error {
	if pr <= 0 {
		return errors.New("not a preview")
	}
	sel := docker.LabelResource + "=" + uuid + "," + docker.LabelPR + "=" + strconv.Itoa(pr)
	if err := c.Delete(ctx, []string{"ingress", "service", "deployment", "secret"}, sel); err != nil {
		return err
	}
	if err := c.Delete(ctx, []string{kube.MiddlewareKind}, sel); err != nil && !kube.IsForbidden(err) && !strings.Contains(err.Error(), "the server doesn't have a resource type") {
		return err
	}
	return c.Delete(ctx, []string{"persistentvolumeclaim"}, sel)
}

// kubeRemoveVolumes deletes the volumes of an application matching the extra
// label filters (all of them without any). A claim still mounted is removed by
// the cluster once its pod is gone.
func kubeRemoveVolumes(ctx context.Context, c *kube.Cluster, uuid string, filters ...string) error {
	return c.Delete(ctx, []string{"persistentvolumeclaim"}, strings.Join(append([]string{docker.LabelResource + "=" + uuid}, filters...), ","))
}

// kubeJob runs a scheduled job in a pod like those of the application: same
// image, variables and volumes as the version that is deployed.
func (e *Engine) kubeJob(ctx context.Context, c *kube.Cluster, j store.AppJob, app store.Application, run store.JobRun, timeout time.Duration, out io.Writer) error {
	name := kube.AppName(app.UUID)
	if app.BuildPack == "compose" {
		// In a pod like those of the service of the job (the main service by default).
		service := j.Service
		if service == "" {
			service = app.ComposeService
		}
		if service == "" {
			st, err := e.kubeComposeState(ctx, c, app.UUID)
			if err != nil || st == nil {
				return errors.New("the application is not deployed on the cluster")
			}
			service = st.Main
		}
		name = kubeComposeName(app.UUID, service)
	}
	tmpl, err := c.Template(ctx, name)
	if err != nil {
		return fmt.Errorf("the application is not deployed on the cluster: %w", err)
	}
	w := kube.Workload{
		Labels: kubeLabels(app.UUID, "job"), Image: tmpl.Image, EnvSecret: tmpl.EnvSecret, PullSecret: tmpl.PullSecret,
		Mounts: tmpl.Mounts, Command: []string{"sh", "-c", j.Command},
	}
	if w.CPU, err = kube.CPUQuantity(app.CPULimit); err != nil {
		return err
	}
	if w.Memory, err = kube.MemoryQuantity(app.MemoryLimit); err != nil {
		return err
	}
	return c.RunJob(ctx, kube.Job(fmt.Sprintf("%s-job%d-%d", name, j.ID, run.ID), w, timeout), timeout, out)
}

// checkCluster is ValidateServer for a cluster: it answers, and when it was
// not known to work, its namespace exists and the credentials can deploy to it.
func (e *Engine) checkCluster(ctx context.Context, c *kube.Cluster, srv *store.Server, full bool) error {
	srv.ProxyStatus = "disabled"
	v, err := c.Version(ctx)
	if err != nil {
		srv.DockerVersion = ""
		return fmt.Errorf("the cluster does not answer: %w", err)
	}
	srv.DockerVersion = v
	if !full {
		return nil
	}
	if err := c.EnsureNamespace(ctx); err != nil {
		return err
	}
	return c.CanDeploy(ctx)
}

// setupCluster checks what applications need from a cluster and reports it.
// Nothing is installed: an ingress controller and cert-manager belong to
// whoever runs the cluster.
func (e *Engine) setupCluster(ctx context.Context, srv store.Server, c *kube.Cluster, log *topicLog) error {
	fail := func(err error) error {
		log.Printf("❌ %v", err)
		e.hub.Publish(ServerTopic(srv.ID), "status", "failed")
		return err
	}
	log.Printf("━━━ Connecting to the cluster")
	v, err := c.Version(ctx)
	if err != nil {
		return fail(fmt.Errorf("the cluster does not answer: %w", err))
	}
	log.Printf("Kubernetes %s", v)

	log.Printf("━━━ Namespace %s", c.Namespace)
	if err := c.EnsureNamespace(ctx); err != nil {
		return fail(err)
	}
	if err := c.CanDeploy(ctx); err != nil {
		return fail(err)
	}
	log.Printf("The credentials can deploy to the namespace.")

	log.Printf("━━━ Ingress controller")
	classes := c.IngressClasses(ctx)
	switch {
	case len(classes) == 0:
		log.Printf("⚠ No ingress class found (or the credentials cannot list them). Domains need an ingress controller, e.g. ingress-nginx or Traefik.")
	case srv.KubeIngressClass == "":
		log.Printf("Ingress classes: %s. Applications use the cluster's default class; set one on the server to choose.", strings.Join(classes, ", "))
	default:
		found := false
		for _, cl := range classes {
			found = found || cl == srv.KubeIngressClass
		}
		if found {
			log.Printf("Ingress class %s.", srv.KubeIngressClass)
		} else {
			log.Printf("⚠ The ingress class %q does not exist (found: %s).", srv.KubeIngressClass, strings.Join(classes, ", "))
		}
	}

	log.Printf("━━━ Certificates")
	switch {
	case !c.HasResource(ctx, "clusterissuers.cert-manager.io"):
		log.Printf("⚠ cert-manager is not installed (or cannot be seen): HTTPS domains use the ingress controller's default certificate.")
	case srv.KubeClusterIssuer == "":
		log.Printf("cert-manager is installed. Set a ClusterIssuer on the server to get a certificate for every HTTPS domain.")
	default:
		log.Printf("cert-manager is installed; certificates come from the ClusterIssuer %s.", srv.KubeClusterIssuer)
	}

	log.Printf("━━━ Metrics")
	if c.HasResource(ctx, "pods.metrics.k8s.io") {
		log.Printf("The metrics API is available: CPU and memory of pods are shown.")
	} else {
		log.Printf("ℹ metrics-server is not installed: CPU and memory of pods are not shown.")
	}

	_, _ = e.ValidateServer(ctx, srv)
	log.Printf("✅ The cluster is ready.")
	e.hub.Publish(ServerTopic(srv.ID), "status", "success")
	return nil
}
