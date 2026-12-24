import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Network, RefreshCw, Save, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { DatabaseDetail, Server } from "../lib/types";
import { t, tMaybe } from "../lib/i18n";
import { Badge, Button, Card, CopyField, Field, Input, Loading, StatusDot, Switch } from "./ui";
import { cn } from "../lib/utils";

/** A server as the private network sees it (GET /overlay). */
interface OverlayServer {
  id: number;
  name: string;
  host: string;
  is_local: boolean;
  join: boolean;
  ip: string;
  public_key: string;
  endpoint: string;
  effective_endpoint: string;
}

export interface OverlaySettings {
  enabled: boolean;
  subnet: string;
  port: number;
  servers: OverlayServer[];
}

interface PeerStatus {
  server_id: number;
  name: string;
  connected: boolean;
  last_handshake?: string;
}

interface ServerStatus {
  server_id: number;
  name: string;
  joined: boolean;
  ip: string;
  agent: "running" | "stopped" | "missing" | "unreachable" | "";
  error?: string;
  peers: PeerStatus[];
}

/** The private network, for the pages that depend on it. */
export function useOverlay(enabled = true) {
  return useQuery({ queryKey: ["overlay"], queryFn: () => api.get<OverlaySettings>("/overlay"), enabled, retry: false, staleTime: 30_000 });
}

/**
 * Settings → Network & proxy: WireGuard between the servers that join it, so
 * databases are reachable from the other servers and an application on several
 * servers is balanced through its primary server.
 */
export function PrivateNetworkSettings() {
  const qc = useQueryClient();
  const overlay = useOverlay();
  const [f, setF] = useState<OverlaySettings | null>(null);
  useEffect(() => {
    if (overlay.data && !f) setF(overlay.data);
  }, [overlay.data, f]);
  const status = useQuery({
    queryKey: ["overlay-status"],
    queryFn: () => api.get<ServerStatus[]>("/overlay/status"),
    enabled: !!overlay.data?.enabled,
    refetchInterval: 30_000,
    retry: false,
  });
  const save = useMutation({
    mutationFn: (v: OverlaySettings) =>
      api.put<OverlaySettings>("/overlay", {
        enabled: v.enabled,
        subnet: v.subnet,
        port: Number(v.port) || 0,
        servers: v.servers.map((s) => ({ id: s.id, join: s.join, endpoint: s.endpoint })),
      }),
    onSuccess: (o) => {
      qc.setQueryData(["overlay"], o);
      setF(o);
      setTimeout(() => qc.invalidateQueries({ queryKey: ["overlay-status"] }), 3000);
      toast.success(t("Private network saved"), { description: o.enabled ? t("The servers connect within a minute.") : undefined });
    },
    onError: (e) => toast.error(e.message),
  });
  if (overlay.isLoading) return <Loading rows={2} />;
  if (overlay.error || !f) return null;
  const setServer = (id: number, p: Partial<OverlayServer>) => setF({ ...f, servers: f.servers.map((s) => (s.id === id ? { ...s, ...p } : s)) });
  const byID = new Map((status.data ?? []).map((s) => [s.server_id, s]));
  const joined = f.servers.filter((s) => s.join).length;

  return (
    <Card
      title={t("Private network between servers")}
      description={t("An encrypted WireGuard network between your Docker servers. Databases can be reached from applications on other servers, and an application on several servers is balanced through its primary server.")}
      actions={
        <Button size="sm" variant="primary" icon={<Save />} loading={save.isPending} disabled={f.enabled && joined < 2} onClick={() => save.mutate(f)}>
          {t("Save")}
        </Button>
      }
    >
      <div className="space-y-4 p-4 sm:p-5">
        <Switch checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label={t("Private network")} description={t("Each server that joins runs a small WireGuard container. Kubernetes clusters do not join: their nodes have a network of their own.")} />
        {f.enabled && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("Subnet")} hint={t("Addresses of the servers on the private network. Choose a range your networks do not use.")}>
                <Input value={f.subnet} onChange={(e) => setF({ ...f, subnet: e.target.value })} className="font-mono" placeholder="10.88.0.0/24" />
              </Field>
              <Field label={t("UDP port")} hint={t("Open this UDP port between the servers (firewall, security group).")}>
                <Input type="number" min={1} max={65535} value={f.port || ""} onChange={(e) => setF({ ...f, port: Number(e.target.value) })} className="font-mono" placeholder="51820" />
              </Field>
            </div>
            {joined < 2 && (
              <p className="flex items-start gap-2.5 rounded-xl border border-warning/25 bg-warning-soft px-4 py-3 text-[13px] text-warning">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                {t("Choose at least two servers.")}
              </p>
            )}
          </>
        )}
      </div>
      {f.enabled && (
        <div className="border-t border-border">
          {/* One row per server; the column titles show from md up, on phones each value carries its own label. */}
          <div className={cn(serverGrid, "hidden h-10 bg-surface-2/70 text-2xs font-semibold uppercase tracking-wider text-subtle md:grid")}>
            <span>{t("Server")}</span>
            <span>{t("Private address")}</span>
            <span>{t("Reached at")}</span>
            <span>{t("State")}</span>
          </div>
          <div className="divide-y divide-border md:border-t md:border-border">
            {f.servers.map((s) => {
              const st = byID.get(s.id);
              const peers = st?.peers ?? [];
              const up = peers.filter((p) => p.connected).length;
              return (
                <div key={s.id} className={cn(serverGrid, "py-3.5 max-md:gap-y-3")}>
                  <Switch
                    checked={s.join}
                    onChange={(v) => setServer(s.id, { join: v })}
                    label={<span className="break-words">{s.name}</span>}
                    description={<span className="break-all font-mono text-2xs">{s.host || (s.is_local ? "localhost" : "")}</span>}
                  />
                  <div className={cn("min-w-0 max-md:pl-12", !s.join && "max-md:hidden")}>
                    <div className={phoneLabel}>{t("Private address")}</div>
                    <span className="font-mono text-xs">{s.join && s.ip ? s.ip : <span className="text-faint">—</span>}</span>
                  </div>
                  <div className={cn("min-w-0 max-md:pl-12", !s.join && "max-md:hidden")}>
                    <div className={phoneLabel}>{t("Reached at")}</div>
                    {s.join ? (
                      <Input
                        value={s.endpoint}
                        onChange={(e) => setServer(s.id, { endpoint: e.target.value })}
                        placeholder={s.effective_endpoint || "203.0.113.10:51820"}
                        className="font-mono text-xs"
                        title={t("How the other servers reach this one. Empty: its host and the UDP port.")}
                      />
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </div>
                  <div className={cn("min-w-0 text-xs max-md:pl-12", !s.join && "max-md:hidden")}>
                    <div className={phoneLabel}>{t("State")}</div>
                    {!s.join || !overlay.data?.enabled ? (
                      <span className="text-faint">—</span>
                    ) : !st ? (
                      status.isFetching ? "…" : <span className="text-faint">—</span>
                    ) : st.error ? (
                      <span className="break-words text-danger" title={st.error}>
                        {tMaybe(st.error)}
                      </span>
                    ) : st.agent === "running" ? (
                      <span className="inline-flex items-center gap-1.5">
                        <StatusDot status={up === peers.length && peers.length > 0 ? "running" : "deploying"} />
                        {t("{up}/{total} servers connected", { up, total: peers.length })}
                      </span>
                    ) : (
                      <Badge tone="warning">{st.agent === "unreachable" ? t("unreachable") : st.agent === "missing" ? t("starting") : t("stopped")}</Badge>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {overlay.data?.enabled && (
            <div className="flex justify-end border-t border-border bg-surface-2/40 px-4 py-2 sm:px-5">
              <Button size="sm" variant="ghost" icon={<RefreshCw />} loading={status.isFetching} onClick={() => status.refetch()}>
                {t("Refresh")}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

const serverGrid = "grid items-center gap-x-4 px-4 sm:px-5 md:grid-cols-[minmax(0,1.3fr)_minmax(0,0.8fr)_minmax(0,1.3fr)_minmax(0,1fr)]";
const phoneLabel = "mb-1 text-2xs font-semibold uppercase tracking-wider text-faint md:hidden";

/** A database reached from the applications of the other servers through the private network. */
export function PrivateAccess({ db }: { db: DatabaseDetail }) {
  const qc = useQueryClient();
  const servers = useQuery({ queryKey: ["servers"], queryFn: () => api.get<Server[]>("/servers") });
  const srv = servers.data?.find((s) => s.id === db.server_id);
  const serverJoined = !!srv?.overlay_join && !!srv.overlay_ip;
  const canWrite = db.access.can_write;
  const [enabled, setEnabled] = useState(db.overlay_port > 0);
  const [port, setPort] = useState(String(db.overlay_port || db.port));
  useEffect(() => {
    setEnabled(db.overlay_port > 0);
    setPort(String(db.overlay_port || db.port));
  }, [db.overlay_port, db.port]);
  const portNum = Number(port);
  const portValid = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535;
  const want = enabled ? portNum : 0;
  const save = useMutation({
    mutationFn: () => api.patch<DatabaseDetail>(`/databases/${db.id}`, { overlay_port: want }),
    onSuccess: (d) => {
      qc.setQueryData(["database", db.id], d);
      qc.invalidateQueries({ queryKey: ["database", db.id] });
      toast.success(d.recreated ? t("Private access saved — the container was recreated") : t("Private access saved"));
    },
    onError: (e) => toast.error(e.message),
  });
  if (srv?.kind === "kubernetes") return null;
  return (
    <Card title={t("Private access")} description={t("For applications on your other servers, through the encrypted private network. Nothing is published on the internet.")}>
      <div className="space-y-4 p-4 sm:p-5">
        {!serverJoined && db.overlay_port === 0 ? (
          <p className="flex items-start gap-3 rounded-xl border border-info/25 bg-info-soft px-4 py-3 text-[13px] leading-relaxed text-muted">
            <Network className="mt-0.5 size-4 shrink-0 text-info" />
            {t("The server of this database is not in the private network. An administrator adds it in Settings → Network & proxy.")}
          </p>
        ) : (
          <>
            <Switch checked={enabled} disabled={!canWrite} onChange={setEnabled} label={t("Reachable from the other servers")} description={t("Publishes the database on the private address of its server.")} />
            {enabled && (
              <Field label={t("Port")} hint={t("Default: {port}", { port: db.port })} className="sm:max-w-40">
                <Input type="number" min={1} max={65535} value={port} disabled={!canWrite} onChange={(e) => setPort(e.target.value)} />
              </Field>
            )}
            {canWrite && (
              <div className="flex justify-end">
                <Button variant="primary" icon={<Save />} className="justify-center max-sm:w-full" disabled={want === db.overlay_port || (enabled && !portValid)} loading={save.isPending} onClick={() => save.mutate()}>
                  {t("Save")}
                </Button>
              </div>
            )}
            {db.private_url && db.overlay_port > 0 && (
              <div className="space-y-4 border-t border-border pt-4">
                <CopyField label={t("Connection URL")} value={db.private_url} secret />
                {db.private_address && <CopyField label={t("Address")} value={db.private_address} />}
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
