import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, CircleAlert, Code2, Download, ExternalLink, FileArchive, Globe, Info, Layers, Save, ScanSearch, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { ApplicationDetail, ImageScan, ScanFinding, ScanKind, ScanReport } from "../lib/types";
import { cn, formatBytes, timeAgo } from "../lib/utils";
import { t, tk, tMaybe, tx } from "../lib/i18n";
import { Badge, Button, Card, Empty, Field, IconTile, Input, Loading, Menu, MenuItem, Select, Spinner, StatusBadge, Switch, Table } from "./ui";

type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO" | "UNKNOWN";

const sevLabel: Record<Severity, string> = {
  CRITICAL: tk("Critical"),
  HIGH: tk("High"),
  MEDIUM: tk("Medium"),
  LOW: tk("Low"),
  INFO: tk("Info"),
  UNKNOWN: tk("Unknown"),
};
// Critical is the only solid one, so it stands out from high (both are red).
const sevClass: Record<Severity, string> = {
  CRITICAL: "border-danger bg-danger text-surface",
  HIGH: "border-danger/30 bg-danger-soft text-danger",
  MEDIUM: "border-warning/30 bg-warning-soft text-warning",
  LOW: "border-info/30 bg-info-soft text-info",
  INFO: "border-border bg-surface-2 text-muted",
  UNKNOWN: "border-border bg-surface-2 text-muted",
};
/** The color of a severity in the summary bar and on the dots. */
const sevFill: Record<Severity, string> = {
  CRITICAL: "bg-danger",
  HIGH: "bg-danger/55",
  MEDIUM: "bg-warning",
  LOW: "bg-info",
  INFO: "bg-faint",
  UNKNOWN: "bg-faint",
};

function SevBadge({ sev, n }: { sev: Severity; n?: number }) {
  return (
    <span className={cn("inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-md border px-1.5 text-2xs font-semibold uppercase tracking-wide", sevClass[sev] ?? sevClass.UNKNOWN)}>
      {n !== undefined && <span className="tabular">{n}</span>}
      {t(sevLabel[sev] ?? sevLabel.UNKNOWN)}
    </span>
  );
}

/** Critical, high, medium and low counters of a scan. */
export function ScanCounts({ s }: { s: ImageScan }) {
  if (s.status === "running") return <StatusBadge status="deploying" label={t("Scanning…")} />;
  if (s.status === "failed") return <StatusBadge status="failed" label={t("Failed")} />;
  if (s.critical + s.high + s.medium + s.low + s.unknown === 0)
    return (
      <Badge tone="success">
        <ShieldCheck /> {t("No findings")}
      </Badge>
    );
  return (
    <div className="flex flex-wrap gap-1">
      {s.critical > 0 && <SevBadge sev="CRITICAL" n={s.critical} />}
      {s.high > 0 && <SevBadge sev="HIGH" n={s.high} />}
      {s.medium > 0 && <SevBadge sev="MEDIUM" n={s.medium} />}
      {s.low > 0 && <SevBadge sev="LOW" n={s.low} />}
      {s.unknown > 0 && s.kind === "dast" && <SevBadge sev="INFO" n={s.unknown} />}
    </div>
  );
}

export const kindLabel: Record<ScanKind, string> = { image: tk("Image (Trivy)"), sast: tk("Code (SAST)"), dast: tk("Running app (DAST)") };

const kindIcon: Record<ScanKind, ReactNode> = { image: <Layers />, sast: <Code2 />, dast: <Globe /> };

const reportURL = (appId: number, s: ImageScan, name: string) => `/api/applications/${appId}/scans/${s.id}/reports/${name}`;

/** Download links of the reports of a scan. */
export function ReportLinks({ appId, scan, compact = false }: { appId: number; scan: ImageScan; compact?: boolean }) {
  const reports = scan.reports ?? [];
  if (reports.length === 0) return null;
  const html = reports.find((r) => r.name === "report.html");
  return (
    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      {html && !compact && (
        <a href={`${reportURL(appId, scan, "report.html")}?inline=1`} target="_blank" rel="noreferrer">
          <Button size="sm" icon={<ExternalLink />}>
            {t("Report")}
          </Button>
        </a>
      )}
      <Menu
        trigger={
          compact ? (
            <Button size="icon-sm" variant="ghost" title={t("Download")} aria-label={t("Download")}>
              <Download />
            </Button>
          ) : (
            <Button size="sm" variant="ghost" icon={<Download />}>
              {t("Download")}
            </Button>
          )
        }
      >
        {reports.map((r: ScanReport) => (
          <a key={r.name} href={reportURL(appId, scan, r.name)} download>
            <MenuItem icon={<Download />}>
              <span className="flex w-full items-center justify-between gap-4">
                <span>{t(r.title || r.name)}</span>
                <span className="tabular text-2xs text-faint">{formatBytes(r.size)}</span>
              </span>
            </MenuItem>
          </a>
        ))}
        <a href={`/api/applications/${appId}/scans/${scan.id}/reports.zip`} download>
          <MenuItem icon={<FileArchive />}>{t("All reports (ZIP)")}</MenuItem>
        </a>
      </Menu>
    </div>
  );
}

interface ScansResponse {
  scans: ImageScan[];
  running: boolean;
  scanner: string;
  rules?: string;
  available?: boolean;
  target?: string;
  target_error?: string;
}

export function SecurityTab({ app }: { app: ApplicationDetail }) {
  const [params, setParams] = useSearchParams();
  const kind = (params.get("scan") as ScanKind) || "image";
  const kinds: ScanKind[] = ["image", "sast", "dast"];
  return (
    <div className="space-y-4 sm:space-y-6">
      {/* The three kinds of scan: chips under the tabs of the page, in a row that scrolls on a narrow phone. */}
      <div className="scroll-none -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() =>
              setParams((p) => {
                p.set("scan", k);
                return p;
              })
            }
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border px-3 text-[13px] font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] [&_svg]:size-4",
              kind === k ? "border-accent bg-accent-soft text-accent" : "border-border bg-surface text-muted shadow-xs hover:border-border-strong hover:text-fg [&_svg]:text-faint",
            )}
          >
            {kindIcon[k]}
            {t(kindLabel[k])}
          </button>
        ))}
      </div>
      <KindPanel key={kind} app={app} kind={kind} />
    </div>
  );
}

const intro: Record<ScanKind, string> = {
  image: tk("Images are scanned with {tool} for known vulnerabilities in OS packages and dependencies."),
  sast: tk("The source is analysed with {tool} for insecure code: injections, unsafe deserialization, weak cryptography, secrets…"),
  dast: tk("{tool} explores the running application and reports what it reveals: missing security headers, insecure cookies, information leaks… The baseline scan doesn't attack the application."),
};
const toolLink: Record<ScanKind, [string, string]> = {
  image: ["Trivy", "https://trivy.dev"],
  sast: ["Semgrep", "https://semgrep.dev"],
  dast: ["OWASP ZAP", "https://www.zaproxy.org"],
};

function KindPanel({ app, kind }: { app: ApplicationDetail; kind: ScanKind }) {
  const qc = useQueryClient();
  const scans = useQuery({
    queryKey: ["scans", app.id, kind],
    queryFn: () => api.get<ScansResponse>(`/applications/${app.id}/scans?kind=${kind}`),
    refetchInterval: (q) => (q.state.data?.running ? 3000 : 30_000),
  });
  const [selected, setSelected] = useState<number | null>(null);
  const list = scans.data?.scans ?? [];
  // The latest scan of each image or compose service (one for SAST and DAST).
  const latest = useMemo(() => {
    const seen = new Set<string>();
    return list.filter((s) => {
      const k = kind === "image" ? s.service || "·" : "·";
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [list, kind]);
  const current = list.find((s) => s.id === selected) ?? latest.find((s) => s.status === "success") ?? latest[0];

  const scan = useMutation({
    mutationFn: () => api.post(`/applications/${app.id}/scan`, { kind }),
    onSuccess: () => {
      setSelected(null);
      qc.invalidateQueries({ queryKey: ["scans", app.id, kind] });
      toast.success(t("Scan started"), {
        description:
          kind === "dast"
            ? t("A baseline scan takes a few minutes.")
            : kind === "sast"
              ? t("The branch is cloned and analysed; the first run downloads the rules.")
              : t("The first scan on a server downloads the vulnerability database, which takes a minute."),
      });
    },
    onError: (e) => toast.error(e.message),
  });
  const unavailable = kind === "sast" && scans.data?.available === false;
  const [tool, href] = toolLink[kind];

  return (
    <div className="space-y-4 sm:space-y-6">
      <Card
        // A long description next to actions: below 16rem of room the actions go under the title instead of squeezing it.
        className="[&>header>div:first-child]:basis-64"
        title={kind === "image" ? t("Vulnerabilities") : kind === "sast" ? t("Static analysis") : t("Dynamic scan")}
        description={tx(intro[kind], {
          tool: (
            <a href={href} target="_blank" rel="noreferrer" className="font-medium text-accent underline-offset-2 hover:underline">
              {tool}
            </a>
          ),
        })}
        actions={
          app.access.can_write &&
          !unavailable && (
            <Button variant="primary" icon={<ScanSearch />} loading={scan.isPending} disabled={scans.data?.running} onClick={() => scan.mutate()}>
              {scans.data?.running ? t("Scanning…") : t("Scan now")}
            </Button>
          )
        }
      >
        {scans.isLoading ? (
          <div className="p-4 sm:p-5">
            <Loading />
          </div>
        ) : unavailable ? (
          <div className="flex items-start gap-3 px-4 py-4 text-[13px] leading-relaxed text-muted sm:px-5">
            <Info className="mt-0.5 size-4 shrink-0 text-faint" />
            {t("Static analysis needs the source: this application is deployed from an image.")}
          </div>
        ) : latest.length === 0 ? (
          <div className="p-4 sm:p-5">
            <Empty compact icon={<ShieldAlert />} title={t("Not scanned yet")} description={t("Scan now, or turn on scanning on every deploy.")} />
          </div>
        ) : (
          <div className="divide-y divide-border">
            {latest.map((s) => (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelected(s.id)}
                className={cn(
                  "relative flex w-full cursor-pointer flex-col gap-2.5 px-4 py-3.5 text-left transition-colors sm:flex-row sm:items-center sm:gap-3 sm:px-5",
                  current?.id === s.id ? "bg-accent-soft/60 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-accent" : "hover:bg-surface-2/60",
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <IconTile size="sm" tone={current?.id === s.id ? "accent" : "neutral"}>
                    {kindIcon[s.kind] ?? kindIcon.image}
                  </IconTile>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 truncate text-[13px] font-semibold">{scanTitle(s)}</span>
                      <span className="shrink-0 text-xs text-subtle sm:hidden">{timeAgo(s.finished_at || s.created_at)}</span>
                    </div>
                    <div className="truncate font-mono text-xs text-subtle" title={scanSubtitle(s)}>
                      {scanSubtitle(s)}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:shrink-0 sm:justify-end">
                  <ScanCounts s={s} />
                  <ReportLinks appId={app.id} scan={s} />
                </div>
                <span className="hidden w-24 shrink-0 text-right text-xs text-subtle sm:block">{timeAgo(s.finished_at || s.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {current && !unavailable && <Findings key={current.id} app={app} scan={current} />}

      <ScanSettings app={app} kind={kind} info={scans.data} />

      {list.length > latest.length && (
        <Card title={t("Scan history")}>
          <Table>
            <thead>
              <tr>
                <th>{t("Date")}</th>
                <th className="hidden md:table-cell">{kind === "dast" ? t("Target") : kind === "sast" ? t("Commit") : t("Image")}</th>
                <th className="hidden lg:table-cell">{t("Trigger")}</th>
                <th>{t("Result")}</th>
                <th className="!text-right">{t("Reports")}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id} onClick={() => setSelected(s.id)} className={cn("cursor-pointer", current?.id === s.id && "!bg-accent-soft/60")}>
                  <td className="text-xs">
                    <div className="whitespace-nowrap text-muted">{timeAgo(s.created_at)}</div>
                    <div className="mt-0.5 text-subtle lg:hidden">{s.trigger === "deploy" ? (s.deployment_id ? t("Deployment #{n}", { n: s.deployment_id }) : t("Deployment")) : t("Manual")}</div>
                  </td>
                  <td className="hidden max-w-xs truncate font-mono text-xs md:table-cell" title={scanSubtitle(s)}>
                    {scanSubtitle(s)}
                  </td>
                  <td className="hidden whitespace-nowrap text-xs text-muted lg:table-cell">{s.trigger === "deploy" ? (s.deployment_id ? t("Deployment #{n}", { n: s.deployment_id }) : t("Deployment")) : t("Manual")}</td>
                  <td>
                    <ScanCounts s={s} />
                  </td>
                  <td>
                    <div className="flex justify-end">
                      <ReportLinks appId={app.id} scan={s} compact />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}

function scanTitle(s: ImageScan) {
  if (s.kind === "sast") return t("Source code");
  if (s.kind === "dast") return t("Running application");
  return s.service || t("Application image");
}

function scanSubtitle(s: ImageScan) {
  if (s.kind === "sast") return s.commit_sha ? s.commit_sha.slice(0, 12) : "—";
  if (s.kind === "dast") return s.target;
  return s.service ? `${s.service} · ${s.image}` : s.image;
}

function ScanSettings({ app, kind, info }: { app: ApplicationDetail; kind: ScanKind; info?: ScansResponse }) {
  const qc = useQueryClient();
  const pick = (a: ApplicationDetail) => ({
    scan_on_deploy: a.scan_on_deploy,
    scan_block: a.scan_block,
    scan_ignore_unfixed: a.scan_ignore_unfixed,
    sast_on_deploy: a.sast_on_deploy,
    sast_block: a.sast_block,
    dast_on_deploy: a.dast_on_deploy,
    dast_target: a.dast_target,
  });
  const [f, setF] = useState(pick(app));
  useEffect(() => setF(pick(app)), [app]);
  const dirty = JSON.stringify(f) !== JSON.stringify(pick(app));
  const save = useMutation({
    mutationFn: () => api.patch<ApplicationDetail>(`/applications/${app.id}`, f),
    onSuccess: (a) => {
      qc.setQueryData(["application", app.id], a);
      qc.invalidateQueries({ queryKey: ["scans", app.id] });
      toast.success(t("Security settings saved"));
    },
    onError: (e) => toast.error(e.message),
  });
  const compose = app.build_pack === "compose";
  const ro = !app.access.can_write;
  return (
    <Card
      title={kind === "image" ? t("Vulnerability scanning") : kind === "sast" ? t("Static analysis settings") : t("Dynamic scan settings")}
      actions={
        dirty && (
          <Button variant="primary" icon={<Save />} loading={save.isPending} onClick={() => save.mutate()}>
            {t("Save")}
          </Button>
        )
      }
    >
      <div className="grid gap-x-8 gap-y-5 p-4 sm:p-5 md:grid-cols-2">
        {kind === "image" && (
          <>
            <Switch
              checked={f.scan_on_deploy}
              disabled={ro}
              onChange={(v) => setF({ ...f, scan_on_deploy: v })}
              label={t("Scan on every deploy")}
              description={compose ? t("Docker Compose images are scanned once they are running, so they are reported but can't block the deployment.") : t("The new image is scanned before it replaces the running version.")}
            />
            <Switch checked={f.scan_ignore_unfixed} disabled={ro} onChange={(v) => setF({ ...f, scan_ignore_unfixed: v })} label={t("Ignore vulnerabilities without a fix")} description={t("Only report what an update of the package can fix.")} />
            {!compose && (
              <div className="border-t border-border pt-5 md:col-span-2">
                <div className="mb-1.5 text-[13px] font-medium">{t("Block deployments")}</div>
                <Select value={f.scan_block} disabled={ro || !f.scan_on_deploy} onChange={(e) => setF({ ...f, scan_block: e.target.value as ApplicationDetail["scan_block"] })} className="max-w-md">
                  <option value="">{t("Never — only report")}</option>
                  <option value="critical">{t("When a critical vulnerability is found")}</option>
                  <option value="high">{t("When a critical or high vulnerability is found")}</option>
                </Select>
                <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-subtle">{t("A blocked deployment fails before the rollout: the running version stays live. If the scan itself can't run, the deployment continues.")}</p>
              </div>
            )}
          </>
        )}
        {kind === "sast" && (
          <>
            <Switch checked={f.sast_on_deploy} disabled={ro} onChange={(v) => setF({ ...f, sast_on_deploy: v })} label={t("Analyse the source on every deploy")} description={t("Right after the checkout, before the build.")} />
            <div>
              <div className="mb-1.5 text-[13px] font-medium">{t("Block deployments")}</div>
              <Select value={f.sast_block} disabled={ro || !f.sast_on_deploy} onChange={(e) => setF({ ...f, sast_block: e.target.value as ApplicationDetail["sast_block"] })}>
                <option value="">{t("Never — only report")}</option>
                <option value="high">{t("When a high finding is found")}</option>
              </Select>
            </div>
            {info?.rules && (
              <p className="text-xs leading-relaxed text-subtle md:col-span-2">
                {tx("Rules: {rules}. Change them in Settings → Network & proxy → Security scanners.", { rules: <code className="break-all font-mono text-fg">{info.rules}</code> })}
              </p>
            )}
          </>
        )}
        {kind === "dast" && (
          <>
            <Switch checked={f.dast_on_deploy} disabled={ro} onChange={(v) => setF({ ...f, dast_on_deploy: v })} label={t("Scan after every deploy")} description={t("In the background once the new version is live; the report is attached to the deployment.")} />
            <Field label={t("URL to scan")} hint={info?.target_error ? tMaybe(info.target_error) : tx("Empty: {target}", { target: <code className="break-all font-mono">{info?.target || "—"}</code> })}>
              <Input value={f.dast_target} disabled={ro} onChange={(e) => setF({ ...f, dast_target: e.target.value })} placeholder="https://app.example.com/" className="font-mono" />
            </Field>
            <p className="text-xs leading-relaxed text-subtle md:col-span-2">{t("The scan runs on the server of the application, inside the PortDock network, so the application is reached directly.")}</p>
          </>
        )}
      </div>
    </Card>
  );
}

const severities: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO", "UNKNOWN"];

/** A label and its value on the detail line of a finding. */
function Detail({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex min-w-0 max-w-full items-baseline gap-1.5">
      <span className="shrink-0 text-faint">{label}</span>
      <span className="min-w-0 break-all font-mono">{children}</span>
    </span>
  );
}

function Findings({ app, scan }: { app: ApplicationDetail; scan: ImageScan }) {
  const data = useQuery({
    queryKey: ["scan", scan.id, scan.status],
    queryFn: () => api.get<{ scan: ImageScan; findings: ScanFinding[] }>(`/applications/${app.id}/scans/${scan.id}`),
    enabled: scan.status !== "running",
  });
  const [sev, setSev] = useState<Severity | "">("");
  const [fixable, setFixable] = useState(false);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const all = data.data?.findings ?? [];
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter(
      (f) => (!sev || f.severity === sev) && (!fixable || f.fixed) && (!needle || `${f.id} ${f.package} ${f.title} ${f.target} ${f.cwe ?? ""}`.toLowerCase().includes(needle)),
    );
  }, [all, sev, fixable, q]);
  const shown = list.slice(0, 500);
  const title = scan.service ? t("Findings in {name}", { name: scan.service }) : t("Findings");

  if (scan.status === "running")
    return (
      <Card title={title}>
        <div className="flex items-center gap-3 px-4 py-5 text-[13px] text-muted sm:px-5">
          <Spinner className="text-info" />
          {t("The scan is running…")}
        </div>
      </Card>
    );
  if (scan.status === "failed")
    return (
      <Card title={title}>
        <div className="p-4 sm:p-5">
          <div role="alert" className="flex gap-3 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-[13px]">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" />
            <div className="min-w-0">
              <div className="font-medium text-danger">{t("The scan failed")}</div>
              <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-xs text-muted">{scan.error}</pre>
            </div>
          </div>
        </div>
      </Card>
    );
  const counts = severities.map((s) => ({ sev: s, n: all.filter((f) => f.severity === s).length })).filter((c) => c.n > 0);
  const tile = (active: boolean) =>
    cn(
      "flex min-h-14 min-w-0 items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] lg:min-w-28 lg:flex-1",
      active ? "border-accent bg-accent-soft" : "border-border bg-surface hover:border-border-strong hover:bg-surface-2/60",
    );
  return (
    <Card
      className="[&>header>div:first-child]:basis-64"
      title={title}
      description={
        <span className="break-all font-mono">
          {scanSubtitle(scan)} · {timeAgo(scan.finished_at)}
        </span>
      }
      actions={<ReportLinks appId={app.id} scan={scan} />}
    >
      {all.length > 0 && (
        <div className="space-y-3 border-b border-border p-4 sm:p-5">
          {/* The severity summary: the share of each severity, then one tile per severity that also filters the list. */}
          <div className="flex h-2 gap-px overflow-hidden rounded-full bg-surface-3">
            {counts.map((c) => (
              <div key={c.sev} className={cn("h-full min-w-1", sevFill[c.sev])} style={{ width: `${(c.n / all.length) * 100}%` }} title={`${t(sevLabel[c.sev])}: ${c.n}`} />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex">
            <button type="button" onClick={() => setSev("")} className={tile(!sev)}>
              <span className="min-w-0">
                <span className="tabular block text-lg font-semibold leading-6">{all.length}</span>
                <span className={cn("block truncate text-xs", !sev ? "font-medium text-accent" : "text-subtle")}>{t("All")}</span>
              </span>
            </button>
            {counts.map((c) => (
              <button key={c.sev} type="button" onClick={() => setSev(sev === c.sev ? "" : c.sev)} className={tile(sev === c.sev)}>
                <span className={cn("h-8 w-1 shrink-0 rounded-full", sevFill[c.sev])} />
                <span className="min-w-0">
                  <span className="tabular block text-lg font-semibold leading-6">{c.n}</span>
                  <span className={cn("block truncate text-xs", sev === c.sev ? "font-medium text-accent" : "text-subtle")}>{t(sevLabel[c.sev])}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="relative w-full sm:w-auto sm:min-w-64 sm:max-w-sm sm:flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <Input className="pl-9" placeholder={scan.kind === "image" ? t("CVE, package…") : t("Rule, file, CWE…")} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            {scan.kind === "image" && <Switch checked={fixable} onChange={setFixable} label={t("With a fix")} />}
          </div>
        </div>
      )}
      {data.isLoading ? (
        <div className="p-4 sm:p-5">
          <Loading />
        </div>
      ) : all.length === 0 ? (
        <div className="p-4 sm:p-5">
          <Empty compact icon={<ShieldCheck />} title={t("No findings")} description={scan.kind === "image" ? t("Trivy found no known vulnerabilities in this image.") : t("Nothing to report for this scan.")} />
        </div>
      ) : (
        <>
          {/* A list, not a table: every finding reads whole on a phone; a tap opens its description. */}
          <div className="divide-y divide-border">
            {shown.map((f, i) => {
              const key = `${f.id}|${f.package}|${f.installed}|${f.target}|${f.line ?? ""}|${i}`;
              const expanded = open === key;
              const more = !!(f.description || f.solution);
              return (
                <div key={key} className={cn("flex gap-3 px-4 py-3.5 transition-colors sm:px-5", more && "cursor-pointer hover:bg-surface-2/60", expanded && "bg-surface-2/40")} onClick={() => more && setOpen(expanded ? null : key)}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                      <SevBadge sev={f.severity as Severity} />
                      {f.url ? (
                        <a href={f.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex min-w-0 items-center gap-1 break-all font-mono text-xs font-semibold hover:text-accent hover:underline">
                          {scan.kind === "dast" ? f.title : f.id}
                          <ExternalLink className="size-3 shrink-0 text-faint" />
                        </a>
                      ) : (
                        <span className="min-w-0 break-all font-mono text-xs font-semibold">{scan.kind === "dast" ? f.title : f.id}</span>
                      )}
                      {f.cwe && <Badge>{f.cwe}</Badge>}
                    </div>
                    {scan.kind !== "dast" && f.title && <div className={cn("mt-1.5 text-[13px] leading-relaxed text-muted", !expanded && "line-clamp-2")}>{f.title}</div>}
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
                      {scan.kind === "image" && (
                        <>
                          <Detail label={t("Package")}>
                            <span className="text-fg">{f.package}</span>
                          </Detail>
                          <Detail label={t("Installed")}>{f.installed}</Detail>
                          <Detail label={t("Fixed in")}>{f.fixed ? <span className="font-medium text-success">{f.fixed}</span> : <span className="text-faint">—</span>}</Detail>
                        </>
                      )}
                      {scan.kind === "dast" && (
                        <Detail label={t("Instances")}>
                          <span className="tabular text-fg">{f.count ?? 1}</span>
                        </Detail>
                      )}
                      {f.target && (
                        <span className="inline-flex min-w-0 max-w-full items-baseline gap-1.5" title={f.target}>
                          <span className="shrink-0 text-faint">{t("Where")}</span>
                          <span className={cn("min-w-0 font-mono", expanded ? "break-all" : "truncate")}>
                            {f.target}
                            {f.line ? `:${f.line}` : ""}
                          </span>
                        </span>
                      )}
                    </div>
                    {expanded && f.description && <p className="mt-2.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted">{f.description}</p>}
                    {expanded && f.solution && (
                      <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed">
                        <span className="font-medium">{t("Solution")}:</span> <span className="text-muted">{f.solution}</span>
                      </p>
                    )}
                  </div>
                  {more && <ChevronDown className={cn("mt-0.5 size-4 shrink-0 text-faint transition-transform", expanded && "rotate-180")} />}
                </div>
              );
            })}
          </div>
          {list.length > shown.length && <p className="border-t border-border bg-surface-2/40 px-4 py-3 text-xs text-subtle sm:px-5">{t("Showing {n} of {total}; filter to see the rest.", { n: shown.length, total: list.length })}</p>}
          {list.length === 0 && <p className="px-4 py-8 text-center text-[13px] text-subtle sm:px-5">{t("No findings match your filters.")}</p>}
        </>
      )}
    </Card>
  );
}

/** The security reports of a deployment (deployment page). */
export function DeploymentReports({ appId, deploymentId }: { appId: number; deploymentId: number }) {
  const q = useQuery({
    queryKey: ["deployment-reports", deploymentId],
    queryFn: () => api.get<ImageScan[]>(`/deployments/${deploymentId}/reports`),
    refetchInterval: (x) => (x.state.data?.some((s) => s.status === "running") ? 4000 : false),
  });
  const scans = q.data ?? [];
  if (q.isLoading || scans.length === 0) return null;
  const any = scans.some((s) => s.status === "success");
  return (
    <Card
      className="[&>header>div:first-child]:basis-64"
      title={t("Security reports")}
      description={t("The scans of this deployment and their reports.")}
      actions={
        any && (
          <a href={`/api/deployments/${deploymentId}/reports.zip`} download>
            <Button icon={<FileArchive />}>{t("Download all (ZIP)")}</Button>
          </a>
        )
      }
    >
      <div className="divide-y divide-border">
        {scans.map((s) => (
          <div key={s.id} className="flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-3 sm:px-5">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <IconTile size="sm" tone="neutral">
                {kindIcon[s.kind] ?? kindIcon.image}
              </IconTile>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold">{t(kindLabel[s.kind] ?? kindLabel.image)}</div>
                <div className="truncate font-mono text-xs text-subtle">{scanSubtitle(s)}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:shrink-0 sm:justify-end">
              <ScanCounts s={s} />
              <ReportLinks appId={appId} scan={s} />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
