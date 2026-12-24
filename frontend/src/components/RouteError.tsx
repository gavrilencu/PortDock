import { isRouteErrorResponse, Link, useRouteError } from "react-router";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "./ui";
import { t } from "../lib/i18n";

/** Shown when a page throws while rendering; the rest of the app keeps working. */
export function RouteError() {
  const err = useRouteError();
  const message = isRouteErrorResponse(err) ? `${err.status} ${err.statusText}` : err instanceof Error ? err.message : String(err);
  console.error(err);
  return (
    <div className="mx-auto max-w-lg px-4 py-14 text-center sm:py-20">
      <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-warning-soft text-warning ring-1 ring-inset ring-warning/20">
        <AlertTriangle className="size-[22px]" />
      </span>
      <h1 className="mt-5 text-lg font-semibold tracking-[-0.01em]">{t("This page could not be displayed")}</h1>
      <p className="mt-2 text-sm leading-relaxed text-subtle">{t("Something went wrong while showing it. Reload the page; if it keeps happening, report the message below.")}</p>
      <pre className="mt-5 overflow-x-auto rounded-xl border border-border bg-surface-2 p-3.5 text-left font-mono text-xs text-muted">{message}</pre>
      <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
        <Button variant="primary" className="justify-center" icon={<RefreshCw className="size-4" />} onClick={() => location.reload()}>
          {t("Reload")}
        </Button>
        <Link to="/" className="inline-flex h-9 items-center justify-center rounded-lg border border-border bg-surface px-3.5 text-[13px] font-medium text-fg shadow-xs transition-colors hover:bg-surface-2">
          {t("Go to the dashboard")}
        </Link>
      </div>
    </div>
  );
}
