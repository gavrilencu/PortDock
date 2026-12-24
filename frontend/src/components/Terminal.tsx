import { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { RotateCw, SquareTerminal } from "lucide-react";
import { wsURL } from "../lib/api";
import { Button, StatusDot } from "./ui";
import { t } from "../lib/i18n";
import { cn } from "../lib/utils";

/** Interactive terminal over WebSocket (docker exec or SSH shell). */
export function Terminal({ path, className = "h-[60vh] min-h-[320px] max-h-[720px]" }: { path: string; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"connecting" | "open" | "closed">("connecting");
  const [session, setSession] = useState(0);

  useEffect(() => {
    if (!host.current) return;
    // The colours of the frame around it (the dark tokens), so the screen and its bar are one piece.
    const css = getComputedStyle(host.current);
    const token = (name: string) => css.getPropertyValue(name).trim() || undefined;
    const term = new XTerm({
      cursorBlink: true,
      fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", "Cascadia Code", Menlo, Consolas, monospace',
      fontSize: 13,
      theme: { background: token("--log-bg"), foreground: token("--fg"), cursor: token("--accent") },
      scrollback: 5000,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current);
    fit.fit();

    setState("connecting");
    const ws = new WebSocket(`${wsURL(path)}?rows=${term.rows}&cols=${term.cols}`);
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      setState("open");
      term.focus();
    };
    ws.onmessage = (e) => {
      if (typeof e.data === "string") term.write(e.data);
      else term.write(new Uint8Array(e.data as ArrayBuffer));
    };
    ws.onclose = () => setState("closed");
    const send = (m: object) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m));
    const input = term.onData((data) => send({ type: "input", data }));
    const resize = term.onResize(({ rows, cols }) => send({ type: "resize", rows, cols }));
    const ro = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {
        /* element hidden */
      }
    });
    ro.observe(host.current);
    return () => {
      ro.disconnect();
      input.dispose();
      resize.dispose();
      ws.close();
      term.dispose();
    };
  }, [path, session]);

  // Dark in both themes, like the log viewer: the "dark" class gives the frame the dark tokens.
  return (
    <div className="dark min-w-0 overflow-hidden rounded-xl border border-border bg-log text-fg shadow-card">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface/60 px-2.5 py-1.5 sm:px-3">
        <span className="flex min-w-0 items-center gap-2">
          <SquareTerminal className="size-4 shrink-0 text-faint" />
          <span
            className={cn(
              "flex h-6 items-center gap-1.5 truncate rounded-full px-2.5 text-xs font-medium ring-1 ring-inset",
              state === "open" ? "bg-success-soft text-success ring-success/25" : state === "connecting" ? "bg-info-soft text-info ring-info/25" : "bg-surface-2 text-subtle ring-border",
            )}
          >
            <StatusDot status={state === "open" ? "running" : state === "connecting" ? "starting" : "stopped"} className="size-1.5" />
            {state === "open" ? t("Connected") : state === "connecting" ? t("Connecting…") : t("Disconnected")}
          </span>
        </span>
        <Button size="sm" variant="ghost" icon={<RotateCw />} onClick={() => setSession((s) => s + 1)}>
          {t("Reconnect")}
        </Button>
      </div>
      <div ref={host} className={cn("[&_.xterm-viewport]:!bg-transparent", className)} />
    </div>
  );
}
