import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BookOpen, ExternalLink, FileUp, Info, Library, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { ServiceTemplate, TemplateCatalog, TemplateIssue } from "../lib/types";
import { t } from "../lib/i18n";
import { cn, timeAgo } from "../lib/utils";
import { Badge, Button, Card, Empty, Field, IconTile, Input, Loading, Modal, Select, Switch, Textarea, useConfirm } from "./ui";

// Card keeps its header actions beside the title; on phones a long description gets squeezed,
// so there the text takes the whole row and the actions go under it.
const stackHead = "max-sm:[&>header>div:first-child]:basis-full";

// The service template picker of New resource → Service, and the catalogs
// administrators add (Settings → Service catalogs).

export const COMMUNITY_CATALOG = "https://raw.githubusercontent.com/gavrilencu/PortDock/main/backend/internal/templates/services/catalog.json";
export const COOLIFY_CATALOG = "https://raw.githubusercontent.com/coollabsio/coolify/v4.x/templates/service-templates.json";

/** TemplateLogo shows a template's logo, or its initials. */
export function TemplateLogo({ tpl, size = "size-10" }: { tpl: Pick<ServiceTemplate, "name" | "logo">; size?: string }) {
  const [broken, setBroken] = useState(false);
  if (tpl.logo && !broken)
    return <img src={tpl.logo} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={`${size} shrink-0 rounded-lg bg-surface-2 object-contain p-1 ring-1 ring-inset ring-border`} />;
  const initials = tpl.name.replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  return <span className={`${size} flex shrink-0 items-center justify-center rounded-lg bg-accent-soft text-xs font-semibold text-accent ring-1 ring-inset ring-accent/15`}>{initials}</span>;
}

/** TemplatePicker lists the templates, with search and filters by category and catalog. */
export function TemplatePicker({ onPick }: { onPick: (tpl: ServiceTemplate) => void }) {
  const tpls = useQuery({ queryKey: ["service-templates"], queryFn: () => api.get<ServiceTemplate[]>("/service-templates") });
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [source, setSource] = useState("");
  const all = tpls.data ?? [];
  const categories = useMemo(() => [...new Set(all.map((x) => x.category))].sort(), [all]);
  const sources = useMemo(() => [...new Set(all.map((x) => x.source ?? ""))], [all]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter(
      (x) =>
        (!category || x.category === category) &&
        (source === "" || (x.source ?? "-") === source) &&
        (!needle || `${x.name} ${x.category} ${x.description} ${(x.tags ?? []).join(" ")}`.toLowerCase().includes(needle)),
    );
  }, [all, q, category, source]);
  if (tpls.isLoading) return <Loading />;
  const shown = list.slice(0, 120);
  return (
    <div>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative w-full sm:max-w-sm sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <Input className="pl-9" placeholder={t("Search {n} services…", { n: all.length })} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select className="sm:w-56" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">{t("All categories")}</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        {sources.length > 1 && (
          <Select className="sm:w-48" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">{t("All catalogs")}</option>
            <option value="-">{t("Built in")}</option>
            {sources
              .filter(Boolean)
              .map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
          </Select>
        )}
      </div>
      {shown.length === 0 ? (
        <Empty compact icon={<Search />} title={t("No service matches")} description={t("Try another word, or write a custom compose file.")} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((x) => (
            <button
              key={x.key}
              onClick={() => onPick(x)}
              className="flex flex-col items-stretch rounded-xl border border-border bg-surface p-4 text-left transition-[border,background,box-shadow] hover:border-accent/60 hover:bg-accent-soft/40 focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]"
            >
              <div className="flex items-center gap-3">
                <TemplateLogo tpl={x} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold">{x.name}</span>
                    {x.host_access && (
                      <span title={t("Needs host access")} className="shrink-0">
                        <AlertTriangle className="size-3.5 text-warning" />
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Badge className="max-w-full">
                      <span className="truncate">{x.category}</span>
                    </Badge>
                    {x.source && <Badge tone="info">{x.source}</Badge>}
                  </div>
                </div>
              </div>
              <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-muted">{x.description}</p>
            </button>
          ))}
        </div>
      )}
      {list.length > shown.length && <p className="mt-3 text-xs text-subtle">{t("{n} more: refine the search.", { n: list.length - shown.length })}</p>}
    </div>
  );
}

/** useTemplateDetail loads a template's compose file and what the linter says. */
export function useTemplateDetail(key?: string) {
  return useQuery({
    queryKey: ["service-template", key],
    queryFn: () => api.get<{ template: ServiceTemplate; issues: TemplateIssue[] }>(`/service-templates/${key}`),
    enabled: !!key,
  });
}

/** TemplateNotes shows what to know before deploying a template. */
export function TemplateNotes({ tpl, issues }: { tpl: ServiceTemplate; issues: TemplateIssue[] }) {
  const errors = issues.filter((i) => i.error && !i.text.startsWith("needs host access"));
  const notes = tpl.notes ?? [];
  if (!tpl.source && !tpl.host_access && !(tpl.required ?? []).length && !notes.length && !errors.length && tpl.service) return null;
  const line = "flex items-start gap-2.5";
  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-surface-2/50 px-4 py-3 text-xs leading-relaxed text-muted md:col-span-2 sm:col-span-2">
      {tpl.source && (
        <p className={line}>
          <Library className="mt-0.5 size-3.5 shrink-0 text-subtle" />
          {t("From the {source} catalog: review the compose file before deploying it.", { source: tpl.source })}
        </p>
      )}
      {!tpl.service && (
        <p className={line}>
          <Info className="mt-0.5 size-3.5 shrink-0 text-info" />
          {t("No public address: the service runs without a domain.")}
        </p>
      )}
      {tpl.host_access && (
        <p className={`${line} text-warning`}>
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          {t("The compose file needs host access (server paths, privileged mode, devices…), which only an administrator can allow. A template that mounts the Docker socket cannot be deployed.")}
        </p>
      )}
      {(tpl.required ?? []).length > 0 && (
        <p className={line}>
          <Info className="mt-0.5 size-3.5 shrink-0 text-info" />
          <span className="min-w-0 break-words">{t("Set these variables in the service's Environment tab before deploying it: {names}. The service is created without starting.", { names: tpl.required!.join(", ") })}</span>
        </p>
      )}
      {[...notes, ...errors.map((e) => e.text)].map((n) => (
        <p key={n} className={line}>
          <Info className="mt-0.5 size-3.5 shrink-0 text-info" />
          <span className="min-w-0 break-words">{n}</span>
        </p>
      ))}
    </div>
  );
}

// ---- Settings → Service catalogs ----

type CatalogForm = { id?: number; name: string; url: string; content: string; format: TemplateCatalog["format"]; mode: "url" | "upload" };

function CatalogModal({ initial, onClose }: { initial: CatalogForm | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<CatalogForm>({ name: "", url: "", content: "", format: "auto", mode: "url" });
  useEffect(() => {
    if (initial) setF(initial);
  }, [initial]);
  const editing = !!f.id;
  const save = useMutation({
    mutationFn: () => {
      const body = { name: f.name, format: f.format, url: f.mode === "url" ? f.url : "", content: f.mode === "upload" ? f.content : "" };
      return editing ? api.patch<TemplateCatalog>(`/template-catalogs/${f.id}`, body) : api.post<TemplateCatalog>("/template-catalogs", body);
    },
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ["template-catalogs"] });
      qc.invalidateQueries({ queryKey: ["service-templates"] });
      toast.success(t("{n} template from {name}|{n} templates from {name}", { n: c.count, name: c.name }), c.skipped.length ? { description: t("{n} skipped", { n: c.skipped.length }) } : undefined);
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Modal
      open={!!initial}
      onClose={onClose}
      size="lg"
      title={editing ? t("Edit {name}", { name: f.name }) : t("Add a service catalog")}
      description={t("A catalog brings more one-click services: the PortDock community catalog, Coolify's templates (converted automatically) or your own, from a URL or a file.")}
      footer={
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
          {editing ? t("Save changes") : t("Add catalog")}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!editing && (
          <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
            {[
              { name: "community", url: COMMUNITY_CATALOG, format: "portdock" as const, label: t("PortDock community catalog"), icon: <BookOpen /> },
              { name: "coolify", url: COOLIFY_CATALOG, format: "coolify" as const, label: t("Coolify templates"), icon: <Library /> },
            ].map((p) => {
              const selected = f.mode === "url" && f.url === p.url;
              return (
                <button
                  key={p.name}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setF({ ...f, name: p.name, url: p.url, format: p.format, mode: "url" })}
                  className={cn(
                    "flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-[13px] font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]",
                    selected ? "border-accent bg-accent-soft text-accent" : "border-border bg-surface hover:border-border-strong hover:bg-surface-2/60",
                  )}
                >
                  <IconTile size="sm" tone={selected ? "accent" : "neutral"}>
                    {p.icon}
                  </IconTile>
                  <span className="min-w-0">{p.label}</span>
                </button>
              );
            })}
          </div>
        )}
        <Field label={t("Name")} hint={t("Prefixes the templates' keys, e.g. community/n8n.")}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} placeholder="community" className="font-mono text-xs" />
        </Field>
        <Field label={t("Format")}>
          <Select value={f.format} onChange={(e) => setF({ ...f, format: e.target.value as CatalogForm["format"] })}>
            <option value="auto">{t("Detect")}</option>
            <option value="portdock">PortDock</option>
            <option value="coolify">Coolify (service-templates.json)</option>
          </Select>
        </Field>
        <Field label={t("Source")} className="sm:col-span-2">
          <Select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value as CatalogForm["mode"] })} className="sm:w-64">
            <option value="url">{t("A URL, refreshed daily")}</option>
            <option value="upload">{t("An uploaded file")}</option>
          </Select>
        </Field>
        {f.mode === "url" ? (
          <Field label="URL" hint={t("Downloaded through the corporate proxy when one is set; an internal mirror (Nexus, Artifactory, Git server) works for networks without internet.")} className="sm:col-span-2">
            <Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://…/catalog.json" className="font-mono text-xs" />
          </Field>
        ) : (
          <Field label={t("Catalog file")} hint={t("A catalog (pdctl template bundle), a single template, or Coolify's service-templates.json.")} className="sm:col-span-2">
            <div className="space-y-2">
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-3.5 text-[13px] font-medium shadow-xs transition-colors hover:border-border-strong hover:bg-surface-2">
                <FileUp className="size-4" />
                {t("Choose a file")}
                <input
                  type="file"
                  accept=".json,.yml,.yaml"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) setF({ ...f, content: await file.text(), name: f.name || file.name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9-]/g, "-") });
                  }}
                />
              </label>
              <Textarea value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} rows={5} className="text-2xs" placeholder='{"version": 1, "templates": [...]}' />
            </div>
          </Field>
        )}
        <div className="flex gap-2.5 rounded-xl border border-warning/25 bg-warning-soft px-4 py-3 text-xs leading-relaxed text-muted sm:col-span-2">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
          <p className="min-w-0">{t("Templates are compose files written by others: they deploy like a custom compose file, without host access unless an administrator allows it, and the Docker socket is never mounted. Review a template before deploying it.")}</p>
        </div>
      </div>
    </Modal>
  );
}

export function CatalogsSettings() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [edit, setEdit] = useState<CatalogForm | null>(null);
  const [skippedOf, setSkippedOf] = useState<TemplateCatalog | null>(null);
  const cats = useQuery({ queryKey: ["template-catalogs"], queryFn: () => api.get<TemplateCatalog[]>("/template-catalogs") });
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["template-catalogs"] });
    qc.invalidateQueries({ queryKey: ["service-templates"] });
  };
  const refresh = useMutation({
    mutationFn: (id: number) => api.post<TemplateCatalog>(`/template-catalogs/${id}/refresh`),
    onSuccess: (c) => {
      invalidate();
      toast.success(t("{n} template from {name}|{n} templates from {name}", { n: c.count, name: c.name }));
    },
    onError: (e) => {
      invalidate();
      toast.error(e.message);
    },
  });
  const toggle = useMutation({
    mutationFn: (c: TemplateCatalog) => api.patch(`/template-catalogs/${c.id}`, { enabled: !c.enabled }),
    onSuccess: invalidate,
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/template-catalogs/${id}`),
    onSuccess: () => {
      invalidate();
      toast.success(t("Catalog removed"));
    },
    onError: (e) => toast.error(e.message),
  });
  if (cats.isLoading) return <Loading />;
  const list = cats.data ?? [];
  const add = () => setEdit({ name: "", url: "", content: "", format: "auto", mode: "url" });
  return (
    <div className="space-y-4 sm:space-y-6">
      <Card
        className={stackHead}
        title={t("Service catalogs")}
        description={t("More one-click services on top of the built-in ones. Catalogs from a URL are refreshed every day, so new templates arrive without updating PortDock.")}
        actions={
          list.length > 0 && (
            <Button size="sm" variant="primary" icon={<Plus />} onClick={add}>
              {t("Add catalog")}
            </Button>
          )
        }
      >
        {list.length === 0 ? (
          <div className="p-4 sm:p-5">
            <Empty
              compact
              icon={<Library />}
              title={t("No catalogs")}
              description={t("Add the PortDock community catalog, Coolify's 300+ templates or a catalog of your own.")}
              action={
                <Button variant="primary" icon={<Plus />} onClick={add}>
                  {t("Add catalog")}
                </Button>
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-border">
            {list.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 sm:px-5">
                <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
                  <IconTile tone={c.fetch_error ? "danger" : c.enabled ? "accent" : "neutral"}>
                    <Library />
                  </IconTile>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-[13px] font-semibold">{c.name}</div>
                    <div className="truncate font-mono text-2xs text-subtle">{c.upload ? t("uploaded file") : c.url}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
                      <span>
                        {t("Templates")} <span className="tabular font-medium text-fg">{c.count}</span>
                      </span>
                      {c.skipped.length > 0 && (
                        <button className="font-medium text-accent underline-offset-2 hover:underline" onClick={() => setSkippedOf(c)}>
                          {t("{n} skipped", { n: c.skipped.length })}
                        </button>
                      )}
                      {!c.fetch_error && (
                        <span>
                          {t("Updated")} {c.fetched_at ? timeAgo(c.fetched_at) : "—"}
                        </span>
                      )}
                    </div>
                    {c.fetch_error && <div className="mt-1.5 break-words text-xs leading-relaxed text-danger">{c.fetch_error}</div>}
                  </div>
                </div>
                <div className="ml-auto flex items-center gap-1 max-sm:w-full max-sm:pl-[52px]">
                  <div className="mr-2 max-sm:mr-auto">
                    <Switch checked={c.enabled} onChange={() => toggle.mutate(c)} label={<span className="font-normal text-muted">{t("Enabled")}</span>} />
                  </div>
                  {!c.upload && (
                    <Button size="icon-sm" variant="ghost" title={t("Refresh")} aria-label={t("Refresh")} loading={refresh.isPending && refresh.variables === c.id} onClick={() => refresh.mutate(c.id)}>
                      {!(refresh.isPending && refresh.variables === c.id) && <RefreshCw />}
                    </Button>
                  )}
                  {!c.upload && (
                    <a href={c.url} target="_blank" rel="noreferrer" title={t("Open")} aria-label={t("Open")}>
                      <Button size="icon-sm" variant="ghost" tabIndex={-1}>
                        <ExternalLink />
                      </Button>
                    </a>
                  )}
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title={t("Delete")}
                    aria-label={t("Delete")}
                    onClick={async () => {
                      if (await confirm({ title: t("Remove {name}?", { name: c.name }), description: t("Its templates leave the picker. Services already created from them keep running."), danger: true, confirmText: t("Remove") })) del.mutate(c.id);
                    }}
                  >
                    <Trash2 className="text-danger" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title={t("Write a template")}>
        <div className="space-y-3 p-4 text-[13px] leading-relaxed text-muted sm:p-5">
          <p>{t("A template is a docker-compose file whose x-portdock block describes it and names the public service. Placeholders such as ${PORTDOCK_PASSWORD_DB} or ${PORTDOCK_URL} are filled in when a service is created.")}</p>
          <pre className="scroll-subtle overflow-x-auto dark rounded-lg border border-border bg-log p-4 font-mono text-xs leading-relaxed text-fg">{`x-portdock:
  name: Uptime Kuma
  description: Self-hosted uptime monitoring with status pages.
  category: Monitoring & Observability
  website: https://uptime.kuma.pet
  tags: [monitoring, uptime]
  service: uptime-kuma
  port: 3001
services:
  uptime-kuma:
    image: louislam/uptime-kuma:2
    restart: unless-stopped
    volumes:
      - data:/app/data
volumes:
  data:`}</pre>
          <p>{t("Check it with pdctl template lint, bundle a directory into a catalog with pdctl template bundle, and propose it to the community catalog with a pull request (backend/internal/templates/services).")}</p>
        </div>
      </Card>
      <CatalogModal initial={edit} onClose={() => setEdit(null)} />
      <Modal open={!!skippedOf} onClose={() => setSkippedOf(null)} size="lg" title={t("Skipped templates of {name}", { name: skippedOf?.name ?? "" })}>
        <div className="max-h-[60vh] divide-y divide-border overflow-y-auto rounded-xl border border-border sm:max-h-96">
          {(skippedOf?.skipped ?? []).map((s) => (
            <div key={s.slug} className="flex flex-col gap-0.5 px-3.5 py-2.5 text-xs sm:flex-row sm:gap-4">
              <span className="shrink-0 font-mono font-medium sm:w-44 sm:truncate">{s.slug}</span>
              <span className="min-w-0 break-words text-muted">{s.reason}</span>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
