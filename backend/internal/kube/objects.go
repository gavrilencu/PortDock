package kube

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"strings"
)

// Slug reduces s to a DNS label of at most n characters; a shortened name ends
// with a hash of the whole, so two long names never collide.
func Slug(s string, n int) string { return slug(s, n) }

// SecretValue returns one key of a Secret ("" when the Secret or the key does
// not exist).
func (c *Cluster) SecretValue(ctx context.Context, name, key string) (string, error) {
	out, err := c.output(ctx, nil, "get", "secret", name, "-o", "json", "--request-timeout=15s")
	if isNotFound(err) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	var s struct {
		Data map[string]string `json:"data"`
	}
	if err := json.Unmarshal([]byte(out), &s); err != nil {
		return "", err
	}
	v, ok := s.Data[key]
	if !ok {
		return "", nil
	}
	b, err := base64.StdEncoding.DecodeString(v)
	return string(b), err
}

// ExecOutput runs command in a container of a pod and returns its output.
func (c *Cluster) ExecOutput(ctx context.Context, pod, container string, command ...string) (string, error) {
	a := append([]string{"exec", pod, "-c", container, "--"}, command...)
	return c.output(ctx, nil, a...)
}

// ServiceIPs returns the cluster address of the Services matching a label
// selector, by name.
func (c *Cluster) ServiceIPs(ctx context.Context, selector string) (map[string]string, error) {
	out, err := c.output(ctx, nil, "get", "service", "-l", selector, "-o",
		`jsonpath={range .items[*]}{.metadata.name}{" "}{.spec.clusterIP}{"\n"}{end}`, "--request-timeout=15s")
	if err != nil {
		return nil, err
	}
	ips := map[string]string{}
	for _, line := range strings.Split(out, "\n") {
		if name, ip, ok := strings.Cut(strings.TrimSpace(line), " "); ok {
			ips[name] = ip
		}
	}
	return ips, nil
}
