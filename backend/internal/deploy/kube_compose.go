package deploy

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/portdock/portdock/internal/composefile"
	"github.com/portdock/portdock/internal/docker"
	"github.com/portdock/portdock/internal/executor"
	"github.com/portdock/portdock/internal/kube"
	"github.com/portdock/portdock/internal/proxy"
	"github.com/portdock/portdock/internal/registry"
	"github.com/portdock/portdock/internal/store"
)

// Docker Compose applications on Kubernetes. Docker Compose does not run on a
// cluster: PortDock reads the compose file and gives each service
//
//   - a Deployment (its replicas, command, variables, limits, health check),
//     whose pods carry the labels Docker Compose sets on containers, so the
//     containers, logs and status of the application work as on Docker;
//   - a Service named pd-<uuid>-<service>, and the name of the service in
//     every pod of the application (hostAliases to the Service's address):
//     services reach each other by their names, as on a compose network,
//     without taking names other applications of the namespace may use;
//   - a PersistentVolumeClaim per named volume, and a ConfigMap for files of
//     the repository mounted into containers (./nginx.conf:/etc/nginx/…).
//
// Services built from source are built like the image of an application (on
// a Docker server or in the cluster) and pushed to the registry. The domains
// of the application go to the Service of the service each one targets.

// labelComposeProject is the label Docker Compose sets on the containers of a project.
const labelComposeProject = "com.docker.compose.project"

// labelReplicas keeps the replicas of a compose service, to start it again after a stop.
const labelReplicas = "portdock.replicas"

// kubeComposeName is the name of the Deployment and Service of a compose service.
func kubeComposeName(uuid, service string) string {
	base := kube.AppName(uuid)
	return base + "-" + kube.Slug(service, 62-len(base))
}

func kubeComposeSelector(uuid, service string) map[string]string {
	return map[string]string{docker.LabelResource: uuid, docker.LabelPR: "0", composeServiceLabel: service}
}

func kubeComposeLabels(uuid, service string) map[string]string {
	return withLabels(kubeAppLabels(uuid, 0), composeServiceLabel, service, labelComposeProject, composeProject(uuid))
}

// composeState is what a deployment of a compose application leaves in the
// cluster (a Secret): its file, images and env_file values, for a restart with
// new variables, a domain change or a scheduled job without a checkout.
type composeState struct {
	File     string                       `json:"file"`
	Main     string                       `json:"main"`
	MainPort int                          `json:"main_port"`
	Services []composefile.Service        `json:"services"`
	Images   map[string]string            `json:"images"`
	EnvFiles map[string]map[string]string `json:"env_files,omitempty"`
	// Ports are the ports of the Service of each compose service.
	Ports map[string][]int `json:"ports"`
}

func composeStateName(uuid string) string { return kube.AppName(uuid) + "-compose" }

func (e *Engine) kubeComposeState(ctx context.Context, c *kube.Cluster, uuid string) (*composeState, error) {
	raw, err := c.SecretValue(ctx, composeStateName(uuid), "state.json")
	if err != nil {
		return nil, err
	}
	if raw == "" {
		return nil, nil
	}
	var st composeState
	if err := json.Unmarshal([]byte(raw), &st); err != nil {
		return nil, fmt.Errorf("read the state of the compose application: %w", err)
	}
	return &st, nil
}

// parseEnvFile reads KEY=VALUE lines (comments, blank lines and "export "
// prefixes allowed; quotes around a value are removed).
func parseEnvFile(content string) map[string]string {
	out := map[string]string{}
	sc := bufio.NewScanner(strings.NewReader(content))
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		line = strings.TrimPrefix(line, "export ")
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k, v = strings.TrimSpace(k), strings.TrimSpace(v)
		if len(v) >= 2 && (v[0] == '"' && v[len(v)-1] == '"' || v[0] == '\'' && v[len(v)-1] == '\'') {
			v = v[1 : len(v)-1]
		}
		out[k] = v
	}
	return out
}

// parseUser reads the numeric user[:group] of a compose service (-1: unset).
func parseUser(u string) (user, group int64, named bool) {
	if u == "" {
		return -1, -1, false
	}
	us, gs, _ := strings.Cut(u, ":")
	user, group = -1, -1
	if n, err := strconv.ParseInt(us, 10, 64); err == nil {
		user = n
	} else {
		named = true
	}
	if gs != "" {
		if n, err := strconv.ParseInt(gs, 10, 64); err == nil {
			group = n
		} else {
			named = true
		}
	}
	return user, group, named
}

// mutableTag reports whether an image reference moves (latest, or no tag).
func mutableTag(image string) bool {
	if strings.Contains(image, "@") {
		return false
	}
	last := image[strings.LastIndex(image, "/")+1:]
	_, tag, ok := strings.Cut(last, ":")
	return !ok || tag == "latest"
}

// kubeDeployCompose deploys a Docker Compose application to the cluster c.
func (j *job) kubeDeployCompose(ctx context.Context, c *kube.Cluster, srv store.Server) error {
	app, d, e, log := j.app, j.d, j.e, j.log
	reuse := d.RollbackOf != 0 && (d.Trigger == TriggerConfig || d.VersionID != 0)
	if d.RollbackOf != 0 && !reuse {
		return errors.New("deploy a saved version from the Versions tab to go back with docker compose applications")
	}
	prev, err := e.kubeComposeState(ctx, c, app.UUID)
	if err != nil {
		return err
	}

	// Variables for ${VAR} interpolation, as on Docker.
	vars := map[string]string{}
	for k, v := range j.env.Build {
		vars[k] = v
	}
	for _, svc := range j.env.Services {
		for k, v := range svc {
			vars[k] = v
		}
	}
	for k, v := range j.env.Runtime {
		vars[k] = v
	}

	var raw, composeDir string
	images := map[string]string{}
	envFiles := map[string]map[string]string{}
	switch {
	case reuse && d.VersionID != 0:
		j.log.Step("Applying configuration (no rebuild)")
		v, err := store.ByID[store.AppVersion](ctx, e.db, "app_versions", d.VersionID)
		if err != nil {
			return fmt.Errorf("load version: %w", err)
		}
		raw, images = v.ComposeFile, VersionServices(v)
		if raw == "" {
			return errors.New("this version has no compose file saved: deploy the application again")
		}
		log.Printf("Deploying version %s (%d service image(s)).", versionTag(v.Number), len(images))
		if prev != nil {
			envFiles = prev.EnvFiles
		}
	case reuse:
		j.log.Step("Applying configuration (no rebuild)")
		if prev == nil {
			return errors.New("the application has not been deployed on this cluster yet; deploy it first")
		}
		raw, images, envFiles = prev.File, prev.Images, prev.EnvFiles
	default:
		if err := j.checkout(ctx); err != nil {
			return err
		}
		if app.SastOnDeploy {
			if err := j.sastAfterCheckout(ctx); err != nil {
				return err
			}
		}
		file, err := subPath(j.srcDir, app.BaseDirectory, app.ComposePath)
		if err != nil {
			return err
		}
		composeDir = path.Dir(file)
		if raw, err = j.output(ctx, "cat "+q(file)); err != nil {
			return fmt.Errorf("read compose file: %w", err)
		}
	}
	if images == nil {
		images = map[string]string{}
	}
	if envFiles == nil {
		envFiles = map[string]map[string]string{}
	}
	d.Image = "compose@" + short(d.CommitSHA)

	// Nothing on a cluster gives a container the node.
	if err := composefile.Check(raw, false); err != nil {
		return err
	}
	proj, err := composefile.Resolve(raw, vars, executor.SplitArgs)
	if err != nil {
		return err
	}
	main, mainPort, services, err := composeMain(raw, app.ComposeService, app.Port)
	if err != nil {
		return err
	}
	routes, err := resolveComposeRoutes(j.routes, main, mainPort, services, log)
	if err != nil {
		return err
	}

	// Files of the repository, read now: env_file and bind-mounted files.
	files := map[string]map[string]string{} // service → ConfigMap data
	if !reuse {
		for _, s := range proj.Services {
			for _, f := range s.EnvFiles {
				optional := strings.HasPrefix(f, "?")
				p, err := subPath(composeDir, strings.TrimPrefix(f, "?"))
				if err != nil {
					return fmt.Errorf("service %s: env_file %s: %w", s.Name, f, err)
				}
				content, err := j.output(ctx, "cat "+q(p))
				if err != nil {
					if optional {
						continue
					}
					return fmt.Errorf("service %s: env_file %s cannot be read: %w", s.Name, f, err)
				}
				if envFiles[s.Name] == nil {
					envFiles[s.Name] = map[string]string{}
				}
				for k, v := range parseEnvFile(content) {
					envFiles[s.Name][k] = v
				}
			}
			for i, m := range s.Volumes {
				if m.Type != "bind" {
					continue
				}
				if strings.HasPrefix(m.Source, "/") || strings.HasPrefix(m.Source, "~") {
					return fmt.Errorf("service %s mounts %s, a directory of the server: a Kubernetes cluster has none; use a named volume", s.Name, m.Source)
				}
				p, err := subPath(composeDir, m.Source)
				if err != nil {
					return fmt.Errorf("service %s: %s: %w", s.Name, m.Source, err)
				}
				if _, err := j.output(ctx, "test -f "+q(p)); err != nil {
					return fmt.Errorf("service %s mounts %s, a directory of the repository: on Kubernetes only files can be mounted from the repository; copy the directory into the image (Dockerfile) or use a named volume", s.Name, m.Source)
				}
				content, err := j.output(ctx, "head -c 1048577 "+q(p))
				if err != nil {
					return fmt.Errorf("service %s: read %s: %w", s.Name, m.Source, err)
				}
				if len(content) > 1<<20 {
					return fmt.Errorf("service %s mounts %s, larger than 1 MiB: copy it into the image instead", s.Name, m.Source)
				}
				if files[s.Name] == nil {
					files[s.Name] = map[string]string{}
				}
				files[s.Name]["f"+strconv.Itoa(i)] = content
			}
		}
	}

	// Services built from source: built and pushed like the image of an application.
	if !reuse {
		for _, s := range proj.Services {
			if s.Build == nil {
				continue
			}
			if j.reg == nil {
				return fmt.Errorf("service %s is built from source: on Kubernetes its image is pushed to a container registry and pulled by the cluster (choose one in Configuration → Registry, or give the cluster a registry in its server settings)", s.Name)
			}
			ctxDir, err := subPath(composeDir, s.Build.Context)
			if err != nil {
				return fmt.Errorf("service %s: build context: %w", s.Name, err)
			}
			dockerfile, err := subPath(ctxDir, s.Build.Dockerfile)
			if err != nil {
				return fmt.Errorf("service %s: Dockerfile: %w", s.Name, err)
			}
			image := j.imageRepo() + "-" + kube.Slug(s.Name, 40) + ":" + short12(d.CommitSHA)
			log.Step("Building service " + s.Name)
			if err := j.buildServiceImage(ctx, image, ctxDir, dockerfile, s.Build.Args, s.Build.Target); err != nil {
				return fmt.Errorf("service %s: %w", s.Name, err)
			}
			images[s.Name] = image
		}
	}
	for _, s := range proj.Services {
		if !reuse && s.Build == nil {
			images[s.Name] = s.Image
		}
		if images[s.Name] == "" {
			if s.Image == "" {
				return fmt.Errorf("the image of service %s is unknown: deploy the application again", s.Name)
			}
			images[s.Name] = s.Image
		}
	}

	log.Step("Preparing the cluster")
	var pullSecret string
	var first []kube.Object
	if j.reg != nil {
		user, pass, err := registry.Credentials(ctx, *j.reg, e.box.MustDecrypt(j.reg.Password))
		if err != nil {
			return err
		}
		if user != "" || pass != "" {
			log.Mask(pass)
			pullSecret = kube.PullSecretName(j.reg.ID)
			first = append(first, kube.PullSecret(pullSecret, map[string]string{docker.LabelManaged: "true"}, j.reg.Host, user, pass))
		}
	}
	size := srv.KubeVolumeSize
	if size == "" {
		size = DefaultKubeVolumeSize
	}
	have := map[string]bool{}
	if names, err := c.Names(ctx, "persistentvolumeclaim", docker.LabelResource+"="+app.UUID); err == nil {
		for _, n := range names {
			have[n] = true
		}
	}

	// Ports of each Service: those the service declares, then those its domains target.
	ports := map[string][]int{}
	for _, s := range proj.Services {
		ports[s.Name] = append([]int(nil), s.Ports...)
	}
	for _, r := range routes {
		if !slices.Contains(ports[r.Service], r.Port) {
			ports[r.Service] = append(ports[r.Service], r.Port)
		}
	}
	var svcObjects []kube.Object
	for _, s := range proj.Services {
		if len(ports[s.Name]) == 0 {
			log.Printf("ℹ Service %s declares no port (ports or expose): the other services cannot reach it by name.", s.Name)
			continue
		}
		name := kubeComposeName(app.UUID, s.Name)
		svcObjects = append(svcObjects, kube.Service(name, kubeComposeLabels(app.UUID, s.Name), kubeComposeSelector(app.UUID, s.Name), ports[s.Name]))
	}
	if err := c.Apply(ctx, append(first, svcObjects...)...); err != nil {
		return fmt.Errorf("prepare the cluster: %w", err)
	}
	ips, err := c.ServiceIPs(ctx, docker.LabelResource+"="+app.UUID+","+labelComposeProject+"="+composeProject(app.UUID))
	if err != nil {
		return fmt.Errorf("read the addresses of the services: %w", err)
	}
	aliases := map[string]string{}
	for _, s := range proj.Services {
		if ip := ips[kubeComposeName(app.UUID, s.Name)]; ip != "" && ip != "None" {
			aliases[s.Name] = ip
		}
	}

	// A Deployment per service.
	var objects []kube.Object
	var workloads []kube.Workload
	var envSecrets []string
	rolledOut := false
	defer func() {
		if !rolledOut {
			cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
			defer cancel()
			for _, n := range envSecrets {
				_ = c.DeleteNamed(cleanup, "secret", n)
			}
		}
	}()
	runtime := j.runtimeVars(ctx)
	for _, s := range proj.Services {
		name := kubeComposeName(app.UUID, s.Name)
		labels := withLabels(kubeComposeLabels(app.UUID, s.Name), labelReplicas, strconv.Itoa(s.Replicas))
		w := kube.Workload{
			Name: name, Selector: kubeComposeSelector(app.UUID, s.Name), Labels: labels,
			PodLabels: map[string]string{docker.LabelDeployment: d.UUID},
			Image:     images[s.Name], PullAlways: mutableTag(images[s.Name]), PullSecret: pullSecret, Replicas: s.Replicas,
			Command: s.Entrypoint, Args: s.Command, Ports: ports[s.Name], StartupSeconds: max(app.HealthCheckTimeout, 10),
			HostAliases: aliases, WorkingDir: s.WorkingDir,
		}
		if w.CPU, err = kube.CPUQuantity(s.CPUs); err != nil {
			return fmt.Errorf("service %s: %w", s.Name, err)
		}
		if w.Memory, err = kube.MemoryQuantity(s.Memory); err != nil {
			return fmt.Errorf("service %s: %w", s.Name, err)
		}
		var named bool
		w.RunAsUser, w.RunAsGroup, named = parseUser(s.User)
		if named {
			log.Printf("ℹ Service %s: the user %q is a name; on Kubernetes only numeric users are set, so it runs as the image's user.", s.Name, s.User)
		}
		if h := s.Health; h != nil {
			if len(h.Test) > 0 {
				w.ExecCheck = h.Test
			} else {
				w.ExecCheck = []string{"sh", "-c", h.Shell}
			}
			if h.StartPeriod > 0 {
				w.StartupSeconds = max(w.StartupSeconds, int(h.StartPeriod.Seconds())+30)
			}
		}

		// Variables: the proxy, the compose file's, env_file, the application's
		// (main service), then those PortDock sets for this service.
		env := map[string]string{}
		for k, v := range containerProxyEnv(j.net, app.ProxyMode) {
			env[k] = v
		}
		for k, v := range envFiles[s.Name] {
			env[k] = v
		}
		for k, v := range s.Environment {
			env[k] = v
		}
		if s.Name == main {
			for k, v := range runtime {
				env[k] = v
			}
		}
		for k, v := range j.env.Services[s.Name] {
			env[k] = v
		}
		for k := range env {
			if !secretKeyRe.MatchString(k) {
				log.Printf("⚠ Service %s: variable %q is left out: on Kubernetes names may hold letters, digits, '_', '-' and '.'.", s.Name, k)
				delete(env, k)
			}
		}
		w.EnvSecret = fmt.Sprintf("%s-env-%d", name, d.ID)
		envSecrets = append(envSecrets, w.EnvSecret)
		objects = append(objects, kube.Secret(w.EnvSecret, withLabels(labels, labelEnv, "true"), env))

		for i, m := range s.Volumes {
			switch m.Type {
			case "bind":
				cm := name + "-files"
				if data := files[s.Name]; data != nil && i == firstFileIndex(s.Volumes) {
					objects = append(objects, kube.ConfigMap(cm, labels, data))
				}
				w.Files = append(w.Files, kube.FileMount{ConfigMap: cm, Key: "f" + strconv.Itoa(i), Path: m.Target})
			default:
				vol := m.Source
				if vol == "" {
					vol = s.Name + "-" + strconv.Itoa(i) // an anonymous volume
				}
				claim := kube.ClaimName(app.UUID, kube.Slug(vol, 20))
				if !have[claim] {
					have[claim] = true
					objects = append(objects, kube.Claim(claim, withLabels(kubeLabels(app.UUID, "application"), docker.LabelVolume, kube.Slug(vol, 63), docker.LabelPR, "0"), size, srv.KubeStorageClass))
					log.Printf("Creating volume %s (%s).", vol, size)
				}
				w.Mounts = append(w.Mounts, kube.Mount{Claim: claim, Path: m.Target, ReadOnly: m.ReadOnly})
			}
		}
		workloads = append(workloads, w)
	}
	if err := c.Apply(ctx, objects...); err != nil {
		return fmt.Errorf("prepare the services: %w", err)
	}

	log.Step("Starting new version")
	existed := map[string]bool{}
	var deployments []kube.Object
	for _, w := range workloads {
		ok, err := c.DeploymentExists(ctx, w.Name)
		if err != nil {
			return err
		}
		existed[w.Name] = ok
		deployments = append(deployments, kube.Deployment(w))
	}
	if err := c.Apply(ctx, deployments...); err != nil {
		return fmt.Errorf("apply the deployments: %w", err)
	}

	log.Step("Health check")
	for _, w := range workloads {
		if w.Replicas == 0 {
			log.Printf("Service %s has 0 replicas.", w.Labels[composeServiceLabel])
			continue
		}
		svc := w.Labels[composeServiceLabel]
		log.Printf("Service %s: waiting for %s.", svc, plural(w.Replicas, "pod"))
		sel := kube.Selector(map[string]string{docker.LabelResource: app.UUID, docker.LabelDeployment: d.UUID, composeServiceLabel: svc})
		timeout := time.Duration(w.StartupSeconds+60)*time.Second*time.Duration(w.Replicas) + 5*time.Minute
		if err := c.Rollout(ctx, w.Name, sel, timeout, log); err != nil {
			cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Minute)
			defer cancel()
			c.PodProblems(cleanup, sel, log)
			for _, other := range workloads {
				if existed[other.Name] {
					_ = c.RolloutUndo(cleanup, other.Name)
				} else {
					_ = c.DeleteNamed(cleanup, "deployment", other.Name)
				}
			}
			log.Printf("The previous version keeps running.")
			if ctx.Err() != nil {
				return ctx.Err()
			}
			return fmt.Errorf("service %s did not become ready: %w", svc, err)
		}
	}
	rolledOut = true
	log.Printf("Health check passed: %s running the new version.", plural(len(workloads), "service"))

	ctx = context.WithoutCancel(ctx)
	published, err := e.kubePublish(ctx, c, srv, app, 0, routes, log.Printf)
	if err != nil {
		return fmt.Errorf("update routing: %w", err)
	}
	if published {
		log.Printf("Routing %d domain(s) to the new version.", len(routes))
	}

	st := composeState{File: raw, Main: main, MainPort: mainPort, Services: services, Images: images, EnvFiles: envFiles, Ports: ports}
	if b, err := json.Marshal(st); err == nil {
		if err := c.Apply(ctx, kube.Secret(composeStateName(app.UUID), withLabels(kubeAppLabels(app.UUID, 0), labelComposeProject, composeProject(app.UUID)), map[string]string{"state.json": string(b)})); err != nil {
			log.Printf("⚠ Could not save the state of the application in the cluster: %v", err)
		}
	}
	j.kubeTidyCompose(ctx, c, proj, envSecrets)

	if d.RollbackOf == 0 && d.PRNumber == 0 {
		j.recordKubeComposeVersion(ctx, raw, images)
	}
	for _, r := range routes {
		log.Printf("🌐 Live at %s", urlOf(r))
	}
	return nil
}

// firstFileIndex is the index of the first file mounted from the repository:
// the ConfigMap of a service is rendered once, with it.
func firstFileIndex(ms []composefile.Mount) int {
	for i, m := range ms {
		if m.Type == "bind" {
			return i
		}
	}
	return -1
}

// buildServiceImage builds the image of a compose service from its context
// and pushes it, on the build server or in the cluster.
func (j *job) buildServiceImage(ctx context.Context, image, ctxDir, dockerfile string, args map[string]string, target string) error {
	if j.pod != nil {
		return j.buildKitBuildAt(ctx, j.pod, image, ctxDir, dockerfile, args, target, false)
	}
	var extra strings.Builder
	keys := make([]string, 0, len(args))
	for k := range args {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		extra.WriteString(" --build-arg " + q(k+"="+args[k]))
	}
	if target != "" {
		extra.WriteString(" --target " + q(target))
	}
	cmd := fmt.Sprintf("DOCKER_BUILDKIT=1 docker build --progress=plain -t %s -f %s%s%s%s%s %s",
		q(image), q(dockerfile), j.buildArgs("--build-arg"), extra.String(), proxyArgs("--build-arg", buildProxyEnv(j.net)), j.imageLabels(), q(ctxDir))
	if err := j.run(ctx, cmd); err != nil {
		return fmt.Errorf("docker build failed: %w", err)
	}
	if err := j.e.dockerLogin(ctx, j.x, *j.reg, j.log); err != nil {
		return err
	}
	if err := j.run(ctx, "docker push "+q(image)); err != nil {
		return fmt.Errorf("push to %s failed: %w", j.reg.Host, err)
	}
	return nil
}

// kubeTidyCompose removes the services no longer in the compose file, and the
// Secrets of variables of earlier deployments but the previous one.
func (j *job) kubeTidyCompose(ctx context.Context, c *kube.Cluster, proj *composefile.Project, current []string) {
	uuid := j.app.UUID
	keep := map[string]bool{}
	for _, s := range proj.Services {
		keep[kubeComposeName(uuid, s.Name)] = true
	}
	sel := docker.LabelResource + "=" + uuid + "," + docker.LabelPR + "=0," + labelComposeProject + "=" + composeProject(uuid)
	for _, kind := range []string{"deployment", "service", "configmap"} {
		names, err := c.Names(ctx, kind, sel)
		if err != nil {
			continue
		}
		for _, n := range names {
			base := strings.TrimSuffix(n, "-files")
			if !keep[base] {
				_ = c.DeleteNamed(ctx, kind, n)
			}
		}
	}
	names, err := c.Names(ctx, "secret", sel+","+labelEnv+"=true")
	if err != nil {
		return
	}
	groups := map[string][]string{}
	for _, n := range names {
		prefix, _, _ := strings.Cut(n, "-env-")
		groups[prefix] = append(groups[prefix], n)
	}
	for prefix, group := range groups {
		cur := ""
		for _, n := range current {
			if strings.HasPrefix(n, prefix+"-env-") {
				cur = n
			}
		}
		stale := staleEnvSecrets(group, cur)
		if !keep[prefix] {
			stale = group
		}
		for _, n := range stale {
			_ = c.DeleteNamed(ctx, "secret", n)
		}
	}
}

// recordKubeComposeVersion saves the deployment as a version: the compose
// file and the image of every service, which stay in the registry.
func (j *job) recordKubeComposeVersion(ctx context.Context, raw string, images map[string]string) {
	b, err := json.Marshal(images)
	if err != nil {
		return
	}
	e, app := j.e, j.app
	n := e.nextVersionNumber(ctx, app.ID)
	v := store.AppVersion{ApplicationID: app.ID, Number: n, DeploymentID: j.d.ID, CommitSHA: j.d.CommitSHA, CommitMessage: j.d.CommitMessage,
		Branch: j.d.Branch, Image: "compose@" + versionTag(n), Services: string(b), ComposeFile: raw}
	if err := e.insertVersion(ctx, &v); err != nil {
		j.log.Printf("⚠ could not record the version: %v", err)
		return
	}
	j.d.VersionID = v.ID
	j.log.Printf("📦 Version %s saved (%d service image(s)).", versionTag(n), len(images))
	e.pruneVersions(ctx, app, v.ID)
}

// kubeComposeApplyRoutes applies the domains of a deployed compose
// application: the ports of its Services, and its Ingress.
func (e *Engine) kubeComposeApplyRoutes(ctx context.Context, c *kube.Cluster, srv store.Server, app store.Application, routes []proxy.DomainRoute) error {
	st, err := e.kubeComposeState(ctx, c, app.UUID)
	if err != nil || st == nil {
		return err // routes are applied by the first deployment
	}
	resolved, err := resolveComposeRoutes(routes, st.Main, st.MainPort, st.Services, nil)
	if err != nil {
		return err
	}
	var objects []kube.Object
	for svc, ps := range st.Ports {
		ports := append([]int(nil), ps...)
		for _, r := range resolved {
			if r.Service == svc && !slices.Contains(ports, r.Port) {
				ports = append(ports, r.Port)
			}
		}
		if len(ports) > 0 && !slices.Equal(ports, ps) {
			objects = append(objects, kube.Service(kubeComposeName(app.UUID, svc), kubeComposeLabels(app.UUID, svc), kubeComposeSelector(app.UUID, svc), ports))
		}
	}
	if err := c.Apply(ctx, objects...); err != nil {
		return err
	}
	_, err = e.kubePublish(ctx, c, srv, app, 0, resolved, nil)
	return err
}

// kubeComposeAction starts, stops or restarts every service of a compose application.
func (e *Engine) kubeComposeAction(ctx context.Context, c *kube.Cluster, app store.Application, action string) (bool, error) {
	sel := docker.LabelResource + "=" + app.UUID + "," + docker.LabelPR + "=0," + labelComposeProject + "=" + composeProject(app.UUID)
	names, err := c.Names(ctx, "deployment", sel)
	if err != nil || len(names) == 0 {
		return false, err
	}
	var errs []error
	for _, n := range names {
		switch action {
		case "stop":
			errs = append(errs, c.Scale(ctx, n, 0))
		case "start":
			replicas := 1
			if v, _, err := c.Label(ctx, "deployment", n, labelReplicas); err == nil {
				if r, err := strconv.Atoi(v); err == nil {
					replicas = r
				}
			}
			errs = append(errs, c.Scale(ctx, n, replicas))
		case "restart":
			errs = append(errs, c.Restart(ctx, n))
		default:
			return true, fmt.Errorf("unknown action %q", action)
		}
	}
	return true, errors.Join(errs...)
}
