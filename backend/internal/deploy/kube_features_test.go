package deploy

import (
	"context"
	"strings"
	"testing"

	"github.com/portdock/portdock/internal/auth"
	"github.com/portdock/portdock/internal/kube"
	"github.com/portdock/portdock/internal/secrets"
	"github.com/portdock/portdock/internal/store"
)

// annotations returns the annotations of an object.
func annotations(o map[string]any) map[string]string {
	out := map[string]string{}
	meta, _ := o["metadata"].(map[string]any)
	as, _ := meta["annotations"].(map[string]any)
	for k, v := range as {
		out[k], _ = v.(string)
	}
	return out
}

func (f *kubeFixture) setIngressClass(class string) {
	f.t.Helper()
	f.srv.KubeIngressClass = class
	if _, err := f.e.db.ExecContext(context.Background(), "UPDATE servers SET kube_ingress_class = ? WHERE id = ?", class, f.srv.ID); err != nil {
		f.t.Fatal(err)
	}
}

// With Traefik, the protection becomes middlewares of the namespace that the
// Ingress runs after the HTTPS redirect; removing it removes them.
func TestKubeProtectionTraefik(t *testing.T) {
	f := newKubeFixture(t)
	f.setIngressClass("traefik")
	ctx := context.Background()
	a := f.app(nginxApp(), "admin.example.com")
	if err := f.e.db.SaveProtection(ctx, store.AppProtection{ApplicationID: a.ID, Auth: "sso", SSOAccess: "project", IPAllow: "10.0.0.0/8", IPDepth: 1, RateAverage: 20, RateBurst: 50}); err != nil {
		t.Fatal(err)
	}
	if d := f.deploy(a, Options{}); d.Status != "success" {
		t.Fatalf("deployment %s:\n%s", d.Status, d.Logs)
	}
	name := kube.AppName(a.UUID)
	ing := f.k.object("Ingress/" + name)
	if ing == nil {
		t.Fatal("no Ingress")
	}
	chain := annotations(ing)["traefik.ingress.kubernetes.io/router.middlewares"]
	want := "apps-pd-https-redirect@kubernetescrd,apps-" + name + "-ipallow@kubernetescrd,apps-" + name + "-ratelimit@kubernetescrd,apps-" + name + "-sso@kubernetescrd"
	if chain != want {
		t.Fatalf("middlewares %q, want %q", chain, want)
	}
	sso := f.k.object("Middleware/" + name + "-sso")
	if addr := at(t, sso, "spec", "forwardAuth", "address"); addr != "http://localhost:8000/api/forward-auth/"+a.UUID {
		t.Fatalf("forwardAuth address %v", addr)
	}
	if depth := at(t, f.k.object("Middleware/"+name+"-ipallow"), "spec", "ipAllowList", "ipStrategy", "depth"); depth != float64(1) {
		t.Fatalf("depth %v", depth)
	}

	// A password instead: basicAuth with a Secret; the other middlewares go.
	hash, _ := auth.HashPassword("correct horse battery")
	if err := f.e.db.SaveProtection(ctx, store.AppProtection{ApplicationID: a.ID, Auth: "password", BasicUsers: `[{"user":"ops","hash":"` + hash + `"}]`}); err != nil {
		t.Fatal(err)
	}
	app, _ := store.ByID[store.Application](ctx, f.e.db, "applications", a.ID)
	if err := f.e.ApplyRoutes(ctx, app); err != nil {
		t.Fatal(err)
	}
	if f.k.object("Middleware/"+name+"-sso") != nil || f.k.object("Middleware/"+name+"-ipallow") != nil {
		t.Fatal("middlewares no longer used must be removed")
	}
	if at(t, f.k.object("Middleware/"+name+"-auth"), "spec", "basicAuth", "secret") != name+"-users" {
		t.Fatal("basicAuth must read the Secret of users")
	}
	if f.k.object("Secret/"+name+"-users") == nil {
		t.Fatal("no Secret of users")
	}

	// No protection: only the redirect stays.
	if err := f.e.db.SaveProtection(ctx, store.AppProtection{ApplicationID: a.ID}); err != nil {
		t.Fatal(err)
	}
	if err := f.e.ApplyRoutes(ctx, app); err != nil {
		t.Fatal(err)
	}
	if f.k.object("Middleware/"+name+"-auth") != nil || f.k.object("Secret/"+name+"-users") != nil {
		t.Fatal("the protection objects must be removed with the protection")
	}
	if got := annotations(f.k.object("Ingress/" + name))["traefik.ingress.kubernetes.io/router.middlewares"]; got != "apps-pd-https-redirect@kubernetescrd" {
		t.Fatalf("middlewares %q", got)
	}
}

// With ingress-nginx, a password, an allow list and a rate limit are annotations.
func TestKubeProtectionNginx(t *testing.T) {
	f := newKubeFixture(t)
	ctx := context.Background()
	a := f.app(nginxApp(), "admin.example.com")
	hash, _ := auth.HashPassword("correct horse battery")
	if err := f.e.db.SaveProtection(ctx, store.AppProtection{ApplicationID: a.ID, Auth: "password", BasicUsers: `[{"user":"ops","hash":"` + hash + `"}]`,
		IPAllow: "10.0.0.0/8\n192.168.1.7", RateAverage: 10, RateBurst: 25}); err != nil {
		t.Fatal(err)
	}
	if d := f.deploy(a, Options{}); d.Status != "success" {
		t.Fatalf("deployment %s:\n%s", d.Status, d.Logs)
	}
	name := kube.AppName(a.UUID)
	as := annotations(f.k.object("Ingress/" + name))
	for k, want := range map[string]string{
		"nginx.ingress.kubernetes.io/auth-type":              "basic",
		"nginx.ingress.kubernetes.io/auth-secret":            name + "-users",
		"nginx.ingress.kubernetes.io/whitelist-source-range": "10.0.0.0/8,192.168.1.7",
		"nginx.ingress.kubernetes.io/limit-rps":              "10",
		"nginx.ingress.kubernetes.io/limit-burst-multiplier": "3",
	} {
		if as[k] != want {
			t.Errorf("%s = %q, want %q", k, as[k], want)
		}
	}
	if f.k.object("Secret/"+name+"-users") == nil {
		t.Fatal("no Secret of users")
	}
}

// A preview is a Deployment, Service and Ingress of its own, removed when the
// pull request closes; the application stays as it is.
func TestKubePreview(t *testing.T) {
	f := newKubeFixture(t)
	ctx := context.Background()
	if _, err := f.e.db.ExecContext(ctx, "UPDATE servers SET wildcard_domain = ? WHERE id = ?", "*.preview.example.com", f.srv.ID); err != nil {
		t.Fatal(err)
	}
	app := nginxApp()
	app.PreviewEnabled = true
	a := f.app(app, "shop.example.com")
	if d := f.deploy(a, Options{}); d.Status != "success" {
		t.Fatalf("deployment %s:\n%s", d.Status, d.Logs)
	}
	if d := f.deploy(a, Options{PRNumber: 7, Branch: "feature"}); d.Status != "success" {
		t.Fatalf("preview %s:\n%s", d.Status, d.Logs)
	}
	main, preview := kube.AppName(a.UUID), kube.AppName(a.UUID)+"-pr7"
	dep := f.k.object("Deployment/" + preview)
	if dep == nil || f.k.object("Service/"+preview) == nil {
		t.Fatalf("no preview objects: %v", f.k.calls)
	}
	if at(t, dep, "spec", "replicas") != float64(1) || at(t, dep, "spec", "selector", "matchLabels", "portdock.pr") != "7" {
		t.Fatal("a preview runs one pod, selected by its pull request")
	}
	ing := f.k.object("Ingress/" + preview)
	if ing == nil || !strings.Contains(at(t, ing, "spec", "rules", 0, "host").(string), "pr-7.preview.example.com") {
		t.Fatalf("preview Ingress %v", ing)
	}
	if at(t, f.k.object("Deployment/"+main), "spec", "replicas") != float64(2) {
		t.Fatal("the application must keep its replicas")
	}
	if err := f.e.CleanupPreview(ctx, a, 7); err != nil {
		t.Fatal(err)
	}
	if f.k.object("Deployment/"+preview) != nil || f.k.object("Ingress/"+preview) != nil || f.k.object("Service/"+preview) != nil {
		t.Fatal("the preview must be removed")
	}
	if f.k.object("Deployment/"+main) == nil {
		t.Fatal("removing a preview must not touch the application")
	}
}

// Autoscaling: a HorizontalPodAutoscaler, and a CPU request to measure
// against; turning it off removes the autoscaler.
func TestKubeAutoscale(t *testing.T) {
	f := newKubeFixture(t)
	ctx := context.Background()
	app := nginxApp()
	app.CPULimit, app.AutoscaleMax, app.AutoscaleCPU = "", 6, 60
	a := f.app(app)
	if d := f.deploy(a, Options{}); d.Status != "success" {
		t.Fatalf("deployment %s:\n%s", d.Status, d.Logs)
	}
	name := kube.AppName(a.UUID)
	hpa := f.k.object("HorizontalPodAutoscaler/" + name)
	if hpa == nil {
		t.Fatalf("no autoscaler: %v", f.k.calls)
	}
	if at(t, hpa, "spec", "minReplicas") != float64(2) || at(t, hpa, "spec", "maxReplicas") != float64(6) ||
		at(t, hpa, "spec", "metrics", 0, "resource", "target", "averageUtilization") != float64(60) {
		t.Fatalf("autoscaler %v", hpa["spec"])
	}
	if req := at(t, f.k.object("Deployment/"+name), "spec", "template", "spec", "containers", 0, "resources", "requests", "cpu"); req != "100m" {
		t.Fatalf("CPU request %v", req)
	}
	_, _ = f.e.db.ExecContext(ctx, "UPDATE applications SET autoscale_max = 0 WHERE id = ?", a.ID)
	a, _ = store.ByID[store.Application](ctx, f.e.db, "applications", a.ID)
	if d := f.deploy(a, Options{}); d.Status != "success" {
		t.Fatalf("deployment %s:\n%s", d.Status, d.Logs)
	}
	if f.k.object("HorizontalPodAutoscaler/"+name) != nil {
		t.Fatal("the autoscaler must be removed")
	}
}

// A database on a cluster: a StatefulSet with its volume, Secret and
// Services; stopped by scaling to zero, removed with its data on request.
func TestKubeDatabase(t *testing.T) {
	f := newKubeFixture(t)
	ctx := context.Background()
	db := store.Database{UUID: secrets.RandomToken(8), Name: "orders db", Engine: "postgres", Image: "postgres:18-alpine", ServerID: f.srv.ID,
		EnvironmentID: f.env.ID, Username: "app", DatabaseName: "orders", Password: f.e.box.Encrypt("s3cret"), PublicPort: 15432, CreatedAt: store.Now()}
	if _, err := store.Insert(ctx, f.e.db, "databases", &db); err != nil {
		t.Fatal(err)
	}
	if err := f.e.StartDatabase(ctx, db, true); err != nil {
		t.Fatal(err)
	}
	name := kube.AppName(db.UUID)
	sts := f.k.object("StatefulSet/" + name)
	if sts == nil {
		t.Fatalf("no StatefulSet: %v", f.k.calls)
	}
	c := at(t, sts, "spec", "template", "spec", "containers", 0).(map[string]any)
	if c["image"] != "postgres:18-alpine" || at(t, c, "volumeMounts", 0, "mountPath") != "/var/lib/postgresql" {
		t.Fatalf("container %v", c)
	}
	if at(t, c, "readinessProbe", "exec", "command", 0) != "sh" {
		t.Fatal("the engine's health check must be the probe")
	}
	for _, key := range []string{"Service/" + name, "Service/orders-db", "Service/" + name + "-public", "Secret/" + name + "-env", "PersistentVolumeClaim/" + kube.ClaimName(db.UUID, "data")} {
		if f.k.object(key) == nil {
			t.Errorf("missing %s", key)
		}
	}
	if at(t, f.k.object("Service/"+name+"-public"), "spec", "type") != "LoadBalancer" {
		t.Fatal("public access is a LoadBalancer Service")
	}
	got, _ := store.ByID[store.Database](ctx, f.e.db, "databases", db.ID)
	if got.Status != "running" {
		t.Fatalf("status %q", got.Status)
	}
	srv, _ := store.ByID[store.Server](ctx, f.e.db, "servers", f.srv.ID)
	if internal, _ := f.e.DatabaseURLs(db, srv, ""); !strings.Contains(internal, "@"+name+":5432/") {
		t.Fatalf("internal URL %s", internal)
	}
	if err := f.e.DatabaseAction(ctx, db, "stop"); err != nil || at(t, f.k.object("StatefulSet/"+name), "spec", "replicas") != float64(0) {
		t.Fatalf("stop: %v", err)
	}
	if err := f.e.DeleteDatabase(ctx, db, true); err != nil {
		t.Fatal(err)
	}
	if f.k.object("StatefulSet/"+name) != nil || f.k.object("PersistentVolumeClaim/"+kube.ClaimName(db.UUID, "data")) != nil {
		t.Fatal("the database and its data must be removed")
	}
}

func TestKubeComposeHelpers(t *testing.T) {
	if n := kubeComposeName("0123456789abcdef0123456789abcdef", "Web_Frontend"); n != "pd-0123456789abcdef0123456789abcdef-web-frontend" {
		t.Fatalf("name %q", n)
	}
	long := kubeComposeName("0123456789abcdef0123456789abcdef", strings.Repeat("worker", 10))
	if len(long) > 63 {
		t.Fatalf("%q is longer than a DNS label", long)
	}
	env := parseEnvFile("# comment\nexport A=1\nB=\"two words\"\nC='x'\n\nD")
	if env["A"] != "1" || env["B"] != "two words" || env["C"] != "x" || len(env) != 3 {
		t.Fatalf("env %v", env)
	}
	if u, g, named := parseUser("1000:2000"); u != 1000 || g != 2000 || named {
		t.Fatal("numeric user")
	}
	if _, _, named := parseUser("postgres"); !named {
		t.Fatal("a named user")
	}
	for image, want := range map[string]bool{"nginx": true, "nginx:latest": true, "nginx:1.27": false, "reg:5000/app": true, "reg:5000/app:v2": false, "app@sha256:abc": false} {
		if mutableTag(image) != want {
			t.Errorf("mutableTag(%s) != %v", image, want)
		}
	}
}
