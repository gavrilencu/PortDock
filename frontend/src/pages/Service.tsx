import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Boxes, ExternalLink, FileCode, Globe, Info, KeyRound, LayoutGrid, Play, Rocket, RotateCw, Save, Settings2, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { Container, ServiceDetail } from "../lib/types";
import { useLogStream } from "../lib/sse";
import { Button, Card, ErrorBox, Field, IconTile, Input, Loading, PageHeader, StatusBadge, Switch, Tabs, Textarea, useConfirm } from "../components/ui";
import { useUser } from "../components/Layout";
import { ContainerTable } from "../components/ContainerTable";
import { LogViewer } from "../components/LogViewer";
import { EnvEditor } from "../components/EnvEditor";
import { InheritedVariables } from "../components/sharedenv";
import { domainURL, splitList } from "../lib/utils";
import { MetricsPanel } from "../components/metrics";
import { t, tk, tx } from "../lib/i18n";

// Card keeps its header actions beside the title; on phones a long description gets squeezed,
// so there the text takes the whole row and the actions go under it.
const stackHead = "max-sm:[&>header>div:first-child]:basis-full";

type Tab = "overview" | "metrics" | "compose" | "env" | "settings";

const actionDone: Record<string, string> = {
  start: tk("Service started"),
  stop: tk("Service stopped"),
  restart: tk("Service restarted"),
};

export function ServicePage() {
  const id = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "overview";
  const qc = useQueryClient();
  const [streamKey, setStreamKey] = useState(0);
  const { data, isLoading, error } = useQuery({ queryKey: ["service", id], queryFn: () => api.get<ServiceDetail>(`/services/${id}`) });
  const containers = useQuery({ queryKey: ["containers", "service", id], queryFn: () => api.get<Container[]>(`/services/${id}/containers`), refetchInterval: 30_000 });
  const deploying = data?.status === "deploying";
  const stream = useLogStream(deploying || streamKey > 0 ? `/services/${id}/stream?k=${streamKey}` : null);

  const deploy = useMutation({
    mutationFn: () => api.post(`/services/${id}/deploy`),
    onSuccess: () => {
      setStreamKey((k) => k + 1);
      setParams({ tab: "overview" });
    },
    onError: (e) => toast.error(e.message),
  });
  const action = useMutation({
    mutationFn: (a: string) => api.post(`/services/${id}/${a}`),
    onSuccess: (_, a) => {
      toast.success(actionDone[a] ? t(actionDone[a]) : t("Done"));
      qc.invalidateQueries({ queryKey: ["service", id] });
      qc.invalidateQueries({ queryKey: ["containers"] });
    },
    onError: (e) => toast.error(e.message),
  });

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const s = data!;
  const running = s.status === "running" || s.status === "degraded";

  const domains = splitList(s.domain);

  return (
    <>
      <PageHeader
        icon={<Boxes />}
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="min-w-0">{s.name}</span> <StatusBadge status={s.status} />
          </span>
        }
        subtitle={`${s.template === "custom" ? "Docker Compose" : s.template} · ${t("on {server}", { server: s.server_name })}`}
        breadcrumbs={
          <>
            <Link to="/projects">{t("Projects")}</Link>
            <span className="text-faint">/</span>
            <Link to={`/projects/${s.project.id}?env=${s.environment_id}`} className="truncate">{s.project.name}</Link>
            <span className="text-faint">/</span>
            <span className="truncate">{s.environment.name}</span>
            <span className="text-faint">/</span>
            <span className="truncate text-fg">{s.name}</span>
          </>
        }
        actions={
          <>
            {running ? (
              <>
                <Button icon={<RotateCw />} onClick={() => action.mutate("restart")} className="max-sm:flex-1 max-sm:justify-center">
                  {t("Restart")}
                </Button>
                <Button icon={<Square />} onClick={() => action.mutate("stop")} className="max-sm:flex-1 max-sm:justify-center">
                  {t("Stop")}
                </Button>
              </>
            ) : (
              s.status === "stopped" && (containers.data?.length ?? 0) > 0 && (
                <Button icon={<Play />} onClick={() => action.mutate("start")} className="max-sm:flex-1 max-sm:justify-center">
                  {t("Start")}
                </Button>
              )
            )}
            {/* On phones the primary action takes the first row, full width. */}
            <Button variant="primary" icon={<Rocket />} loading={deploy.isPending || deploying} onClick={() => deploy.mutate()} className="max-sm:order-first max-sm:h-11 max-sm:w-full max-sm:justify-center">
              {t("Deploy")}
            </Button>
          </>
        }
      />
      <Tabs
        value={tab}
        onChange={(v) => setParams({ tab: v })}
        tabs={[
          { id: "overview", label: t("Overview"), icon: <LayoutGrid /> },
          { id: "metrics", label: t("Metrics"), icon: <Activity /> },
          { id: "compose", label: "Compose", icon: <FileCode /> },
          { id: "env", label: t("Environment"), icon: <KeyRound /> },
          { id: "settings", label: t("Settings"), icon: <Settings2 /> },
        ]}
      />
      {tab === "overview" && (
        <div className="space-y-4 sm:space-y-6">
          {domains.length > 0 && (
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {domains.map((d) => (
                <a
                  key={d}
                  href={domainURL(d)}
                  target="_blank"
                  rel="noreferrer"
                  className="group flex h-10 min-w-0 items-center gap-2.5 rounded-lg border border-border bg-surface px-3 text-[13px] font-medium shadow-xs transition-colors hover:border-accent/50 hover:text-accent sm:h-9"
                >
                  <Globe className="size-4 shrink-0 text-accent" />
                  <span className="min-w-0 flex-1 truncate">{d}</span>
                  <ExternalLink className="size-3.5 shrink-0 text-faint group-hover:text-accent" />
                </a>
              ))}
            </div>
          )}
          {(stream.lines.length > 0 || deploying) && <LogViewer lines={stream.lines} live={!stream.status} className="h-[50vh] max-h-[420px] min-h-[280px]" filename={`service-${s.id}.log`} />}
          <Card title={t("Containers")}>
            {containers.isLoading ? (
              <div className="p-4 sm:p-5">
                <Loading rows={2} />
              </div>
            ) : containers.error ? (
              <div className="p-4 sm:p-5">
                <ErrorBox error={containers.error} />
              </div>
            ) : (
              <ContainerTable serverId={s.server_id} containers={containers.data ?? []} />
            )}
          </Card>
        </div>
      )}
      {tab === "metrics" && <MetricsPanel scope="service" id={s.id} />}
      {tab === "compose" && <ComposeEditor s={s} onDeploy={() => deploy.mutate()} />}
      {tab === "env" && (
        <div className="space-y-4 sm:space-y-6">
          <div className="flex gap-3 rounded-xl border border-info/25 bg-info-soft px-4 py-3 text-[13px] leading-relaxed text-muted">
            <Info className="mt-0.5 size-4 shrink-0 text-info" />
            <p className="min-w-0">{tx("Variables are available for compose interpolation ({example}) and injected into the exposed service.", { example: <code className="font-mono text-xs text-fg">${"{VAR}"}</code> })}</p>
          </div>
          <EnvEditor owner={`/services/${id}`} />
          <InheritedVariables owner={`/services/${id}`} />
        </div>
      )}
      {tab === "settings" && <ServiceSettings s={s} />}
    </>
  );
}

function ComposeEditor({ s, onDeploy }: { s: ServiceDetail; onDeploy: () => void }) {
  const qc = useQueryClient();
  const [compose, setCompose] = useState(s.compose);
  useEffect(() => setCompose(s.compose), [s.compose]);
  const save = useMutation({
    mutationFn: () => api.patch<ServiceDetail>(`/services/${s.id}`, { ...s, compose }),
    onSuccess: (d) => {
      qc.setQueryData(["service", s.id], d);
      toast.success(t("Compose saved"));
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Card
      className={stackHead}
      title="docker-compose.yml"
      description={t("PortDock adds routing labels and the proxy network automatically via an override file.")}
      actions={
        <>
          <Button size="sm" icon={<Save />} loading={save.isPending} disabled={compose === s.compose} onClick={() => save.mutate()}>
            {t("Save")}
          </Button>
          <Button size="sm" variant="primary" icon={<Rocket />} onClick={() => save.mutateAsync().then(onDeploy)}>
            {t("Save & deploy")}
          </Button>
        </>
      }
    >
      <div className="p-4 sm:p-5">
        <Textarea value={compose} onChange={(e) => setCompose(e.target.value)} className="h-[60vh] max-h-[720px] min-h-[320px]" />
      </div>
    </Card>
  );
}

function ServiceSettings({ s }: { s: ServiceDetail }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const confirm = useConfirm();
  const isAdmin = useUser().role !== "member";
  const [f, setF] = useState({ name: s.name, description: s.description, domain: s.domain, host_access: s.host_access });
  const save = useMutation({
    mutationFn: () => api.patch<ServiceDetail>(`/services/${s.id}`, { ...s, ...f }),
    onSuccess: (d) => {
      qc.setQueryData(["service", s.id], d);
      toast.success(t("Saved — redeploy to apply domain changes"));
    },
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (volumes: boolean) => api.del(`/services/${s.id}?volumes=${volumes}`),
    onSuccess: () => nav(`/projects/${s.project.id}?env=${s.environment_id}`),
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="space-y-4 sm:space-y-6">
      <Card title={t("General")}>
        <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
          <Field label={t("Name")}>
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label={t("Domain")} hint={t("Routed to the service declared in x-portdock.")}>
            <Input value={f.domain} onChange={(e) => setF({ ...f, domain: e.target.value })} />
          </Field>
          <Field label={t("Description")} className="sm:col-span-2">
            <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
          <div className="rounded-xl border border-border bg-surface-2/40 p-4 sm:col-span-2">
            <Switch
              checked={f.host_access}
              disabled={!isAdmin && !f.host_access}
              onChange={(v) => setF({ ...f, host_access: v })}
              label={t("Allow host access from the compose file")}
              description={
                isAdmin
                  ? t("privileged mode, host namespaces, capabilities, devices and bind mounts of server paths (never the Docker socket or the root). Off, the deploy refuses such a compose file.")
                  : t("Only an administrator can allow this.")
              }
            />
          </div>
          <div className="flex justify-end border-t border-border pt-4 sm:col-span-2">
            <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()} className="max-sm:h-11 max-sm:w-full max-sm:justify-center">
              {t("Save")}
            </Button>
          </div>
        </div>
      </Card>
      <Card title={<span className="text-danger">{t("Danger zone")}</span>} className="border-danger/30">
        <div className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <IconTile tone="danger" size="sm">
              <Trash2 />
            </IconTile>
            <p className="min-w-0 pt-1.5 text-[13px] leading-relaxed text-muted">{t("Stop and remove the stack. Volumes can be kept or deleted.")}</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row lg:shrink-0">
            <Button variant="danger" className="max-sm:justify-center" onClick={async () => (await confirm({ title: t("Delete service (keep volumes)?"), danger: true, confirmText: t("Delete") })) && del.mutate(false)}>
              {t("Delete, keep volumes")}
            </Button>
            <Button variant="danger" className="max-sm:justify-center" icon={<Trash2 />} onClick={async () => (await confirm({ title: t("Delete service and volumes?"), danger: true, confirmText: t("Delete everything"), typeToConfirm: s.name })) && del.mutate(true)}>
              {t("Delete with volumes")}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
