import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, ChevronRight, Download, Save, Search, Send } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import { intlLocale, t, tk } from "../lib/i18n";
import type { ActivityEntry } from "../lib/types";
import { cn, timeAgo } from "../lib/utils";
import { useUser } from "./Layout";
import { Avatar, Badge, Button, Card, Empty, Field, Input, Loading, PasswordInput, Select, Table } from "./ui";

// ---------- Audit log ----------

type Filters = { q: string; action: string; from: string; to: string };

function queryString(f: Filters, extra: Record<string, string | number> = {}) {
  const p = new URLSearchParams();
  Object.entries({ ...f, ...extra }).forEach(([k, v]) => v !== "" && v !== undefined && p.set(k, String(v)));
  return p.toString();
}

const actionGroups = [
  { value: "", label: tk("All actions") },
  { value: "login", label: tk("Sign-ins") },
  { value: "deployment.", label: tk("Deployment approvals") },
  { value: "application.", label: tk("Applications") },
  { value: "database.", label: tk("Databases") },
  { value: "user.", label: tk("Users") },
  { value: "2fa.", label: tk("Two-factor") },
  { value: "sso.", label: tk("Single sign-on") },
  { value: "project.", label: tk("Projects & access") },
  { value: "settings.", label: tk("Settings") },
  { value: "terminal.", label: tk("Terminal sessions") },
];

function AuditStreaming() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["audit-settings"],
    queryFn: () => api.get<{ webhook_url: string; webhook_secret_set: boolean; syslog: string; last_error: string; last_sent_at: string; dropped: number }>("/settings/audit"),
  });
  const [f, setF] = useState({ webhook_url: "", webhook_secret: "", syslog: "" });
  useEffect(() => {
    if (q.data) setF({ webhook_url: q.data.webhook_url, webhook_secret: "", syslog: q.data.syslog });
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api.put("/settings/audit", f),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["audit-settings"] });
      toast.success(t("Audit streaming saved"));
    },
    onError: (e) => toast.error(e.message),
  });
  const test = useMutation({
    mutationFn: () => api.post("/settings/audit/test"),
    onSuccess: () => toast.success(t("Test event delivered")),
    onError: (e) => toast.error(e.message),
  });
  if (q.isLoading) return <Loading rows={2} />;
  const d = q.data!;
  return (
    <Card
      title={t("Stream to SIEM")}
      description={t("Every audit event is forwarded in real time — to Splunk, Elastic, Microsoft Sentinel, Datadog or any syslog collector.")}
      actions={
        <>
          <Button size="sm" icon={<Send />} loading={test.isPending} disabled={!d.webhook_url && !d.syslog} onClick={() => test.mutate()}>
            {t("Send test")}
          </Button>
          <Button size="sm" variant="primary" icon={<Save />} loading={save.isPending} onClick={() => save.mutate()}>
            {t("Save")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
        <Field label={t("Webhook URL")} hint={t("JSON POST per event, signed with HMAC-SHA256 in X-PortDock-Signature.")}>
          <Input value={f.webhook_url} onChange={(e) => setF({ ...f, webhook_url: e.target.value })} placeholder="https://siem.example.com/hooks/portdock" />
        </Field>
        <Field label={t("Signing secret")} hint={d.webhook_secret_set ? t("A secret is stored; type to replace it.") : t("Optional but recommended.")}>
          <PasswordInput value={f.webhook_secret} onChange={(e) => setF({ ...f, webhook_secret: e.target.value })} placeholder={d.webhook_secret_set ? "••••••••" : ""} />
        </Field>
        <Field label="Syslog" hint={t("RFC 5424, facility log-audit. udp://host:514 or tcp://host:601.")} className="sm:col-span-2">
          <Input value={f.syslog} onChange={(e) => setF({ ...f, syslog: e.target.value })} placeholder="udp://siem.example.com:514" className="font-mono text-xs" />
        </Field>
      </div>
      {(d.last_error || d.last_sent_at || d.dropped > 0) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-surface-2/40 px-4 py-3 text-xs sm:px-5">
          {d.last_sent_at && (
            <span className="flex items-center gap-1.5 font-medium text-success">
              <Check className="size-3.5" /> {t("Last delivered {time}", { time: timeAgo(d.last_sent_at) })}
            </span>
          )}
          {d.last_error && <span className="min-w-0 break-words text-danger">{d.last_error}</span>}
          {d.dropped > 0 && <Badge tone="warning">{t("{n} dropped (buffer full)", { n: d.dropped })}</Badge>}
        </div>
      )}
    </Card>
  );
}

/** The action of an event; the ones that failed, denied or removed something stand out. */
function ActionCode({ action }: { action: string }) {
  const bad = /failed|denied|reject|disable|delete|remove/.test(action);
  return <code className={cn("inline-block max-w-full break-all rounded-md px-1.5 py-0.5 font-mono text-xs", bad ? "bg-danger-soft text-danger" : "bg-surface-2 text-fg")}>{action}</code>;
}

export function AuditLog() {
  const user = useUser();
  const admin = user.role !== "member";
  const [f, setF] = useState<Filters>({ q: "", action: "", from: "", to: "" });
  const [applied, setApplied] = useState<Filters>(f);
  const [page, setPage] = useState(0);
  const limit = 50;
  const q = useQuery({
    queryKey: ["activity", applied, page],
    queryFn: () => api.get<{ entries: ActivityEntry[]; has_more: boolean }>(`/activity?${queryString(applied, { limit, offset: page * limit })}`),
    refetchInterval: 30_000,
  });
  const apply = () => {
    setApplied(f);
    setPage(0);
  };
  const exportURL = (format: string) => `/api/activity/export?${queryString(applied, { format })}`;

  return (
    <div className="space-y-4 sm:space-y-6">
      <Card
        className="@container"
        title={t("Audit log")}
        description={admin ? t("Every security-relevant action, with the user and IP address.") : t("Your own actions.")}
        actions={
          admin && (
            <>
              <a href={exportURL("csv")}>
                <Button size="sm" icon={<Download />}>
                  CSV
                </Button>
              </a>
              <a href={exportURL("json")}>
                <Button size="sm" icon={<Download />}>
                  JSON
                </Button>
              </a>
            </>
          )
        }
      >
        {/* Filters: search and action on their own lines on phones, the two dates side by side. */}
        <form
          className="grid grid-cols-2 gap-2 border-b border-border bg-surface-2/40 p-4 sm:px-5 @2xl:flex @2xl:flex-wrap @2xl:items-center"
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <div className="relative col-span-2 @2xl:min-w-64 @2xl:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <Input className="pl-9" placeholder={t("Search user, action, target or IP…")} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          </div>
          <Select className="col-span-2 @2xl:w-44" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })}>
            {actionGroups.map((g) => (
              <option key={g.value} value={g.value}>
                {t(g.label)}
              </option>
            ))}
          </Select>
          <Input type="date" className="min-w-0 @2xl:w-36" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} title={t("From date")} aria-label={t("From date")} />
          <Input type="date" className="min-w-0 @2xl:w-36" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} title={t("To date")} aria-label={t("To date")} />
          <Button type="submit" variant="primary" className="col-span-2 justify-center">
            {t("Apply")}
          </Button>
        </form>
        {q.isLoading ? (
          <div className="p-4 sm:p-5">
            <Loading />
          </div>
        ) : !q.data?.entries.length ? (
          <div className="p-4 sm:p-5">
            <Empty compact icon={<Search />} title={t("No matching events")} />
          </div>
        ) : (
          <>
            {/* Phones: one event per stacked row. */}
            <ul className="divide-y divide-border @2xl:hidden">
              {q.data.entries.map((a) => (
                <li key={a.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <ActionCode action={a.action} />
                    </div>
                    <span className="shrink-0 whitespace-nowrap pt-0.5 text-xs text-subtle" title={new Date(a.created_at).toLocaleString(intlLocale())}>
                      {timeAgo(a.created_at)}
                    </span>
                  </div>
                  {a.target && <div className="mt-1.5 break-words text-[13px] text-muted">{a.target}</div>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-subtle">
                    {a.user_name && <span className="font-medium text-fg">{a.user_name}</span>}
                    {a.user_email && <span className="min-w-0 truncate">{a.user_email}</span>}
                    {a.ip && <span className="break-all font-mono text-2xs text-faint">{a.ip}</span>}
                  </div>
                </li>
              ))}
            </ul>
            <Table className="hidden @2xl:block">
              <thead>
                <tr>
                  <th>{t("When")}</th>
                  <th>{t("Who")}</th>
                  <th>{t("Action")}</th>
                  <th>{t("Target")}</th>
                  <th className="hidden @4xl:table-cell">{t("IP address")}</th>
                </tr>
              </thead>
              <tbody>
                {q.data.entries.map((a) => (
                  <tr key={a.id}>
                    <td className="whitespace-nowrap text-xs text-subtle" title={new Date(a.created_at).toLocaleString(intlLocale())}>
                      {timeAgo(a.created_at)}
                    </td>
                    <td>
                      <div className="flex items-center gap-2.5">
                        {a.user_name && <Avatar name={a.user_name} className="size-7" />}
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium">{a.user_name || "—"}</div>
                          {a.user_email && <div className="text-xs text-subtle">{a.user_email}</div>}
                          {a.ip && <div className="font-mono text-2xs text-faint @4xl:hidden">{a.ip}</div>}
                        </div>
                      </div>
                    </td>
                    <td>
                      <ActionCode action={a.action} />
                    </td>
                    <td className="max-w-64 truncate text-xs text-muted" title={a.target}>
                      {a.target}
                    </td>
                    <td className="hidden font-mono text-xs text-subtle @4xl:table-cell">{a.ip || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        )}
        {(page > 0 || q.data?.has_more) && (
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-subtle sm:px-5">
            <span className="tabular">{t("Page {page}", { page: page + 1 })}</span>
            <div className="flex gap-2">
              <Button size="sm" icon={<ChevronLeft />} disabled={page === 0} onClick={() => setPage(page - 1)}>
                {t("Newer")}
              </Button>
              <Button size="sm" trailing={<ChevronRight />} disabled={!q.data?.has_more} onClick={() => setPage(page + 1)}>
                {t("Older")}
              </Button>
            </div>
          </div>
        )}
      </Card>
      {admin && <AuditStreaming />}
    </div>
  );
}
