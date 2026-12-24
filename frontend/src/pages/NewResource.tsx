import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Boxes, Check, ChevronRight, Container, Database as DatabaseIcon, ExternalLink, FileCode, GitBranch, Server as ServerIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { DatabaseDetail, Engine, Project, Server, ServiceDetail, ServiceTemplate } from "../lib/types";
import { Badge, Button, Card, Field, IconTile, Input, Loading, PageHeader, PasswordInput, Select, StatusDot, Switch, Textarea } from "../components/ui";
import { useUser } from "../components/Layout";
import { useServers } from "../components/shared";
import { AppForm } from "./AppForm";
import { ImageCatalogBrowser, ImageConfigure } from "../components/ImageCatalog";
import { TemplateLogo, TemplateNotes, TemplatePicker, useTemplateDetail } from "../components/servicecatalog";
import type { CatalogImage } from "../lib/types";
import { cn } from "../lib/utils";
import { t, tk } from "../lib/i18n";

type Kind = "git" | "image" | "compose" | "database" | "service";

const kinds: { id: Kind; title: string; text: string; icon: ReactNode }[] = [
  { id: "git", title: tk("Git repository"), text: tk("Import from GitHub, Azure DevOps or any Git URL. Deploy with Docker, Compose, Node, Python, Go, a shell script and more."), icon: <GitBranch /> },
  { id: "image", title: tk("Docker image"), text: tk("Browse 120+ popular images — databases, CMS, AI, monitoring, DevOps — or bring your own."), icon: <Container /> },
  { id: "compose", title: "Docker Compose", text: tk("Deploy a multi-container stack from a compose file in Git."), icon: <FileCode /> },
  { id: "database", title: tk("Database"), text: "PostgreSQL, MySQL, MariaDB, MongoDB, Redis, Valkey, ClickHouse.", icon: <DatabaseIcon /> },
  { id: "service", title: tk("One-click service"), text: tk("Keycloak, Nextcloud, n8n, Gitea, Grafana and 30 more, plus the catalogs your administrators add."), icon: <Boxes /> },
];

/**
 * The server a new resource goes to unless one is chosen. One-click services
 * need Docker. Applications, Compose stacks and databases prefer the servers
 * that publish domains: on an instance set up by the Kubernetes installer the
 * Docker server only builds (it has no proxy), so they go to a cluster, the
 * one named like the environment ("prod" for "production", "test" for "test")
 * when there is one.
 */
function defaultServer(servers: Server[], kind: Kind | null, environment: string): Server | undefined {
  const docker = servers.filter((s) => s.kind !== "kubernetes");
  if (kind === "service") return docker[0] ?? servers[0];
  const clusters = servers.filter((s) => s.kind === "kubernetes");
  if (clusters.length && !docker.some((s) => s.proxy_enabled)) {
    const env = environment.toLowerCase();
    const named = (match: (name: string) => boolean) => (env ? clusters.find((s) => match(s.name.toLowerCase())) : undefined);
    return named((n) => n === env) ?? named((n) => env.startsWith(n)) ?? named((n) => n.startsWith(env)) ?? clusters[0];
  }
  return servers[0];
}

export function NewResourcePage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const project = useQuery({ queryKey: ["project", Number(id)], queryFn: () => api.get<Project>(`/projects/${id}`) });
  const servers = useServers();
  const envId = Number(params.get("env")) || project.data?.environments[0]?.id;
  const [kind, setKind] = useState<Kind | null>(null);
  const [catalogImage, setCatalogImage] = useState<CatalogImage | null>(null);
  const [engine, setEngine] = useState<string | undefined>();
  const [serverId, setServerId] = useState<number | null>(null);
  const envName = project.data?.environments.find((e) => e.id === envId)?.name ?? "";
  const server = serverId ?? defaultServer(servers.data ?? [], kind, envName)?.id ?? 0;

  if (project.isLoading || servers.isLoading) return <Loading />;
  const p = project.data!;

  const chosen = kinds.find((k) => k.id === kind);
  const target = servers.data!.find((s) => s.id === server);
  const back = () => (setKind(null), setCatalogImage(null));

  return (
    <>
      <PageHeader
        title={t("New resource")}
        subtitle={t("in {project} / {environment}", { project: p.name, environment: p.environments.find((e) => e.id === envId)?.name ?? "" })}
        breadcrumbs={
          <>
            <Link to="/projects">{t("Projects")}</Link>
            <span className="text-faint">/</span>
            <Link to={`/projects/${p.id}?env=${envId}`} className="truncate">{p.name}</Link>
            <span className="text-faint">/</span>
            <span className="text-fg">{t("New")}</span>
          </>
        }
      />
      <Steps configuring={!!kind} onBack={back} />
      {!chosen ? (
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
          {kinds.map((k) => (
            <button
              key={k.id}
              onClick={() => setKind(k.id)}
              className="group flex items-start gap-4 rounded-xl border border-border bg-surface p-4 text-left shadow-card transition-[border,background,box-shadow] hover:border-accent/60 hover:bg-accent-soft/40 focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] sm:flex-col sm:p-5"
            >
              <IconTile size="lg">{k.icon}</IconTile>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.01em]">
                  {t(k.title)}
                  <ChevronRight className="ml-auto size-4 shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
                </div>
                <p className="mt-1 text-[13px] leading-relaxed text-subtle">{t(k.text)}</p>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-4 sm:space-y-6">
          {/* The chosen type, shown as the selected card of the first step. */}
          <div className="flex flex-col gap-3 rounded-xl border border-accent bg-accent-soft p-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
            <div className="flex min-w-0 flex-1 items-start gap-3.5">
              <IconTile className="bg-surface">{chosen.icon}</IconTile>
              <div className="min-w-0">
                <div className="text-[15px] font-semibold tracking-[-0.01em]">{t(chosen.title)}</div>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">{t(chosen.text)}</p>
              </div>
            </div>
            <Button icon={<ArrowLeft />} onClick={back} className="max-sm:w-full max-sm:justify-center">
              {t("Choose another type")}
            </Button>
          </div>
          <Card title={t("Destination server")} description={t("Where the resource will run.")}>
            <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-5">
              <IconTile tone="neutral" className="hidden sm:flex">
                <ServerIcon />
              </IconTile>
              <Select value={server} onChange={(e) => setServerId(Number(e.target.value))} className="sm:max-w-md">
                {servers.data!.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.is_local ? t("(this machine)") : `(${s.host})`} — {s.status}
                  </option>
                ))}
              </Select>
              {target && (
                <span className="flex min-w-0 items-center gap-2 text-xs text-subtle">
                  <StatusDot status={target.status} />
                  <span className="truncate font-mono">{target.host}</span>
                </span>
              )}
            </div>
          </Card>
          {(kind === "git" || kind === "compose") && <AppForm kind={kind} envId={envId!} serverId={server} onCreated={(a) => nav(`/applications/${a.id}`)} />}
          {kind === "image" &&
            (catalogImage ? (
              <ImageConfigure
                key={catalogImage.id}
                image={catalogImage}
                envId={envId!}
                serverId={server}
                onBack={() => setCatalogImage(null)}
                onCreated={(a) => nav(`/applications/${a.id}`)}
                onManaged={(e) => {
                  setEngine(e);
                  setCatalogImage(null);
                  setKind("database");
                }}
              />
            ) : (
              <ImageCatalogBrowser onSelect={setCatalogImage} />
            ))}
          {kind === "database" && <DatabaseForm envId={envId!} serverId={server} initialEngine={engine} onCreated={(d) => nav(`/databases/${d.id}`)} />}
          {kind === "service" && <ServiceForm envId={envId!} serverId={server} onCreated={(s, tab) => nav(`/services/${s.id}${tab ? `?tab=${tab}` : ""}`)} />}
        </div>
      )}
    </>
  );
}

/** The three steps of the wizard: the type first, then the server and the configuration on one page. */
function Steps({ configuring, onBack }: { configuring: boolean; onBack: () => void }) {
  const steps = [t("Type"), t("Server"), t("Configuration")];
  return (
    <ol className="mb-4 flex items-center gap-2 text-[13px] sm:mb-6 sm:gap-3">
      {steps.map((label, i) => {
        const done = configuring && i === 0;
        const active = configuring ? i > 0 : i === 0;
        const mark = (
          <>
            <span
              className={cn(
                "tabular flex size-6 shrink-0 items-center justify-center rounded-full text-2xs font-semibold",
                done ? "bg-accent text-accent-fg" : active ? "bg-accent-soft text-accent ring-1 ring-inset ring-accent/30" : "bg-surface-3 text-subtle",
              )}
            >
              {done ? <Check className="size-3.5" /> : i + 1}
            </span>
            <span className={cn("truncate font-medium", active || done ? "text-fg" : "text-subtle")}>{label}</span>
          </>
        );
        return (
          <li key={label} className="flex min-w-0 items-center gap-2 sm:gap-3">
            {i > 0 && <span className={cn("h-px w-4 shrink-0 sm:w-10", configuring ? "bg-accent/50" : "bg-border-strong")} />}
            {done ? (
              <button type="button" onClick={onBack} className="flex min-h-8 min-w-0 items-center gap-2 rounded-md hover:text-accent">
                {mark}
              </button>
            ) : (
              <span className="flex min-h-8 min-w-0 items-center gap-2">{mark}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function DatabaseForm({ envId, serverId, onCreated, initialEngine }: { envId: number; serverId: number; onCreated: (d: DatabaseDetail) => void; initialEngine?: string }) {
  const engines = useQuery({ queryKey: ["engines"], queryFn: () => api.get<Engine[]>("/database-engines") });
  const [engine, setEngine] = useState(initialEngine ?? "postgres");
  const [f, setF] = useState({ name: "", image: "", username: "", database_name: "", password: "", public_port: 0 });
  const eng = engines.data?.find((e) => e.id === engine);
  const create = useMutation({
    mutationFn: () => api.post<DatabaseDetail>("/databases", { ...f, engine, environment_id: envId, server_id: serverId, name: f.name || engine }),
    onSuccess: (d) => {
      toast.success(t("{name} is starting", { name: d.name }));
      onCreated(d);
    },
    onError: (e) => toast.error(e.message),
  });
  if (engines.isLoading) return <Loading />;
  return (
    <Card title={t("Database")}>
      <div className="space-y-5 p-4 sm:p-5">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3 xl:grid-cols-7">
          {engines.data!.map((e) => {
            const selected = engine === e.id;
            return (
              <button
                key={e.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setEngine(e.id)}
                className={cn(
                  "flex min-h-12 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] sm:flex-col sm:gap-2 sm:py-4 sm:text-center",
                  selected ? "border-accent bg-accent-soft" : "border-border bg-surface hover:border-border-strong hover:bg-surface-2/60",
                )}
              >
                <DatabaseIcon className={cn("size-5 shrink-0", selected ? "text-accent" : "text-subtle")} />
                <span className={cn("min-w-0 truncate text-[13px] font-medium", selected && "text-accent")}>{e.name}</span>
              </button>
            );
          })}
        </div>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Field label={t("Name")}>
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={engine} />
          </Field>
          <Field label={t("Image")} hint={t("Default: {image}", { image: eng?.default_image ?? "" })}>
            <Input className="font-mono text-xs" value={f.image} onChange={(e) => setF({ ...f, image: e.target.value })} placeholder={eng?.default_image} />
          </Field>
          {eng?.has_user && (
            <Field label={t("Username")} hint={t("Leave empty for the default.")}>
              <Input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
            </Field>
          )}
          {eng?.has_database && (
            <Field label={t("Database name")} hint={t("Derived from the name when empty.")}>
              <Input value={f.database_name} onChange={(e) => setF({ ...f, database_name: e.target.value })} />
            </Field>
          )}
          <Field label={t("Password")} hint={t("A strong password is generated when empty.")}>
            <PasswordInput value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          </Field>
          <Field label={t("Public port")} hint={t("Expose on the host (0 = internal network only).")}>
            <Input type="number" value={f.public_port} onChange={(e) => setF({ ...f, public_port: Number(e.target.value) })} />
          </Field>
          <div className="flex justify-end border-t border-border pt-4 sm:col-span-2">
            <Button type="submit" variant="primary" loading={create.isPending} className="max-sm:h-11 max-sm:w-full max-sm:justify-center">
              {t("Create {name}", { name: eng?.name ?? "" })}
            </Button>
          </div>
        </form>
      </div>
    </Card>
  );
}

function ServiceForm({ envId, serverId, onCreated }: { envId: number; serverId: number; onCreated: (s: ServiceDetail, tab?: string) => void }) {
  const [tpl, setTpl] = useState<ServiceTemplate | null>(null);
  const [custom, setCustom] = useState(false);
  const [f, setF] = useState({ name: "", domain: "", compose: "", host_access: false });
  const isAdmin = useUser().role !== "member";
  const detail = useTemplateDetail(tpl?.key);
  const full = detail.data?.template;
  // Variables the template needs first: create the service, then set them.
  const needsEnv = !custom && (full?.required ?? []).length > 0;

  const create = useMutation({
    mutationFn: () =>
      api.post<ServiceDetail>("/services", {
        environment_id: envId,
        server_id: serverId,
        template: custom ? "custom" : tpl!.key,
        name: f.name || (custom ? "stack" : tpl!.name),
        domain: f.domain,
        compose: custom ? f.compose : undefined,
        host_access: (custom || !!tpl?.host_access) && f.host_access,
        deploy: !needsEnv,
      }),
    onSuccess: (s) => {
      if (needsEnv) {
        toast.success(t("{name} is created", { name: s.name }), { description: t("Set {names}, then deploy it.", { names: full!.required!.join(", ") }) });
        onCreated(s, "env");
        return;
      }
      toast.success(t("{name} is deploying", { name: s.name }));
      onCreated(s);
    },
    onError: (e) => toast.error(e.message),
  });

  if (!tpl && !custom)
    return (
      <Card
        title={t("Choose a service")}
        actions={
          <Button size="sm" onClick={() => setCustom(true)} icon={<FileCode />}>
            {t("Custom compose")}
          </Button>
        }
      >
        <div className="p-4 sm:p-5">
          <TemplatePicker onPick={(x) => (setTpl(x), setF({ name: "", domain: "", compose: "", host_access: false }))} />
        </div>
      </Card>
    );

  const hostSwitch = isAdmin && (custom || !!tpl?.host_access);
  return (
    <Card
      className="max-sm:[&>header>div:first-child]:basis-full"
      title={
        custom ? (
          t("Custom Docker Compose")
        ) : (
          <span className="flex min-w-0 flex-wrap items-center gap-2.5">
            <TemplateLogo tpl={tpl!} size="size-7" />
            <span className="min-w-0 truncate">{tpl!.name}</span>
            {tpl!.source && <Badge tone="info">{tpl!.source}</Badge>}
          </span>
        )
      }
      description={custom ? t("Add {code} to choose which service receives the domain.", { code: "`x-portdock: {service, port}`" }) : tpl!.description}
      actions={
        <>
          {!custom && tpl!.website && (
            <a href={tpl!.website} target="_blank" rel="noreferrer">
              <Button size="sm" variant="ghost" icon={<ExternalLink />}>
                {t("Website")}
              </Button>
            </a>
          )}
          <Button size="sm" onClick={() => (setTpl(null), setCustom(false))}>
            {t("Change")}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label={t("Name")}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={custom ? "stack" : tpl!.name} />
        </Field>
        {(custom || tpl!.service) && (
          <Field label={t("Domain")} hint={t("Credentials and URLs in the template are generated for this domain.")}>
            <Input value={f.domain} onChange={(e) => setF({ ...f, domain: e.target.value })} placeholder="service.example.com" />
          </Field>
        )}
        {!custom && full && <TemplateNotes tpl={full} issues={detail.data!.issues} />}
        <div className="min-w-0 sm:col-span-2">
          <Field label="docker-compose.yml">
            {custom ? (
              <Textarea rows={16} value={f.compose} onChange={(e) => setF({ ...f, compose: e.target.value })} placeholder={"x-portdock:\n  service: web\n  port: 80\nservices:\n  web:\n    image: nginx:alpine"} />
            ) : detail.isLoading ? (
              <Loading rows={4} />
            ) : (
              <Textarea rows={14} value={full?.compose ?? ""} readOnly className="bg-surface-2/60 text-xs text-muted" />
            )}
          </Field>
        </div>
        {hostSwitch && (
          <div className="rounded-xl border border-border bg-surface-2/40 p-4 sm:col-span-2">
            <Switch
              checked={f.host_access}
              onChange={(v) => setF({ ...f, host_access: v })}
              label={t("Allow host access from the compose file")}
              description={t("privileged mode, host namespaces, capabilities, devices and bind mounts of server paths (never the Docker socket or the root). Off, the deploy refuses such a compose file.")}
            />
          </div>
        )}
        <div className="flex justify-end border-t border-border pt-4 sm:col-span-2">
          <Button type="submit" variant="primary" loading={create.isPending} disabled={!custom && !full} className="max-sm:h-11 max-sm:w-full max-sm:justify-center">
            {needsEnv ? t("Create service") : t("Deploy service")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
