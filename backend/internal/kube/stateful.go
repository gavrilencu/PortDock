package kube

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"regexp"
	"strings"
	"time"

	"github.com/portdock/portdock/internal/docker"
	"github.com/portdock/portdock/internal/executor"
)

// StatefulSet renders a StatefulSet of one workload: a database, whose pod
// keeps its name (<name>-0) and its volume, and never runs twice at once.
func StatefulSet(w Workload) Object {
	return Object{
		"apiVersion": "apps/v1", "kind": "StatefulSet",
		"metadata": meta(w.Name, w.Labels),
		"spec": Object{
			"replicas":             max(w.Replicas, 0),
			"serviceName":          w.Name,
			"revisionHistoryLimit": 5,
			"selector":             Object{"matchLabels": w.Selector},
			"updateStrategy":       Object{"type": "RollingUpdate"},
			"template":             Object{"metadata": Object{"labels": w.podLabels()}, "spec": w.podSpec(true)},
		},
	}
}

// PublicService renders a LoadBalancer Service publishing port of the pods
// matching selector on the address of the cluster (on k3s, its nodes).
func PublicService(name string, labels, selector map[string]string, port, target int) Object {
	return Object{
		"apiVersion": "v1", "kind": "Service",
		"metadata": meta(name, labels),
		"spec": Object{"type": "LoadBalancer", "selector": selector,
			"ports": []Object{{"name": "public", "port": port, "targetPort": target, "protocol": "TCP"}}},
	}
}

// ScaleKind sets the number of pods of a Deployment or StatefulSet.
func (c *Cluster) ScaleKind(ctx context.Context, kind, name string, replicas int) error {
	_, err := c.output(ctx, nil, "scale", kind+"/"+name, fmt.Sprintf("--replicas=%d", replicas))
	return err
}

// RestartKind replaces the pods of a Deployment or StatefulSet.
func (c *Cluster) RestartKind(ctx context.Context, kind, name string) error {
	_, err := c.output(ctx, nil, "rollout", "restart", kind+"/"+name)
	return err
}

// Exists reports whether an object exists.
func (c *Cluster) Exists(ctx context.Context, kind, name string) (bool, error) {
	_, err := c.output(ctx, nil, "get", kind, name, "-o", "name", "--request-timeout=15s")
	if isNotFound(err) {
		return false, nil
	}
	return err == nil, err
}

// RolloutStatusKind waits until the pods of a StatefulSet (or Deployment) run
// its current version and are ready, stopping early when one of the pods
// matching podSelector cannot start.
func (c *Cluster) RolloutStatusKind(ctx context.Context, kind, name, podSelector string, timeout time.Duration, w io.Writer) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		var errb bytes.Buffer
		err := c.run(ctx, nil, w, io.MultiWriter(w, &errb), c.args("rollout", "status", kind+"/"+name, fmt.Sprintf("--timeout=%ds", int(timeout.Seconds())))...)
		if err != nil && ctx.Err() == nil {
			if msg := strings.TrimSpace(errb.String()); msg != "" {
				err = fmt.Errorf("%s", cleanError(lastLine(msg)))
			}
		}
		done <- err
	}()
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		select {
		case err := <-done:
			if err != nil && ctx.Err() != nil {
				return fmt.Errorf("not ready after %s", timeout)
			}
			return err
		case <-t.C:
			if pods, err := c.pods(ctx, podSelector); err == nil {
				for _, p := range pods {
					if err := p.startFailure(); err != nil {
						return err
					}
				}
			}
		}
	}
}

// resourceIDRe is the UUID of a database: on Docker, the name of its container.
var resourceIDRe = regexp.MustCompile(`^[0-9a-f]{16}$`)

// resolvePod maps the name a resource has on Docker (the UUID of a database,
// its container's name) to its pod on the cluster; other names stay.
func (c *Cluster) resolvePod(ctx context.Context, name string) string {
	if !resourceIDRe.MatchString(name) {
		return name
	}
	out, err := c.output(ctx, nil, "get", "pod", "-l", docker.LabelResource+"="+name, "-o", "jsonpath={.items[0].metadata.name}", "--request-timeout=15s")
	if err != nil || strings.TrimSpace(out) == "" {
		return name
	}
	return strings.TrimSpace(out)
}

// ShellExec is a shell command, for the machine PortDock runs on, that runs a
// command in a container of a pod of this cluster (the command follows it).
func (c *Cluster) ShellExec(pod, container string, stdin bool) string {
	a := append([]string{"kubectl"}, c.args("exec")...)
	if stdin {
		a = append(a, "-i")
	}
	a = append(a, pod, "-c", container, "--")
	for i, s := range a {
		a[i] = executor.Quote(s)
	}
	return strings.Join(a, " ")
}
