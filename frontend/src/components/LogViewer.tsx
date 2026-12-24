import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, Download, Search, WrapText } from "lucide-react";
import { cn, stripAnsi } from "../lib/utils";
import { StatusDot } from "./ui";
import { t } from "../lib/i18n";

function lineClass(l: string): string {
  if (l.includes("━━━")) return "text-accent font-semibold pt-2";
  if (l.includes("❌") || /\b(error|fatal|failed|panic)\b/i.test(l)) return "text-danger";
  if (l.includes("⚠") || /\bwarn(ing)?\b/i.test(l)) return "text-warning";
  if (l.includes("✅") || l.includes("🌐")) return "text-success";
  if (/^\d\d:\d\d:\d\d \$ /.test(l)) return "text-info/85";
  return "text-muted";
}

// Only the last lines are rendered while a build is running; a long log is
// shown whole on request. 20 000 DOM rows re-laid out on every line were the
// main cost of watching a deployment.
const WINDOW = 3000;

const tool = "flex size-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-surface-3 focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]";

export const LogViewer = memo(function LogViewer({
  lines,
  live,
  className,
  emptyText = t("Waiting for output…"),
  filename = "logs.txt",
}: {
  lines: string[];
  live?: boolean;
  className?: string;
  emptyText?: string;
  filename?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const [wrap, setWrap] = useState(true);
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);

  const filtered = useMemo(() => {
    // Lines from the stream are already free of ANSI codes; strip only what still has any.
    const clean = lines.some((l) => l.includes("\u001b")) ? lines.map(stripAnsi) : lines;
    if (!query) return clean;
    const q = query.toLowerCase();
    return clean.filter((l) => l.toLowerCase().includes(q));
  }, [lines, query]);
  const hidden = all || query ? 0 : Math.max(0, filtered.length - WINDOW);
  const shown = hidden ? filtered.slice(hidden) : filtered;

  useEffect(() => {
    if (follow && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [shown, follow]);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    if (atBottom !== follow) setFollow(atBottom);
  };

  const download = () => {
    const blob = new Blob([lines.map(stripAnsi).join("\n")], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // The log is dark in both themes: the "dark" class gives everything inside it the dark tokens.
  return (
    <div className={cn("dark flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-log text-fg shadow-card", className)}>
      <div className="flex items-center gap-2 border-b border-border bg-surface/60 px-2.5 py-1.5 sm:px-3">
        {live !== undefined && (
          <span className={cn("flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ring-1 ring-inset", live ? "bg-info-soft text-info ring-info/25" : "bg-surface-2 text-subtle ring-border")}>
            <StatusDot status={live ? "deploying" : "stopped"} className="size-1.5" />
            {live ? t("Live") : t("Ended")}
          </span>
        )}
        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-0.5">
          <div className="relative mr-1 min-w-0 flex-1 sm:w-48 sm:flex-none">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Filter")}
              className="h-8 w-full rounded-md border border-border bg-surface-2 pl-8 pr-2 text-xs text-fg placeholder:text-faint focus:border-accent focus:outline-none focus:ring-[3px] focus:ring-[var(--ring)]"
            />
          </div>
          <button type="button" title={t("Wrap lines")} aria-pressed={wrap} onClick={() => setWrap(!wrap)} className={cn(tool, wrap ? "bg-accent-soft text-accent" : "text-subtle hover:text-fg")}>
            <WrapText className="size-4" />
          </button>
          <button type="button" title={t("Follow")} aria-pressed={follow} onClick={() => setFollow(!follow)} className={cn(tool, follow ? "bg-accent-soft text-accent" : "text-subtle hover:text-fg")}>
            <ArrowDownToLine className="size-4" />
          </button>
          <button type="button" title={t("Download")} onClick={download} className={cn(tool, "text-subtle hover:text-fg")}>
            <Download className="size-4" />
          </button>
        </div>
      </div>
      <div ref={ref} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto px-3 py-3 font-mono text-xs leading-[1.65] sm:px-4 sm:text-[12.5px]">
        {shown.length === 0 ? (
          <div className="text-faint">{emptyText}</div>
        ) : (
          <>
            {hidden > 0 && (
              <button type="button" onClick={() => setAll(true)} className="mb-2 flex h-8 items-center rounded-md border border-border bg-surface-2 px-3 font-sans text-xs text-muted hover:bg-surface-3 hover:text-fg">
                {t("Show the {n} earlier lines", { n: hidden })}
              </button>
            )}
            {shown.map((l, i) => (
              <div key={hidden + i} className={cn(lineClass(l), wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre")}>
                {l}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
});
