package deploy

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/portdock/portdock/internal/docker"
	"github.com/portdock/portdock/internal/executor"
	"github.com/portdock/portdock/internal/kube"
	"github.com/portdock/portdock/internal/proxy"
	"github.com/portdock/portdock/internal/store"
	"github.com/portdock/portdock/internal/templates"
)

// Databases on Kubernetes. A database deployed to a cluster is, in the
// server's namespace:
//
//   - a StatefulSet pd-<uuid> of one pod (pd-<uuid>-0) running the engine's
//     image with its variables (a Secret), command and health check;
//   - a PersistentVolumeClaim with its data, kept when the database stops;
//   - a Service pd-<uuid>, and one named after the database when that name is
//     free: applications of the namespace connect to it by either name;
//   - a LoadBalancer Service for public access (on k3s, a port of the nodes).
//
// Backups run the engine's dump in the pod (kubectl exec) and are stored where
// PortDock runs; restores and the SQL console go the same way.

// kubeDBContainer is the name of the container of a database's pod.
const kubeDBContainer = "app"

// DatabaseHost is the host applications on the same server use for db: the
// name of its container on Docker, its Service on a cluster.
func DatabaseHost(db store.Database, srv store.Server) string {
	if srv.IsKubernetes() {
		return kube.AppName(db.UUID)
	}
	return db.UUID
}

func kubeDBLabels(uuid string) map[string]string { return kubeLabels(uuid, "database") }

func kubeDBSelector(uuid string) map[string]string {
	return map[string]string{docker.LabelResource: uuid, docker.LabelKind: "database"}
}

// CheckKubeDatabase refuses the settings a database cannot have on a cluster.
func CheckKubeDatabase(db store.Database) error {
	switch {
	case db.OverlayPort > 0:
		return errors.New("the private network joins Docker servers: a database on a Kubernetes cluster is reached by the applications of its namespace, or publicly")
	case db.PITR:
		return errors.New("point-in-time recovery is available for PostgreSQL on Docker servers: on Kubernetes, use scheduled backups")
	}
	return nil
}

// errKubeDBFeature is returned by what databases on a cluster do not have.
func errKubeDBFeature(what string) error {
	return fmt.Errorf("%s is not available for databases on Kubernetes yet: use a Docker server for it", what)
}

// kubeStartDatabase creates the objects of db on c, or starts it again.
func (e *Engine) kubeStartDatabase(ctx context.Context, c *kube.Cluster, srv store.Server, db store.Database, eng templates.Engine, recreate bool) error {
	if err := CheckKubeDatabase(db); err != nil {
		return err
	}
	name := kube.AppName(db.UUID)
	labels, sel := kubeDBLabels(db.UUID), kubeDBSelector(db.UUID)
	exists, err := c.Exists(ctx, "statefulset", name)
	if err != nil {
		return err
	}
	podSel := kube.Selector(sel)
	if exists && !recreate {
		if err := c.ScaleKind(ctx, "statefulset", name, 1); err != nil {
			return err
		}
		if err := c.RolloutStatusKind(ctx, "statefulset", name, podSel, 10*time.Minute, io.Discard); err != nil {
			return fmt.Errorf("the database did not start: %w", err)
		}
		e.setDBStatus(ctx, db.ID, "running")
		return nil
	}

	pass := e.dbPassword(db)
	w := kube.Workload{
		Name: name, Selector: sel, Labels: labels, Image: db.Image, Replicas: 1,
		Ports: []int{eng.Port}, EnvSecret: name + "-env", StartupSeconds: 300,
	}
	if h := eng.HealthCmd(db.Username, pass, db.DatabaseName); h != "" {
		w.ExecCheck = []string{"sh", "-c", h}
	}
	if w.CPU, err = kube.CPUQuantity(db.CPULimit); err != nil {
		return err
	}
	if w.Memory, err = kube.MemoryQuantity(db.MemoryLimit); err != nil {
		return err
	}
	command := eng.Command(pass)
	custom, err := docker.CommandArgs(db.CustomArgs)
	if err != nil {
		return err
	}
	if words := strings.TrimSpace(command + " " + custom); words != "" {
		if w.Args, err = executor.SplitArgs(words); err != nil {
			return fmt.Errorf("command of the database: %w", err)
		}
	}
	if db.Engine == "mssql" {
		w.FSGroup = 10001 // SQL Server runs as the user mssql
	}
	claim := kube.ClaimName(db.UUID, "data")
	w.Mounts = []kube.Mount{{Claim: claim, Path: eng.DataPath}}

	objects := []kube.Object{kube.Secret(w.EnvSecret, labels, eng.Env(db.Username, pass, db.DatabaseName))}
	if ok, err := c.Exists(ctx, "persistentvolumeclaim", claim); err != nil {
		return err
	} else if !ok {
		size := srv.KubeVolumeSize
		if size == "" {
			size = DefaultKubeVolumeSize
		}
		objects = append(objects, kube.Claim(claim, withLabels(labels, docker.LabelVolume, "data"), size, srv.KubeStorageClass))
	}
	objects = append(objects, kube.StatefulSet(w), kube.Service(name, labels, sel, []int{eng.Port}))
	alias := proxy.SafeName(db.Name)
	if alias != name && serviceNameRe.MatchString(alias) {
		if owner, taken, err := c.Label(ctx, "service", alias, docker.LabelResource); err == nil && (!taken || owner == db.UUID) {
			objects = append(objects, kube.Service(alias, withLabels(labels, labelAlias, "true"), sel, []int{eng.Port}))
		}
	}
	public := name + "-public"
	if db.PublicPort > 0 {
		objects = append(objects, kube.PublicService(public, labels, sel, db.PublicPort, eng.Port))
	} else if err := c.DeleteNamed(ctx, "service", public); err != nil {
		return err
	}
	if err := c.Apply(ctx, objects...); err != nil {
		return fmt.Errorf("create the database on the cluster: %w", err)
	}
	if exists {
		// A new template rolls the pod; the same one is restarted to apply what the pod reads at start.
		_ = c.RestartKind(ctx, "statefulset", name)
	}
	if err := c.RolloutStatusKind(ctx, "statefulset", name, podSel, 10*time.Minute, io.Discard); err != nil {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Minute)
		defer cancel()
		var b strings.Builder
		c.PodProblems(cleanup, podSel, &b)
		e.setDBStatus(cleanup, db.ID, "failed")
		if s := strings.TrimSpace(b.String()); s != "" {
			return fmt.Errorf("the database did not start: %w\n%s", err, s)
		}
		return fmt.Errorf("the database did not start: %w", err)
	}
	if init := eng.InitCmd(db.Username, pass, db.DatabaseName); init != "" {
		if _, err := c.ExecOutput(ctx, name+"-0", kubeDBContainer, "sh", "-c", init); err != nil {
			return fmt.Errorf("initialize the database: %w", err)
		}
	}
	e.setDBStatus(ctx, db.ID, "running")
	return nil
}

// kubeDatabaseAction stops (scales to zero) or restarts the pod of db.
func (e *Engine) kubeDatabaseAction(ctx context.Context, c *kube.Cluster, db store.Database, action string) error {
	name := kube.AppName(db.UUID)
	switch action {
	case "stop":
		if err := c.ScaleKind(ctx, "statefulset", name, 0); err != nil {
			return err
		}
		e.setDBStatus(ctx, db.ID, "stopped")
	case "restart":
		if err := c.RestartKind(ctx, "statefulset", name); err != nil {
			return err
		}
		e.setDBStatus(ctx, db.ID, "running")
	default:
		return fmt.Errorf("unknown action %q", action)
	}
	return nil
}

// kubeDeleteDatabase removes db from c, with its data when volumes is set.
func kubeDeleteDatabase(ctx context.Context, c *kube.Cluster, db store.Database, volumes bool) error {
	sel := docker.LabelResource + "=" + db.UUID
	if err := c.Delete(ctx, []string{"statefulset", "service", "secret"}, sel); err != nil {
		return err
	}
	if volumes {
		return c.Delete(ctx, []string{"persistentvolumeclaim"}, sel)
	}
	return nil
}

// dbShell returns where the backup files of db live, and the shell command
// that runs a command in its container from there: the database's server and
// docker exec, or for a cluster the machine PortDock runs on and kubectl exec.
func (e *Engine) dbShell(ctx context.Context, db store.Database) (x executor.Executor, exec func(stdin bool) string, err error) {
	x, _, err = e.pool.ForID(ctx, db.ServerID)
	if err != nil {
		return nil, nil, err
	}
	if c, ok := clusterOf(x); ok {
		pod := kube.AppName(db.UUID) + "-0"
		return executor.Local{}, func(stdin bool) string { return c.ShellExec(pod, kubeDBContainer, stdin) }, nil
	}
	return x, func(stdin bool) string {
		if stdin {
			return "docker exec -i " + q(db.UUID)
		}
		return "docker exec " + q(db.UUID)
	}, nil
}

// onCluster reports whether db runs on a Kubernetes cluster.
func (e *Engine) onCluster(ctx context.Context, db store.Database) bool {
	srv, err := store.ByID[store.Server](ctx, e.db, "servers", db.ServerID)
	return err == nil && srv.IsKubernetes()
}
