import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Braces, ChevronRight, ExternalLink, FolderKanban, Globe, Lock, MoreHorizontal, Pencil, Plus, Search, Server as ServerIcon, Shield, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { EnvironmentResources, Project, ServerRef } from "../lib/types";
import { Badge, Button, Card, Empty, ErrorBox, Field, IconTile, Input, Loading, Menu, MenuItem, MenuSeparator, Modal, PageHeader, SegmentedControl, StatusBadge, Tabs, useConfirm } from "../components/ui";
import { ResourceIcon } from "../components/shared";
import { ProtectedBadge, RoleBadge } from "../components/access";
import { EnvironmentSettingsModal, MembersModal } from "../components/projectAccess";
import { SharedVariablesModal } from "../components/sharedenv";
import { cn, domainURL, splitList, timeAgo } from "../lib/utils";
import { t, tk } from "../lib/i18n";

type Kind = "application" | "database" | "service";

const kindLabel: Record<Kind, string> = { application: tk("Application"), database: tk("Database"), service: tk("Service") };
const kindTone = { application: "accent", database: "info", service: "success" } as const;

interface Item {
  kind: Kind;
  id: number;
  name: string;
  status: string;
  source: string;
  detail: string;
  domains: string[];
  updated: string;
  to: string;
}

/**
 * One resource of the environment: what it is and its status first, then where
 * it comes from, where it runs and its address. The whole row opens it.
 */
function ResourceRow({ it, servers, onOpen }: { it: Item; servers: ServerRef[]; onOpen: () => void }) {
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen()}
      className="group flex cursor-pointer items-start gap-3 px-4 py-3.5 transition-colors hover:bg-surface-2/60 focus-visible:bg-surface-2/60 sm:gap-4 sm:px-5 lg:items-center"
    >
      <IconTile tone={kindTone[it.kind]}>
        <ResourceIcon kind={it.kind} className="" />
      </IconTile>
      <div className="min-w-0 flex-1 lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1fr)] lg:items-center lg:gap-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="min-w-0 truncate text-sm font-semibold tracking-[-0.01em]">{it.name}</span>
            <StatusBadge status={it.status} className="ml-auto shrink-0 lg:hidden" />
          </div>
          <div className="mt-0.5 truncate text-xs text-subtle">
            {t(kindLabel[it.kind])} · {it.detail}
            <span className="lg:hidden"> · {timeAgo(it.updated)}</span>
          </div>
        </div>
        <div className="mt-2 min-w-0 lg:mt-0">
          <div className="truncate font-mono text-xs text-muted">{it.source}</div>
          {servers.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {servers.map((s) => (
                <Badge key={s.id} tone={s.status === "reachable" ? "neutral" : "warning"}>
                  <ServerIcon />
                  {s.name}
                </Badge>
              ))}
            </div>
          )}
        </div>
        <div className={cn("min-w-0 text-[13px] lg:mt-0", it.domains.length ? "mt-2" : "hidden lg:block")}>
          {it.domains.length ? (
            <a href={domainURL(it.domains[0])} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex min-h-6 max-w-full items-center gap-1.5 text-muted transition-colors hover:text-accent">
              <Globe className="size-3.5 shrink-0 text-faint" />
              <span className="truncate">{it.domains[0].replace(/^https?:\/\//, "")}</span>
              <ExternalLink className="size-3 shrink-0 text-faint" />
              {it.domains.length > 1 && <span className="shrink-0 text-xs text-faint">+{it.domains.length - 1}</span>}
            </a>
          ) : (
            <span className="text-faint">—</span>
          )}
        </div>
      </div>
      <div className="hidden w-32 shrink-0 flex-col items-end gap-1 lg:flex">
        <StatusBadge status={it.status} />
        <span className="tabular text-xs text-subtle">{timeAgo(it.updated)}</span>
      </div>
      <ChevronRight className="hidden size-4 shrink-0 text-faint transition-transform group-hover:translate-x-0.5 lg:block" />
    </div>
  );
}

export function ProjectPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const nav = useNavigate();
  const confirm = useConfirm();
  const project = useQuery({ queryKey: ["project", Number(id)], queryFn: () => api.get<Project>(`/projects/${id}`) });
  const envs = project.data?.environments ?? [];
  const envId = Number(params.get("env")) || envs[0]?.id;
  const resources = useQuery({
    queryKey: ["env-resources", envId],
    queryFn: () => api.get<EnvironmentResources>(`/environments/${envId}/resources`),
    enabled: !!envId,
  });
  const [newEnv, setNewEnv] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ name: string; description: string } | null>(null);
  const [kind, setKind] = useState<"all" | Kind>("all");
  const [membersOpen, setMembersOpen] = useState(false);
  const [envSettings, setEnvSettings] = useState<number | null>(null);
  const [q, setQ] = useState("");

  const createEnv = useMutation({
    mutationFn: (name: string) => api.post<{ id: number }>(`/projects/${id}/environments`, { name }),
    onSuccess: (e) => {
      qc.invalidateQueries({ queryKey: ["project", Number(id)] });
      setNewEnv(null);
      setParams({ env: String(e.id) });
    },
    onError: (e) => toast.error(e.message),
  });
  const deleteEnv = useMutation({
    mutationFn: (eid: number) => api.del(`/environments/${eid}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["project", Number(id)] });
      setParams({});
    },
    onError: (e) => toast.error(e.message),
  });
  const updateProject = useMutation({
    mutationFn: () => api.patch(`/projects/${id}`, { ...edit, default_role: project.data?.default_role }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["project", Number(id)] });
      qc.invalidateQueries({ queryKey: ["projects"] });
      setEdit(null);
      toast.success(t("Project updated"));
    },
    onError: (e) => toast.error(e.message),
  });
  const deleteProject = useMutation({
    mutationFn: () => api.del(`/projects/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["projects"] });
      nav("/projects");
    },
    onError: (e) => toast.error(e.message),
  });

  const r = resources.data;
  const items = useMemo(() => {
    if (!r) return [];
    const all = [
      ...r.applications.map((a) => ({ kind: "application" as Kind, id: a.id, name: a.name, status: a.status, source: a.source_type === "image" ? a.docker_image : a.git_repository.replace(/^https?:\/\//, ""), detail: a.source_type === "image" ? t("Docker image") : `${a.build_pack} · ${a.git_branch}`, domains: splitList(a.domains), updated: a.updated_at, to: `/applications/${a.id}` })),
      ...r.databases.map((d) => ({ kind: "database" as Kind, id: d.id, name: d.name, status: d.status, source: d.image, detail: d.engine, domains: [] as string[], updated: d.created_at, to: `/databases/${d.id}` })),
      ...r.services.map((s) => ({ kind: "service" as Kind, id: s.id, name: s.name, status: s.status, source: s.template === "custom" ? "Docker Compose" : s.template, detail: t("Service stack"), domains: splitList(s.domain), updated: s.created_at, to: `/services/${s.id}` })),
    ];
    return all.filter((i) => (kind === "all" || i.kind === kind) && `${i.name} ${i.source} ${(i.domains ?? []).join(" ")}`.toLowerCase().includes(q.toLowerCase()));
  }, [r, kind, q]);

  if (project.isLoading) return <Loading />;
  if (project.error) return <ErrorBox error={project.error} />;
  const p = project.data!;
  const env = envs.find((e) => e.id === envId);
  const total = r ? r.applications.length + r.databases.length + r.services.length : 0;
  const canManage = p.role === "admin" || p.role === "maintainer";
  const canWrite = canManage || (p.role === "developer" && !env?.protected);

  return (
    <>
      <PageHeader
        icon={<FolderKanban />}
        title={p.name}
        subtitle={p.description || t("No description")}
        meta={<RoleBadge role={p.role} />}
        breadcrumbs={
          <>
            <Link to="/projects">{t("Projects")}</Link>
            <span className="text-faint">/</span>
            <span className="text-fg">{p.name}</span>
          </>
        }
        actions={
          <>
            {canWrite && (
              <Button icon={<Braces />} onClick={() => setParams({ ...Object.fromEntries(params), variables: "1" })}>
                {t("Variables")}
              </Button>
            )}
            {canManage && (
              <Button icon={<Users />} onClick={() => setMembersOpen(true)}>
                {t("Access")}
              </Button>
            )}
            {canManage && (
            <Menu
              trigger={
                <Button size="icon" aria-label={t("Project actions")} title={t("Project actions")}>
                  <MoreHorizontal />
                </Button>
              }
            >
              <MenuItem icon={<Pencil />} onClick={() => setEdit({ name: p.name, description: p.description })}>
                {t("Edit project")}
              </MenuItem>
              <MenuItem icon={<Shield />} onClick={() => setEnvSettings(envId)}>
                {t("Protect “{name}”", { name: env?.name ?? "" })}
              </MenuItem>
              <MenuItem icon={<Plus />} onClick={() => setNewEnv("")}>
                {t("New environment")}
              </MenuItem>
              {envs.length > 1 && (
                <MenuItem
                  icon={<Trash2 />}
                  danger
                  onClick={async () => {
                    if (await confirm({ title: t("Delete environment “{name}”?", { name: env?.name ?? "" }), description: t("The environment must be empty."), danger: true, confirmText: t("Delete environment") })) deleteEnv.mutate(envId);
                  }}
                >
                  {t("Delete environment")}
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem
                icon={<Trash2 />}
                danger
                onClick={async () => {
                  if (await confirm({ title: t("Delete project “{name}”?", { name: p.name }), description: t("All environments must be empty. This cannot be undone."), danger: true, confirmText: t("Delete project"), typeToConfirm: p.name })) deleteProject.mutate();
                }}
              >
                {t("Delete project")}
              </MenuItem>
            </Menu>
            )}
            {/* On phones the primary action takes the first row, full width. */}
            {canWrite && (
              <Link to={`/projects/${p.id}/new?env=${envId}`} className="max-sm:order-first max-sm:w-full">
                <Button variant="primary" icon={<Plus />} className="max-sm:h-11 max-sm:w-full max-sm:justify-center">
                  {t("Add resource")}
                </Button>
              </Link>
            )}
          </>
        }
      />

      <SharedVariablesModal
        project={p}
        env={env}
        open={canWrite && params.get("variables") === "1"}
        onClose={() => {
          const next = Object.fromEntries(params);
          delete next.variables;
          setParams(next);
        }}
      />
      <Tabs
        value={String(envId)}
        onChange={(v) => (v === "new" ? setNewEnv("") : setParams({ env: v }))}
        tabs={[
          ...envs.map((e) => ({ id: String(e.id), label: e.protected ? <span className="flex items-center gap-1.5">{e.name}<Lock className="!size-3 text-warning" /></span> : e.name })),
          ...(canManage ? [{ id: "new", label: <span className="flex items-center gap-1 text-faint"><Plus className="!size-3.5" />{t("Environment")}</span> }] : []),
        ]}
      />
      {env?.protected && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-warning/25 bg-warning-soft px-4 py-3 text-[13px] sm:mb-6">
          <ProtectedBadge approvals={env.require_approval} />
          <span className="min-w-0 flex-1 basis-56 leading-relaxed text-muted">
            {env.require_approval ? t("Every deployment needs approval from a maintainer other than the requester.") : t("Only maintainers change this environment; developer deployments need approval.")}
          </span>
          {canManage && (
            <Button size="sm" icon={<Shield />} onClick={() => setEnvSettings(env.id)}>
              {t("Settings")}
            </Button>
          )}
        </div>
      )}

      {resources.isLoading ? (
        <Loading />
      ) : total === 0 ? (
        <Empty
          icon={<ResourceIcon kind="application" />}
          title={env?.name ? t("{name} is empty", { name: env.name }) : t("This environment is empty")}
          description={t("Deploy an application from Git or a Docker image, provision a database, or launch a service from the catalog.")}
          action={
            canWrite && (
              <Link to={`/projects/${p.id}/new?env=${envId}`}>
                <Button variant="primary" icon={<Plus />}>
                  {t("Add resource")}
                </Button>
              </Link>
            )
          }
        />
      ) : (
        <Card>
          <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:px-5 md:flex-row md:items-center md:justify-between">
            <div className="relative w-full md:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <Input className="pl-9" placeholder={t("Filter resources…")} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            {/* The four filters do not fit a phone: the row scrolls sideways. */}
            <div className="scroll-none -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
              <SegmentedControl
                className="max-w-none"
                value={kind}
                onChange={setKind}
                options={[
                  { value: "all", label: t("All {count}", { count: total }) },
                  { value: "application", label: t("Apps {count}", { count: r!.applications.length }) },
                  { value: "database", label: t("Databases {count}", { count: r!.databases.length }) },
                  { value: "service", label: t("Services {count}", { count: r!.services.length }) },
                ]}
              />
            </div>
          </div>
          {items.length === 0 ? (
            <div className="px-4 py-12 text-center text-[13px] text-subtle">{t("No resources match your filters.")}</div>
          ) : (
            <div className="divide-y divide-border">
              {items.map((it) => (
                <ResourceRow key={`${it.kind}-${it.id}`} it={it} servers={r!.servers?.[`${it.kind}-${it.id}`] ?? []} onOpen={() => nav(it.to)} />
              ))}
            </div>
          )}
        </Card>
      )}

      <Modal
        open={newEnv !== null}
        onClose={() => setNewEnv(null)}
        title={t("New environment")}
        description={t("Environments isolate resources and configuration, e.g. staging or qa.")}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setNewEnv(null)}>{t("Cancel")}</Button>
            <Button variant="primary" loading={createEnv.isPending} disabled={!newEnv} onClick={() => createEnv.mutate(newEnv!)}>
              {t("Create environment")}
            </Button>
          </>
        }
      >
        <Field label={t("Environment name")} required>
          <Input autoFocus value={newEnv ?? ""} onChange={(e) => setNewEnv(e.target.value)} placeholder="staging" />
        </Field>
      </Modal>
      <MembersModal projectId={p.id} open={membersOpen} onClose={() => setMembersOpen(false)} />
      <EnvironmentSettingsModal env={envs.find((e) => e.id === envSettings) ?? null} onClose={() => setEnvSettings(null)} />
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={t("Edit project")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>{t("Cancel")}</Button>
            <Button variant="primary" loading={updateProject.isPending} onClick={() => updateProject.mutate()}>
              {t("Save changes")}
            </Button>
          </>
        }
      >
        {edit && (
          <div className="space-y-4">
            <Field label={t("Project name")} required>
              <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label={t("Description")}>
              <Input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
    </>
  );
}
