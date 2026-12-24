import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ExternalLink, KeyRound, RefreshCw, Search, Trash2, TriangleAlert, Webhook } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { ApplicationDetail, AzureConnection, AzureHook, AzureRepo } from "../lib/types";
import { cn, timeAgo } from "../lib/utils";
import { t, tMaybe, tx } from "../lib/i18n";
import { Badge, Button, Card, CopyField, Empty, ErrorBox, Field, IconTile, Input, Modal, PasswordInput, Select, Skeleton, useConfirm } from "./ui";

// Card keeps its header actions beside the title; on phones a long description gets squeezed,
// so there the text takes the whole row and the actions go under it.
const stackHead = "max-sm:[&>header>div:first-child]:basis-full";

/** The Azure DevOps logo (simple-icons, CC0). */
export function AzureMark({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M0 8.877L2.247 5.91l8.405-3.416V.022l7.37 5.393L2.966 8.338v8.225L0 15.707zm24-4.45v14.651l-5.753 4.9-9.303-3.057v3.056l-5.978-7.416 15.057 1.798V5.415z" />
    </svg>
  );
}

export function useAzureConnections(enabled = true) {
  return useQuery({ queryKey: ["azure-connections"], queryFn: () => api.get<AzureConnection[]>("/azure/connections"), enabled, retry: false });
}

/** A repository picked for a new application, with the connection it comes from. */
export type AzureSelection = AzureRepo & { connection_id: number };

/** Searchable list of the Git repositories of a connected Azure DevOps organization. */
export function AzureRepoPicker({ connections, selected, onSelect }: { connections: AzureConnection[]; selected?: AzureSelection | null; onSelect: (r: AzureSelection) => void }) {
  const [conn, setConn] = useState(selected?.connection_id ?? connections[0]?.id ?? 0);
  const [q, setQ] = useState("");
  const [project, setProject] = useState("");
  const repos = useQuery({
    queryKey: ["azure-repos", conn],
    queryFn: () => api.get<AzureRepo[]>(`/azure/repositories?connection=${conn}`),
    enabled: !!conn,
    staleTime: 60_000,
    retry: false,
  });
  const projects = useMemo(() => [...new Set((repos.data ?? []).map((r) => r.project.name))], [repos.data]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (repos.data ?? []).filter((r) => (!project || r.project.name === project) && (!needle || `${r.project.name} ${r.name}`.toLowerCase().includes(needle)));
  }, [repos.data, q, project]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3 sm:px-4">
        {connections.length > 1 && (
          <Select
            value={conn}
            onChange={(e) => {
              setConn(Number(e.target.value));
              setProject("");
            }}
            className="sm:w-48"
          >
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
        {projects.length > 1 && (
          <Select value={project} onChange={(e) => setProject(e.target.value)} className="sm:w-48">
            <option value="">{t("All projects")}</option>
            {projects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>
        )}
        <div className="relative min-w-0 flex-1 basis-44">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <Input autoFocus className="pl-9" placeholder={t("Search {n} repository…|Search {n} repositories…", { n: repos.data?.length ?? 0 })} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Button size="icon" title={t("Refresh from Azure DevOps")} onClick={() => repos.refetch()} loading={repos.isFetching}>
          {!repos.isFetching && <RefreshCw />}
        </Button>
      </div>
      {repos.isLoading ? (
        <div className="space-y-2 p-4 sm:p-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      ) : repos.error ? (
        <div className="p-4 sm:p-5">
          <ErrorBox error={repos.error} title={t("Could not load repositories")} />
        </div>
      ) : (
        <div className="max-h-[50vh] overflow-y-auto sm:max-h-[380px]">
          {list.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] leading-relaxed text-subtle">{q || project ? t("No repositories match your filters.") : t("This organization has no Git repositories the token can read.")}</div>
          ) : (
            list.map((r) => {
              const active = selected?.id === r.id;
              return (
                <button
                  key={r.id}
                  onClick={() => onSelect({ ...r, connection_id: conn })}
                  aria-pressed={active}
                  className={cn("flex min-h-12 w-full items-center gap-3 border-b border-border px-4 py-2.5 text-left transition-colors last:border-0 sm:px-5", active ? "bg-accent-soft" : "hover:bg-surface-2/60")}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-info-soft text-info ring-1 ring-inset ring-info/15">
                    <AzureMark className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1 text-[13px]">
                    <div className="truncate">
                      <span className="text-subtle">{r.project.name} /</span> <span className={cn("font-medium", active && "text-accent")}>{r.name}</span>
                    </div>
                    {r.default_branch && <div className="truncate font-mono text-xs text-subtle sm:hidden">{r.default_branch}</div>}
                  </div>
                  {r.default_branch && <span className="hidden shrink-0 font-mono text-xs text-subtle sm:block">{r.default_branch}</span>}
                  {active ? <Check className="size-4 shrink-0 text-accent" /> : <span className="w-4 shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export function AzureBranchSelect({ connection, project, repo, value, onChange, defaultBranch }: { connection: number; project: string; repo: string; value: string; onChange: (b: string) => void; defaultBranch?: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["azure-branches", connection, project, repo],
    queryFn: () => api.get<string[]>(`/azure/branches?connection=${connection}&project=${encodeURIComponent(project)}&repo=${encodeURIComponent(repo)}`),
    enabled: !!connection && !!project && !!repo,
    staleTime: 30_000,
    retry: false,
  });
  useEffect(() => {
    if (data && data.length && !data.includes(value)) onChange(defaultBranch && data.includes(defaultBranch) ? defaultBranch : data[0]);
  }, [data, value, defaultBranch, onChange]);
  if (error) return <ErrorBox error={error} title={t("Could not load branches")} />;
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} disabled={isLoading}>
      {isLoading && <option>{t("Loading branches…")}</option>}
      {data?.map((b) => (
        <option key={b} value={b}>
          {b}
          {b === defaultBranch ? `  (${t("default")})` : ""}
        </option>
      ))}
    </Select>
  );
}

/** Link to the repository of an application deployed from Azure DevOps. */
export function AzureRepoLink({ url }: { url: string }) {
  const m = url.match(/\/([^/]+)\/_git\/([^/?#]+)/);
  const label = m ? `${decodeURIComponent(m[1])} / ${decodeURIComponent(m[2])}` : url;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1.5 hover:text-fg">
      <AzureMark className="size-3.5 shrink-0 text-info" />
      <span className="truncate">{label}</span>
      <ExternalLink className="size-3 shrink-0 text-faint" />
    </a>
  );
}

// ---------- Settings: Git sources → Azure DevOps ----------

const scopes = "Code: Read, Status · Service Hooks: Read, query & manage";

export function AzureDevOpsSettings() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const conns = useAzureConnections();
  const [add, setAdd] = useState<{ url: string; token: string; name: string } | null>(null);
  const [rotate, setRotate] = useState<{ c: AzureConnection; token: string } | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["azure-connections"] });
    qc.invalidateQueries({ queryKey: ["azure-repos"] });
  };
  const create = useMutation({
    mutationFn: () => api.post<{ connection: AzureConnection; repositories: number }>("/azure/connections", add),
    onSuccess: (r) => {
      toast.success(t("{name} connected", { name: r.connection.name }), { description: t("{n} repository available|{n} repositories available", { n: r.repositories }) });
      setAdd(null);
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const update = useMutation({
    mutationFn: () => api.patch<AzureConnection>(`/azure/connections/${rotate!.c.id}`, { token: rotate!.token }),
    onSuccess: () => {
      toast.success(t("Token replaced"));
      setRotate(null);
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/azure/connections/${id}`),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.get<{ public_url: string }>("/settings") });
  const local = !!settings.data && /^https?:\/\/(localhost|127\.)/.test(settings.data.public_url);
  const open = () => setAdd({ url: "", token: "", name: "" });

  return (
    <>
      <Card
        className={stackHead}
        title="Azure DevOps"
        description={t("Connect an Azure DevOps organization with a personal access token to deploy its Git repositories and deploy on every push.")}
        actions={
          <Button size="sm" variant="primary" icon={<AzureMark />} onClick={open}>
            {t("Connect Azure DevOps")}
          </Button>
        }
      >
        {local && (
          <div className="flex gap-2.5 border-b border-warning/25 bg-warning-soft px-4 py-3 text-xs leading-relaxed text-warning sm:px-5">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0">{t("The public URL of this instance is a localhost address, so Azure DevOps cannot deliver push events to it. Repository browsing and manual deploys work; set a public HTTPS address to deploy on push.")}</span>
          </div>
        )}
        {conns.isLoading ? (
          <div className="p-4 sm:p-5">
            <Skeleton className="h-14 w-full rounded-xl" />
          </div>
        ) : !conns.data?.length ? (
          <div className="p-4 sm:p-5">
            <Empty
              compact
              icon={<AzureMark className="size-5" />}
              title={t("No Azure DevOps organization connected")}
              description={t("PortDock clones the repositories with the token and adds a service hook to each application's repository, so every push deploys.")}
              action={
                <Button variant="primary" icon={<AzureMark />} onClick={open}>
                  {t("Connect Azure DevOps")}
                </Button>
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-border">
            {conns.data.map((c) => (
              <div key={c.id} className="flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <IconTile tone="info">
                    <AzureMark className="size-[18px]" />
                  </IconTile>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{c.name}</div>
                    <div className="truncate font-mono text-xs text-subtle">{c.url}</div>
                    <div className="mt-0.5 text-xs text-subtle">
                      {t("{n} application|{n} applications", { n: c.applications })} · {t("connected {time}", { time: timeAgo(c.created_at) })}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                  <Button size="sm" icon={<KeyRound />} onClick={() => setRotate({ c, token: "" })} className="max-sm:flex-1 max-sm:justify-center">
                    {t("Replace token")}
                  </Button>
                  <a href={c.url} target="_blank" rel="noreferrer">
                    <Button size="icon-sm" title={t("Open in Azure DevOps")} tabIndex={-1}>
                      <ExternalLink />
                    </Button>
                  </a>
                  <Button
                    size="icon-sm"
                    variant="danger"
                    title={t("Disconnect")}
                    onClick={async () => {
                      if (await confirm({ title: t("Disconnect {name}?", { name: c.name }), description: t("PortDock forgets the token. Revoke it in Azure DevOps if no longer needed."), danger: true, confirmText: t("Disconnect") }))
                        del.mutate(c.id);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={!!add}
        onClose={() => setAdd(null)}
        title={t("Connect Azure DevOps")}
        description={t("PortDock checks the token by listing the organization's repositories.")}
        size="lg"
        footer={
          <>
            <Button onClick={() => setAdd(null)}>{t("Cancel")}</Button>
            <Button variant="primary" icon={<AzureMark />} loading={create.isPending} disabled={!add?.url.trim() || !add.token.trim()} onClick={() => create.mutate()}>
              {t("Connect")}
            </Button>
          </>
        }
      >
        {add && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Organization")} required hint={t("The name or URL, e.g. contoso or https://dev.azure.com/contoso. For Azure DevOps Server, the collection URL.")} className="sm:col-span-2">
              <Input autoFocus value={add.url} onChange={(e) => setAdd({ ...add, url: e.target.value })} placeholder="https://dev.azure.com/contoso" />
            </Field>
            <Field label={t("Personal access token")} required>
              <PasswordInput value={add.token} onChange={(e) => setAdd({ ...add, token: e.target.value })} />
            </Field>
            <Field label={t("Name")} hint={t("Defaults to the organization name.")}>
              <Input value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} placeholder="contoso" />
            </Field>
            <TokenHelp url={add.url} />
          </div>
        )}
      </Modal>

      <Modal
        open={!!rotate}
        onClose={() => setRotate(null)}
        title={t("Replace the token of {name}", { name: rotate?.c.name ?? "" })}
        description={t("Personal access tokens expire. Paste a new one; applications keep deploying with it.")}
        footer={
          <>
            <Button onClick={() => setRotate(null)}>{t("Cancel")}</Button>
            <Button variant="primary" loading={update.isPending} disabled={!rotate?.token.trim()} onClick={() => update.mutate()}>
              {t("Save")}
            </Button>
          </>
        }
      >
        {rotate && (
          <div className="space-y-4">
            <Field label={t("Personal access token")} required>
              <PasswordInput autoFocus value={rotate.token} onChange={(e) => setRotate({ ...rotate, token: e.target.value })} />
            </Field>
            <TokenHelp url={rotate.c.url} />
          </div>
        )}
      </Modal>
    </>
  );
}

function TokenHelp({ url }: { url: string }) {
  const org = url.trim().replace(/\/+$/, "");
  const base = !org ? "" : org.includes("://") ? org : `https://dev.azure.com/${org}`;
  return (
    <div className="flex gap-3 rounded-xl border border-border bg-surface-2/50 px-4 py-3 text-xs leading-relaxed text-muted sm:col-span-2">
      <KeyRound className="mt-0.5 size-4 shrink-0 text-accent" />
      <div className="min-w-0">
        <div className="mb-1 text-[13px] font-semibold text-fg">{t("Create the token")}</div>
        {tx("In Azure DevOps open {path}, choose the organization and at least these scopes:", {
          path: base ? (
            <a href={`${base}/_usersSettings/tokens`} target="_blank" rel="noreferrer" className="font-medium text-accent underline-offset-2 hover:underline">
              {t("User settings → Personal access tokens")}
            </a>
          ) : (
            <span className="font-medium text-fg">{t("User settings → Personal access tokens")}</span>
          ),
        })}
        <div className="mt-1.5 rounded-md bg-surface px-2.5 py-1.5 font-mono text-2xs text-fg ring-1 ring-inset ring-border">{scopes}</div>
        <div className="mt-1.5">{t("To add service hooks, the token's user must be allowed to edit subscriptions in the projects (project administrators are).")}</div>
      </div>
    </div>
  );
}

// ---------- Application → CI/CD ----------

/** The service hook that deploys an Azure DevOps application on push. */
export function AzureHookCard({ app }: { app: ApplicationDetail }) {
  const qc = useQueryClient();
  const hook = useQuery({ queryKey: ["azure-hook", app.id], queryFn: () => api.get<AzureHook>(`/applications/${app.id}/azure-hook`) });
  const recreate = useMutation({
    mutationFn: () => api.post<AzureHook>(`/applications/${app.id}/azure-hook`),
    onSuccess: (h) => {
      qc.setQueryData(["azure-hook", app.id], h);
      qc.invalidateQueries({ queryKey: ["application", app.id] });
      if (h.error) toast.error(tMaybe(h.error));
      else toast.success(t("Service hook created"));
    },
    onError: (e) => toast.error(e.message),
  });
  const h = hook.data;
  const repoURL = app.git_repository;
  const project = repoURL.match(/^(.*)\/_git\//)?.[1] ?? "";
  return (
    <Card
      className={stackHead}
      title="Azure DevOps"
      description={t("Service hooks in the repository's project send pushes and pull requests to PortDock, which reports each deployment on the commit and the pull request.")}
      actions={
        <Button size="sm" icon={<RefreshCw />} loading={recreate.isPending} onClick={() => recreate.mutate()}>
          {h?.hook_id ? t("Recreate service hooks") : t("Create service hooks")}
        </Button>
      }
    >
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
          <AzureRepoLink url={repoURL} />
          {hook.isLoading || !h ? null : h.hooks >= h.events ? (
            <Badge tone="success">
              <Webhook className="size-3" /> {t("Service hooks active")}
            </Badge>
          ) : h.hooks > 0 ? (
            <Badge tone="warning">{t("{n} of {total} service hooks active", { n: h.hooks, total: h.events })}</Badge>
          ) : (
            <Badge tone="warning">{t("No service hook")}</Badge>
          )}
        </div>
        {h?.error && (
          <div className="flex gap-3 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-[13px]">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" />
            <div className="min-w-0">
              <div className="font-medium text-danger">{t("The service hooks could not be created")}</div>
              <div className="mt-0.5 break-words text-xs leading-relaxed text-muted">{tMaybe(h.error)}</div>
            </div>
          </div>
        )}
        {h && h.hooks < h.events && (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-muted">
              {tx("You can also add them by hand: in {path}, add a {type} subscription on this repository for each of {events}, with this URL and HTTP header.", {
                path: project ? (
                  <a href={`${project}/_settings/serviceHooks`} target="_blank" rel="noreferrer" className="font-medium text-accent underline-offset-2 hover:underline">
                    {t("Project settings → Service hooks")}
                  </a>
                ) : (
                  <span className="font-medium text-fg">{t("Project settings → Service hooks")}</span>
                ),
                type: <span className="font-medium text-fg">Web Hooks</span>,
                events: <span className="font-medium text-fg">Code pushed, Pull request created, Pull request updated</span>,
              })}
            </p>
            <CopyField label={t("URL")} value={h.url} />
            {app.webhook_secret && <CopyField label={t("HTTP headers")} value={`${h.header}:${app.webhook_secret}`} secret />}
          </div>
        )}
        <p className="text-xs text-subtle">
          {tx("Pushes to {branch} deploy when {auto} is on; pull requests targeting it get a preview when previews are enabled. Statuses show as {status} (the token needs the Code: Status scope).", {
            branch: <code className="font-mono text-fg">{app.git_branch}</code>,
            auto: <span className="font-medium text-fg">{t("Deploy on push")}</span>,
            status: <code className="font-mono text-fg">portdock/deploy</code>,
          })}
        </p>
      </div>
    </Card>
  );
}

/** Hint shown in the new application form when no Azure DevOps organization is connected. */
export function ConnectAzureLink() {
  return (
    <Link to="/settings?tab=git" className="font-medium text-accent underline-offset-2 hover:underline">
      {t("connect Azure DevOps")}
    </Link>
  );
}
