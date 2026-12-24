import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Boxes,
  Cpu,
  Download,
  HardDrive,
  Info,
  Layers,
  LayoutGrid,
  MemoryStick,
  Network,
  Play,
  RefreshCw,
  RotateCw,
  Save,
  Server as ServerIcon,
  Settings2,
  ShieldCheck,
  Square,
  SquareTerminal,
  Trash2,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { Container, ContainerStat, DockerImage, DockerNetwork, Metrics, Server, SSHKey, Volume } from "../lib/types";
import { useLogStream } from "../lib/sse";
import { AdminOnly, useUser } from "../components/Layout";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Loading, Meter, PageHeader, SegmentedControl, Select, Stat, StatusBadge, Switch, Table, Tabs, Textarea, useConfirm } from "../components/ui";
import { ContainerTable } from "../components/ContainerTable";
import { LogViewer } from "../components/LogViewer";
import { Terminal } from "../components/LazyTerminal";
import { formatBytes, formatUptime, timeAgo } from "../lib/utils";
import { MetricsPanel } from "../components/metrics";
import { KubeFields } from "./Servers";
import { useRegistries } from "../components/registries";
import { t } from "../lib/i18n";

type Tab = "overview" | "monitoring" | "containers" | "images" | "volumes" | "networks" | "terminal" | "settings";

export function ServerPage() {
  const id = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "overview";
  const user = useUser();
  const isAdmin = user.role !== "member";
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["server", id], queryFn: () => api.get<Server>(`/servers/${id}`) });
  const validate = useMutation({
    mutationFn: () => api.post<Server>(`/servers/${id}/validate`),
    onSuccess: (s) => {
      qc.setQueryData(["server", id], s);
      qc.invalidateQueries({ queryKey: ["servers"] });
      s.status === "reachable" ? toast.success(t("Server is reachable")) : toast.error(s.status_message || t("Server unreachable"));
    },
  });

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const s = data!;
  // A cluster has pods, but no images, networks or shell of its own to manage.
  const kube = s.kind === "kubernetes";

  return (
    <>
      <PageHeader
        icon={kube ? <Boxes /> : <ServerIcon />}
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="min-w-0">{s.name}</span> <StatusBadge status={s.status} />
          </span>
        }
        subtitle={
          kube ? (
            t("Kubernetes cluster {host}, namespace {namespace}", { host: s.host.replace(/^https?:\/\//, ""), namespace: s.kube_namespace })
          ) : s.is_local ? (
            t("The machine running PortDock")
          ) : (
            <span className="break-all font-mono text-xs sm:text-[13px]">{`${s.user}@${s.host}:${s.port}`}</span>
          )
        }
        meta={
          <>
            <Badge tone={kube ? "info" : "accent"}>
              {kube ? <Boxes /> : <ServerIcon />}
              {kube ? "Kubernetes" : "Docker"}
              {s.docker_version ? ` ${s.docker_version}` : ""}
            </Badge>
            {s.is_local && <Badge>{t("Local")}</Badge>}
            <span>
              {t("Last check")}: {timeAgo(s.last_check_at)}
            </span>
          </>
        }
        breadcrumbs={
          <>
            <Link to="/servers" className="hover:text-fg">{t("Servers")}</Link> / <span className="text-fg">{s.name}</span>
          </>
        }
        actions={
          isAdmin && (
            <Button icon={<RefreshCw />} className="w-full justify-center sm:w-auto" loading={validate.isPending} onClick={() => validate.mutate()}>
              {t("Validate")}
            </Button>
          )
        }
      />
      <Tabs
        value={tab}
        onChange={(v) => setParams({ tab: v })}
        tabs={[
          { id: "overview", label: t("Overview"), icon: <LayoutGrid /> },
          { id: "monitoring", label: t("Monitoring"), icon: <Activity /> },
          { id: "containers", label: kube ? t("Pods") : t("Containers"), icon: <Boxes /> },
          { id: "images", label: t("Images"), icon: <Layers />, hidden: !isAdmin || kube },
          { id: "volumes", label: t("Volumes"), icon: <HardDrive />, hidden: !isAdmin || kube },
          { id: "networks", label: t("Networks"), icon: <Network />, hidden: !isAdmin || kube },
          { id: "terminal", label: t("Terminal"), icon: <SquareTerminal />, hidden: !isAdmin || kube },
          { id: "settings", label: t("Settings"), icon: <Settings2 />, hidden: !isAdmin },
        ]}
      />
      {s.status === "unreachable" && tab !== "settings" && (
        <div className="mb-4 sm:mb-6">
          <ErrorBox error={s.status_message || t("Server is unreachable")} />
        </div>
      )}
      {tab === "overview" && <Overview s={s} />}
      {tab === "monitoring" && <MetricsPanel scope="server" id={s.id} title={t("Server metrics")} />}
      {tab === "containers" && <Containers s={s} />}
      {tab === "images" && <Images s={s} />}
      {tab === "volumes" && <Volumes s={s} />}
      {tab === "networks" && <Networks s={s} />}
      {tab === "terminal" && (
        <div className="space-y-4">
          {s.is_local && (
            <div className="flex items-start gap-3 rounded-xl border border-info/25 bg-info-soft px-4 py-3 text-[13px] leading-relaxed text-muted">
              <Info className="mt-0.5 size-4 shrink-0 text-info" />
              {t("For the local server this opens a shell inside the PortDock container (the Docker CLI there controls the host daemon).")}
            </div>
          )}
          <Terminal path={`/servers/${id}/terminal`} />
        </div>
      )}
      {tab === "settings" && <ServerSettings s={s} />}
    </>
  );
}

/** Label and value rows of a card; long values (hosts, registries) wrap instead of widening the page. */
function Facts({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="divide-y divide-border">
      {items.map(([k, v], i) => (
        <div key={i} className="flex min-h-11 items-center justify-between gap-4 px-4 py-2.5 text-[13px] sm:px-5">
          <dt className="shrink-0 text-subtle">{k}</dt>
          <dd className="min-w-0 break-words text-right font-medium [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A tile like Stat, with a bar for how much of the total is used. */
function UsageStat({ label, icon, used, total }: { label: string; icon: ReactNode; used: number; total: number }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-card sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-xs font-medium leading-5 text-subtle sm:text-[13px]">{label}</div>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent [&_svg]:size-[18px]">{icon}</span>
      </div>
      <div className="tabular mt-1 text-2xl font-semibold leading-8 tracking-[-0.025em] sm:text-[28px] sm:leading-9">{formatBytes(used)}</div>
      <Meter value={used} max={total} className="mt-2.5" />
      <div className="mt-1.5 text-xs leading-relaxed text-subtle">{t("of {total}", { total: formatBytes(total) })}</div>
    </div>
  );
}

function Overview({ s }: { s: Server }) {
  const qc = useQueryClient();
  const regs = useRegistries();
  const metrics = useQuery({ queryKey: ["metrics", s.id], queryFn: () => api.get<Metrics>(`/servers/${s.id}/metrics`), refetchInterval: 30_000, enabled: s.status === "reachable", retry: false });
  const [setupKey, setSetupKey] = useState(0);
  const [nixpacks, setNixpacks] = useState(false);
  const setupStream = useLogStream(setupKey ? `/servers/${s.id}/setup/stream?k=${setupKey}` : null);
  const setup = useMutation({
    mutationFn: () => api.post(`/servers/${s.id}/setup`, { nixpacks }),
    onError: (e) => toast.error(e.message),
  });
  const proxy = useMutation({
    mutationFn: (a: string) => api.post<{ proxy_status: string }>(`/servers/${s.id}/proxy/${a}`),
    onSuccess: (r) => {
      toast.success(t("Proxy: {status}", { status: r.proxy_status }));
      qc.invalidateQueries({ queryKey: ["server", s.id] });
    },
    onError: (e) => toast.error(e.message),
  });
  useEffect(() => {
    if (setupStream.status) qc.invalidateQueries({ queryKey: ["server", s.id] });
  }, [setupStream.status, qc, s.id]);
  const m = metrics.data;
  const runSetup = () => {
    setSetupKey((k) => k + 1);
    setTimeout(() => setup.mutate(), 300);
  };
  const setupLog = setupKey > 0 && <LogViewer lines={setupStream.lines} live={!setupStream.status} className="h-80" />;

  if (s.kind === "kubernetes") {
    return (
      <div className="space-y-4 sm:space-y-6">
        {m && (
          <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
            <Stat label={t("Pods")} icon={<Boxes />} value={`${m.running_containers}/${m.containers}`} sub={t("running, in the namespace")} />
            <Stat label={t("CPU")} icon={<Cpu />} value={m.cpus ? String(m.cpus) : "—"} sub={m.cpus ? t("cores on the cluster's nodes") : t("the credentials cannot list the nodes")} />
            <Stat label={t("Memory")} icon={<MemoryStick />} value={m.mem_total ? formatBytes(m.mem_total) : "—"} sub={m.mem_total ? t("on the cluster's nodes") : t("the credentials cannot list the nodes")} />
          </div>
        )}
        <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
          <Card title={t("Cluster")}>
            <Facts
              items={[
                [t("Status"), <StatusBadge status={s.status} />],
                ["Kubernetes", s.docker_version || "—"],
                [t("API server"), <span className="font-mono text-xs">{s.host}</span>],
                [t("Namespace"), s.kube_namespace],
                [t("Nodes"), m?.os ?? "—"],
                [t("Last check"), timeAgo(s.last_check_at)],
              ]}
            />
          </Card>
          <Card title={t("Domains and storage")} description={t("The cluster's ingress controller routes the domains; cert-manager issues their certificates.")}>
            <Facts
              items={[
                [t("Ingress class"), s.kube_ingress_class || t("the cluster's default")],
                [t("Certificate issuer"), s.kube_cluster_issuer || t("none: the ingress controller's certificate")],
                [t("Storage class"), s.kube_storage_class || t("the cluster's default")],
                [t("Volume size"), s.kube_volume_size || "5Gi"],
                [t("Registry of the cluster"), regs.data?.registries.find((r) => r.id === s.kube_registry_id)?.name ?? t("none: each application chooses one")],
                [t("Wildcard domain"), s.wildcard_domain || "—"],
              ]}
            />
          </Card>
        </div>
        <AdminOnly>
          <Card
            title={t("Cluster check")}
            description={t("Checks the connection, the namespace and its permissions, the ingress controller, cert-manager and the metrics API. Nothing is installed on the cluster.")}
            actions={
              <Button variant="primary" icon={<Wrench />} loading={setup.isPending} onClick={runSetup}>
                {t("Check the cluster")}
              </Button>
            }
          >
            {setupLog && <div className="p-4 sm:p-5">{setupLog}</div>}
          </Card>
        </AdminOnly>
      </div>
    );
  }

  const proxyStatus = s.proxy_status === "running" ? "running" : s.proxy_status === "disabled" ? "stopped" : s.proxy_status;
  return (
    <div className="space-y-4 sm:space-y-6">
      {m && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <Stat label={t("CPU load")} icon={<Cpu />} value={m.load1.toFixed(2)} sub={`${t("{n} core|{n} cores", { n: m.cpus })} · ${m.load5.toFixed(2)} / ${m.load15.toFixed(2)}`} />
          <UsageStat label={t("Memory")} icon={<MemoryStick />} used={m.mem_used} total={m.mem_total} />
          <UsageStat label={t("Disk")} icon={<HardDrive />} used={m.disk_used} total={m.disk_total} />
          <Stat label={t("Containers")} icon={<Boxes />} value={`${m.running_containers}/${m.containers}`} sub={t("up {time}", { time: formatUptime(m.uptime) })} />
        </div>
      )}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <Card title={t("System")}>
          <Facts
            items={[
              [t("Status"), <StatusBadge status={s.status} />],
              ["Docker", s.docker_version || t("not installed")],
              [t("OS"), m?.os ?? "—"],
              [t("Kernel"), m?.kernel ?? "—"],
              [t("Wildcard domain"), s.wildcard_domain || "—"],
              [t("Last check"), timeAgo(s.last_check_at)],
            ]}
          />
        </Card>
        <Card
          title={
            <span className="flex items-center gap-2">
              <ShieldCheck className="size-4 shrink-0 text-accent" /> {t("Reverse proxy (Traefik)")}
            </span>
          }
          description={t("Routes domains to containers and issues Let's Encrypt certificates.")}
        >
          <Facts items={[[t("Status"), <StatusBadge status={proxyStatus} />]]} />
          <AdminOnly>
            <div className="flex flex-wrap gap-2 border-t border-border px-4 py-4 sm:px-5">
              <Button icon={<Play />} onClick={() => proxy.mutate("start")} loading={proxy.isPending && proxy.variables === "start"}>
                {t("Start")}
              </Button>
              <Button icon={<RotateCw />} onClick={() => proxy.mutate("restart")} loading={proxy.isPending && proxy.variables === "restart"}>
                {t("Recreate")}
              </Button>
              <Button variant="danger" icon={<Square />} onClick={() => proxy.mutate("stop")}>
                {t("Stop")}
              </Button>
            </div>
          </AdminOnly>
        </Card>
      </div>
      <AdminOnly>
        <Card title={t("Server setup")} description={t("Installs Docker (if missing), prepares directories, the portdock network and the proxy. Safe to re-run.")}>
          <div className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <Switch checked={nixpacks} onChange={setNixpacks} label={t("Also install Nixpacks")} description={t("Needed only for the Nixpacks build pack.")} />
              <Button variant="primary" icon={<Wrench />} className="justify-center" loading={setup.isPending} onClick={runSetup}>
                {t("Run setup")}
              </Button>
            </div>
            {setupLog}
          </div>
        </Card>
      </AdminOnly>
    </div>
  );
}

function Containers({ s }: { s: Server }) {
  const [filter, setFilter] = useState<"all" | "managed">("all");
  const cs = useQuery({ queryKey: ["containers", "server", s.id], queryFn: () => api.get<Container[]>(`/servers/${s.id}/containers`), refetchInterval: 30_000, retry: false });
  const stats = useQuery({ queryKey: ["stats", s.id], queryFn: () => api.get<ContainerStat[]>(`/servers/${s.id}/stats`), refetchInterval: 20_000, retry: false });
  const list = useMemo(() => (cs.data ?? []).filter((c) => filter === "all" || c.labels["portdock.managed"] === "true"), [cs.data, filter]);
  if (cs.isLoading) return <Loading />;
  if (cs.error) return <ErrorBox error={cs.error} />;
  return (
    <div className="space-y-4 sm:space-y-6">
      <Card
        title={s.kind === "kubernetes" ? t("Pods ({n})", { n: list.length }) : t("Containers ({n})", { n: list.length })}
        actions={
          <SegmentedControl
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: t("All") },
              { value: "managed", label: t("Managed") },
            ]}
          />
        }
      >
        <ContainerTable serverId={s.id} containers={list} />
      </Card>
      {stats.data && stats.data.length > 0 && (
        <Card title={t("Resource usage")}>
          <Table>
            <thead>
              <tr>
                <th>{t("Container")}</th>
                <th className="!text-right">CPU</th>
                <th className="!text-right">{t("Memory")}</th>
                <th className="hidden md:table-cell">{t("Net I/O")}</th>
                <th className="hidden lg:table-cell">{t("Block I/O")}</th>
                <th className="hidden !text-right lg:table-cell">PIDs</th>
              </tr>
            </thead>
            <tbody>
              {stats.data.map((st) => (
                <tr key={st.container}>
                  <td className="max-md:w-full max-md:max-w-0">
                    <div className="truncate font-medium" title={st.name}>
                      {st.name}
                    </div>
                    <div className="truncate text-xs text-subtle md:hidden">{st.net_io}</div>
                  </td>
                  <td className="whitespace-nowrap text-right font-mono text-xs">{st.cpu}</td>
                  <td className="whitespace-nowrap text-right font-mono text-xs">
                    <span className="max-sm:hidden">{st.mem_usage} </span>
                    <span className="sm:text-subtle">
                      <span className="max-sm:hidden">(</span>
                      {st.mem}
                      <span className="max-sm:hidden">)</span>
                    </span>
                  </td>
                  <td className="hidden whitespace-nowrap font-mono text-xs text-muted md:table-cell">{st.net_io}</td>
                  <td className="hidden whitespace-nowrap font-mono text-xs text-muted lg:table-cell">{st.block_io}</td>
                  <td className="hidden text-right font-mono text-xs text-muted lg:table-cell">{st.pids}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}

function PruneButton({ serverId, scope, label }: { serverId: number; scope: string; label: string }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const prune = useMutation({
    mutationFn: () => api.post<{ output: string }>(`/servers/${serverId}/prune`, { scope }),
    onSuccess: (r) => {
      toast.success(r.output.split("\n").pop() || t("Pruned"));
      qc.invalidateQueries();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <AdminOnly>
      <Button
        size="sm"
        variant="danger"
        icon={<Trash2 />}
        loading={prune.isPending}
        onClick={async () => (await confirm({ title: `${label}?`, description: t("Unused Docker data will be removed permanently."), danger: true, confirmText: t("Prune") })) && prune.mutate()}
      >
        {label}
      </Button>
    </AdminOnly>
  );
}

function Images({ s }: { s: Server }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data, isLoading, error } = useQuery({ queryKey: ["images", s.id], queryFn: () => api.get<DockerImage[]>(`/servers/${s.id}/images`), retry: false });
  const del = useMutation({
    mutationFn: (iid: string) => api.del(`/servers/${s.id}/images/${encodeURIComponent(iid)}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["images", s.id] }),
    onError: (e) => toast.error(e.message),
  });
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  return (
    <Card
      title={t("Images ({n})", { n: data!.length })}
      actions={
        <>
          <PruneButton serverId={s.id} scope="builder" label={t("Prune build cache")} />
          <PruneButton serverId={s.id} scope="images" label={t("Prune unused images")} />
        </>
      }
    >
      {data!.length === 0 ? (
        <div className="p-4 sm:p-5">
          <Empty compact icon={<Layers />} title={t("No images")} />
        </div>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>{t("Repository")}</th>
              <th className="hidden md:table-cell">{t("Tag")}</th>
              <th className="!text-right">{t("Size")}</th>
              <th className="hidden lg:table-cell">{t("Created")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data!.map((i) => (
              <tr key={i.id + i.tag}>
                <td className="max-md:w-full max-md:max-w-0 md:max-w-96">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate font-mono text-xs" title={i.repository}>
                      {i.repository}
                    </span>
                    {i.repository.startsWith("portdock/") && <Badge tone="accent">{t("managed")}</Badge>}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-xs text-subtle md:hidden">{i.tag}</div>
                </td>
                <td className="hidden max-w-48 truncate font-mono text-xs text-muted md:table-cell">{i.tag}</td>
                <td className="whitespace-nowrap text-right text-xs">{i.size}</td>
                <td className="hidden whitespace-nowrap text-xs text-muted lg:table-cell">{i.created_at.split(" +")[0]}</td>
                <td className="text-right">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title={t("Remove")}
                    onClick={async () => (await confirm({ title: t("Remove {name}?", { name: `${i.repository}:${i.tag}` }), danger: true, confirmText: t("Remove") })) && del.mutate(i.tag !== "<none>" ? `${i.repository}:${i.tag}` : i.id)}
                  >
                    <Trash2 className="text-danger" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function Volumes({ s }: { s: Server }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data, isLoading, error } = useQuery({ queryKey: ["volumes", s.id], queryFn: () => api.get<Volume[]>(`/servers/${s.id}/volumes`), retry: false });
  const del = useMutation({
    mutationFn: (name: string) => api.del(`/servers/${s.id}/volumes/${encodeURIComponent(name)}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["volumes", s.id] }),
    onError: (e) => toast.error(e.message),
  });
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  return (
    <Card title={t("Volumes ({n})", { n: data!.length })} actions={<PruneButton serverId={s.id} scope="volumes" label={t("Prune unused volumes")} />}>
      {data!.length === 0 ? (
        <div className="p-4 sm:p-5">
          <Empty compact icon={<HardDrive />} title={t("No volumes")} />
        </div>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>{t("Name")}</th>
              <th className="hidden sm:table-cell">{t("Driver")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data!.map((v) => (
              <tr key={v.name}>
                <td className="w-full max-w-0">
                  <div className="truncate font-mono text-xs" title={v.name}>
                    {v.name}
                  </div>
                  <div className="mt-0.5 text-xs text-subtle sm:hidden">{v.driver}</div>
                </td>
                <td className="hidden text-xs text-muted sm:table-cell">{v.driver}</td>
                <td className="text-right">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title={t("Delete")}
                    onClick={async () => (await confirm({ title: t("Delete volume {name}?", { name: v.name }), description: t("All data in the volume is lost."), danger: true, confirmText: t("Delete"), typeToConfirm: v.name })) && del.mutate(v.name)}
                  >
                    <Trash2 className="text-danger" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function Networks({ s }: { s: Server }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["networks", s.id], queryFn: () => api.get<DockerNetwork[]>(`/servers/${s.id}/networks`), retry: false });
  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  return (
    <Card title={t("Networks ({n})", { n: data!.length })} actions={<PruneButton serverId={s.id} scope="networks" label={t("Prune unused networks")} />}>
      <Table>
        <thead>
          <tr>
            <th>{t("Name")}</th>
            <th>{t("Driver")}</th>
            <th className="hidden sm:table-cell">{t("Scope")}</th>
            <th className="hidden md:table-cell">ID</th>
          </tr>
        </thead>
        <tbody>
          {data!.map((n) => (
            <tr key={n.id}>
              <td className="max-sm:w-full max-sm:max-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 truncate font-medium">{n.name}</span>
                  {n.name === "portdock" && <Badge tone="accent">{t("proxy")}</Badge>}
                </div>
                <div className="mt-0.5 truncate font-mono text-xs text-subtle md:hidden">{n.id.slice(0, 12)}</div>
              </td>
              <td className="text-xs text-muted">{n.driver}</td>
              <td className="hidden text-xs text-muted sm:table-cell">{n.scope}</td>
              <td className="hidden font-mono text-xs text-muted md:table-cell">{n.id.slice(0, 12)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

function ServerSettings({ s }: { s: Server }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const confirm = useConfirm();
  const keys = useQuery({ queryKey: ["ssh-keys"], queryFn: () => api.get<SSHKey[]>("/ssh-keys") });
  const [f, setF] = useState(s);
  const [kubeconfig, setKubeconfig] = useState("");
  useEffect(() => setF(s), [s]);
  const kube = s.kind === "kubernetes";
  const save = useMutation({
    mutationFn: () => api.patch<Server>(`/servers/${s.id}`, kube && kubeconfig.trim() ? { ...f, kubeconfig } : f),
    onSuccess: (d) => {
      qc.setQueryData(["server", s.id], d);
      setKubeconfig("");
      toast.success(t("Server saved"));
    },
    onError: (e) => toast.error(e.message),
  });
  const resetKey = useMutation({
    mutationFn: () => api.post(`/servers/${s.id}/reset-host-key`),
    onSuccess: () => toast.success(t("Host key reset — it will be pinned again on next connect")),
  });
  const del = useMutation({
    mutationFn: () => api.del(`/servers/${s.id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["servers"] });
      nav("/servers");
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="space-y-4 sm:space-y-6">
      <Card title={t("Connection")}>
        <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
          <Field label={t("Name")}>
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label={t("Description")}>
            <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
          {kube && (
            <>
              <Field label={t("Namespace")} hint={t("Can only change while no application runs on this server.")}>
                <Input value={f.kube_namespace} onChange={(e) => setF({ ...f, kube_namespace: e.target.value })} />
              </Field>
              <div className="hidden sm:block" />
              <KubeFields value={f} onChange={(v) => setF({ ...f, ...v })} />
              <Field
                label="Kubeconfig"
                hint={s.has_kubeconfig ? t("Stored encrypted and never shown. Paste a new one to replace it.") : t("PortDock runs in this cluster and uses its service account. Paste a kubeconfig to use other credentials.")}
                className="sm:col-span-2"
              >
                <Textarea className="h-28 text-xs" value={kubeconfig} onChange={(e) => setKubeconfig(e.target.value)} placeholder={s.has_kubeconfig ? "••••••••" : ""} />
              </Field>
            </>
          )}
          {!s.is_local && !kube && (
            <>
              <Field label={t("Host")}>
                <Input value={f.host} onChange={(e) => setF({ ...f, host: e.target.value })} />
              </Field>
              <Field label={t("Port")}>
                <Input type="number" value={f.port} onChange={(e) => setF({ ...f, port: Number(e.target.value) })} />
              </Field>
              <Field label={t("User")}>
                <Input value={f.user} onChange={(e) => setF({ ...f, user: e.target.value })} />
              </Field>
              <Field label={t("SSH key")}>
                <Select value={f.ssh_key_id} onChange={(e) => setF({ ...f, ssh_key_id: Number(e.target.value) })}>
                  {keys.data?.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </>
          )}
          <Field label={t("Wildcard domain")} hint={t("Used for automatic app & preview domains.")}>
            <Input value={f.wildcard_domain} onChange={(e) => setF({ ...f, wildcard_domain: e.target.value })} placeholder="apps.example.com" />
          </Field>
          {!kube && (
            <div className="flex items-center rounded-lg border border-border bg-surface-2/50 px-3.5 py-3 sm:self-start sm:mt-[26px]">
              <Switch checked={f.proxy_enabled} onChange={(v) => setF({ ...f, proxy_enabled: v })} label={t("Manage Traefik proxy")} description={t("Disable if you run your own reverse proxy.")} />
            </div>
          )}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-border bg-surface-2/40 px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
          {!s.is_local && !kube && (
            <Button className="justify-center" onClick={() => resetKey.mutate()} loading={resetKey.isPending}>
              {t("Reset host key")}
            </Button>
          )}
          <Button variant="primary" icon={<Save />} className="justify-center" loading={save.isPending} onClick={() => save.mutate()}>
            {t("Save")}
          </Button>
        </div>
      </Card>
      <Card title={t("Maintenance")} description={t("Reclaim disk space. PortDock also prunes build cache older than 72h daily.")} className={kube ? "hidden" : undefined}>
        <div className="flex flex-wrap items-center gap-2 p-4 sm:p-5">
          <PruneButton serverId={s.id} scope="containers" label={t("Remove stopped containers")} />
          <PruneButton serverId={s.id} scope="builder" label={t("Prune build cache")} />
          <PruneButton serverId={s.id} scope="all" label={t("System prune (all unused)")} />
          <a href={`/api/servers/${s.id}/metrics`} target="_blank" rel="noreferrer">
            <Button size="sm" variant="ghost" icon={<Download />}>
              {t("Raw metrics")}
            </Button>
          </a>
        </div>
      </Card>
      {!s.is_local && (
        <Card title={t("Danger zone")} className="border-danger/30">
          <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <p className="text-[13px] leading-relaxed text-muted">
              {kube ? t("Remove the cluster from PortDock. What runs in its namespace is not touched.") : t("Remove the server from PortDock. Containers on the server are not touched.")}
            </p>
            <Button variant="danger" icon={<Trash2 />} className="justify-center" onClick={async () => (await confirm({ title: t("Remove {name}?", { name: s.name }), danger: true, confirmText: t("Remove"), typeToConfirm: s.name })) && del.mutate()}>
              {t("Remove server")}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
