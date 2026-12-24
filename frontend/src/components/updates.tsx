import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpCircle, CheckCircle2, ChevronRight, ExternalLink, Loader2, RefreshCw, Save, ShieldCheck, TriangleAlert, XCircle } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "../lib/api";
import { intlLocale, t, tk, tx } from "../lib/i18n";
import { cn, timeAgo } from "../lib/utils";
import { Badge, Button, Card, Field, IconTile, Input, Loading, Modal, PasswordInput, Select, Switch } from "./ui";
import { Markdown } from "./assistant/Markdown";

export type Release = { tag: string; name: string; notes: string; url: string; published_at: string; prerelease: boolean };
const statusLabel: Record<string, string> = { running: tk("running"), success: tk("success"), rolled_back: tk("rolled back"), failed: tk("failed") };
type UpdateState = { id: string; status: "" | "running" | "success" | "rolled_back" | "failed"; from: string; to: string; image: string; steps: { time: string; message: string }[]; error?: string; backup?: string; started_at: string; finished_at?: string };
export type UpdateInfo = {
  current: string;
  update_available: boolean;
  latest: Release | null;
  checked_at?: string;
  error?: string;
  state?: UpdateState;
  supported?: boolean;
  unsupported_reason?: string;
  settings?: { repo: string; image: string; default_image: string; channel: string; auto: boolean; token_set: boolean; official_repo: string; overridden: boolean; verify: "required" | "warn" | "off" };
};

// Checked every time PortDock is opened or its tab regains focus (the server
// asks GitHub at most every 2 minutes), and every 15 minutes while it stays open.
export function useUpdateInfo() {
  return useQuery({
    queryKey: ["system-update"],
    queryFn: () => api.get<UpdateInfo>("/system/update?fresh=1"),
    refetchInterval: 15 * 60_000,
    refetchOnWindowFocus: "always",
    staleTime: 60_000,
  });
}

/**
 * Release notes, rendered with the assistant's safe Markdown renderer. The
 * install instructions every release ends with are left out: this is shown to
 * installations that are already running.
 */
function Notes({ text }: { text: string }) {
  const notes = text.split(/\r?\n-{3,}\s*\r?\n+## Install on a server/)[0].trim();
  if (!notes) return <p className="text-[13px] text-subtle">{t("No release notes.")}</p>;
  return (
    <div className="max-h-[40vh] min-w-0 overflow-y-auto break-words rounded-xl border border-border bg-surface-2/50 p-4 text-[13px] leading-relaxed sm:max-h-72">
      <Markdown text={notes} />
    </div>
  );
}

/** The steps of an update, as a log. It is dark in both themes, so it takes the dark tokens. */
function StepLog({ steps, time, className }: { steps: UpdateState["steps"]; time: (d: Date) => string; className?: string }) {
  return (
    <div className={cn("dark space-y-1 overflow-y-auto rounded-xl border border-border bg-log p-3.5 font-mono text-2xs leading-relaxed text-muted", className)}>
      {steps.map((s, i) => (
        <div key={i} className="break-words">
          <span className="text-faint">{time(new Date(s.time))}</span> {s.message}
        </div>
      ))}
    </div>
  );
}

function Progress({ state, target, onDone }: { state?: UpdateState; target: string; onDone: () => void }) {
  const [phase, setPhase] = useState<"working" | "restarting" | "done" | "failed">("working");
  const [steps, setSteps] = useState(state?.steps ?? []);
  const [error, setError] = useState("");
  const done = useRef(false);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      if (stop || done.current) return;
      try {
        const info = await api.get<UpdateInfo>("/system/update");
        const st = info.state;
        if (st?.steps) setSteps(st.steps);
        if (info.current === target) {
          done.current = true;
          setPhase("done");
          setTimeout(onDone, 1500);
          return;
        }
        if (st && (st.status === "failed" || st.status === "rolled_back") && st.to === target) {
          done.current = true;
          setPhase("failed");
          setError(st.error ?? t("Update failed"));
          return;
        }
        setPhase(phase === "restarting" ? "restarting" : "working");
      } catch {
        setPhase("restarting"); // PortDock is being replaced
      }
      setTimeout(tick, 2000);
    };
    const timer = setTimeout(tick, 1500);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  return (
    <div className="space-y-3">
      <div
        className={cn(
          "flex items-start gap-3 rounded-xl border px-4 py-3 text-[13px]",
          phase === "done" ? "border-success/25 bg-success-soft text-success" : phase === "failed" ? "border-danger/25 bg-danger-soft text-danger" : "border-accent/25 bg-accent-soft",
        )}
      >
        {phase === "done" ? <CheckCircle2 className="mt-0.5 size-5 shrink-0" /> : phase === "failed" ? <XCircle className="mt-0.5 size-5 shrink-0" /> : <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin text-accent" />}
        <div className="min-w-0">
          <div className="font-medium">
            {phase === "done" ? t("Updated to {version} — reloading…", { version: target }) : phase === "failed" ? t("The update did not complete") : phase === "restarting" ? t("Restarting PortDock…") : t("Updating to {version}…", { version: target })}
          </div>
          <div className="mt-0.5 break-words text-xs leading-relaxed opacity-80">
            {phase === "failed" ? error : phase === "restarting" ? t("The new version is starting; this page reconnects automatically.") : t("Your applications keep running during the update.")}
          </div>
        </div>
      </div>
      {steps.length > 0 && <StepLog steps={steps} time={(d) => d.toLocaleTimeString(intlLocale())} className="max-h-[32vh] sm:max-h-56" />}
    </div>
  );
}

export function UpdateModal({ open, onClose, info }: { open: boolean; onClose: () => void; info?: UpdateInfo }) {
  const qc = useQueryClient();
  const [running, setRunning] = useState(false);
  const [force, setForce] = useState(false);
  const start = useMutation({
    mutationFn: () => api.post<UpdateInfo>("/system/update", { version: info?.latest?.tag, force }),
    onSuccess: () => setRunning(true),
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) setForce(true);
      toast.error(e.message);
    },
  });
  if (!info?.latest) return null;
  const rel = info.latest;
  const admin = info.supported !== undefined;
  return (
    <Modal
      open={open}
      onClose={running ? () => undefined : onClose}
      size="lg"
      title={`PortDock ${rel.tag}`}
      description={rel.published_at ? t("Installed: {version} · released {time}", { version: info.current, time: timeAgo(rel.published_at) }) : t("Installed: {version}", { version: info.current })}
      footer={
        !running && (
          <>
            {rel.url && (
              <a href={rel.url} target="_blank" rel="noreferrer" className="max-sm:w-full">
                <Button icon={<ExternalLink />} className="justify-center max-sm:h-11 max-sm:w-full">
                  {t("Release on GitHub")}
                </Button>
              </a>
            )}
            {admin && info.supported && (
              <Button variant="primary" icon={<ArrowUpCircle />} loading={start.isPending} onClick={() => start.mutate()}>
                {force ? t("Update anyway") : t("Update now")}
              </Button>
            )}
          </>
        )
      }
    >
      {running ? (
        <Progress state={info.state} target={rel.tag} onDone={() => (qc.clear(), location.reload())} />
      ) : (
        <div className="space-y-4">
          <Notes text={rel.notes} />
          {admin ? (
            info.supported ? (
              <div className="flex gap-3 rounded-xl border border-success/25 bg-success-soft px-4 py-3 text-xs leading-relaxed text-muted">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
                <span className="min-w-0">
                  {t(
                    "Your data stays where it is. The database and encryption key are backed up first, the new version is started next to the old one's configuration (volumes, ports, networks, environment), and if it doesn't become healthy PortDock rolls back automatically. Running applications are not restarted.",
                  )}
                  {force && <strong className="mt-1.5 block text-warning">{t("Deployments are running — updating now interrupts them.")}</strong>}
                </span>
              </div>
            ) : (
              <div className="flex gap-3 rounded-xl border border-warning/25 bg-warning-soft px-4 py-3 text-xs leading-relaxed text-warning">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 break-words">{info.unsupported_reason}</span>
              </div>
            )
          ) : (
            <p className="text-xs leading-relaxed text-subtle">{t("Ask an administrator to install the update.")}</p>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Version footer + update call-to-action in the sidebar. */
export function SidebarUpdate({ collapsed }: { collapsed: boolean }) {
  const q = useUpdateInfo();
  const [open, setOpen] = useState(false);
  const info = q.data;
  if (!info) return null;
  const running = info.state?.status === "running";
  if (collapsed) {
    return info.update_available ? (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={t("Update to {version}", { version: info.latest?.tag ?? "" })}
          aria-label={t("Update to {version}", { version: info.latest?.tag ?? "" })}
          className="relative mx-auto flex size-9 items-center justify-center rounded-lg bg-accent-soft text-accent ring-1 ring-inset ring-accent/25 transition-colors hover:ring-accent/60 focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]"
        >
          {running ? <Loader2 className="size-4 animate-spin" /> : <ArrowUpCircle className="size-4" />}
          <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-accent ring-2 ring-surface" />
        </button>
        <UpdateModal open={open} onClose={() => setOpen(false)} info={info} />
      </>
    ) : null;
  }
  return (
    <>
      {info.update_available ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="group flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-accent/30 bg-accent-soft px-2.5 py-2 text-left transition-colors hover:border-accent/60 focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]"
        >
          {running ? <Loader2 className="size-4 shrink-0 animate-spin text-accent" /> : <ArrowUpCircle className="size-4 shrink-0 text-accent" />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold leading-4 text-fg">{running ? t("Updating…") : t("Update available")}</span>
            <span className="tabular block truncate text-2xs text-muted">
              {info.current} → {info.latest?.tag}
            </span>
          </span>
          <ChevronRight className="size-3.5 shrink-0 text-faint transition-colors group-hover:text-accent" />
        </button>
      ) : (
        <div className="flex min-w-0 items-center justify-between gap-2 px-2 text-2xs text-faint" title={info.checked_at ? t("Checked {time}", { time: timeAgo(info.checked_at) }) : undefined}>
          <span className="tabular truncate">PortDock {info.current}</span>
          {info.latest && (
            <span className="flex shrink-0 items-center gap-1 text-success">
              <CheckCircle2 className="size-3" /> {t("Up to date")}
            </span>
          )}
        </div>
      )}
      <UpdateModal open={open} onClose={() => setOpen(false)} info={info} />
    </>
  );
}

// ---------- Settings → Updates ----------

export function UpdateSettings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["system-update"], queryFn: () => api.get<UpdateInfo>("/system/update") });
  const [f, setF] = useState({ repo: "", image: "", token: "", channel: "stable", auto: false, verify: "required" });
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const s = q.data?.settings;
    if (s) setF({ repo: s.overridden ? s.repo : "", image: s.image, token: "", channel: s.channel, auto: s.auto, verify: s.verify ?? "required" });
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api.put<UpdateInfo>("/system/update/settings", { ...f, repo: f.repo === q.data?.settings?.official_repo ? "" : f.repo }),
    onSuccess: (d) => {
      qc.setQueryData(["system-update"], d);
      toast.success(t("Update settings saved"));
    },
    onError: (e) => toast.error(e.message),
  });
  const check = useMutation({
    mutationFn: () => api.post<UpdateInfo>("/system/update/check"),
    onSuccess: (d) => {
      qc.setQueryData(["system-update"], d);
      d.error ? toast.error(d.error) : d.update_available ? toast.success(t("{version} is available", { version: d.latest?.tag ?? "" })) : toast.success(t("PortDock is up to date"));
    },
    onError: (e) => toast.error(e.message),
  });
  if (q.isLoading) return <Loading />;
  const d = q.data!;
  const st = d.state;
  return (
    <div className="space-y-4 sm:space-y-6">
      {/* The installed version and what to do about it. */}
      <Card className={cn("@container", d.update_available && "border-accent/40")}>
        <div className="flex flex-col gap-4 p-4 sm:p-5 @2xl:flex-row @2xl:items-center @2xl:gap-5">
          <div className="flex min-w-0 flex-1 items-start gap-3.5">
            <IconTile size="lg" tone={d.update_available ? "accent" : d.latest ? "success" : "neutral"}>
              {d.update_available || !d.latest ? <ArrowUpCircle /> : <CheckCircle2 />}
            </IconTile>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <span className="tabular text-lg font-semibold leading-6 tracking-[-0.02em]">PortDock {d.current}</span>
                {d.update_available ? <Badge tone="accent">{t("{version} available", { version: d.latest?.tag ?? "" })}</Badge> : d.latest ? <Badge tone="success">{t("Up to date")}</Badge> : null}
              </div>
              <div className="mt-1 text-[13px] leading-relaxed text-subtle">
                {d.error ? <span className="break-words text-warning">{d.error}</span> : d.checked_at ? t("Last checked {time}", { time: timeAgo(d.checked_at) }) : t("Not checked yet")}
                {d.latest && !d.update_available && ` · ${t("latest release {version}", { version: d.latest.tag })}`}
              </div>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row @2xl:shrink-0">
            <Button icon={<RefreshCw />} loading={check.isPending} onClick={() => check.mutate()} className="justify-center">
              {t("Check now")}
            </Button>
            {d.update_available && (
              <Button variant="primary" icon={<ArrowUpCircle />} onClick={() => setOpen(true)} className="justify-center">
                {t("Update to {version}", { version: d.latest?.tag ?? "" })}
              </Button>
            )}
          </div>
        </div>
        {d.supported === false && (
          <div className="flex gap-3 border-t border-warning/25 bg-warning-soft px-4 py-3 text-xs leading-relaxed text-warning sm:px-5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">{d.unsupported_reason}</span>
          </div>
        )}
      </Card>

      <Card
        title={t("Preferences")}
        description={
          d.settings?.repo ? (
            tx(
              d.settings.overridden
                ? "Updates come from the official releases at {link} (custom source) — nothing to configure. PortDock checks every 6 hours."
                : "Updates come from the official releases at {link} — nothing to configure. PortDock checks every 6 hours.",
              {
                link: (
                  <a href={`https://github.com/${d.settings.repo}/releases`} target="_blank" rel="noreferrer" className="break-all font-medium text-accent underline-offset-2 hover:underline">
                    github.com/{d.settings.repo}
                  </a>
                ),
              },
            )
          ) : (
            t("This is a development build. Installations from a published release find their updates automatically.")
          )
        }
        actions={
          <Button size="sm" variant="primary" icon={<Save />} loading={save.isPending} onClick={() => save.mutate()}>
            {t("Save")}
          </Button>
        }
      >
        <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-2 md:gap-x-6">
          <Field label={t("Channel")}>
            <Select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>
              <option value="stable">{t("Stable releases")}</option>
              <option value="prerelease">{t("Include pre-releases (beta, rc)")}</option>
            </Select>
          </Field>
          <div className="rounded-lg border border-border bg-surface-2/40 p-3.5 md:self-start">
            <Switch checked={f.auto} onChange={(v) => setF({ ...f, auto: v })} label={t("Install stable updates automatically")} description={t("Between 02:00 and 05:00 in the instance time zone, and never while deployments are running.")} />
          </div>
          <Field
            label={t("Image signature")}
            className="md:col-span-2"
            hint={
              f.verify === "required"
                ? t("Before installing, cosign checks that the image was signed by the release workflow of the source repository; an unsigned or foreign image is not installed.")
                : f.verify === "warn"
                  ? t("The signature is checked, but an update proceeds when it cannot be verified (for networks without access to Sigstore). The update log says so.")
                  : t("The signature is not checked. Use only with a trusted private mirror.")
            }
          >
            <Select value={f.verify} onChange={(e) => setF({ ...f, verify: e.target.value })}>
              <option value="required">{t("Required (recommended)")}</option>
              <option value="warn">{t("Check, but install anyway")}</option>
              <option value="off">{t("Off")}</option>
            </Select>
          </Field>
        </div>
        <details className="group border-t border-border">
          <summary className="flex min-h-11 cursor-pointer list-none select-none items-center gap-2 px-4 py-3 text-[13px] font-medium text-muted transition-colors hover:bg-surface-2/60 hover:text-fg sm:px-5 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 shrink-0 text-faint transition-transform group-open:rotate-90" />
            <span className="min-w-0">{t("Advanced: custom release source (forks, private mirrors)")}</span>
          </summary>
          <div className="grid gap-4 border-t border-border p-4 sm:grid-cols-2 sm:p-5">
            <Field label={t("GitHub repository")} hint={d.settings?.official_repo ? t("owner/name. Leave empty to use the official source ({repo}).", { repo: d.settings.official_repo }) : t("owner/name. Leave empty to use the official source.")}>
              <Input value={f.repo === d.settings?.official_repo ? "" : f.repo} onChange={(e) => setF({ ...f, repo: e.target.value })} placeholder={d.settings?.official_repo || "acme/portdock"} className="font-mono text-xs" />
            </Field>
            <Field label={t("Container image")} hint={t("Without tag. Default: {image}", { image: d.settings?.default_image || "ghcr.io/<owner>/<repo>" })}>
              <Input value={f.image} onChange={(e) => setF({ ...f, image: e.target.value })} placeholder={d.settings?.default_image} className="font-mono text-xs" />
            </Field>
            <Field label={t("Access token")} hint={d.settings?.token_set ? t("A token is stored; type to replace it.") : t("Only for private repositories or images.")}>
              <PasswordInput value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} placeholder={d.settings?.token_set ? "••••••••" : "ghp_…"} />
            </Field>
          </div>
        </details>
      </Card>

      {st?.status && (
        <Card title={t("Last update")} description={t("{from} → {to} · started {time}", { from: st.from || "?", to: st.to, time: timeAgo(st.started_at) })} actions={<Badge tone={st.status === "success" ? "success" : st.status === "running" ? "info" : "danger"}>{statusLabel[st.status] ? t(statusLabel[st.status]) : st.status.replace("_", " ")}</Badge>}>
          <div className="space-y-3 p-4 sm:p-5">
            {st.error && (
              <div className="flex gap-3 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-xs leading-relaxed text-danger">
                <XCircle className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 break-words">{st.error}</span>
              </div>
            )}
            {st.backup && <div className="text-xs leading-relaxed text-subtle">{tx("Backup: {file}", { file: <code className="break-all font-mono text-fg">{st.backup}</code> })}</div>}
            <StepLog steps={st.steps} time={(d) => d.toLocaleString(intlLocale())} className="max-h-[40vh] sm:max-h-64" />
          </div>
        </Card>
      )}
      <UpdateModal open={open} onClose={() => setOpen(false)} info={d} />
    </div>
  );
}
