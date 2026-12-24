import { Link, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Box, Boxes, Database as DatabaseIcon, GitBranch, GitPullRequest, Undo2 } from "lucide-react";
import { api } from "../lib/api";
import type { Deployment, Server } from "../lib/types";
import { duration, shortSha, timeAgo } from "../lib/utils";
import { Badge, StatusBadge, Table } from "./ui";
import { intlLocale, t, tk } from "../lib/i18n";

export function useServers() {
  return useQuery({ queryKey: ["servers"], queryFn: () => api.get<Server[]>("/servers") });
}

export function ResourceIcon({ kind, className = "size-4" }: { kind: "application" | "database" | "service"; className?: string }) {
  if (kind === "database") return <DatabaseIcon className={className} />;
  if (kind === "service") return <Boxes className={className} />;
  return <Box className={className} />;
}

const triggerLabel: Record<string, string> = { manual: tk("Manual"), webhook: tk("Git push"), api: "API", rollback: tk("Rollback"), schedule: tk("Schedule"), config: tk("Variables"), promote: tk("Version") };

function Commit({ d }: { d: Deployment }) {
  return (
    <div className="min-w-0">
      <div className="truncate font-medium text-fg">{d.commit_message || (d.status === "queued" ? t("Waiting for a build slot") : d.image ? d.image : "—")}</div>
      <div className="mt-0.5 flex items-center gap-2 text-xs text-subtle">
        {d.commit_sha && <span className="font-mono">{shortSha(d.commit_sha)}</span>}
        {d.pr_number > 0 && (
          <Badge tone="info">
            <GitPullRequest />#{d.pr_number}
          </Badge>
        )}
        {d.rollback_of > 0 && d.trigger !== "config" && d.trigger !== "promote" && (
          <Badge tone="warning">
            <Undo2 />
            {t("Rollback of #{id}", { id: d.rollback_of })}
          </Badge>
        )}
      </div>
    </div>
  );
}

/** Dense deployment history table used across the product. */
export function DeploymentsTable({ deployments, showApp = false }: { deployments: Deployment[]; showApp?: boolean }) {
  const nav = useNavigate();
  return (
    <Table>
      <thead>
        <tr>
          <th className="w-28">{t("Status")}</th>
          {showApp && <th className="hidden sm:table-cell">{t("Application")}</th>}
          <th>{t("Commit")}</th>
          <th className="hidden w-40 lg:table-cell">{t("Branch")}</th>
          <th className="hidden w-28 xl:table-cell">{t("Trigger")}</th>
          <th className="hidden w-24 !text-right md:table-cell">{t("Duration")}</th>
          <th className="hidden w-28 !text-right sm:table-cell">{t("Created")}</th>
        </tr>
      </thead>
      <tbody>
        {deployments.map((d) => (
          <tr key={d.id} className="cursor-pointer" onClick={() => nav(`/applications/${d.application_id}/deployments/${d.id}`)}>
            <td>
              <StatusBadge status={d.status === "running" ? "deploying" : d.status} />
            </td>
            {showApp && (
              <td className="hidden max-w-48 sm:table-cell">
                <Link to={`/applications/${d.application_id}`} onClick={(e) => e.stopPropagation()} className="truncate font-medium hover:text-accent hover:underline">
                  {d.application_name}
                </Link>
              </td>
            )}
            <td className="w-full max-w-0 sm:w-auto sm:max-w-md">
              {/* Phones: the application and the age are folded into this cell. */}
              {showApp && <div className="truncate text-xs text-subtle sm:hidden">{d.application_name}</div>}
              <Commit d={d} />
              <div className="mt-0.5 text-xs text-faint sm:hidden">{timeAgo(d.created_at)}</div>
            </td>
            <td className="hidden lg:table-cell">
              {d.branch && (
                <span className="inline-flex max-w-full items-center gap-1.5 truncate text-muted">
                  <GitBranch className="size-3.5 shrink-0 text-faint" />
                  <span className="truncate">{d.branch}</span>
                </span>
              )}
            </td>
            <td className="hidden text-muted xl:table-cell">{triggerLabel[d.trigger] ? t(triggerLabel[d.trigger]) : d.trigger}</td>
            <td className="hidden text-right text-muted md:table-cell">{d.started_at ? duration(d.started_at, d.finished_at || undefined) : "—"}</td>
            <td className="hidden text-right text-muted sm:table-cell" title={new Date(d.created_at).toLocaleString(intlLocale())}>
              {timeAgo(d.created_at)}
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** Compact row, kept for places where a table is too wide. */
export function DeploymentRow({ d, showApp = false }: { d: Deployment; showApp?: boolean }) {
  return (
    <Link to={`/applications/${d.application_id}/deployments/${d.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2/60 sm:gap-4 sm:px-5">
      <StatusBadge status={d.status === "running" ? "deploying" : d.status} className="shrink-0" />
      <div className="min-w-0 flex-1 text-[13px]">
        {showApp && <div className="truncate text-xs text-subtle">{d.application_name}</div>}
        <Commit d={d} />
      </div>
      <div className="shrink-0 text-right text-xs text-subtle">
        <div>{timeAgo(d.created_at)}</div>
        <div className="tabular">{d.started_at ? duration(d.started_at, d.finished_at || undefined) : ""}</div>
      </div>
    </Link>
  );
}
