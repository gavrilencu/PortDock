import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Download, Search } from "lucide-react";
import { api } from "../lib/api";
import { t } from "../lib/i18n";
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, PageHeader } from "../components/ui";

type Operation = { summary: string; tags: string[]; "x-token-scope"?: string; "x-access"?: string; security?: unknown[] };
type Spec = { info: { version: string }; paths: Record<string, Record<string, Operation>> };

const methodTone: Record<string, "success" | "info" | "warning" | "danger" | "neutral"> = { get: "success", post: "info", put: "warning", patch: "warning", delete: "danger" };
const scopeTone: Record<string, "neutral" | "info" | "warning" | "danger"> = { read: "neutral", deploy: "info", write: "warning", full: "danger" };

function ScopeBadge({ op }: { op: Operation }) {
  if (op.security && op.security.length === 0) return <Badge>{t("public")}</Badge>;
  return <Badge tone={scopeTone[op["x-token-scope"] ?? ""] ?? "neutral"}>{op["x-token-scope"]}</Badge>;
}

/** The PortDock API, from the generated OpenAPI document. */
export function ApiDocsPage() {
  const spec = useQuery({ queryKey: ["openapi"], queryFn: () => api.get<Spec>("/openapi.json"), staleTime: Infinity });
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const out = new Map<string, { method: string; path: string; op: Operation }[]>();
    for (const [path, ops] of Object.entries(spec.data?.paths ?? {})) {
      for (const [method, op] of Object.entries(ops)) {
        const text = `${method} ${path} ${op.summary}`.toLowerCase();
        if (q && !text.includes(q.toLowerCase())) continue;
        const tag = op.tags?.[0] ?? "other";
        if (!out.has(tag)) out.set(tag, []);
        out.get(tag)!.push({ method, path, op });
      }
    }
    return [...out.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [spec.data, q]);
  if (spec.isLoading) return <Loading />;
  if (spec.error) return <ErrorBox error={spec.error} />;
  const count = groups.reduce((n, [, ops]) => n + ops.length, 0);
  return (
    <>
      <PageHeader
        icon={<BookOpen />}
        title={t("API reference")}
        subtitle={t("{n} operations. Authenticate with Authorization: Bearer <token>; the scope column is the smallest token scope that may call each one.", { n: count })}
        actions={
          <a href="/api/openapi.json" download="portdock-openapi.json" className="w-full sm:w-auto">
            <Button icon={<Download />} className="w-full justify-center sm:w-auto">
              {t("OpenAPI document")}
            </Button>
          </a>
        }
      />
      <div className="relative mb-4 w-full sm:mb-6 sm:max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
        <Input className="pl-9" placeholder={t("Search operations")} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {groups.length === 0 ? (
        <Empty compact icon={<Search />} title={q ? t("No results for “{q}”", { q }) : t("Nothing to show")} />
      ) : (
        <div className="space-y-4 sm:space-y-6">
          {groups.map(([tag, ops]) => (
            <Card
              key={tag}
              title={<span className="capitalize">{tag}</span>}
              actions={<span className="tabular rounded-full bg-surface-2 px-2 py-0.5 text-2xs font-medium text-subtle">{ops.length}</span>}
            >
              {/* One operation per row: method, path and summary; the path wraps instead of scrolling on phones. */}
              <ul className="divide-y divide-border">
                {ops
                  .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))
                  .map(({ method, path, op }) => (
                    <li key={method + path} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-2/60 sm:px-5 lg:items-center">
                      <Badge tone={methodTone[method] ?? "neutral"} className="mt-px w-[58px] shrink-0 justify-center font-mono lg:mt-0">
                        {method.toUpperCase()}
                      </Badge>
                      <div className="min-w-0 flex-1 lg:grid lg:grid-cols-2 lg:items-center lg:gap-6">
                        <code className="block break-all font-mono text-xs leading-5 text-fg">{path}</code>
                        <p className="mt-0.5 text-[13px] leading-relaxed text-subtle lg:mt-0">{op.summary}</p>
                      </div>
                      <div className="shrink-0">
                        <ScopeBadge op={op} />
                      </div>
                    </li>
                  ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
