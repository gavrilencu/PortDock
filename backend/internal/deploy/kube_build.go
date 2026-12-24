package deploy

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"path"
	"sort"
	"strings"
	"time"

	"github.com/portdock/portdock/internal/docker"
	"github.com/portdock/portdock/internal/executor"
	"github.com/portdock/portdock/internal/github"
	"github.com/portdock/portdock/internal/kube"
	"github.com/portdock/portdock/internal/netcfg"
	"github.com/portdock/portdock/internal/registry"
	"github.com/portdock/portdock/internal/store"
)

// Builds inside a Kubernetes cluster. Without a Docker server to build on, the
// image of an application on a cluster is built by a pod of its namespace:
// git checks out the source into a volume BuildKit shares, BuildKit builds
// the image and pushes it to the registry (with a cache there), and Trivy and
// Semgrep scan when the application asks for it. The pod implements
// executor.Executor in its git container, so the steps that read and write the
// checkout (build packs, generated Dockerfiles, path checks) run unchanged;
// those that need Docker (docker build, push, Nixpacks) take another path.

// DefaultBuildKitImage builds images in a cluster unless the buildkit_image
// setting names another.
const DefaultBuildKitImage = "moby/buildkit:v0.23.2"

// buildPodDeadline bounds a build in the cluster, whatever happens to PortDock.
const buildPodDeadline = 2 * time.Hour

func (e *Engine) buildKitImage(ctx context.Context) string {
	if v := strings.TrimSpace(e.db.Setting(ctx, "buildkit_image")); v != "" {
		return v
	}
	return DefaultBuildKitImage
}

// kubeBuildsInCluster reports whether the image of app, on a cluster, is built
// in the cluster: when the application chose its cluster as build server, or
// when it chose none and no Docker server runs where PortDock does.
func (e *Engine) kubeBuildsInCluster(ctx context.Context, app store.Application) bool {
	if app.BuildServerID != 0 {
		return app.BuildServerID == app.ServerID
	}
	var id int64
	err := e.db.QueryRowContext(ctx, "SELECT id FROM servers WHERE is_local = 1 AND kind != ? ORDER BY id LIMIT 1", store.KindKubernetes).Scan(&id)
	return err != nil
}

// buildPod is a running build pod.
type buildPod struct {
	c    *kube.Cluster
	name string
	sel  string
}

// Run runs a shell command in the git container, the executor of the checkout.
func (p *buildPod) Run(ctx context.Context, cmd string, opts executor.RunOpts) error {
	var prefix strings.Builder
	keys := make([]string, 0, len(opts.Env))
	for k := range opts.Env {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		prefix.WriteString("export " + k + "=" + q(opts.Env[k]) + "; ")
	}
	return p.c.ExecPod(ctx, p.name, kube.BuildGit, opts.Stdin, opts.Stdout, opts.Stderr, "sh", "-c", prefix.String()+cmd)
}

func (p *buildPod) PTY(context.Context, string, int, int) (executor.Session, error) {
	return nil, kube.ErrNotDocker
}

func (p *buildPod) Close() error { return nil }

// output runs a command (no shell) in one container and returns its standard
// output; the error carries the end of its standard error.
func (p *buildPod) output(ctx context.Context, container string, command ...string) (string, error) {
	var out, errb bytes.Buffer
	if err := p.c.ExecPod(ctx, p.name, container, nil, &out, &errb, command...); err != nil {
		msg := strings.TrimSpace(errb.String())
		if len(msg) > 2000 {
			msg = msg[len(msg)-2000:]
		}
		if msg != "" {
			return out.String(), fmt.Errorf("%w: %s", err, msg)
		}
		return out.String(), err
	}
	return out.String(), nil
}

func (p *buildPod) delete(ctx context.Context) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	_ = p.c.DeleteNamed(ctx, "pod", p.name)
}

// startBuildPod starts the build pod of the deployment: with git and BuildKit
// when the image is built, Trivy when it is scanned, Semgrep when the source
// is analysed.
func (j *job) startBuildPod(ctx context.Context, c *kube.Cluster, builds bool) (*buildPod, error) {
	app, d, e, log := j.app, j.d, j.e, j.log
	name := fmt.Sprintf("%s-build-%d", kube.AppName(app.UUID), d.ID)
	labels := withLabels(kubeLabels(app.UUID, "build"), docker.LabelDeployment, d.UUID)
	spec := kube.BuildPod{Name: name, Labels: labels, Env: buildProxyEnv(j.net), Deadline: buildPodDeadline}
	if builds {
		spec.GitImage, spec.BuildKitImage = gitImage, e.buildKitImage(ctx)
		if app.SastOnDeploy {
			spec.SemgrepImage = e.semgrepImage(ctx)
		}
	}
	if app.ScanOnDeploy {
		spec.TrivyImage = e.trivyImage(ctx)
	}
	if spec.GitImage == "" {
		// The executor of the pod is its git container: a scan-only pod has
		// git too, which costs one small image.
		spec.GitImage = gitImage
	}
	var objects []kube.Object
	if j.reg != nil {
		user, pass, err := registry.Credentials(ctx, *j.reg, e.box.MustDecrypt(j.reg.Password))
		if err != nil {
			return nil, err
		}
		if user != "" || pass != "" {
			log.Mask(pass)
			spec.RegistrySecret = kube.PullSecretName(j.reg.ID)
			objects = append(objects, kube.PullSecret(spec.RegistrySecret, map[string]string{docker.LabelManaged: "true"}, j.reg.Host, user, pass))
		}
	}
	images := []string{spec.GitImage}
	for _, i := range []string{spec.BuildKitImage, spec.TrivyImage, spec.SemgrepImage} {
		if i != "" {
			images = append(images, i)
		}
	}
	log.Printf("Building in the cluster: pod %s (%s).", name, strings.Join(images, ", "))
	_ = c.DeleteNamed(ctx, "pod", name)
	objects = append(objects, spec.Pod())
	if err := c.Apply(ctx, objects...); err != nil {
		return nil, fmt.Errorf("start the build pod: %w", err)
	}
	p := &buildPod{c: c, name: name, sel: kube.Selector(labels)}
	if err := c.WaitPodReady(ctx, name, 10*time.Minute); err != nil {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Minute)
		defer cancel()
		c.PodProblems(cleanup, p.sel, log)
		p.delete(cleanup)
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, fmt.Errorf("the build pod did not start: %w. BuildKit runs privileged: a cluster whose Pod Security forbids that needs a Docker build server (Configuration → Build on)", err)
	}
	if builds {
		// buildkitd answers a moment after its container starts.
		var err error
		for i := 0; i < 30; i++ {
			if _, err = p.output(ctx, kube.BuildKit, "buildctl", "debug", "workers"); err == nil {
				break
			}
			select {
			case <-ctx.Done():
				p.delete(context.WithoutCancel(ctx))
				return nil, ctx.Err()
			case <-time.After(2 * time.Second):
			}
		}
		if err != nil {
			p.delete(context.WithoutCancel(ctx))
			return nil, fmt.Errorf("BuildKit did not start in the build pod: %w", err)
		}
	}
	return p, nil
}

// gitCommand is the checkout command in the git container of the pod: the
// script runs in the source directory, with the proxy and the SSH command.
func (p *buildPod) gitCommand(script, sshCommand string, net netcfg.Config) string {
	var b strings.Builder
	b.WriteString("mkdir -p " + kube.BuildWorkdir + "/src && cd " + kube.BuildWorkdir + "/src && ")
	env := buildProxyEnv(net)
	for _, k := range netcfg.Keys(env) {
		b.WriteString("export " + k + "=" + q(env[k]) + "; ")
	}
	if sshCommand != "" {
		b.WriteString("export GIT_SSH_COMMAND=" + q(sshCommand) + "; ")
	}
	b.WriteString("sh -c " + q(script))
	return b.String()
}

// buildKitBuild builds image from dockerfile with BuildKit and pushes it,
// with the application's repository as a cache.
func (j *job) buildKitBuild(ctx context.Context, p *buildPod, image, dockerfile string) error {
	if err := j.buildKitBuildAt(ctx, p, image, j.ctxDir, dockerfile, nil, "", j.d.PRNumber == 0); err != nil {
		return err
	}
	j.builtDockerfile = dockerfile
	return nil
}

// buildKitBuildAt builds image from the context ctxDir with BuildKit, with the
// build variables of the application and extra build args (those of a compose
// service), and pushes it, with the tag latest when asked.
func (j *job) buildKitBuildAt(ctx context.Context, p *buildPod, image, ctxDir, dockerfile string, extra map[string]string, target string, latest bool) error {
	args := []string{"buildctl", "build", "--progress=plain", "--frontend", "dockerfile.v0",
		"--local", "context=" + ctxDir, "--local", "dockerfile=" + path.Dir(dockerfile), "--opt", "filename=" + path.Base(dockerfile)}
	if target != "" {
		args = append(args, "--opt", "target="+target)
	}
	buildArgs := map[string]string{}
	for k, v := range j.env.Build {
		buildArgs[k] = v
	}
	for k, v := range extra {
		buildArgs[k] = v
	}
	keys := make([]string, 0, len(buildArgs))
	for k := range buildArgs {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		args = append(args, "--opt", "build-arg:"+k+"="+buildArgs[k])
	}
	// HTTP_PROXY… are predefined build arguments, left out of the image history.
	proxyEnv := buildProxyEnv(j.net)
	for _, k := range netcfg.Keys(proxyEnv) {
		args = append(args, "--opt", "build-arg:"+k+"="+proxyEnv[k])
	}
	for _, l := range [][2]string{{docker.LabelManaged, "true"}, {docker.LabelResource, j.app.UUID}, {docker.LabelDeployment, j.d.UUID}, {"org.opencontainers.image.revision", j.d.CommitSHA}} {
		args = append(args, "--opt", "label:"+l[0]+"="+l[1])
	}
	names := image
	repo, _, _ := strings.Cut(image, "@")
	if i := strings.LastIndex(repo, ":"); i > strings.LastIndex(repo, "/") {
		repo = repo[:i]
	}
	if latest {
		names += "," + repo + ":latest"
	}
	args = append(args, "--output", `type=image,"name=`+names+`",push=true`)
	if j.reg != nil {
		args = append(args, "--import-cache", "type=registry,ref="+repo+":buildcache",
			"--export-cache", "type=registry,ref="+repo+":buildcache,mode=max,ignore-error=true")
	}
	j.log.Printf("$ buildctl build --frontend dockerfile.v0 --local context=%s --opt filename=%s --output type=image,name=%s,push=true", ctxDir, path.Base(dockerfile), image)
	if err := p.c.ExecPod(ctx, p.name, kube.BuildKit, nil, j.log, j.log, args...); err != nil {
		return fmt.Errorf("the build in the cluster failed: %w", err)
	}
	j.log.Printf("Pushed %s.", image)
	return nil
}

// podExposedPorts reads the port the Dockerfile of a build in the cluster
// declares (EXPOSE in its last stage): there is no image to inspect.
func (j *job) podExposedPorts(ctx context.Context) {
	if j.builtDockerfile == "" {
		return
	}
	if content, err := j.output(ctx, "cat "+q(j.builtDockerfile)); err == nil {
		if port := github.DockerfilePort(content); port > 0 {
			j.exposed = []int{port}
		}
	}
}

// errNixpacksInCluster explains why Nixpacks cannot build in a cluster.
var errNixpacksInCluster = errors.New("Nixpacks builds need a Docker build server: choose one in Configuration → Build on, or another build pack (Dockerfile, Node.js, Python, Go…), which the cluster builds with BuildKit")

// podOutput runs command in a container of the pod for the scanners.
func podOutput(ctx context.Context, x executor.Executor, container string, command ...string) (string, bool, error) {
	p, ok := x.(*buildPod)
	if !ok {
		return "", false, nil
	}
	out, err := p.output(ctx, container, command...)
	return out, true, err
}
