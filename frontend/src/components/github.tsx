import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ExternalLink, KeyRound, Lock, Plus, RefreshCw, Search, Settings2, ShieldCheck, Trash2, TriangleAlert, Webhook } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { GitHubApp, GitHubBranch, GitHubRepo } from "../lib/types";
import { cn, timeAgo } from "../lib/utils";
import { t, tx } from "../lib/i18n";
import { Badge, Button, Card, CopyField, Empty, ErrorBox, Field, IconTile, Input, Modal, PasswordInput, Select, Skeleton, Textarea, useConfirm } from "./ui";

// Card keeps its header actions beside the title; on phones a long description gets squeezed,
// so there the text takes the whole row and the actions go under it.
const stackHead = "max-sm:[&>header>div:first-child]:basis-full";

export function GitHubMark({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

/** The picture of a GitHub account, or the GitHub mark when it has none or it does not load. */
function AccountAvatar({ src, className = "size-8" }: { src?: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken) return <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} className={cn("shrink-0 rounded-full border border-border bg-surface-2", className)} />;
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full border border-border bg-surface-2 text-muted", className)}>
      <GitHubMark className="size-3.5" />
    </span>
  );
}

export function useGitHubApps(enabled = true) {
  return useQuery({ queryKey: ["github-apps"], queryFn: () => api.get<GitHubApp[]>("/github/apps"), enabled, retry: false });
}

interface RepoListResponse {
  repositories: GitHubRepo[];
  errors: { account: string; error: string }[];
}

export function useGitHubRepos() {
  return useQuery({ queryKey: ["github-repos"], queryFn: () => api.get<RepoListResponse>("/github/repositories"), staleTime: 60_000 });
}

/** Searchable list of every repository the connected GitHub Apps can access. */
export function RepoPicker({ selected, onSelect }: { selected?: GitHubRepo | null; onSelect: (r: GitHubRepo) => void }) {
  const qc = useQueryClient();
  const { data, isLoading, error, isFetching } = useGitHubRepos();
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState("");
  const owners = useMemo(() => [...new Set((data?.repositories ?? []).map((r) => r.owner))].sort(), [data]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.repositories ?? []).filter((r) => (!owner || r.owner === owner) && (!needle || `${r.full_name} ${r.description}`.toLowerCase().includes(needle)));
  }, [data, q, owner]);

  const refresh = async () => {
    const fresh = await api.get<RepoListResponse>("/github/repositories?refresh=1");
    qc.setQueryData(["github-repos"], fresh);
  };

  if (isLoading)
    return (
      <div className="space-y-2 p-4 sm:p-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  if (error) return <div className="p-4"><ErrorBox error={error} title={t("Could not load repositories")} /></div>;
  if (!data || (data.repositories.length === 0 && data.errors.length === 0))
    return (
      <div className="p-4">
        <Empty
          compact
          icon={<GitHubMark className="size-5" />}
          title={t("No repositories available")}
          description={t("Connect a GitHub App and install it on the accounts or organizations whose repositories you want to deploy.")}
          action={
            <Link to="/settings?tab=git">
              <Button variant="primary" icon={<GitHubMark />}>
                {t("Connect GitHub")}
              </Button>
            </Link>
          }
        />
      </div>
    );

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3 sm:px-4">
        {owners.length > 1 && (
          <Select value={owner} onChange={(e) => setOwner(e.target.value)} className="sm:w-48">
            <option value="">{t("All accounts")}</option>
            {owners.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </Select>
        )}
        <div className="relative min-w-0 flex-1 basis-44">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <Input autoFocus className="pl-9" placeholder={t("Search {n} repository…|Search {n} repositories…", { n: data.repositories.length })} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Button size="icon" title={t("Refresh from GitHub")} onClick={refresh} loading={isFetching}>
          {!isFetching && <RefreshCw />}
        </Button>
      </div>
      {data.errors.length > 0 && (
        <div className="flex gap-2.5 border-b border-warning/25 bg-warning-soft px-4 py-2.5 text-xs leading-relaxed text-warning">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{t("Could not list repositories for {accounts}: {error}", { accounts: data.errors.map((e) => e.account).join(", "), error: data.errors[0].error })}</span>
        </div>
      )}
      <div className="max-h-[50vh] overflow-y-auto sm:max-h-[380px]">
        {list.length === 0 ? (
          <div className="px-4 py-10 text-center text-[13px] leading-relaxed text-subtle">{q || owner ? t("No repositories match your filters.") : t("No repositories are accessible yet. Grant the GitHub App access to repositories, then refresh.")}</div>
        ) : (
          list.map((r) => {
            const active = selected?.id === r.id && selected.installation_id === r.installation_id;
            return (
              <button
                key={`${r.installation_id}-${r.id}`}
                onClick={() => onSelect(r)}
                aria-pressed={active}
                className={cn("flex min-h-12 w-full items-center gap-3 border-b border-border px-4 py-2.5 text-left transition-colors last:border-0 sm:px-5", active ? "bg-accent-soft" : "hover:bg-surface-2/60")}
              >
                <AccountAvatar src={r.owner_avatar} className="size-7" />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
                    <span className="hidden shrink-0 text-subtle sm:inline">{r.owner} /</span>
                    <span className={cn("truncate font-medium", active && "text-accent")}>{r.name}</span>
                    {r.private && <Lock className="size-3 shrink-0 text-faint" />}
                    {r.archived && <Badge>{t("archived")}</Badge>}
                  </div>
                  {r.description && <div className="truncate text-xs text-subtle">{r.description}</div>}
                  {/* What the right-hand columns show from sm up. */}
                  <div className="truncate text-xs text-subtle sm:hidden">
                    {r.owner}
                    {r.language ? ` · ${r.language}` : ""} · {timeAgo(r.pushed_at)}
                  </div>
                </div>
                <div className="hidden shrink-0 items-center gap-3 text-xs text-subtle sm:flex">
                  {r.language && <span>{r.language}</span>}
                  <span className="tabular">{timeAgo(r.pushed_at)}</span>
                </div>
                {active ? <Check className="size-4 shrink-0 text-accent" /> : <span className="w-4 shrink-0" />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export function useBranches(appId?: number, installationId?: number, repo?: string) {
  return useQuery({
    queryKey: ["github-branches", appId, installationId, repo],
    queryFn: () => api.get<GitHubBranch[]>(`/github/branches?app=${appId}&installation=${installationId}&repo=${encodeURIComponent(repo!)}`),
    enabled: !!appId && !!installationId && !!repo,
    staleTime: 30_000,
  });
}

export function BranchSelect({ appId, installationId, repo, value, onChange, defaultBranch }: { appId?: number; installationId?: number; repo?: string; value: string; onChange: (b: string) => void; defaultBranch?: string }) {
  const { data, isLoading, error } = useBranches(appId, installationId, repo);
  useEffect(() => {
    if (data && data.length && !data.some((b) => b.name === value)) onChange(defaultBranch && data.some((b) => b.name === defaultBranch) ? defaultBranch : data[0].name);
  }, [data, value, defaultBranch, onChange]);
  if (error) return <ErrorBox error={error} title={t("Could not load branches")} />;
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} disabled={isLoading}>
      {isLoading && <option>{t("Loading branches…")}</option>}
      {data?.map((b) => (
        <option key={b.name} value={b.name}>
          {b.name}
          {b.name === defaultBranch ? `  (${t("default")})` : ""}
          {b.protected ? `  · ${t("protected")}` : ""}
        </option>
      ))}
    </Select>
  );
}

// ---------- Settings: Git sources ----------


export function GitSourcesSettings() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const apps = useGitHubApps();
  const [connect, setConnect] = useState<{ name: string; organization: string; enterprise_url: string; advanced: boolean } | null>(null);
  const [manual, setManual] = useState<{ app_id: string; private_key: string; webhook_secret: string; enterprise_url: string } | null>(null);
  const [hook, setHook] = useState<{ app: GitHubApp; secret: string } | null>(null);

  useEffect(() => {
    const err = params.get("error");
    if (err) toast.error(err);
    if (params.get("installed")) {
      toast.success(t("GitHub App installed — repositories are now available"));
      qc.invalidateQueries({ queryKey: ["github-repos"] });
    }
    if (err || params.get("installed")) setParams({ tab: "git" }, { replace: true });
  }, [params, setParams, qc]);

  const start = useMutation({
    mutationFn: () => api.post<{ redirect_url: string }>("/github/apps/manifest", connect),
    // The interface's CSP (form-action 'self') forbids posting a form to GitHub, so
    // a server page with its own policy posts the manifest instead.
    onSuccess: (r) => window.location.assign(r.redirect_url),
    onError: (e) => toast.error(e.message),
  });
  const register = useMutation({
    mutationFn: () => api.post<GitHubApp>("/github/apps", { ...manual, app_id: Number(manual?.app_id) }),
    onSuccess: (a) => {
      toast.success(t("{name} connected", { name: a.name }));
      setManual(null);
      qc.invalidateQueries({ queryKey: ["github-apps"] });
      qc.invalidateQueries({ queryKey: ["github-repos"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const sync = useMutation({
    mutationFn: (id: number) => api.post<GitHubApp>(`/github/apps/${id}/sync`),
    onSuccess: () => {
      toast.success(t("Installations synchronized"));
      qc.invalidateQueries({ queryKey: ["github-apps"] });
      qc.invalidateQueries({ queryKey: ["github-repos"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const rotate = useMutation({
    mutationFn: (a: GitHubApp) => api.post<{ secret: string; app: GitHubApp }>(`/github/apps/${a.id}/webhook-secret`),
    onSuccess: (r) => {
      setHook({ app: r.app, secret: r.secret });
      qc.invalidateQueries({ queryKey: ["github-apps"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/github/apps/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["github-apps"] });
      qc.invalidateQueries({ queryKey: ["github-repos"] });
    },
    onError: (e) => toast.error(e.message),
  });

  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.get<{ public_url: string }>("/settings") });
  const local = !!settings.data && /^https?:\/\/(localhost|127\.)/.test(settings.data.public_url);

  return (
    <div className="space-y-4 sm:space-y-6">
      <Card
        className={stackHead}
        title="GitHub"
        description={t("Connect a GitHub App to browse repositories, deploy on every push, build pull request previews and report deployment status on commits.")}
        actions={
          <>
            <Button size="sm" icon={<KeyRound />} onClick={() => setManual({ app_id: "", private_key: "", webhook_secret: "", enterprise_url: "" })}>
              {t("Use existing app")}
            </Button>
            <Button size="sm" variant="primary" icon={<GitHubMark />} onClick={() => setConnect({ name: "", organization: "", enterprise_url: "", advanced: false })}>
              {t("Connect GitHub")}
            </Button>
          </>
        }
      >
        {local && (
          <div className="flex gap-2.5 border-b border-warning/25 bg-warning-soft px-4 py-3 text-xs leading-relaxed text-warning sm:px-5">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0">
              {tx("The public URL of this instance is a localhost address, so GitHub cannot deliver push webhooks to it. Repository browsing and manual deploys work; set {env} to a public HTTPS address to enable automatic deployments.", {
                env: <code className="break-all font-mono">PORTDOCK_PUBLIC_URL</code>,
              })}
            </span>
          </div>
        )}
        {apps.isLoading ? (
          <div className="p-4 sm:p-5">
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        ) : !apps.data?.length ? (
          <div className="p-4 sm:p-5">
            <Empty
              compact
              icon={<GitHubMark className="size-5" />}
              title={t("No GitHub App connected")}
              description={t("PortDock creates a private GitHub App for your organization with read-only access to code and permission to post commit statuses.")}
              action={
                <Button variant="primary" icon={<GitHubMark />} onClick={() => setConnect({ name: "", organization: "", enterprise_url: "", advanced: false })}>
                  {t("Connect GitHub")}
                </Button>
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-border">
            {apps.data.map((a) => (
              <div key={a.id} className="p-4 sm:p-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <IconTile tone="neutral">
                      <GitHubMark className="size-[18px]" />
                    </IconTile>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        <span className="min-w-0 break-words">{a.name}</span>
                        {a.html_url !== "https://github.com" && <Badge tone="info">Enterprise Server</Badge>}
                      </div>
                      <div className="mt-0.5 text-xs leading-relaxed text-subtle">
                        {t("App ID {id} · owned by {owner} · {n} application|App ID {id} · owned by {owner} · {n} applications", { id: a.app_id, owner: a.owner || "—", n: a.applications })}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                    <a href={a.install_url} target="_blank" rel="noreferrer" className="max-sm:flex-1">
                      <Button size="sm" icon={<Plus />} className="max-sm:w-full max-sm:justify-center" tabIndex={-1}>
                        {t("Install on account")}
                      </Button>
                    </a>
                    <Button size="sm" icon={<RefreshCw />} loading={sync.isPending && sync.variables === a.id} onClick={() => sync.mutate(a.id)}>
                      {t("Sync")}
                    </Button>
                    <a href={a.settings_url} target="_blank" rel="noreferrer">
                      <Button size="icon-sm" title={t("Open on GitHub")} tabIndex={-1}>
                        <ExternalLink />
                      </Button>
                    </a>
                    <Button
                      size="icon-sm"
                      variant="danger"
                      title={t("Disconnect")}
                      onClick={async () => {
                        if (await confirm({ title: t("Disconnect {name}?", { name: a.name }), description: t("PortDock forgets the app credentials. Delete the app on GitHub separately if no longer needed."), danger: true, confirmText: t("Disconnect") }))
                          del.mutate(a.id);
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {(a.installations ?? []).length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border-strong px-4 py-3 text-xs leading-relaxed text-subtle sm:col-span-2 lg:col-span-3">
                      {tx("Not installed on any account yet. {install} and choose which repositories PortDock can access, then press Sync.", {
                        install: (
                          <a href={a.install_url} target="_blank" rel="noreferrer" className="font-medium text-accent underline-offset-2 hover:underline">
                            {t("Install the app")}
                          </a>
                        ),
                      })}
                    </div>
                  ) : (
                    (a.installations ?? []).map((i) => (
                      <div key={i.id} className="flex items-center gap-3 rounded-xl border border-border bg-surface-2/50 py-2 pl-3 pr-1.5">
                        <AccountAvatar src={i.account_avatar} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-medium">{i.account_login}</div>
                          <div className="truncate text-xs text-subtle">
                            {i.account_type === "Organization" ? t("Organization") : i.account_type === "User" ? t("User") : i.account_type} · {i.repository_selection === "all" ? t("all repositories") : t("selected repositories")}
                          </div>
                        </div>
                        <a href={`${a.html_url}/${i.account_type === "Organization" ? `organizations/${i.account_login}/` : ""}settings/installations/${i.installation_id}`} target="_blank" rel="noreferrer" title={t("Configure repository access")}>
                          <Button size="icon" variant="ghost" tabIndex={-1}>
                            <Settings2 />
                          </Button>
                        </a>
                      </div>
                    ))
                  )}
                </div>
                {a.webhook_configured ? (
                  <div className="mt-4 flex max-w-2xl flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="min-w-0 flex-1">
                      <CopyField label={<span className="flex items-center gap-1.5"><Webhook className="size-3.5 text-subtle" /> {t("Webhook URL")}</span>} value={a.webhook_url} />
                    </div>
                    <Button onClick={() => rotate.mutate(a)} loading={rotate.isPending} className="max-sm:justify-center">
                      {t("Rotate secret")}
                    </Button>
                  </div>
                ) : (
                  <div className="mt-4 flex flex-col gap-3 rounded-xl border border-warning/25 bg-warning-soft px-4 py-3 text-[13px] sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <Webhook className="mt-0.5 size-4 shrink-0 text-warning" />
                      <div className="min-w-0">
                        <div className="font-medium text-fg">{t("Webhooks are not configured")}</div>
                        <div className="mt-0.5 text-xs leading-relaxed text-muted">
                          {a.public_url
                            ? t("Enable them to deploy automatically on every push and build pull request previews.")
                            : t("This app was created while PortDock had a private URL. Set PORTDOCK_PUBLIC_URL to a public HTTPS address, restart PortDock, then enable webhooks here.")}
                        </div>
                      </div>
                    </div>
                    {a.public_url && (
                      <Button size="sm" variant="primary" loading={rotate.isPending} onClick={() => rotate.mutate(a)} className="max-sm:h-9 max-sm:justify-center">
                        {t("Enable webhooks")}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={!!connect}
        onClose={() => setConnect(null)}
        title={t("Connect GitHub")}
        description={t("You'll be redirected to GitHub to create a private GitHub App with the right permissions, then to install it on your account or organization.")}
        footer={
          <>
            <Button onClick={() => setConnect(null)}>{t("Cancel")}</Button>
            <Button variant="primary" icon={<GitHubMark />} loading={start.isPending} onClick={() => start.mutate()}>
              {t("Continue to GitHub")}
            </Button>
          </>
        }
      >
        {connect && (
          <div className="space-y-4">
            <Field label={t("App name")} hint={t("Must be unique on GitHub. Leave empty to generate one.")}>
              <Input value={connect.name} onChange={(e) => setConnect({ ...connect, name: e.target.value })} placeholder="Acme PortDock" autoFocus />
            </Field>
            <Field label={t("Organization")} hint={t("Create the app under an organization instead of your personal account.")}>
              <Input value={connect.organization} onChange={(e) => setConnect({ ...connect, organization: e.target.value })} placeholder="acme-inc" />
            </Field>
            {connect.advanced ? (
              <Field label={t("GitHub Enterprise Server URL")} hint={t("Only for self-hosted GitHub. Leave empty for github.com.")}>
                <Input value={connect.enterprise_url} onChange={(e) => setConnect({ ...connect, enterprise_url: e.target.value })} placeholder="https://github.acme.com" />
              </Field>
            ) : (
              <button className="flex min-h-8 items-center text-[13px] font-medium text-accent underline-offset-2 hover:underline" onClick={() => setConnect({ ...connect, advanced: true })}>
                {t("Using GitHub Enterprise Server?")}
              </button>
            )}
            <div className="flex gap-3 rounded-xl border border-border bg-surface-2/50 px-4 py-3 text-xs leading-relaxed text-muted">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" />
              <div className="min-w-0">
                <div className="mb-1 text-[13px] font-semibold text-fg">{t("Permissions requested")}</div>
                {t("Contents: read · Metadata: read · Pull requests: read · Commit statuses: write")}
                <br />
                {t("Events: {events}", { events: "push, pull_request" })}
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={!!hook}
        onClose={() => setHook(null)}
        title={t("Configure the webhook on GitHub")}
        description={t("Copy these values into your GitHub App settings. The secret is shown only once.")}
        size="lg"
        footer={
          <>
            {hook && (
              <a href={hook.app.settings_url} target="_blank" rel="noreferrer">
                <Button icon={<ExternalLink />}>{t("Open app on GitHub")}</Button>
              </a>
            )}
            <Button variant="primary" onClick={() => setHook(null)}>
              {t("Done")}
            </Button>
          </>
        }
      >
        {hook && (
          <div className="space-y-4">
            <ol className="list-decimal space-y-2 rounded-xl border border-border bg-surface-2/50 py-3 pl-9 pr-4 text-[13px] leading-relaxed text-muted marker:font-semibold marker:text-accent">
              <li>
                {tx("Open the app on GitHub → {edit} (or Settings → Developer settings → GitHub Apps).", { edit: <span className="font-medium text-fg">Edit</span> })}
              </li>
              <li>
                {tx("Under {webhook}, tick {active} and paste the URL and secret below.", {
                  webhook: <span className="font-medium text-fg">Webhook</span>,
                  active: <span className="font-medium text-fg">Active</span>,
                })}
              </li>
              <li>
                {tx("Under {section}, select {push} and {pr}, then save.", {
                  section: <span className="font-medium text-fg">Permissions &amp; events → Subscribe to events</span>,
                  push: <span className="font-medium text-fg">Push</span>,
                  pr: <span className="font-medium text-fg">Pull request</span>,
                })}
              </li>
            </ol>
            <CopyField label={t("Webhook URL")} value={hook.app.webhook_url} />
            <CopyField label={t("Webhook secret")} value={hook.secret} secret />
          </div>
        )}
      </Modal>

      <Modal
        open={!!manual}
        onClose={() => setManual(null)}
        title={t("Use an existing GitHub App")}
        description={t("For organizations that manage GitHub Apps centrally. Set the app's webhook URL to the one shown after connecting.")}
        size="lg"
        footer={
          <>
            <Button onClick={() => setManual(null)}>{t("Cancel")}</Button>
            <Button variant="primary" loading={register.isPending} disabled={!manual?.app_id || !manual.private_key} onClick={() => register.mutate()}>
              {t("Connect app")}
            </Button>
          </>
        }
      >
        {manual && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("App ID")} required>
              <Input value={manual.app_id} onChange={(e) => setManual({ ...manual, app_id: e.target.value.replace(/\D/g, "") })} placeholder="123456" />
            </Field>
            <Field label={t("Webhook secret")} hint={t("Required for automatic deployments.")}>
              <PasswordInput value={manual.webhook_secret} onChange={(e) => setManual({ ...manual, webhook_secret: e.target.value })} />
            </Field>
            <Field label={t("Private key (PEM)")} required className="sm:col-span-2">
              <Textarea rows={6} value={manual.private_key} onChange={(e) => setManual({ ...manual, private_key: e.target.value })} placeholder="-----BEGIN RSA PRIVATE KEY-----" />
            </Field>
            <Field label={t("GitHub Enterprise Server URL")} hint={t("Leave empty for github.com.")} className="sm:col-span-2">
              <Input value={manual.enterprise_url} onChange={(e) => setManual({ ...manual, enterprise_url: e.target.value })} placeholder="https://github.acme.com" />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}

export function RepoLink({ fullName, htmlBase = "https://github.com" }: { fullName: string; htmlBase?: string }) {
  return (
    <a href={`${htmlBase}/${fullName}`} target="_blank" rel="noreferrer" className="inline-flex min-w-0 max-w-full items-center gap-1.5 hover:text-fg">
      <GitHubMark className="size-3.5 shrink-0" />
      <span className="truncate">{fullName}</span>
      <ExternalLink className="size-3 shrink-0 text-faint" />
    </a>
  );
}

