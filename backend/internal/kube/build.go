package kube

import (
	"context"
	"errors"
	"fmt"
	"io"
	"sort"
	"strings"
	"time"
)

// BuildPod describes a pod that builds an image inside the cluster: a git
// container checks out the source into a volume shared with BuildKit, which
// builds the image and pushes it to the registry; optional Trivy and Semgrep
// containers scan the image and the source. Every container but BuildKit's
// waits for commands run with ExecPod.
type BuildPod struct {
	Name   string
	Labels map[string]string
	// Images of the containers; an empty one leaves its container out.
	GitImage, BuildKitImage, TrivyImage, SemgrepImage string
	// Env is set in every container (the corporate proxy).
	Env map[string]string
	// RegistrySecret is a kubernetes.io/dockerconfigjson Secret: BuildKit
	// pushes and Trivy pulls with its credentials.
	RegistrySecret string
	// Deadline stops the pod however the build goes.
	Deadline time.Duration
}

// Container names of a build pod.
const (
	BuildGit      = "git"
	BuildKit      = "buildkit"
	BuildTrivy    = "trivy"
	BuildSemgrep  = "semgrep"
	BuildWorkdir  = "/work"
	buildDockerCf = "/docker-config"
)

// waitForever keeps a container running until the pod is deleted.
var waitForever = []string{"sh", "-c", "trap 'exit 0' TERM INT; while :; do sleep 3600 & wait $!; done"}

// Pod renders the build pod.
func (b BuildPod) Pod() Object {
	keys := make([]string, 0, len(b.Env))
	for k := range b.Env {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	env := func(extra ...string) []Object {
		out := make([]Object, 0, len(keys)+len(extra)/2)
		for _, k := range keys {
			out = append(out, Object{"name": k, "value": b.Env[k]})
		}
		for i := 0; i+1 < len(extra); i += 2 {
			out = append(out, Object{"name": extra[i], "value": extra[i+1]})
		}
		return out
	}
	work := Object{"name": "work", "mountPath": BuildWorkdir}
	config := Object{"name": "docker-config", "mountPath": buildDockerCf, "readOnly": true}
	withConfig := func(mounts ...Object) []Object {
		if b.RegistrySecret != "" {
			mounts = append(mounts, config)
		}
		return mounts
	}
	var containers []Object
	if b.GitImage != "" {
		containers = append(containers, Object{"name": BuildGit, "image": b.GitImage, "command": waitForever, "workingDir": BuildWorkdir,
			"env": env(), "volumeMounts": []Object{work}})
	}
	if b.BuildKitImage != "" {
		// BuildKit runs its daemon (the image's entrypoint) privileged, the way
		// it runs on every Docker server: RUN steps get containers of their own.
		containers = append(containers, Object{"name": BuildKit, "image": b.BuildKitImage, "env": env("DOCKER_CONFIG", buildDockerCf),
			"securityContext": Object{"privileged": true}, "volumeMounts": withConfig(work)})
	}
	if b.TrivyImage != "" {
		containers = append(containers, Object{"name": BuildTrivy, "image": b.TrivyImage, "command": waitForever,
			"env": env("DOCKER_CONFIG", buildDockerCf, "TRIVY_CACHE_DIR", BuildWorkdir+"/.trivy-cache"), "volumeMounts": withConfig(work)})
	}
	if b.SemgrepImage != "" {
		containers = append(containers, Object{"name": BuildSemgrep, "image": b.SemgrepImage, "command": waitForever, "workingDir": BuildWorkdir,
			"env": env(), "volumeMounts": []Object{work}})
	}
	volumes := []Object{{"name": "work", "emptyDir": Object{}}}
	if b.RegistrySecret != "" {
		volumes = append(volumes, Object{"name": "docker-config", "secret": Object{"secretName": b.RegistrySecret,
			"items": []Object{{"key": ".dockerconfigjson", "path": "config.json"}}}})
	}
	return Object{
		"apiVersion": "v1", "kind": "Pod",
		"metadata": meta(b.Name, b.Labels),
		"spec": Object{
			"restartPolicy":                 "Never",
			"activeDeadlineSeconds":         max(int(b.Deadline.Seconds()), 60),
			"terminationGracePeriodSeconds": 2,
			"enableServiceLinks":            false,
			"automountServiceAccountToken":  false,
			"containers":                    containers,
			"volumes":                       volumes,
		},
	}
}

// ExecPod runs command in a container of a pod: stdin is passed when in is not
// nil, standard error goes to errw (out when nil).
func (c *Cluster) ExecPod(ctx context.Context, pod, container string, in io.Reader, out, errw io.Writer, command ...string) error {
	if err := checkName(pod); err != nil {
		return err
	}
	a := []string{"exec"}
	if in != nil {
		a = append(a, "-i")
	}
	a = append(a, pod, "-c", container, "--")
	a = append(a, command...)
	if out == nil {
		out = io.Discard
	}
	if errw == nil {
		errw = out
	}
	return c.run(ctx, in, out, errw, c.args(a...)...)
}

// WaitPodReady waits until every container of a pod runs. A pod that fails to
// start (an image that cannot be pulled, a pod the cluster refuses) returns
// at once, with the reason.
func (c *Cluster) WaitPodReady(ctx context.Context, name string, timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	for {
		p, _, err := c.pod(ctx, name)
		if err != nil && !isNotFound(err) {
			return err
		}
		if err == nil {
			if ready, total := p.ready(); p.Status.Phase == "Running" && total > 0 && ready == total {
				return nil
			}
			if p.Status.Phase == "Failed" || p.Status.Phase == "Succeeded" {
				return fmt.Errorf("the build pod stopped (%s)", strings.ToLower(p.Status.Phase))
			}
			if err := p.startFailure(); err != nil {
				return err
			}
		}
		if time.Now().After(deadline) {
			return errors.New("the build pod did not start in time")
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
}
