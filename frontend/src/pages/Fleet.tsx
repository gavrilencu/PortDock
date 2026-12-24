import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, Container as ContainerIcon, HardDrive, Layers, RefreshCw, Search, Server as ServerIcon, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { Container, DockerImage, FleetResource, FleetServer, Volume } from "../lib/types";
import { cn } from "../lib/utils";
import { t } from "../lib/i18n";
import { useUser } from "../components/Layout";
import { ContainerTable } from "../components/ContainerTable";
import { Badge, Button, Card, Empty, Input, Loading, PageHeader, Select, StatusDot, Switch, Table, Tabs, useConfirm } from "../components/ui";

type Tab = "containers" | "images" | "volumes";

const resourcePath: Record<string, string> = { application: "applications", database: "databases", service: "services" };

/** Every container, image and volume of every server, in one place. */
export function FleetPage() {
  const user = useUser();
  const admin = user.role !== "member";
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "containers";
  const server = Number(params.get("server")) || 0;
  const setServer = (id: number) => setParams((p) => {
    if (id) p.set("server", String(id));
    else p.delete("server");
    return p;
  });
  return (
    <>
      <PageHeader icon={<ContainerIcon />} title={t("Containers")} subtitle={t("The containers, images and volumes of every connected server, with the resource they belong to.")} />
      {admin && (
        <Tabs
          value={tab}
          onChange={(v) => setParams((p) => {
            p.set("tab", v);
            return p;
          })}
          tabs={[
            { id: "containers", label: t("Containers"), icon: <ContainerIcon /> },
            { id: "images", label: t("Images"), icon: <Layers /> },
            { id: "volumes", label: t("Volumes"), icon: <HardDrive /> },
          ]}
        />
      )}
      {tab === "containers" || !admin ? <Containers server={server} setServer={setServer} /> : tab === "images" ? <Images server={server} setServer={setServer} /> : <Volumes server={server} setServer={setServer} />}
    </>
  );
}

function ServerFilter({ servers, value, onChange }: { servers: FleetServer[]; value: number; onChange: (id: number) => void }) {
  return (
    <Select value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 sm:w-52">
      <option value={0}>{t("All servers")}</option>
      {servers.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </Select>
  );
}

/** One card per server: reachable or not, and how many items it has. A row to swipe on phones. */
function ServerStrip({ servers, value, onChange, unit }: { servers: FleetServer[]; value: number; onChange: (id: number) => void; unit: (n: number) => string }) {
  if (servers.length === 0) return null;
  return (
    <div className="scroll-none -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4">
      {servers.map((s) => {
        const active = value === s.id;
        return (
          <button
            key={s.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(active ? 0 : s.id)}
            className={cn(
              "flex w-60 shrink-0 items-start gap-3 rounded-xl border p-3.5 text-left shadow-card transition-colors focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] sm:w-auto sm:min-w-0",
              active ? "border-accent bg-accent-soft" : "border-border bg-surface hover:border-border-strong hover:bg-surface-2/60",
            )}
          >
            <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset", s.error ? "bg-danger-soft text-danger ring-danger/15" : active ? "bg-surface text-accent ring-accent/20" : "bg-surface-2 text-muted ring-border")}>
              <ServerIcon className="size-[18px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-[13px] font-semibold">
                <span className="min-w-0 truncate">{s.name}</span>
                <StatusDot status={s.error ? "failed" : "running"} />
              </span>
              <span className="block truncate font-mono text-xs text-subtle">{s.host}</span>
              {s.error ? (
                <span className="mt-1 line-clamp-2 block text-xs text-danger" title={s.error}>
                  {s.error}
                </span>
              ) : (
                <span className="tabular mt-1 block text-xs font-medium text-muted">{unit(s.count)}</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** The filters of a list, above its table: the search takes the row on phones, the rest wraps under it. */
function Toolbar({ search, children }: { search: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-border px-4 py-3 sm:px-5">
      <div className="relative w-full sm:w-auto sm:min-w-64">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
        {search}
      </div>
      {children}
    </div>
  );
}

interface FleetContainers {
  servers: FleetServer[];
  containers: Container[];
}

function Containers({ server, setServer }: { server: number; setServer: (id: number) => void }) {
  const [stats, setStats] = useState(true);
  const [state, setState] = useState<"all" | "running" | "stopped">("all");
  const [managed, setManaged] = useState(false);
  const [q, setQ] = useState("");
  const data = useQuery({
    queryKey: ["fleet", "containers", stats],
    queryFn: () => api.get<FleetContainers>(`/fleet/containers${stats ? "?stats=1" : ""}`),
    refetchInterval: 15_000,
  });
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data.data?.containers ?? []).filter(
      (c) =>
        (!server || c.server_id === server) &&
        (state === "all" || (state === "running" ? c.state === "running" : c.state !== "running")) &&
        (!managed || c.resource) &&
        (!needle || `${c.name} ${c.image} ${c.server_name} ${c.resource?.name ?? ""} ${c.resource?.project ?? ""}`.toLowerCase().includes(needle)),
    );
  }, [data.data, server, state, managed, q]);
  if (data.isLoading) return <Loading />;
  const servers = data.data?.servers ?? [];
  const running = list.filter((c) => c.state === "running").length;
  return (
    <div className="space-y-4 sm:space-y-6">
      <ServerStrip servers={servers} value={server} onChange={setServer} unit={(n) => t("{n} container|{n} containers", { n })} />
      <Card
        title={t("{n} container|{n} containers", { n: list.length })}
        description={t("{n} running", { n: running })}
        actions={
          <Button size="icon-sm" variant="ghost" title={t("Refresh")} loading={data.isFetching} onClick={() => data.refetch()}>
            <RefreshCw />
          </Button>
        }
      >
        <Toolbar search={<Input className="pl-9" placeholder={t("Name, image, resource…")} value={q} onChange={(e) => setQ(e.target.value)} />}>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <ServerFilter servers={servers} value={server} onChange={setServer} />
            <Select value={state} onChange={(e) => setState(e.target.value as typeof state)} className="min-w-0 sm:w-40">
              <option value="all">{t("All states")}</option>
              <option value="running">{t("Running")}</option>
              <option value="stopped">{t("Stopped")}</option>
            </Select>
          </div>
          <Switch checked={managed} onChange={setManaged} label={t("Only PortDock resources")} />
          <Switch checked={stats} onChange={setStats} label={t("CPU and memory")} />
        </Toolbar>
        <ContainerTable serverId={0} containers={list} showServer />
      </Card>
    </div>
  );
}

interface FleetImage extends DockerImage {
  server_id: number;
  server_name: string;
  in_use: number;
}

function Images({ server, setServer }: { server: number; setServer: (id: number) => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  const [unused, setUnused] = useState(false);
  const data = useQuery({ queryKey: ["fleet", "images"], queryFn: () => api.get<{ servers: FleetServer[]; images: FleetImage[] }>("/fleet/images") });
  const del = useMutation({
    mutationFn: (im: FleetImage) => api.del(`/servers/${im.server_id}/images/${encodeURIComponent(im.id)}`),
    onSuccess: () => {
      toast.success(t("Image removed"));
      qc.invalidateQueries({ queryKey: ["fleet", "images"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data.data?.images ?? []).filter(
      (im) => (!server || im.server_id === server) && (!unused || im.in_use === 0) && (!needle || `${im.repository}:${im.tag} ${im.id}`.toLowerCase().includes(needle)),
    );
  }, [data.data, server, unused, q]);
  if (data.isLoading) return <Loading />;
  const servers = data.data?.servers ?? [];
  return (
    <div className="space-y-4 sm:space-y-6">
      <ServerStrip servers={servers} value={server} onChange={setServer} unit={(n) => t("{n} image|{n} images", { n })} />
      <Card title={t("{n} image|{n} images", { n: list.length })}>
        <Toolbar search={<Input className="pl-9" placeholder={t("Repository, tag…")} value={q} onChange={(e) => setQ(e.target.value)} />}>
          <div className="w-full sm:w-auto">
            <ServerFilter servers={servers} value={server} onChange={setServer} />
          </div>
          <Switch checked={unused} onChange={setUnused} label={t("Only unused")} />
        </Toolbar>
        {list.length === 0 ? (
          <div className="p-4 sm:p-5">
            <Empty compact icon={<Layers />} title={t("No images")} />
          </div>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{t("Repository")}</th>
                <th className="hidden md:table-cell">{t("Tag")}</th>
                <th className="hidden lg:table-cell">{t("Server")}</th>
                <th className="hidden xl:table-cell">ID</th>
                <th className="!text-right">{t("Size")}</th>
                <th className="hidden xl:table-cell">{t("Created")}</th>
                <th className="hidden sm:table-cell">{t("Used by")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((im) => (
                <tr key={`${im.server_id}-${im.id}-${im.repository}-${im.tag}`}>
                  <td className="max-md:w-full max-md:max-w-0 md:max-w-80">
                    <div className="truncate font-mono text-xs" title={im.repository}>
                      {im.repository}
                    </div>
                    <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-subtle lg:hidden">
                      <span className="truncate font-mono md:hidden">{im.tag}</span>
                      <span className="md:hidden">·</span>
                      <Link to={`/servers/${im.server_id}`} className="shrink-0 hover:text-accent">
                        {im.server_name}
                      </Link>
                      {!im.in_use && <span className="shrink-0 text-faint sm:hidden">· {t("unused")}</span>}
                    </div>
                  </td>
                  <td className="hidden max-w-40 truncate font-mono text-xs text-muted md:table-cell">{im.tag}</td>
                  <td className="hidden whitespace-nowrap lg:table-cell">
                    <Link to={`/servers/${im.server_id}`} className="text-[13px] font-medium hover:text-accent">
                      {im.server_name}
                    </Link>
                  </td>
                  <td className="hidden font-mono text-xs text-faint xl:table-cell">{im.id.replace("sha256:", "").slice(0, 12)}</td>
                  <td className="whitespace-nowrap text-right text-xs">{im.size}</td>
                  <td className="hidden whitespace-nowrap text-xs text-muted xl:table-cell">{im.created_at}</td>
                  <td className="hidden text-xs sm:table-cell">{im.in_use ? <Badge tone="success">{t("{n} container|{n} containers", { n: im.in_use })}</Badge> : <span className="text-faint">{t("unused")}</span>}</td>
                  <td className="text-right">
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      title={t("Remove")}
                      onClick={async () => {
                        if (await confirm({ title: t("Remove {name}?", { name: `${im.repository}:${im.tag}` }), description: t("From {server}. Images used by containers can't be removed.", { server: im.server_name }), danger: true, confirmText: t("Remove") }))
                          del.mutate(im);
                      }}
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
    </div>
  );
}

interface FleetVolume extends Volume {
  server_id: number;
  server_name: string;
  resource: FleetResource | null;
}

function Volumes({ server, setServer }: { server: number; setServer: (id: number) => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  const data = useQuery({ queryKey: ["fleet", "volumes"], queryFn: () => api.get<{ servers: FleetServer[]; volumes: FleetVolume[] }>("/fleet/volumes") });
  const del = useMutation({
    mutationFn: (v: FleetVolume) => api.del(`/servers/${v.server_id}/volumes/${encodeURIComponent(v.name)}`),
    onSuccess: () => {
      toast.success(t("Volume removed"));
      qc.invalidateQueries({ queryKey: ["fleet", "volumes"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data.data?.volumes ?? []).filter((v) => (!server || v.server_id === server) && (!needle || `${v.name} ${v.resource?.name ?? ""}`.toLowerCase().includes(needle)));
  }, [data.data, server, q]);
  if (data.isLoading) return <Loading />;
  const servers = data.data?.servers ?? [];
  return (
    <div className="space-y-4 sm:space-y-6">
      <ServerStrip servers={servers} value={server} onChange={setServer} unit={(n) => t("{n} volume|{n} volumes", { n })} />
      <Card title={t("{n} volume|{n} volumes", { n: list.length })}>
        <Toolbar search={<Input className="pl-9" placeholder={t("Name, resource…")} value={q} onChange={(e) => setQ(e.target.value)} />}>
          <div className="w-full sm:w-auto">
            <ServerFilter servers={servers} value={server} onChange={setServer} />
          </div>
        </Toolbar>
        {list.length === 0 ? (
          <div className="p-4 sm:p-5">
            <Empty compact icon={<Boxes />} title={t("No volumes")} />
          </div>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>{t("Name")}</th>
                <th className="hidden lg:table-cell">{t("Server")}</th>
                <th className="hidden md:table-cell">{t("Resource")}</th>
                <th className="hidden lg:table-cell">{t("Driver")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((v) => {
                const resource = v.resource && (
                  <Link to={`/${resourcePath[v.resource.kind]}/${v.resource.id}`} className="hover:text-accent">
                    {v.resource.project} / {v.resource.name}
                  </Link>
                );
                return (
                  <tr key={`${v.server_id}-${v.name}`}>
                    <td className="max-md:w-full max-md:max-w-0 md:max-w-96">
                      <div className="truncate font-mono text-xs" title={v.name}>
                        {v.name}
                      </div>
                      <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-subtle lg:hidden">
                        <Link to={`/servers/${v.server_id}`} className="shrink-0 hover:text-accent">
                          {v.server_name}
                        </Link>
                        {resource && <span className="min-w-0 truncate md:hidden">· {resource}</span>}
                      </div>
                    </td>
                    <td className="hidden whitespace-nowrap lg:table-cell">
                      <Link to={`/servers/${v.server_id}`} className="text-[13px] font-medium hover:text-accent">
                        {v.server_name}
                      </Link>
                    </td>
                    <td className="hidden text-xs md:table-cell">{resource || <span className="text-faint">—</span>}</td>
                    <td className="hidden text-xs text-muted lg:table-cell">{v.driver}</td>
                    <td className="text-right">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title={t("Remove")}
                        onClick={async () => {
                          if (await confirm({ title: t("Remove volume {name}?", { name: v.name }), description: t("Its data is deleted from {server} and can't be recovered.", { server: v.server_name }), danger: true, confirmText: t("Remove"), typeToConfirm: v.name }))
                            del.mutate(v);
                        }}
                      >
                        <Trash2 className="text-danger" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
