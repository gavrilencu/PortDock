package composefile

import (
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"go.yaml.in/yaml/v3"
)

// Resolved services of a compose file, for platforms that run them without
// Docker Compose (Kubernetes): variables are interpolated and every field is
// in one form.

// Project is a resolved compose file.
type Project struct {
	Services []ResolvedService
	// Volumes are the named volumes the services mount.
	Volumes []string
}

// ResolvedService is one service of a compose file.
type ResolvedService struct {
	Name  string
	Image string
	// Build is nil for a service that runs an image.
	Build      *Build
	Entrypoint []string
	Command    []string
	// EnvFiles are the env_file entries (paths relative to the compose file).
	EnvFiles    []string
	Environment map[string]string
	// Ports are the container ports, from ports: and expose:, in order.
	Ports      []int
	Volumes    []Mount
	Health     *Health
	Replicas   int
	CPUs       string
	Memory     string
	WorkingDir string
	User       string
}

// Build is how the image of a service is built.
type Build struct {
	Context    string
	Dockerfile string
	Args       map[string]string
	Target     string
}

// Mount is a volume of a service: a named volume, or a path of the
// repository (bind) for files mounted into the container.
type Mount struct {
	Type     string // "volume" | "bind"
	Source   string
	Target   string
	ReadOnly bool
}

// Health is the health check of a service.
type Health struct {
	// Test is the command run in the container (CMD form), or nil for a
	// CMD-SHELL test, whose shell string is in Shell.
	Test        []string
	Shell       string
	Interval    time.Duration
	Timeout     time.Duration
	Retries     int
	StartPeriod time.Duration
}

var varRe = regexp.MustCompile(`\$\$|\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:?[-?+])((?:[^{}]|\{[^{}]*\})*))?\}|\$([A-Za-z_][A-Za-z0-9_]*)`)

// Interpolate replaces ${VAR}, ${VAR:-default}, ${VAR-default},
// ${VAR:?error}, ${VAR:+alt} and $VAR in s with vars, as Docker Compose does
// ($$ is a literal $).
func Interpolate(s string, vars map[string]string) (string, error) {
	var firstErr error
	out := varRe.ReplaceAllStringFunc(s, func(m string) string {
		if m == "$$" {
			return "$"
		}
		sub := varRe.FindStringSubmatch(m)
		name, op, arg := sub[1], sub[2], sub[3]
		if name == "" {
			return vars[sub[4]]
		}
		v, set := vars[name]
		empty := !set || (strings.HasPrefix(op, ":") && v == "")
		switch strings.TrimPrefix(op, ":") {
		case "-":
			if empty {
				d, err := Interpolate(arg, vars)
				if err != nil && firstErr == nil {
					firstErr = err
				}
				return d
			}
		case "?":
			if empty && firstErr == nil {
				msg := arg
				if msg == "" {
					msg = "is not set"
				}
				firstErr = fmt.Errorf("variable %s: %s", name, msg)
			}
		case "+":
			if !empty {
				d, _ := Interpolate(arg, vars)
				return d
			}
			return ""
		}
		return v
	})
	return out, firstErr
}

// interpolateNode interpolates every scalar value of a YAML tree (keys stay).
func interpolateNode(n *yaml.Node, vars map[string]string) error {
	switch n.Kind {
	case yaml.ScalarNode:
		if strings.Contains(n.Value, "$") {
			v, err := Interpolate(n.Value, vars)
			if err != nil {
				return err
			}
			n.Value = v
		}
	case yaml.MappingNode:
		for i := 1; i < len(n.Content); i += 2 {
			if err := interpolateNode(n.Content[i], vars); err != nil {
				return err
			}
		}
	default:
		for _, c := range n.Content {
			if err := interpolateNode(c, vars); err != nil {
				return err
			}
		}
	}
	return nil
}

// stringOrList is a field written as a string or a list of strings; a string
// is split like a shell would split it when split is set.
func stringOrList(n yaml.Node, split func(string) ([]string, error)) ([]string, error) {
	switch n.Kind {
	case 0:
		return nil, nil
	case yaml.ScalarNode:
		if n.Tag == "!!null" {
			return nil, nil
		}
		if split == nil {
			return []string{n.Value}, nil
		}
		return split(n.Value)
	case yaml.SequenceNode:
		var out []string
		if err := n.Decode(&out); err != nil {
			return nil, err
		}
		return out, nil
	}
	return nil, fmt.Errorf("line %d: expected a string or a list", n.Line)
}

// mapOrList is environment/args/labels: a mapping, or a list of KEY=VALUE.
func mapOrList(n yaml.Node) (map[string]string, error) {
	out := map[string]string{}
	switch n.Kind {
	case 0:
	case yaml.MappingNode:
		for i := 0; i+1 < len(n.Content); i += 2 {
			v := n.Content[i+1]
			if v.Tag == "!!null" {
				continue // a key without a value takes it from the shell: none here
			}
			out[n.Content[i].Value] = v.Value
		}
	case yaml.SequenceNode:
		for _, item := range n.Content {
			k, v, ok := strings.Cut(item.Value, "=")
			if !ok {
				continue
			}
			out[k] = v
		}
	default:
		return nil, fmt.Errorf("line %d: expected a mapping or a list of KEY=VALUE", n.Line)
	}
	return out, nil
}

// ParseDuration reads a compose duration (1m30s, 10s, 500ms).
func ParseDuration(s string) (time.Duration, error) {
	if s == "" {
		return 0, nil
	}
	return time.ParseDuration(strings.ReplaceAll(s, " ", ""))
}

// Resolve reads a compose file for a platform without Docker Compose. vars
// interpolate ${VAR}; split splits command strings into words.
func Resolve(raw string, vars map[string]string, split func(string) ([]string, error)) (*Project, error) {
	var doc yaml.Node
	if err := yaml.Unmarshal([]byte(raw), &doc); err != nil {
		return nil, fmt.Errorf("invalid compose file: %w", err)
	}
	if len(doc.Content) == 0 {
		return nil, errors.New("the compose file is empty")
	}
	if err := interpolateNode(doc.Content[0], vars); err != nil {
		return nil, err
	}
	var spec struct {
		Services map[string]yaml.Node `yaml:"services"`
		Volumes  map[string]yaml.Node `yaml:"volumes"`
	}
	if err := doc.Content[0].Decode(&spec); err != nil {
		return nil, fmt.Errorf("invalid compose file: %w", err)
	}
	if len(spec.Services) == 0 {
		return nil, errors.New("the compose file defines no services")
	}
	p := &Project{}
	for name := range spec.Volumes {
		p.Volumes = append(p.Volumes, name)
	}
	sort.Strings(p.Volumes)
	for name, node := range spec.Services {
		s, err := resolveService(name, node, split)
		if err != nil {
			return nil, fmt.Errorf("service %s: %w", name, err)
		}
		p.Services = append(p.Services, s)
	}
	sort.Slice(p.Services, func(i, j int) bool { return p.Services[i].Name < p.Services[j].Name })
	return p, nil
}

func resolveService(name string, node yaml.Node, split func(string) ([]string, error)) (ResolvedService, error) {
	var raw struct {
		Image       string       `yaml:"image"`
		Build       yaml.Node    `yaml:"build"`
		Entrypoint  yaml.Node    `yaml:"entrypoint"`
		Command     yaml.Node    `yaml:"command"`
		EnvFile     yaml.Node    `yaml:"env_file"`
		Environment yaml.Node    `yaml:"environment"`
		Ports       []yaml.Node  `yaml:"ports"`
		Expose      []yaml.Node  `yaml:"expose"`
		Volumes     []yaml.Node  `yaml:"volumes"`
		Healthcheck *healthcheck `yaml:"healthcheck"`
		Deploy      *deploySpec  `yaml:"deploy"`
		WorkingDir  string       `yaml:"working_dir"`
		User        string       `yaml:"user"`
	}
	if err := node.Decode(&raw); err != nil {
		return ResolvedService{}, err
	}
	s := ResolvedService{Name: name, Image: raw.Image, WorkingDir: raw.WorkingDir, User: raw.User, Replicas: 1}
	var err error
	if raw.Build.Kind != 0 {
		b := &Build{Context: ".", Dockerfile: "Dockerfile", Args: map[string]string{}}
		switch raw.Build.Kind {
		case yaml.ScalarNode:
			b.Context = raw.Build.Value
		case yaml.MappingNode:
			var long struct {
				Context    string    `yaml:"context"`
				Dockerfile string    `yaml:"dockerfile"`
				Args       yaml.Node `yaml:"args"`
				Target     string    `yaml:"target"`
			}
			if err := raw.Build.Decode(&long); err != nil {
				return s, fmt.Errorf("build: %w", err)
			}
			if long.Context != "" {
				b.Context = long.Context
			}
			if long.Dockerfile != "" {
				b.Dockerfile = long.Dockerfile
			}
			if b.Args, err = mapOrList(long.Args); err != nil {
				return s, fmt.Errorf("build args: %w", err)
			}
			b.Target = long.Target
		}
		s.Build = b
	}
	if s.Image == "" && s.Build == nil {
		return s, errors.New("neither image nor build is set")
	}
	if s.Entrypoint, err = stringOrList(raw.Entrypoint, split); err != nil {
		return s, fmt.Errorf("entrypoint: %w", err)
	}
	if s.Command, err = stringOrList(raw.Command, split); err != nil {
		return s, fmt.Errorf("command: %w", err)
	}
	if s.EnvFiles, err = envFiles(raw.EnvFile); err != nil {
		return s, fmt.Errorf("env_file: %w", err)
	}
	if s.Environment, err = mapOrList(raw.Environment); err != nil {
		return s, fmt.Errorf("environment: %w", err)
	}
	seen := map[int]bool{}
	addPort := func(n int) {
		if n > 0 && !seen[n] {
			seen[n] = true
			s.Ports = append(s.Ports, n)
		}
	}
	for _, p := range raw.Ports {
		if p.Kind == yaml.MappingNode {
			var long struct {
				Target int `yaml:"target"`
			}
			if p.Decode(&long) == nil {
				addPort(long.Target)
			}
			continue
		}
		v, _, _ := strings.Cut(strings.Trim(p.Value, `"'`), "/")
		parts := strings.Split(v, ":")
		if n, err := strconv.Atoi(parts[len(parts)-1]); err == nil {
			addPort(n)
		}
	}
	for _, e := range raw.Expose {
		v, _, _ := strings.Cut(strings.Trim(e.Value, `"'`), "/")
		if n, err := strconv.Atoi(v); err == nil {
			addPort(n)
		}
	}
	for _, v := range raw.Volumes {
		m, err := parseMount(v)
		if err != nil {
			return s, fmt.Errorf("volumes: %w", err)
		}
		if m.Target != "" {
			s.Volumes = append(s.Volumes, m)
		}
	}
	if h := raw.Healthcheck; h != nil && !h.Disable {
		if s.Health, err = h.resolve(); err != nil {
			return s, fmt.Errorf("healthcheck: %w", err)
		}
	}
	if d := raw.Deploy; d != nil {
		if d.Replicas != nil {
			s.Replicas = max(*d.Replicas, 0)
		}
		s.CPUs = strings.Trim(d.Resources.Limits.CPUs, `"'`)
		s.Memory = d.Resources.Limits.Memory
	}
	return s, nil
}

func envFiles(n yaml.Node) ([]string, error) {
	switch n.Kind {
	case 0:
		return nil, nil
	case yaml.ScalarNode:
		return []string{n.Value}, nil
	case yaml.SequenceNode:
		var out []string
		for _, item := range n.Content {
			if item.Kind == yaml.MappingNode {
				var long struct {
					Path     string `yaml:"path"`
					Required *bool  `yaml:"required"`
				}
				if err := item.Decode(&long); err != nil {
					return nil, err
				}
				if long.Required != nil && !*long.Required {
					out = append(out, "?"+long.Path) // optional
				} else {
					out = append(out, long.Path)
				}
				continue
			}
			out = append(out, item.Value)
		}
		return out, nil
	}
	return nil, fmt.Errorf("line %d: expected a path or a list", n.Line)
}

// parseMount reads a volume of a service: "name:/path[:ro]", "./dir:/path",
// "/path" (an anonymous volume) or the long form.
func parseMount(n yaml.Node) (Mount, error) {
	if n.Kind == yaml.MappingNode {
		var long struct {
			Type     string `yaml:"type"`
			Source   string `yaml:"source"`
			Target   string `yaml:"target"`
			ReadOnly bool   `yaml:"read_only"`
		}
		if err := n.Decode(&long); err != nil {
			return Mount{}, err
		}
		if long.Type == "" {
			long.Type = "volume"
		}
		if long.Type != "volume" && long.Type != "bind" {
			return Mount{}, fmt.Errorf("%s mounts are not supported (only volumes and files of the repository)", long.Type)
		}
		return Mount{Type: long.Type, Source: long.Source, Target: long.Target, ReadOnly: long.ReadOnly}, nil
	}
	parts := strings.Split(n.Value, ":")
	m := Mount{Type: "volume"}
	switch len(parts) {
	case 1:
		m.Target = parts[0] // anonymous volume
	default:
		m.Source, m.Target = parts[0], parts[1]
		if len(parts) > 2 {
			for _, o := range strings.Split(parts[2], ",") {
				m.ReadOnly = m.ReadOnly || o == "ro"
			}
		}
	}
	if m.Source != "" && (strings.HasPrefix(m.Source, ".") || strings.HasPrefix(m.Source, "/") || strings.HasPrefix(m.Source, "~")) {
		m.Type = "bind"
	}
	return m, nil
}

type healthcheck struct {
	Test        yaml.Node `yaml:"test"`
	Interval    string    `yaml:"interval"`
	Timeout     string    `yaml:"timeout"`
	Retries     int       `yaml:"retries"`
	StartPeriod string    `yaml:"start_period"`
	Disable     bool      `yaml:"disable"`
}

func (h healthcheck) resolve() (*Health, error) {
	out := &Health{Retries: h.Retries}
	var err error
	if out.Interval, err = ParseDuration(h.Interval); err != nil {
		return nil, err
	}
	if out.Timeout, err = ParseDuration(h.Timeout); err != nil {
		return nil, err
	}
	if out.StartPeriod, err = ParseDuration(h.StartPeriod); err != nil {
		return nil, err
	}
	switch h.Test.Kind {
	case 0:
		return nil, nil // the image's own HEALTHCHECK: not known here
	case yaml.ScalarNode:
		out.Shell = h.Test.Value
	case yaml.SequenceNode:
		var test []string
		if err := h.Test.Decode(&test); err != nil {
			return nil, err
		}
		if len(test) == 0 {
			return nil, nil
		}
		switch test[0] {
		case "NONE":
			return nil, nil
		case "CMD":
			out.Test = test[1:]
		case "CMD-SHELL":
			out.Shell = strings.Join(test[1:], " ")
		default:
			return nil, fmt.Errorf("unknown test %q", test[0])
		}
	}
	return out, nil
}

type deploySpec struct {
	Replicas  *int `yaml:"replicas"`
	Resources struct {
		Limits struct {
			CPUs   string `yaml:"cpus"`
			Memory string `yaml:"memory"`
		} `yaml:"limits"`
	} `yaml:"resources"`
}
