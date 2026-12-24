package composefile

import (
	"strings"
	"testing"
	"time"
)

func split(s string) ([]string, error) { return strings.Fields(s), nil }

func TestInterpolate(t *testing.T) {
	vars := map[string]string{"HOST": "db", "EMPTY": ""}
	for in, want := range map[string]string{
		"postgres://${HOST}:5432":     "postgres://db:5432",
		"$HOST":                       "db",
		"${MISSING:-fallback}":        "fallback",
		"${EMPTY:-fallback}":          "fallback",
		"${EMPTY-kept}":               "",
		"${HOST:+set}":                "set",
		"${MISSING:+set}":             "",
		"price: $$5":                  "price: $5",
		"${MISSING:-${HOST}-replica}": "db-replica",
	} {
		got, err := Interpolate(in, vars)
		if err != nil || got != want {
			t.Errorf("Interpolate(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	if _, err := Interpolate("${REQUIRED:?set it}", vars); err == nil || !strings.Contains(err.Error(), "set it") {
		t.Fatalf("a required variable: %v", err)
	}
}

func TestResolve(t *testing.T) {
	raw := `
services:
  web:
    build:
      context: ./web
      args:
        - NODE_ENV=production
    ports: ["8080:${WEB_PORT:-3000}"]
    environment:
      API_URL: http://api:${API_PORT}
    depends_on: [api]
    volumes:
      - ./nginx.conf:/etc/nginx/nginx.conf:ro
  api:
    image: ghcr.io/acme/api:${TAG}
    command: serve --port 8000
    expose: ["8000"]
    env_file: [.env, {path: .env.local, required: false}]
    volumes:
      - data:/var/lib/api
      - /cache
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8000/health"]
      interval: 10s
      start_period: 1m
    deploy:
      replicas: 3
      resources:
        limits: {cpus: "0.5", memory: 512M}
    user: "1000:1000"
volumes:
  data:
`
	p, err := Resolve(raw, map[string]string{"API_PORT": "8000", "TAG": "v2"}, split)
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Services) != 2 || len(p.Volumes) != 1 || p.Volumes[0] != "data" {
		t.Fatalf("project %+v", p)
	}
	api, web := p.Services[0], p.Services[1]
	if api.Image != "ghcr.io/acme/api:v2" || strings.Join(api.Command, " ") != "serve --port 8000" || api.Replicas != 3 {
		t.Fatalf("api %+v", api)
	}
	if len(api.Ports) != 1 || api.Ports[0] != 8000 || api.CPUs != "0.5" || api.Memory != "512M" || api.User != "1000:1000" {
		t.Fatalf("api %+v", api)
	}
	if strings.Join(api.EnvFiles, ",") != ".env,?.env.local" {
		t.Fatalf("env files %v", api.EnvFiles)
	}
	if h := api.Health; h == nil || strings.Join(h.Test, " ") != "curl -f http://localhost:8000/health" || h.Interval != 10*time.Second || h.StartPeriod != time.Minute {
		t.Fatalf("health %+v", api.Health)
	}
	if len(api.Volumes) != 2 || api.Volumes[0] != (Mount{Type: "volume", Source: "data", Target: "/var/lib/api"}) || api.Volumes[1].Source != "" {
		t.Fatalf("volumes %+v", api.Volumes)
	}
	if web.Build == nil || web.Build.Context != "./web" || web.Build.Dockerfile != "Dockerfile" || web.Build.Args["NODE_ENV"] != "production" {
		t.Fatalf("build %+v", web.Build)
	}
	if web.Ports[0] != 3000 || web.Environment["API_URL"] != "http://api:8000" {
		t.Fatalf("web %+v", web)
	}
	if m := web.Volumes[0]; m.Type != "bind" || m.Source != "./nginx.conf" || !m.ReadOnly {
		t.Fatalf("bind %+v", m)
	}
}

func TestResolveRefusesAServiceWithoutImage(t *testing.T) {
	if _, err := Resolve("services:\n  web:\n    ports: [80]\n", nil, split); err == nil {
		t.Fatal("a service needs an image or a build")
	}
}
