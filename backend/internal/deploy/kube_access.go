package deploy

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/portdock/portdock/internal/docker"
	"github.com/portdock/portdock/internal/kube"
	"github.com/portdock/portdock/internal/proxy"
	"github.com/portdock/portdock/internal/store"
)

// Access protection on Kubernetes. The ingress controller enforces it, as the
// proxy does on Docker servers:
//
//   - Traefik: middlewares of the namespace (ipAllowList, rateLimit,
//     forwardAuth to PortDock for single sign-on, basicAuth with a Secret),
//     referenced by the Ingress;
//   - ingress-nginx: annotations of the Ingress (whitelist-source-range,
//     limit-rps, basic authentication with a Secret). Single sign-on needs
//     Traefik, whose forwardAuth passes PortDock's sign-in redirects and
//     cookies to the visitor.
//
// An application whose protection cannot be enforced is not published.

// labelAccess marks the Secret holding the password users of an application.
const labelAccess = "portdock.access"

// ingressController is the kind of ingress controller an Ingress of srv goes
// to: "traefik", "nginx" or "" (another one, or none found).
func (e *Engine) ingressController(ctx context.Context, c *kube.Cluster, srv store.Server) string {
	class := srv.KubeIngressClass
	if class == "" && c != nil {
		if classes := c.IngressClasses(ctx); len(classes) > 0 {
			class = classes[0] // the cluster's default
		}
	}
	switch {
	case strings.Contains(class, "traefik"):
		return "traefik"
	case strings.Contains(class, "nginx"):
		return "nginx"
	}
	return ""
}

// kubeAccess is what enforces the protection of one Ingress.
type kubeAccess struct {
	// objects are applied before the Ingress (middlewares, the Secret of users).
	objects []kube.Object
	// middlewares are Traefik references, in the order they run.
	middlewares []string
	// annotations are added to the Ingress (ingress-nginx).
	annotations map[string]string
	// keep names the middlewares and Secrets in use; others of the
	// application (of this Ingress) are removed once it is applied.
	keep  map[string]bool
	notes []string
}

// protected reports whether p restricts who reaches the application.
func protected(p proxy.Protection) bool {
	return len(p.IPAllow) > 0 || p.RateAverage > 0 || len(p.BasicUsers) > 0 || p.ForwardAuth != ""
}

// kubeForwardAuth is where the ingress controller asks PortDock whether a
// visitor is signed in: PortDock's Service when PortDock runs in the cluster
// (and the server is that cluster, reached with the pod's service account),
// its public address otherwise. PORTDOCK_SERVICE_URL overrides the first.
func (e *Engine) kubeForwardAuth(ctx context.Context, srv store.Server, appUUID string) string {
	if srv.Kubeconfig == "" && kube.InCluster() {
		base := strings.TrimRight(os.Getenv("PORTDOCK_SERVICE_URL"), "/")
		if base == "" {
			base = fmt.Sprintf("http://portdock.%s.svc:%d", kube.OwnNamespace(), e.listenPort())
		}
		return base + "/api/forward-auth/" + appUUID
	}
	return e.PublicURL(ctx) + "/api/forward-auth/" + appUUID
}

// accessFor renders the protection of app for the Ingress name on srv.
func (e *Engine) accessFor(ctx context.Context, c *kube.Cluster, srv store.Server, app store.Application, name string, labels map[string]string) (kubeAccess, error) {
	a := kubeAccess{keep: map[string]bool{}}
	p := e.protectionFor(ctx, app, srv)
	if !protected(p) {
		return a, nil
	}
	if p.ForwardAuth != "" {
		p.ForwardAuth = e.kubeForwardAuth(ctx, srv, app.UUID)
	}
	controller := e.ingressController(ctx, c, srv)
	switch controller {
	case "traefik":
		return e.traefikAccess(c, name, labels, p), nil
	case "nginx":
		return nginxAccess(name, labels, p)
	}
	return a, errors.New("access protection on Kubernetes needs Traefik or ingress-nginx as the ingress controller: " +
		"the application is not published; remove the protection, set the ingress class of the cluster, or deploy it on a Docker server")
}

// usersSecret holds the password users in htpasswd form, under the keys
// Traefik (users) and ingress-nginx (auth) read.
func usersSecret(name string, labels map[string]string, users []string) kube.Object {
	lines := strings.Join(users, "\n") + "\n"
	return kube.Secret(name, withLabels(labels, labelAccess, "true"), map[string]string{"users": lines, "auth": lines})
}

func (e *Engine) traefikAccess(c *kube.Cluster, name string, labels map[string]string, p proxy.Protection) kubeAccess {
	a := kubeAccess{keep: map[string]bool{}}
	strategy := func() kube.Object {
		if p.IPDepth > 0 {
			return kube.Object{"ipStrategy": kube.Object{"depth": p.IPDepth}}
		}
		return kube.Object{}
	}
	add := func(suffix string, spec kube.Object) {
		n := name + "-" + suffix
		a.objects = append(a.objects, kube.Middleware(n, labels, spec))
		a.middlewares = append(a.middlewares, c.Namespace+"-"+n+"@kubernetescrd")
		a.keep[n] = true
	}
	if len(p.IPAllow) > 0 {
		cfg := strategy()
		cfg["sourceRange"] = p.IPAllow
		add("ipallow", kube.Object{"ipAllowList": cfg})
	}
	if p.RateAverage > 0 {
		cfg := kube.Object{"average": p.RateAverage, "burst": max(p.RateBurst, p.RateAverage), "period": "1s"}
		if p.IPDepth > 0 {
			cfg["sourceCriterion"] = strategy()
		}
		add("ratelimit", kube.Object{"rateLimit": cfg})
	}
	switch {
	case p.ForwardAuth != "":
		add("sso", kube.Object{"forwardAuth": kube.Object{"address": p.ForwardAuth, "authResponseHeaders": proxy.AuthResponseHeaders}})
	case len(p.BasicUsers) > 0:
		secret := name + "-users"
		a.objects = append(a.objects, usersSecret(secret, labels, p.BasicUsers))
		a.keep[secret] = true
		add("auth", kube.Object{"basicAuth": kube.Object{"secret": secret, "removeHeader": true}})
	}
	return a
}

func nginxAccess(name string, labels map[string]string, p proxy.Protection) (kubeAccess, error) {
	a := kubeAccess{keep: map[string]bool{}, annotations: map[string]string{}}
	if p.ForwardAuth != "" {
		return a, errors.New("single sign-on with PortDock on Kubernetes needs Traefik as the ingress controller: " +
			"the application is not published; use a password or allowed addresses with ingress-nginx, or deploy it on a Docker server")
	}
	const prefix = "nginx.ingress.kubernetes.io/"
	if len(p.IPAllow) > 0 {
		a.annotations[prefix+"whitelist-source-range"] = strings.Join(p.IPAllow, ",")
		if p.IPDepth > 0 {
			a.notes = append(a.notes, "ℹ With ingress-nginx, the visitor's address behind a CDN or load balancer comes from the controller's settings (use-forwarded-headers), not from the application's depth.")
		}
	}
	if p.RateAverage > 0 {
		a.annotations[prefix+"limit-rps"] = strconv.Itoa(p.RateAverage)
		a.annotations[prefix+"limit-burst-multiplier"] = strconv.Itoa(max((max(p.RateBurst, p.RateAverage)+p.RateAverage-1)/p.RateAverage, 1))
	}
	if len(p.BasicUsers) > 0 {
		secret := name + "-users"
		a.objects = append(a.objects, usersSecret(secret, labels, p.BasicUsers))
		a.keep[secret] = true
		a.annotations[prefix+"auth-type"] = "basic"
		a.annotations[prefix+"auth-secret"] = secret
		a.annotations[prefix+"auth-realm"] = "Restricted"
	}
	return a, nil
}

// tidyAccess removes the middlewares and Secrets of users an Ingress no
// longer uses. pr selects the Ingress: the application's (0) or a preview's.
func (e *Engine) tidyAccess(ctx context.Context, c *kube.Cluster, uuid string, pr int, keep map[string]bool) {
	sel := docker.LabelResource + "=" + uuid + "," + docker.LabelPR + "=" + strconv.Itoa(pr)
	if names, err := c.Names(ctx, kube.MiddlewareKind, sel); err == nil {
		for _, n := range names {
			if !keep[n] && n != kube.HTTPSRedirectName {
				_ = c.DeleteNamed(ctx, kube.MiddlewareKind, n)
			}
		}
	}
	if names, err := c.Names(ctx, "secret", sel+","+labelAccess+"=true"); err == nil {
		for _, n := range names {
			if !keep[n] {
				_ = c.DeleteNamed(ctx, "secret", n)
			}
		}
	}
}
