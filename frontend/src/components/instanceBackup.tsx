import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CloudDownload, Download, FileArchive, HardDriveDownload, Play, RotateCcw, Save, ShieldCheck, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { api, waitForRestart } from "../lib/api";
import { cn, formatBytes, timeAgo } from "../lib/utils";
import { t, tk } from "../lib/i18n";
import { Badge, Button, Card, Empty, ErrorBox, Field, IconTile, Input, Loading, Modal, PasswordInput, Select, Spinner, Switch, useConfirm } from "./ui";
import { useUser } from "./Layout";

type BackupFile = { name: string; size: number; created_at: string };
type S3Object = { name: string; size: number; modified: string };
type InstanceBackup = {
  enabled: boolean;
  schedule: string;
  retention: number;
  upload_s3: boolean;
  passphrase_set: boolean;
  last: { at: string; status: "success" | "failed"; file?: string; message?: string } | null;
  files: BackupFile[];
  s3_configured: boolean;
};

const presets = [
  { value: "0 3 * * *", label: tk("Every day at 03:00") },
  { value: "0 */6 * * *", label: tk("Every 6 hours") },
  { value: "0 * * * *", label: tk("Every hour") },
  { value: "0 3 * * 0", label: tk("Every Sunday at 03:00") },
];

/** Full-screen notice while PortDock restarts to apply a restore. */
export function RestartingOverlay({ open }: { open: boolean }) {
  if (!open) return null;
  return (
    <div className="animate-fade fixed inset-0 z-[100] flex items-center justify-center bg-canvas/90 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface px-6 py-8 text-center shadow-pop">
        <IconTile size="lg" className="mx-auto">
          <Spinner className="text-accent" />
        </IconTile>
        <h2 className="mt-4 text-base font-semibold tracking-[-0.01em]">{t("Restoring the backup…")}</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-subtle">{t("PortDock restarts with the restored data. This page reloads when it is back.")}</p>
      </div>
    </div>
  );
}

async function afterRestore(setRestarting: (v: boolean) => void) {
  setRestarting(true);
  const back = await waitForRestart();
  if (!back) {
    setRestarting(false);
    toast.error(t("PortDock did not come back. Check that its container restarts (restart: unless-stopped) and look at its logs."));
    return;
  }
  location.href = "/login";
}

/** Settings → Backup storage: scheduled, encrypted backup of PortDock itself. */
export function InstanceBackupCard() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const owner = useUser().role === "owner";
  const q = useQuery({ queryKey: ["instance-backup"], queryFn: () => api.get<InstanceBackup>("/system/backup") });
  const [f, setF] = useState({ enabled: false, schedule: presets[0].value, retention: 7, upload_s3: false, passphrase: "" });
  const [custom, setCustom] = useState(false);
  const [showS3, setShowS3] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [restoreName, setRestoreName] = useState<string | null>(null);
  useEffect(() => {
    if (!q.data) return;
    setF({ enabled: q.data.enabled, schedule: q.data.schedule, retention: q.data.retention, upload_s3: q.data.upload_s3, passphrase: "" });
    setCustom(!presets.some((p) => p.value === q.data.schedule));
  }, [q.data]);
  const s3 = useQuery({ queryKey: ["instance-backup-s3"], queryFn: () => api.get<S3Object[]>("/system/backup/s3"), enabled: showS3 });

  const onData = (d: InstanceBackup) => qc.setQueryData(["instance-backup"], d);
  const save = useMutation({
    mutationFn: () => api.put<InstanceBackup>("/system/backup", f),
    onSuccess: (d) => {
      onData(d);
      toast.success(t("Instance backup settings saved"));
    },
    onError: (e) => toast.error(e.message),
  });
  const run = useMutation({
    mutationFn: () => api.post<InstanceBackup>("/system/backup/run"),
    onSuccess: (d) => {
      onData(d);
      if (d.last?.message) toast.warning(t("Backup saved on the server"), { description: d.last.message });
      else toast.success(t("Instance backed up"));
      if (showS3) qc.invalidateQueries({ queryKey: ["instance-backup-s3"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (name: string) => api.del<InstanceBackup>(`/system/backup/files/${encodeURIComponent(name)}`),
    onSuccess: onData,
    onError: (e) => toast.error(e.message),
  });
  const fetchS3 = useMutation({
    mutationFn: (name: string) => api.post<InstanceBackup>(`/system/backup/s3/${encodeURIComponent(name)}/fetch`),
    onSuccess: (d) => {
      onData(d);
      toast.success(t("Copied to the server"));
    },
    onError: (e) => toast.error(e.message),
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data!;

  return (
    <>
      <RestartingOverlay open={restarting} />
      <Card
        // A long description next to actions: below 16rem of room the actions go under the title instead of squeezing it.
        className="[&>header>div:first-child]:basis-64"
        title={t("Instance backup")}
        description={t("Backs up PortDock itself: projects, applications, domains, variables, connections and the key that encrypts them. Restore it on a new server from the first-run page.")}
        actions={
          <Button icon={<Play />} loading={run.isPending} disabled={!d.passphrase_set} onClick={() => run.mutate()}>
            {t("Back up now")}
          </Button>
        }
      >
        <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
          <div className="rounded-lg border border-border bg-surface-2/50 px-4 py-3 sm:col-span-2">
            <Switch checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label={t("Back up on a schedule")} />
          </div>
          <Field label={t("Schedule")} hint={custom ? t("Cron expression (minute hour day month weekday), in the instance timezone.") : undefined}>
            <div className="space-y-2">
              <Select
                value={custom ? "custom" : f.schedule}
                onChange={(e) => {
                  if (e.target.value === "custom") setCustom(true);
                  else {
                    setCustom(false);
                    setF({ ...f, schedule: e.target.value });
                  }
                }}
              >
                {presets.map((p) => (
                  <option key={p.value} value={p.value}>
                    {t(p.label)}
                  </option>
                ))}
                <option value="custom">{t("Custom (cron)")}</option>
              </Select>
              {custom && <Input className="font-mono" value={f.schedule} onChange={(e) => setF({ ...f, schedule: e.target.value })} placeholder="30 2 * * *" />}
            </div>
          </Field>
          <Field label={t("Backups kept")} hint={t("Older backups are deleted, on the server and in S3.")}>
            <Input type="number" min={1} max={365} value={f.retention} onChange={(e) => setF({ ...f, retention: Number(e.target.value) })} />
          </Field>
          <Field
            label={t("Backup passphrase")}
            className="sm:col-span-2"
            hint={t("Encrypts the backups. Keep it somewhere safe outside PortDock: without it, a backup cannot be restored. At least 12 characters.")}
          >
            <PasswordInput value={f.passphrase} onChange={(e) => setF({ ...f, passphrase: e.target.value })} placeholder={d.passphrase_set ? t("A passphrase is stored; enter a new one to replace it.") : ""} autoComplete="new-password" />
          </Field>
          <div className="rounded-lg border border-border bg-surface-2/50 px-4 py-3 sm:col-span-2">
            <Switch
              checked={f.upload_s3}
              disabled={!d.s3_configured && !f.upload_s3}
              onChange={(v) => setF({ ...f, upload_s3: v })}
              label={t("Upload to S3")}
              description={d.s3_configured ? t("Each backup is copied to the S3 destination below (portdock/instance/).") : t("Configure the S3 destination below first.")}
            />
          </div>
        </div>
        <div className="flex flex-col gap-3 border-t border-border bg-surface-2/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <LastRun last={d.last} />
          <Button variant="primary" className="w-full shrink-0 justify-center sm:w-auto" icon={<Save />} loading={save.isPending} onClick={() => save.mutate()}>
            {t("Save")}
          </Button>
        </div>
        <div className="border-t border-border">
          {d.files.length === 0 ? (
            <div className="p-4 sm:p-5">
              <Empty compact icon={<ShieldCheck />} title={t("No instance backups yet")} description={t("Set a passphrase, then back up now or on a schedule.")} />
            </div>
          ) : (
            <>
              <SectionLabel>{t("On the server")}</SectionLabel>
              <div className="divide-y divide-border">
                {d.files.map((b) => (
                  <div key={b.name} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                    <IconTile size="sm" tone="neutral" className="max-sm:hidden">
                      <FileArchive />
                    </IconTile>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-xs font-medium" title={b.name}>
                        {b.name}
                      </div>
                      <div className="tabular mt-0.5 text-xs text-subtle">
                        {formatBytes(b.size)} <span className="text-faint">·</span> <span title={b.created_at}>{timeAgo(b.created_at)}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <a href={`/api/system/backup/files/${encodeURIComponent(b.name)}`} download title={t("Download")} aria-label={t("Download")} className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg">
                        <Download className="size-4" />
                      </a>
                      {owner && (
                        <Button size="icon-sm" variant="ghost" title={t("Restore")} aria-label={t("Restore")} onClick={() => setRestoreName(b.name)}>
                          <RotateCcw />
                        </Button>
                      )}
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title={t("Delete")}
                        aria-label={t("Delete")}
                        onClick={async () => (await confirm({ title: t("Delete {name}?", { name: b.name }), danger: true, confirmText: t("Delete") })) && del.mutate(b.name)}
                      >
                        <Trash2 className="text-danger" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        {d.s3_configured && (
          <div className="border-t border-border">
            {!showS3 ? (
              <div className="px-4 py-3 sm:px-5">
                <Button icon={<CloudDownload />} className="w-full justify-center sm:w-auto" onClick={() => setShowS3(true)}>
                  {t("Show the backups in S3")}
                </Button>
              </div>
            ) : s3.isLoading ? (
              <div className="p-4 sm:p-5">
                <Loading rows={2} />
              </div>
            ) : s3.error ? (
              <div className="p-4 sm:p-5">
                <ErrorBox error={s3.error} />
              </div>
            ) : (s3.data ?? []).length === 0 ? (
              <p className="px-4 py-4 text-[13px] text-subtle sm:px-5">{t("No instance backups in S3.")}</p>
            ) : (
              <>
                <SectionLabel>{t("Backups in S3")}</SectionLabel>
                <div className="divide-y divide-border">
                  {(s3.data ?? []).map((o) => (
                    <div key={o.name} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-3 sm:px-5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono text-xs font-medium" title={o.name}>
                          {o.name}
                        </div>
                        <div className="tabular mt-0.5 text-xs text-subtle">
                          {formatBytes(o.size)} <span className="text-faint">·</span> {o.modified}
                        </div>
                      </div>
                      <div className="shrink-0">
                        {d.files.some((f) => f.name === o.name) ? (
                          <Badge tone="success">{t("On the server")}</Badge>
                        ) : (
                          <Button size="sm" icon={<HardDriveDownload />} loading={fetchS3.isPending && fetchS3.variables === o.name} onClick={() => fetchS3.mutate(o.name)}>
                            {t("Copy to the server")}
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </Card>
      <RestoreModal name={restoreName} onClose={() => setRestoreName(null)} onRestarting={() => afterRestore(setRestarting)} />
    </>
  );
}

/** The small caps heading of a list inside the card. */
function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="border-b border-border bg-surface-2/70 px-4 py-2 text-2xs font-semibold uppercase tracking-wider text-subtle sm:px-5">{children}</div>;
}

function LastRun({ last }: { last: InstanceBackup["last"] }) {
  if (!last) return <span className="text-[13px] text-subtle">{t("Never backed up")}</span>;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle">
      {last.status === "success" ? <Badge tone="success">{t("Last backup succeeded")}</Badge> : <Badge tone="danger">{t("Last backup failed")}</Badge>}
      <span title={last.at}>{timeAgo(last.at)}</span>
      {last.message && <span className="min-w-0 max-w-md truncate" title={last.message}>· {last.message}</span>}
    </span>
  );
}

function RestoreModal({ name, onClose, onRestarting }: { name: string | null; onClose: () => void; onRestarting: () => void }) {
  const [passphrase, setPassphrase] = useState("");
  const [typed, setTyped] = useState("");
  const restore = useMutation({
    mutationFn: () => api.post(`/system/backup/files/${encodeURIComponent(name!)}/restore`, { passphrase }),
    onSuccess: () => {
      onClose();
      onRestarting();
    },
    onError: (e) => toast.error(e.message),
  });
  useEffect(() => {
    setPassphrase("");
    setTyped("");
  }, [name]);
  return (
    <Modal
      open={!!name}
      onClose={onClose}
      title={t("Restore the instance?")}
      description={t("Everything in PortDock (accounts, projects, settings) goes back to how it was in this backup. Running containers are not touched. PortDock restarts; the current data is kept on the server in restore/replaced-*.")}
      footer={
        <>
          <Button onClick={onClose}>{t("Cancel")}</Button>
          <Button variant="destructive" icon={<RotateCcw />} loading={restore.isPending} disabled={typed !== "RESTORE"} onClick={() => restore.mutate()}>
            {t("Restore and restart")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-2/70 px-3 py-2.5">
          <FileArchive className="size-4 shrink-0 text-subtle" />
          <span className="min-w-0 break-all font-mono text-xs">{name}</span>
        </div>
        <Field label={t("Backup passphrase")} hint={t("Leave empty to use the stored passphrase.")}>
          <PasswordInput value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
        </Field>
        <Field label={t("Type RESTORE to confirm")}>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="RESTORE" />
        </Field>
      </div>
    </Modal>
  );
}

/** First-run page: rebuild an instance from a backup instead of creating an owner. */
export function SetupRestore({ onCancel, setupToken = "" }: { onCancel: () => void; setupToken?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [restarting, setRestarting] = useState(false);
  const restore = useMutation({
    mutationFn: () => {
      const form = new FormData();
      if (setupToken) form.append("setup_token", setupToken); // before the file, like the passphrase
      form.append("passphrase", passphrase); // before the file: the server streams it
      form.append("file", file!);
      return api.upload("/setup/restore", form);
    },
    onSuccess: () => afterRestore(setRestarting),
  });
  return (
    <form
      className="w-full max-w-[400px]"
      onSubmit={(e) => {
        e.preventDefault();
        if (file && passphrase) restore.mutate();
      }}
    >
      <RestartingOverlay open={restarting} />
      <h1 className="text-2xl font-semibold tracking-[-0.025em] sm:text-[28px]">{t("Restore from a backup")}</h1>
      <p className="mt-2 text-sm leading-relaxed text-subtle">
        {t("Rebuild a PortDock instance from its backup (.tar.gz.age): accounts, projects, settings and connections come back as they were.")}
      </p>
      <div className="mt-8 space-y-4">
        <Field label={t("Backup file")}>
          <label
            className={cn(
              "flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-dashed px-3 py-2 text-[13px] transition-colors focus-within:ring-[3px] focus-within:ring-[var(--ring)]",
              file ? "border-accent bg-accent-soft text-fg" : "border-border-strong text-muted hover:border-accent hover:bg-surface-2",
            )}
          >
            <IconTile size="sm" tone={file ? "accent" : "neutral"}>
              {file ? <FileArchive /> : <Upload />}
            </IconTile>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{file ? file.name : t("Choose a file")}</span>
              {file && <span className="tabular block text-xs text-subtle">{formatBytes(file.size)}</span>}
            </span>
            <input type="file" className="sr-only" accept=".age" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
        </Field>
        <Field label={t("Backup passphrase")}>
          <PasswordInput className="h-11" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} required />
        </Field>
        {restore.error ? <ErrorBox error={restore.error} title={t("Restore failed")} /> : null}
        <Button type="submit" variant="primary" size="lg" className="w-full justify-center" loading={restore.isPending} disabled={!file || !passphrase} icon={<RotateCcw />}>
          {t("Restore instance")}
        </Button>
        <div className="text-center">
          <button type="button" onClick={onCancel} className="inline-flex min-h-9 items-center text-[13px] font-medium text-accent underline-offset-2 hover:underline">
            {t("Create a new owner account instead")}
          </button>
        </div>
      </div>
    </form>
  );
}
