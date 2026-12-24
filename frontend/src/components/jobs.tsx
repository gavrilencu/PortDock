import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Clock, History, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { ApplicationDetail } from "../lib/types";
import { timeAgo } from "../lib/utils";
import { t, tk } from "../lib/i18n";
import { Badge, Button, Card, Empty, ErrorBox, Field, IconTile, Input, Loading, Modal, Select, Switch, Table, Textarea, useConfirm } from "./ui";
import { cn } from "../lib/utils";
import { useComposeServices } from "./Domains";

type Job = {
  id: number;
  name: string;
  schedule: string;
  command: string;
  service: string;
  timeout: number;
  enabled: boolean;
  last_run_at: string;
  last_status: "" | "running" | "success" | "failed" | "timeout";
  next_run_at: string;
};
type Run = { id: number; trigger: string; status: Job["last_status"]; exit_code: number; output?: string; started_at: string; finished_at: string };
type JobForm = { id?: number; name: string; schedule: string; command: string; service: string; timeout: number };

const presets = [
  { value: "*/15 * * * *", label: tk("Every 15 minutes") },
  { value: "0 * * * *", label: tk("Every hour") },
  { value: "0 3 * * *", label: tk("Every day at 03:00") },
  { value: "0 6 * * 1", label: tk("Every Monday at 06:00") },
  { value: "0 0 1 * *", label: tk("On the 1st of every month") },
];
const timeouts = [60, 300, 900, 3600, 21600, 86400];
const timeoutLabel = (s: number) => (s < 3600 ? t("{n} minute|{n} minutes", { n: Math.round(s / 60) }) : t("{n} hour|{n} hours", { n: Math.round(s / 3600) }));

const statusTone = { success: "success", failed: "danger", timeout: "warning", running: "info", "": "neutral" } as const;
const statusLabel = { success: tk("Succeeded"), failed: tk("Failed"), timeout: tk("Timed out"), running: tk("Running"), "": tk("Never run") };

function StatusBadge({ status }: { status: Job["last_status"] }) {
  return <Badge tone={statusTone[status] ?? "neutral"}>{t(statusLabel[status] ?? status)}</Badge>;
}

function duration(r: Run) {
  if (!r.finished_at) return "…";
  const s = Math.max(0, Math.round((new Date(r.finished_at).getTime() - new Date(r.started_at).getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/** Application → Jobs: commands run on a schedule. */
export function JobsTab({ app }: { app: ApplicationDetail }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const key = ["jobs", app.id];
  const jobs = useQuery({
    queryKey: key,
    queryFn: () => api.get<Job[]>(`/applications/${app.id}/jobs`),
    refetchInterval: (q) => ((q.state.data ?? []).some((j) => j.last_status === "running") ? 3000 : false),
  });
  const [form, setForm] = useState<JobForm | null>(null);
  const [history, setHistory] = useState<Job | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const save = useMutation({
    mutationFn: (f: JobForm) => (f.id ? api.patch(`/jobs/${f.id}`, f) : api.post(`/applications/${app.id}/jobs`, f)),
    onSuccess: (_, f) => {
      setForm(null);
      refresh();
      toast.success(f.id ? t("Job updated") : t("Job created"));
    },
    onError: (e) => toast.error(e.message),
  });
  const toggle = useMutation({
    mutationFn: (j: Job) => api.patch(`/jobs/${j.id}`, { enabled: !j.enabled }),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const run = useMutation({
    mutationFn: (j: Job) => api.post(`/jobs/${j.id}/run`),
    onSuccess: (_, j) => {
      refresh();
      toast.success(t("{name} started", { name: j.name }));
    },
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (j: Job) => api.del(`/jobs/${j.id}`),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  if (jobs.isLoading) return <Loading />;
  if (jobs.error) return <ErrorBox error={jobs.error} />;
  const list = jobs.data ?? [];
  const canWrite = app.access.can_write;
  const canRun = app.access.can_deploy;
  const openNew = () => setForm({ name: "", schedule: presets[2].value, command: "", service: "", timeout: 3600 });

  const actions = (j: Job, size: "icon-sm" | "icon") => (
    <div className="flex shrink-0 justify-end gap-0.5">
      {canRun && (
        <Button size={size} variant="ghost" title={t("Run now")} aria-label={t("Run now")} disabled={j.last_status === "running"} loading={run.isPending && run.variables?.id === j.id} onClick={() => run.mutate(j)}>
          {!(run.isPending && run.variables?.id === j.id) && <Play />}
        </Button>
      )}
      <Button size={size} variant="ghost" title={t("Runs")} aria-label={t("Runs")} onClick={() => setHistory(j)}>
        <History />
      </Button>
      {canWrite && (
        <>
          <Button size={size} variant="ghost" title={t("Edit")} aria-label={t("Edit")} onClick={() => setForm({ id: j.id, name: j.name, schedule: j.schedule, command: j.command, service: j.service, timeout: j.timeout })}>
            <Pencil />
          </Button>
          <Button
            size={size}
            variant="ghost"
            title={t("Delete")}
            aria-label={t("Delete")}
            onClick={async () => (await confirm({ title: t("Delete {name}?", { name: j.name }), description: t("Its run history is deleted too."), danger: true, confirmText: t("Delete") })) && del.mutate(j)}
          >
            <Trash2 className="text-danger" />
          </Button>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      <Card>
        {/* Title, description and the action stacked on a phone (the header of Card squeezes them side by side). */}
        <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-5">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold leading-5 tracking-[-0.01em]">{t("Scheduled jobs")}</h3>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-subtle">
            {app.build_pack === "compose"
              ? t("Commands run on a schedule inside a running container of the application, in the instance time zone.")
              : t("Commands run on a schedule in a new container of the application's current image, with its variables and persistent storage, in the instance time zone.")}
          </p>
        </div>
        {canWrite && (
          <Button variant="primary" className="shrink-0 max-sm:h-10 max-sm:justify-center" icon={<Plus />} onClick={openNew}>
            {t("Add job")}
          </Button>
        )}
        </div>
        {list.length === 0 ? (
          <div className="p-4 sm:p-5">
            <Empty compact icon={<CalendarClock />} title={t("No scheduled jobs")} description={t("Nightly reports, clean-ups, synchronizations: add a command and a schedule.")} />
          </div>
        ) : (
          <>
          {/* Phones and tablets: one stacked row per job. */}
          <div className="divide-y divide-border lg:hidden">
            {list.map((j) => (
              <div key={j.id} className="px-4 py-3.5 sm:px-5">
                <div className="flex items-start gap-3">
                  <IconTile size="sm" tone={j.enabled ? "accent" : "neutral"} className="mt-0.5">
                    <CalendarClock />
                  </IconTile>
                  <div className={cn("min-w-0 flex-1", !j.enabled && "opacity-60")}>
                    <div className="text-[13px] font-medium [overflow-wrap:anywhere]">{j.name}</div>
                    <div className="mt-0.5 break-all font-mono text-xs text-subtle">
                      {j.service ? `${j.service}: ` : ""}
                      {j.command}
                    </div>
                  </div>
                  <Switch checked={j.enabled} disabled={!canWrite} onChange={() => toggle.mutate(j)} />
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-11 text-xs text-subtle">
                  <code className="rounded-md border border-border bg-surface-2/70 px-1.5 py-0.5 font-mono text-2xs text-muted">{j.schedule}</code>
                  <StatusBadge status={j.last_status} />
                  {j.last_run_at && <span>{timeAgo(j.last_run_at)}</span>}
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2 pl-11">
                  <span className="flex min-w-0 items-start gap-1.5 text-xs leading-snug text-subtle">
                    {j.next_run_at && (
                      <>
                        <Clock className="mt-px size-3.5 shrink-0" />
                        <span className="min-w-0">
                          {t("Next run")} · {new Date(j.next_run_at).toLocaleString()}
                        </span>
                      </>
                    )}
                  </span>
                  {actions(j, "icon")}
                </div>
              </div>
            ))}
          </div>
          <Table className="max-lg:hidden">
            <thead>
              <tr>
                <th>{t("Job")}</th>
                <th>{t("Schedule")}</th>
                <th>{t("Last run")}</th>
                <th>{t("Next run")}</th>
                <th className="!text-center">{t("Enabled")}</th>
                <th className="!text-right">{t("Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((j) => (
                <tr key={j.id} className={j.enabled ? undefined : "opacity-60"}>
                  <td className="max-w-sm">
                    <div className="font-medium">{j.name}</div>
                    <div className="truncate font-mono text-xs text-subtle" title={j.command}>
                      {j.service ? `${j.service}: ` : ""}
                      {j.command}
                    </div>
                  </td>
                  <td className="font-mono text-[13px]">{j.schedule}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={j.last_status} />
                      {j.last_run_at && <span className="text-xs text-subtle">{timeAgo(j.last_run_at)}</span>}
                    </div>
                  </td>
                  <td className="text-xs text-muted">{j.next_run_at ? new Date(j.next_run_at).toLocaleString() : "—"}</td>
                  <td className="text-center">
                    <div className="inline-flex">
                      <Switch checked={j.enabled} disabled={!canWrite} onChange={() => toggle.mutate(j)} />
                    </div>
                  </td>
                  <td>{actions(j, "icon-sm")}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          </>
        )}
      </Card>
      <JobModal app={app} form={form} onChange={setForm} onSave={() => form && save.mutate(form)} saving={save.isPending} />
      <RunsModal job={history} onClose={() => setHistory(null)} />
    </div>
  );
}

function JobModal({ app, form, onChange, onSave, saving }: { app: ApplicationDetail; form: JobForm | null; onChange: (f: JobForm | null) => void; onSave: () => void; saving: boolean }) {
  const compose = app.build_pack === "compose";
  const services = useComposeServices(app.id, compose && !!form).data?.services ?? [];
  const custom = !!form && !presets.some((p) => p.value === form.schedule);
  const set = (patch: Partial<JobForm>) => form && onChange({ ...form, ...patch });
  return (
    <Modal
      open={!!form}
      onClose={() => onChange(null)}
      size="lg"
      title={form?.id ? t("Edit job") : t("Add job")}
      footer={
        <>
          <Button onClick={() => onChange(null)}>{t("Cancel")}</Button>
          <Button variant="primary" loading={saving} disabled={!form?.name.trim() || !form?.command.trim() || !form?.schedule.trim()} onClick={onSave}>
            {form?.id ? t("Save changes") : t("Add job")}
          </Button>
        </>
      }
    >
      {form && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Name")} required>
            <Input autoFocus value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder={t("e.g. nightly report")} />
          </Field>
          <Field label={t("Timeout")} hint={t("The run is stopped after this time.")}>
            <Select value={form.timeout} onChange={(e) => set({ timeout: Number(e.target.value) })}>
              {(timeouts.includes(form.timeout) ? timeouts : [...timeouts, form.timeout].sort((a, b) => a - b)).map((s) => (
                <option key={s} value={s}>
                  {timeoutLabel(s)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("Schedule")} required className="sm:col-span-2" hint={custom ? t("Cron expression (minute hour day month weekday), or @hourly, @daily, @every 30m.") : undefined}>
            <div className="space-y-2">
              <Select value={custom ? "custom" : form.schedule} onChange={(e) => set({ schedule: e.target.value === "custom" ? "" : e.target.value })}>
                {presets.map((p) => (
                  <option key={p.value} value={p.value}>
                    {t(p.label)}
                  </option>
                ))}
                <option value="custom">{t("Custom (cron)")}</option>
              </Select>
              {custom && <Input className="font-mono" value={form.schedule} onChange={(e) => set({ schedule: e.target.value })} placeholder="30 2 * * *" />}
            </div>
          </Field>
          {compose && (
            <Field label={t("Service")} className="sm:col-span-2" hint={t("The command runs inside a running container of this service.")}>
              <Select value={form.service} onChange={(e) => set({ service: e.target.value })}>
                <option value="">{app.compose_service ? t("Main service ({name})", { name: app.compose_service }) : t("Main service")}</option>
                {services.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label={t("Command")} required className="sm:col-span-2" hint={t("Run with sh -c; the exit code decides success. The application's variables are available, e.g. $DATABASE_URL.")}>
            <Textarea rows={4} className="font-mono" value={form.command} onChange={(e) => set({ command: e.target.value })} placeholder="npm run report -- --send" />
          </Field>
        </div>
      )}
    </Modal>
  );
}

function RunsModal({ job, onClose }: { job: Job | null; onClose: () => void }) {
  const runs = useQuery({
    queryKey: ["job-runs", job?.id],
    queryFn: () => api.get<Run[]>(`/jobs/${job!.id}/runs`),
    enabled: !!job,
    refetchInterval: (q) => ((q.state.data ?? []).some((r) => r.status === "running") ? 2000 : false),
  });
  const [open, setOpen] = useState<number | null>(null);
  const detail = useQuery({
    queryKey: ["job-run", open],
    queryFn: () => api.get<Run>(`/job-runs/${open}`),
    enabled: open !== null,
    refetchInterval: (q) => (q.state.data?.status === "running" ? 2000 : false),
  });
  return (
    <Modal open={!!job} onClose={() => { setOpen(null); onClose(); }} size="xl" title={t("Runs of {name}", { name: job?.name ?? "" })}>
      {runs.isLoading ? (
        <Loading />
      ) : (runs.data ?? []).length === 0 ? (
        <Empty compact icon={<History />} title={t("No runs yet.")} />
      ) : (
        <div className="space-y-3">
          <div className="max-h-64 overflow-y-auto rounded-lg border border-border">
            <Table>
              <thead>
                <tr>
                  <th>{t("Started")}</th>
                  <th>{t("Status")}</th>
                  <th className="hidden sm:table-cell">{t("Trigger")}</th>
                  <th className="!text-right">{t("Duration")}</th>
                  <th className="hidden !text-right sm:table-cell">{t("Exit code")}</th>
                </tr>
              </thead>
              <tbody>
                {(runs.data ?? []).map((r) => (
                  <tr key={r.id} onClick={() => setOpen(r.id)} className={`cursor-pointer ${open === r.id ? "!bg-accent-soft" : ""}`}>
                    <td className="text-xs" title={r.started_at}>
                      {new Date(r.started_at).toLocaleString()}
                      <div className="text-2xs text-subtle sm:hidden">
                        {r.trigger === "manual" ? t("Manual") : t("Schedule")}
                        {r.status !== "running" && ` · ${t("Exit code")} ${r.exit_code}`}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="hidden text-xs text-muted sm:table-cell">{r.trigger === "manual" ? t("Manual") : t("Schedule")}</td>
                    <td className="text-right text-xs tabular-nums">{duration(r)}</td>
                    <td className="hidden text-right text-xs tabular-nums sm:table-cell">{r.status === "running" ? "…" : r.exit_code}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          {open !== null && (
            <pre className="max-h-[40dvh] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-log p-3.5 font-mono text-xs leading-relaxed text-white/80 sm:max-h-80">
              {detail.data?.output || (detail.isLoading ? "…" : t("No output."))}
            </pre>
          )}
        </div>
      )}
    </Modal>
  );
}
