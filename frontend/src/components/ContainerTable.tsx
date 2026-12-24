import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Boxes, MoreHorizontal, Pause, Play, RotateCw, ScrollText, Server as ServerIcon, Square, SquareTerminal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { Container } from "../lib/types";
import { useLogStream } from "../lib/sse";
import { Badge, Button, Empty, Menu, MenuItem, MenuSeparator, Modal, StatusDot, Table, useConfirm } from "./ui";
import { LogViewer } from "./LogViewer";
import { Terminal } from "./LazyTerminal";
import { t, tk } from "../lib/i18n";
import { cn } from "../lib/utils";

const actionDone: Record<string, string> = {
  start: tk("{name}: started"),
  stop: tk("{name}: stopped"),
  restart: tk("{name}: restarted"),
  pause: tk("{name}: paused"),
  unpause: tk("{name}: resumed"),
  remove: tk("{name}: removed"),
};

export function ContainerLogs({ url, className = "h-[60vh] min-h-[320px] max-h-[720px]" }: { url: string; className?: string }) {
  const stream = useLogStream(url);
  return <LogViewer lines={stream.lines} live={stream.connected} className={className} emptyText={stream.error ?? t("No log output yet…")} />;
}

const resourcePath: Record<string, string> = { application: "applications", database: "databases", service: "services" };

export function ContainerTable({ serverId, containers, compact = false, showServer = false }: { serverId: number; containers: Container[]; compact?: boolean; showServer?: boolean }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [logs, setLogs] = useState<Container | null>(null);
  const [term, setTerm] = useState<Container | null>(null);

  const action = useMutation({
    mutationFn: ({ c, a }: { c: Container; a: string }) => api.post(`/servers/${c.server_id || serverId}/containers/${encodeURIComponent(c.id)}/${a}`),
    onSuccess: (_, { a, c }) => {
      toast.success(t(actionDone[a] ?? tk("{name}: done"), { name: c.name }));
      qc.invalidateQueries({ queryKey: ["containers"] });
      qc.invalidateQueries({ queryKey: ["fleet"] });
    },
    onError: (e) => toast.error(e.message),
  });

  const remove = async (c: Container) => {
    if (await confirm({ title: t("Remove container {name}?", { name: c.name }), description: t("The container is force-removed. Volumes are kept."), danger: true, confirmText: t("Remove") }))
      action.mutate({ c, a: "remove" });
  };

  if (containers.length === 0)
    return (
      <div className="p-4 sm:p-5">
        <Empty compact icon={<Boxes />} title={t("No containers yet. They appear here after the first deployment.")} />
      </div>
    );
  const withStats = containers.some((c) => c.stats);

  return (
    <>
      <Table>
        <thead>
          <tr>
            <th>{t("Name")}</th>
            {!compact && <th className="hidden xl:table-cell">{t("Image")}</th>}
            <th className="hidden md:table-cell">{t("Status")}</th>
            {withStats && <th className="hidden !text-right md:table-cell">CPU</th>}
            {withStats && <th className="hidden !text-right md:table-cell">{t("Memory")}</th>}
            {!compact && !showServer && <th className="hidden 2xl:table-cell">{t("Ports")}</th>}
            <th className="!text-right">{t("Actions")}</th>
          </tr>
        </thead>
        <tbody>
          {containers.map((c) => {
            const running = c.state === "running";
            const kind = c.labels["portdock.kind"];
            const pr = c.labels["portdock.pr"];
            const mem = c.stats ? `${c.stats.mem_usage.split("/")[0].trim()} · ${c.stats.mem}` : "";
            return (
              <tr key={`${c.server_id ?? serverId}-${c.id}`}>
                {/* On a phone this cell is the whole row: the state and the usage are repeated under the name. */}
                <td className="w-full max-w-0 md:min-w-48">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <StatusDot status={c.state} />
                    <span className="min-w-0 max-w-full truncate font-medium" title={c.name}>
                      {c.name}
                    </span>
                    {kind && <Badge tone="accent">{kind}</Badge>}
                    {pr && pr !== "0" && <Badge tone="info">PR #{pr}</Badge>}
                    {c.server_name && !showServer && <Badge className="max-sm:hidden">{c.server_name}</Badge>}
                  </div>
                  {c.resource && (
                    <Link to={`/${resourcePath[c.resource.kind]}/${c.resource.id}`} className="mt-0.5 block truncate pl-4 text-xs text-subtle hover:text-accent">
                      {c.resource.project} / {c.resource.environment} / <span className="font-medium">{c.resource.name}</span>
                    </Link>
                  )}
                  <div className="mt-0.5 truncate pl-4 text-xs text-subtle md:hidden">
                    {c.status}
                    {c.stats && ` · ${c.stats.cpu} · ${mem}`}
                  </div>
                  {showServer && (
                    <Link to={`/servers/${c.server_id}`} className="mt-0.5 flex min-w-0 items-center gap-1.5 pl-4 text-xs text-subtle hover:text-accent">
                      <ServerIcon className="size-3 shrink-0 text-faint" />
                      <span className="truncate">{c.server_name}</span>
                    </Link>
                  )}
                </td>
                {!compact && (
                  <td className="hidden max-w-52 font-mono text-xs text-muted xl:table-cell">
                    <div className="truncate" title={c.image}>
                      {c.image}
                    </div>
                    {showServer && c.ports && (
                      <div className="truncate text-2xs text-faint" title={c.ports}>
                        {c.ports}
                      </div>
                    )}
                  </td>
                )}
                <td className="hidden whitespace-nowrap text-xs text-muted md:table-cell">{c.status}</td>
                {withStats && <td className="hidden whitespace-nowrap text-right font-mono text-xs tabular-nums md:table-cell">{c.stats?.cpu ?? "—"}</td>}
                {withStats && (
                  <td className="hidden whitespace-nowrap text-right font-mono text-xs tabular-nums md:table-cell" title={c.stats?.mem_usage}>
                    {c.stats ? mem : "—"}
                  </td>
                )}
                {!compact && !showServer && <td className="hidden max-w-56 truncate font-mono text-xs text-muted 2xl:table-cell">{c.ports || "—"}</td>}
                <td>
                  <div className="flex justify-end gap-0.5">
                    <Button size="icon-sm" variant="ghost" title={t("Logs")} onClick={() => setLogs(c)}>
                      <ScrollText />
                    </Button>
                    {running && (
                      <Button size="icon-sm" variant="ghost" title={t("Terminal")} className="max-md:hidden" onClick={() => setTerm(c)}>
                        <SquareTerminal />
                      </Button>
                    )}
                    {running ? (
                      <Button size="icon-sm" variant="ghost" title={t("Restart")} onClick={() => action.mutate({ c, a: "restart" })}>
                        <RotateCw />
                      </Button>
                    ) : (
                      <Button size="icon-sm" variant="ghost" title={c.state === "paused" ? t("Resume") : t("Start")} onClick={() => action.mutate({ c, a: c.state === "paused" ? "unpause" : "start" })}>
                        <Play />
                      </Button>
                    )}
                    {!showServer && (
                      <>
                        {running && (
                          <>
                            <Button size="icon-sm" variant="ghost" title={t("Pause")} className="max-md:hidden" onClick={() => action.mutate({ c, a: "pause" })}>
                              <Pause />
                            </Button>
                            <Button size="icon-sm" variant="ghost" title={t("Stop")} className="max-md:hidden" onClick={() => action.mutate({ c, a: "stop" })}>
                              <Square />
                            </Button>
                          </>
                        )}
                        <Button size="icon-sm" variant="ghost" title={t("Remove")} className="max-md:hidden" onClick={() => remove(c)}>
                          <Trash2 className="text-danger" />
                        </Button>
                      </>
                    )}
                    {/* The rest of the actions: always in the fleet view, and on phones, where only two buttons fit. */}
                    <Menu
                      className={cn(!showServer && "md:hidden")}
                      trigger={
                        <Button size="icon-sm" variant="ghost" aria-label={t("More actions")} title={t("More actions")}>
                          <MoreHorizontal />
                        </Button>
                      }
                    >
                      {running && (
                        <>
                          <div className="md:hidden">
                            <MenuItem icon={<SquareTerminal />} onClick={() => setTerm(c)}>
                              {t("Terminal")}
                            </MenuItem>
                          </div>
                          <MenuItem icon={<Pause />} onClick={() => action.mutate({ c, a: "pause" })}>
                            {t("Pause")}
                          </MenuItem>
                          <MenuItem icon={<Square />} onClick={() => action.mutate({ c, a: "stop" })}>
                            {t("Stop")}
                          </MenuItem>
                          <MenuSeparator />
                        </>
                      )}
                      <MenuItem icon={<Trash2 />} danger onClick={() => remove(c)}>
                        {t("Remove")}
                      </MenuItem>
                    </Menu>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <Modal open={!!logs} onClose={() => setLogs(null)} title={`${t("Logs")} · ${logs?.name}`} size="xl">
        {logs && <ContainerLogs url={`/servers/${logs.server_id || serverId}/containers/${encodeURIComponent(logs.id)}/logs?tail=500`} />}
      </Modal>
      <Modal open={!!term} onClose={() => setTerm(null)} title={`${t("Terminal")} · ${term?.name}`} size="xl">
        {term && <Terminal path={`/servers/${term.server_id || serverId}/containers/${encodeURIComponent(term.id)}/terminal`} />}
      </Modal>
    </>
  );
}
