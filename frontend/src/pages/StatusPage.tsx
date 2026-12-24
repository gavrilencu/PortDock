import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { api } from "../lib/api";
import { cn, duration } from "../lib/utils";
import { intlLocale, t, tk } from "../lib/i18n";
import { UptimeBars, uptimeText, type UptimeDay } from "../components/uptime";
import { LogoMark } from "../components/Layout";
import { Skeleton } from "../components/ui";

interface PublicStatus {
  title: string;
  description: string;
  status: "operational" | "degraded" | "outage";
  monitors: { name: string; status: string; uptime_90d: number | null; days: UptimeDay[]; response_ms: number }[];
  incidents: { monitor: string; started_at: string; resolved_at: string }[];
  updated_at: string;
}

const banner = {
  operational: { text: tk("All systems operational"), cls: "border-success/25 bg-success-soft text-success", tile: "bg-success text-surface", icon: CheckCircle2 },
  degraded: { text: tk("Some systems are down"), cls: "border-warning/25 bg-warning-soft text-warning", tile: "bg-warning text-surface", icon: AlertTriangle },
  outage: { text: tk("Major outage"), cls: "border-danger/25 bg-danger-soft text-danger", tile: "bg-danger text-surface", icon: XCircle },
};

const pill = "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium ring-1 ring-inset";

/** The public status page (no sign-in), at /status. */
export function StatusPage() {
  const q = useQuery({ queryKey: ["public-status"], queryFn: () => api.get<PublicStatus>("/public/status"), refetchInterval: 60_000, retry: false });
  useEffect(() => {
    if (q.data) document.title = q.data.title || t("Status");
  }, [q.data]);

  if (q.isLoading)
    return (
      <div className="min-h-dvh bg-canvas">
        <div className="mx-auto max-w-3xl space-y-4 px-4 py-8 sm:px-6 sm:py-14" aria-busy>
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-20 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      </div>
    );
  if (q.error || !q.data)
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 text-center text-fg">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-surface px-6 py-10 shadow-card">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-surface-2 text-subtle ring-1 ring-inset ring-border">
            <AlertTriangle className="size-[22px]" />
          </div>
          <h1 className="text-[15px] font-semibold tracking-[-0.01em]">{t("Status page unavailable")}</h1>
          <p className="mt-1.5 text-[13px] leading-relaxed text-subtle">{t("This status page is not published.")}</p>
        </div>
      </div>
    );
  const s = q.data;
  const b = banner[s.status];
  const Icon = b.icon;
  return (
    <div className="min-h-dvh bg-canvas text-fg">
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-14">
        <header>
          <h1 className="text-2xl font-semibold leading-8 tracking-[-0.02em] [overflow-wrap:anywhere] sm:text-[28px] sm:leading-9">{s.title || t("Status")}</h1>
          {s.description && <p className="mt-2 text-sm leading-relaxed text-subtle">{s.description}</p>}
        </header>

        <div className={cn("mt-6 flex items-center gap-3.5 rounded-2xl border px-4 py-4 sm:mt-8 sm:px-5 sm:py-5", b.cls)}>
          <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl", b.tile)}>
            <Icon className="size-[22px]" />
          </span>
          <div className="min-w-0">
            <div className="text-base font-semibold tracking-[-0.01em] sm:text-lg">{t(b.text)}</div>
            <div className="mt-0.5 text-xs text-muted">{t("Updated {time}", { time: new Date(s.updated_at).toLocaleTimeString(intlLocale(), { hour: "2-digit", minute: "2-digit" }) })}</div>
          </div>
        </div>

        <section className="mt-4 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface shadow-card sm:mt-6">
          {s.monitors.length === 0 && <p className="px-4 py-8 text-center text-[13px] text-subtle sm:px-5">{t("No services are listed yet.")}</p>}
          {s.monitors.map((m) => {
            const down = m.status === "down";
            const paused = m.status === "paused";
            return (
              <div key={m.name} className="px-4 py-4 sm:px-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <div className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                    {down ? <XCircle className="size-4 shrink-0 text-danger" /> : paused ? <AlertTriangle className="size-4 shrink-0 text-warning" /> : <CheckCircle2 className="size-4 shrink-0 text-success" />}
                    <span className="min-w-0 truncate">{m.name}</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="tabular text-xs font-medium text-subtle">{uptimeText(m.uptime_90d)}</span>
                    <span className={cn(pill, down ? "bg-danger-soft text-danger ring-danger/20" : paused ? "bg-warning-soft text-warning ring-warning/25" : "bg-success-soft text-success ring-success/20")}>
                      {down ? t("Down") : paused ? t("Maintenance") : t("Operational")}
                    </span>
                  </div>
                </div>
                <UptimeBars days={m.days} />
                <div className="mt-1.5 flex justify-between text-2xs text-faint">
                  <span>{t("90 days ago")}</span>
                  <span>{t("Today")}</span>
                </div>
              </div>
            );
          })}
        </section>

        <section className="mt-8 sm:mt-10">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{t("Incidents in the last 14 days")}</h2>
          {s.incidents.length === 0 ? (
            <p className="mt-3 flex items-center gap-2.5 rounded-xl border border-dashed border-border-strong bg-surface/60 px-4 py-4 text-[13px] text-subtle">
              <CheckCircle2 className="size-4 shrink-0 text-success" />
              {t("No incidents.")}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface shadow-card">
              {s.incidents.map((i, n) => (
                <li key={n} className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", i.resolved_at ? "bg-success" : "pulse-dot bg-danger text-danger")} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <span className="min-w-0 break-words text-[13px] font-semibold">{t("{name} was down", { name: i.monitor })}</span>
                      <span className={cn("text-xs font-medium", i.resolved_at ? "text-success" : "text-danger")}>
                        {i.resolved_at ? t("Resolved after {d}", { d: duration(i.started_at, i.resolved_at) }) : t("Ongoing")}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-subtle">{new Date(i.started_at).toLocaleString(intlLocale(), { dateStyle: "medium", timeStyle: "short" })}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <footer className="pb-safe mt-10 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 border-t border-border pt-6 text-xs text-faint sm:mt-14">
          {t("Powered by")}
          <a href="https://github.com/gavrilencu/PortDock" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-subtle transition-colors hover:text-fg">
            <LogoMark className="size-4 rounded" />
            PortDock
          </a>
        </footer>
      </div>
    </div>
  );
}
