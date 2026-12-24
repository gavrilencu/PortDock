import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, CircleAlert, Copy, Eye, EyeOff, LoaderCircle, X } from "lucide-react";
import { toast } from "sonner";
import { cn, copy } from "../lib/utils";
import { t, tk, tx } from "../lib/i18n";

// ---------- Button ----------

type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline" | "accent" | "destructive";
type Size = "xs" | "sm" | "md" | "lg" | "icon" | "icon-sm";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
  trailing?: ReactNode;
}

const variants: Record<Variant, string> = {
  primary: "bg-accent text-accent-fg shadow-xs hover:bg-accent-strong active:scale-[0.98]",
  accent: "bg-accent text-accent-fg shadow-xs hover:bg-accent-strong active:scale-[0.98]",
  secondary: "bg-surface text-fg border border-border shadow-xs hover:bg-surface-2 hover:border-border-strong active:scale-[0.98]",
  outline: "border border-border-strong text-fg hover:bg-surface-2 active:scale-[0.98]",
  ghost: "text-muted hover:text-fg hover:bg-surface-2",
  danger: "bg-surface text-danger border border-danger/25 shadow-xs hover:bg-danger-soft hover:border-danger/50 active:scale-[0.98]",
  destructive: "bg-danger text-white shadow-xs hover:opacity-90 active:scale-[0.98] dark:text-[#200808]",
};

const sizes: Record<Size, string> = {
  xs: "h-7 px-2.5 text-xs gap-1 rounded-md [&_svg]:size-3.5",
  sm: "h-8 px-3 text-[13px] gap-1.5 rounded-md [&_svg]:size-3.5",
  md: "h-9 px-3.5 text-[13px] gap-2 rounded-lg [&_svg]:size-4",
  lg: "h-11 px-5 text-sm gap-2 rounded-lg [&_svg]:size-[18px]",
  icon: "size-9 justify-center rounded-lg [&_svg]:size-4",
  "icon-sm": "size-8 justify-center rounded-md [&_svg]:size-4",
};

export function Button({ variant = "secondary", size = "md", loading, icon, trailing, className, children, disabled, type = "button", ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex shrink-0 items-center font-medium whitespace-nowrap select-none transition-[background,border,color,opacity,box-shadow,scale] duration-150",
        "focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] disabled:pointer-events-none disabled:opacity-50",
        variants[variant],
        sizes[size],
        className,
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? <LoaderCircle className="animate-spin" /> : icon}
      {/* An icon-only button shows the spinner in place of its icon. */}
      {loading && (size === "icon" || size === "icon-sm") ? null : children}
      {trailing}
    </button>
  );
}

// ---------- Form controls ----------

const control =
  "w-full rounded-lg border border-border-strong/70 bg-surface px-3 text-[13px] text-fg shadow-xs placeholder:text-faint transition-[border,box-shadow] " +
  "hover:border-border-strong focus:outline-none focus:border-accent focus:ring-[3px] focus:ring-[var(--ring)] disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-subtle";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(control, "h-9", className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(control, "min-h-24 py-2.5 font-mono text-[12.5px] leading-relaxed", className)} spellCheck={false} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={cn("relative w-full", className)}>
      <select className={cn(control, "h-9 appearance-none truncate pr-9")} {...props}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
    </div>
  );
}

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={show ? "text" : "password"} className={cn("pr-10", props.className)} />
      <button type="button" tabIndex={-1} onClick={() => setShow(!show)} className="absolute right-1 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-subtle hover:bg-surface-2 hover:text-fg">
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

export function Field({ label, hint, children, className, required }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string; required?: boolean }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-[13px] font-medium text-fg">
        {label}
        {required && <span className="ml-0.5 text-danger">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1.5 block text-xs leading-relaxed text-subtle">{hint}</span>}
    </label>
  );
}

export function Switch({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; description?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 select-none", disabled && "cursor-not-allowed opacity-60")}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]",
          checked ? "bg-accent" : "bg-border-strong",
        )}
      >
        <span className={cn("absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow-sm transition-transform", checked && "translate-x-4")} />
      </button>
      {(label || description) && (
        <span className="min-w-0">
          {label && <span className="block text-[13px] font-medium leading-5">{label}</span>}
          {description && <span className="block text-xs leading-relaxed text-subtle">{description}</span>}
        </span>
      )}
    </label>
  );
}

export function SegmentedControl<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string }) {
  return (
    <div className={cn("inline-flex h-9 max-w-full items-center rounded-lg bg-surface-3/70 p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "flex h-full items-center rounded-md px-3 text-xs font-medium capitalize whitespace-nowrap transition-colors",
            value === o.value ? "bg-surface text-fg shadow-xs" : "text-subtle hover:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------- Surfaces ----------

export function Card({ className, children, title, actions, description, padded }: { className?: string; children?: ReactNode; title?: ReactNode; actions?: ReactNode; description?: ReactNode; padded?: boolean }) {
  return (
    <section className={cn("overflow-hidden rounded-xl border border-border bg-surface shadow-card", className)}>
      {(title || actions) && (
        <header className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3 sm:px-5">
          {/* Phones: the title takes the whole row, so header actions wrap under it instead of squeezing it. */}
          <div className="min-w-0 flex-1 max-sm:basis-full">
            {title && <h3 className="text-[15px] font-semibold leading-5 tracking-[-0.01em]">{title}</h3>}
            {description && <p className="mt-1 text-xs leading-relaxed text-subtle">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      {padded ? <div className="p-4 sm:p-5">{children}</div> : children}
    </section>
  );
}

/** Two-column settings row: title & description on the left, controls on the right. */
export function SettingsRow({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-4 border-b border-border px-4 py-5 last:border-0 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-10">
      <div>
        <h4 className="text-sm font-semibold">{title}</h4>
        {description && <p className="mt-1 text-xs leading-relaxed text-subtle">{description}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </div>
  );
}

const HeaderSlotContext = createContext<HTMLElement | null>(null);
export const HeaderSlotProvider = HeaderSlotContext.Provider;

/** Renders breadcrumbs into the top bar when available. */
export function Breadcrumbs({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderSlotContext);
  if (!slot) return null;
  return createPortal(<div className="flex min-w-0 items-center gap-1.5 truncate text-[13px] text-subtle [&_a:hover]:text-fg [&_a]:transition-colors">{children}</div>, slot);
}

export function PageHeader({ title, subtitle, actions, icon, breadcrumbs, meta }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode; breadcrumbs?: ReactNode; meta?: ReactNode }) {
  return (
    <div className="mb-6 sm:mb-8">
      {breadcrumbs && <Breadcrumbs>{breadcrumbs}</Breadcrumbs>}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between lg:gap-6">
        <div className="flex min-w-0 items-start gap-3.5">
          {icon && <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent ring-1 ring-inset ring-accent/15 [&_svg]:size-5">{icon}</div>}
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold leading-7 tracking-[-0.02em] [overflow-wrap:anywhere] sm:text-2xl sm:leading-8">{title}</h1>
            {subtitle && <div className="mt-1 text-[13px] leading-relaxed text-subtle sm:text-sm">{subtitle}</div>}
            {meta && <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-subtle">{meta}</div>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">{actions}</div>}
      </div>
    </div>
  );
}

export function Empty({ icon, title, description, action, compact }: { icon?: ReactNode; title: ReactNode; description?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn("relative flex flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-border-strong bg-surface/60 px-5 text-center", compact ? "py-10" : "py-14 sm:py-20")}>
      <div className="bg-grid pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      {icon && <div className="relative mb-4 flex size-12 items-center justify-center rounded-2xl bg-accent-soft text-accent ring-1 ring-inset ring-accent/15 [&_svg]:size-[22px]">{icon}</div>}
      <p className="relative text-[15px] font-semibold tracking-[-0.01em]">{title}</p>
      {description && <p className="relative mt-1.5 max-w-md text-[13px] leading-relaxed text-subtle">{description}</p>}
      {action && <div className="relative mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle className={cn("size-4 animate-spin text-subtle", className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton h-4", className)} />;
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3 py-2" aria-busy>
      <Skeleton className="h-7 w-56" />
      <Skeleton className="h-4 w-80" />
      <div className="grid gap-3 pt-4">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-20 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

export function ErrorBox({ error, title }: { error: unknown; title?: string }) {
  return (
    <div role="alert" className="flex gap-3 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-[13px]">
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" />
      <div className="min-w-0">
        <div className="font-medium text-danger">{title ?? t("Something went wrong")}</div>
        <div className="mt-0.5 break-words text-muted">{error instanceof Error ? error.message : String(error)}</div>
      </div>
    </div>
  );
}

// ---------- Status ----------

type Tone = "success" | "info" | "warning" | "danger" | "neutral";

const statusTone: Record<string, Tone> = {
  running: "success",
  success: "success",
  reachable: "success",
  healthy: "success",
  deploying: "info",
  starting: "info",
  queued: "warning",
  pending_approval: "warning",
  degraded: "warning",
  restarting: "warning",
  paused: "warning",
  failed: "danger",
  rejected: "danger",
  unreachable: "danger",
  exited: "danger",
  dead: "danger",
  cancelled: "neutral",
  stopped: "neutral",
  created: "neutral",
  missing: "neutral",
  unknown: "neutral",
  disabled: "neutral",
};

const toneText: Record<Tone, string> = {
  success: "text-success",
  info: "text-info",
  warning: "text-warning",
  danger: "text-danger",
  neutral: "text-faint",
};

const toneBadge: Record<Tone, string> = {
  success: "bg-success-soft text-success ring-success/20",
  info: "bg-info-soft text-info ring-info/20",
  warning: "bg-warning-soft text-warning ring-warning/25",
  danger: "bg-danger-soft text-danger ring-danger/20",
  neutral: "bg-surface-2 text-muted ring-border-strong/60",
};

const statusLabel: Record<string, string> = {
  success: tk("Ready"),
  running: tk("Running"),
  deploying: tk("Building"),
  queued: tk("Queued"),
  failed: tk("Failed"),
  cancelled: tk("Canceled"),
  stopped: tk("Stopped"),
  reachable: tk("Online"),
  unreachable: tk("Offline"),
  exited: tk("Exited"),
  degraded: tk("Degraded"),
  healthy: tk("Healthy"),
  starting: tk("Starting"),
  restarting: tk("Restarting"),
  paused: tk("Paused"),
  rejected: tk("Rejected"),
  dead: tk("Dead"),
  created: tk("Created"),
  missing: tk("Missing"),
  unknown: tk("Unknown"),
  disabled: tk("Disabled"),
  pending_approval: tk("Pending approval"),
  unhealthy: tk("Unhealthy"),
};

export function StatusDot({ status, className }: { status: string; className?: string }) {
  const tone = statusTone[status] ?? "neutral";
  const live = status === "deploying" || status === "queued" || status === "starting";
  return <span className={cn("relative inline-flex size-2 shrink-0 rounded-full bg-current", toneText[tone], live && "pulse-dot", className)} />;
}

export function StatusBadge({ status, className, label }: { status: string; className?: string; label?: string }) {
  const tone = statusTone[status] ?? "neutral";
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium ring-1 ring-inset", toneBadge[tone], className)}>
      <StatusDot status={status} className="size-1.5" />
      {label ?? (statusLabel[status] ? t(statusLabel[status]) : status.charAt(0).toUpperCase() + status.slice(1))}
    </span>
  );
}

export function Badge({ children, className, tone = "neutral" }: { children: ReactNode; className?: string; tone?: "neutral" | "accent" | "success" | "warning" | "danger" | "info" }) {
  const tones = {
    neutral: "bg-surface-2 text-muted border-border",
    accent: "bg-accent-soft text-accent border-accent/20",
    success: "bg-success-soft text-success border-success/20",
    warning: "bg-warning-soft text-warning border-warning/20",
    danger: "bg-danger-soft text-danger border-danger/20",
    info: "bg-info-soft text-info border-info/20",
  };
  return <span className={cn("inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-md border px-2 text-2xs font-medium [&_svg]:size-3", tones[tone], className)}>{children}</span>;
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded border border-border bg-surface-2 px-1 font-sans text-2xs font-medium text-subtle", className)}>{children}</kbd>;
}

// ---------- Tabs ----------

type TabItem<T extends string> = { id: T; label: ReactNode; icon?: ReactNode; hidden?: boolean; count?: number };

const TAB_GAP = 20; // gap-5

const tabClass = (active: boolean) =>
  cn(
    "relative -mb-px flex h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 text-[13px] font-medium transition-colors [&_svg]:size-4",
    active ? "border-accent text-fg" : "border-transparent text-subtle hover:border-border-strong hover:text-fg",
  );

function TabContent<T extends string>({ tab, active }: { tab: TabItem<T>; active: boolean }) {
  return (
    <>
      {tab.icon && <span className={cn(active ? "text-accent" : "text-faint")}>{tab.icon}</span>}
      {tab.label}
      {tab.count !== undefined && <span className={cn("rounded-full px-1.5 text-2xs", active ? "bg-accent-soft text-accent" : "bg-surface-2 text-subtle")}>{tab.count}</span>}
    </>
  );
}

/**
 * A row of tabs that never scrolls: tabs that don't fit the width go into a
 * "More" menu (the active tab always stays visible).
 */
export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: TabItem<T>[]; value: T; onChange: (id: T) => void; className?: string }) {
  const shown = tabs.filter((t) => !t.hidden);
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(shown.length);
  const layoutKey = shown.map((t) => `${t.id}:${t.count ?? ""}`).join("|");

  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return;
    const calc = () => {
      const widths = Array.from(measure.children, (c) => (c as HTMLElement).offsetWidth);
      const more = widths.pop() ?? 0; // the last measured element is the "More" button
      const avail = row.clientWidth;
      let n = 0;
      let used = 0;
      for (let i = 0; i < widths.length; i++) {
        used += widths[i] + (i > 0 ? TAB_GAP : 0);
        const reserve = i < widths.length - 1 ? TAB_GAP + more : 0;
        if (used + reserve > avail) break;
        n = i + 1;
      }
      setFit(n);
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(row);
    ro.observe(measure);
    return () => ro.disconnect();
  }, [layoutKey]);

  let visible = shown.slice(0, fit);
  const activeIndex = shown.findIndex((t) => t.id === value);
  if (activeIndex >= fit && fit > 0) visible = [...shown.slice(0, fit - 1), shown[activeIndex]];
  const overflow = shown.filter((t) => !visible.includes(t));
  const activeInMenu = overflow.some((t) => t.id === value);

  const moreButton = (active: boolean) => (
    <span className={tabClass(active)}>
      {t("More")}
      <ChevronDown className="!size-3.5" />
    </span>
  );

  return (
    <div ref={rowRef} className={cn("relative mb-6 flex border-b border-border", className)}>
      <div className="flex min-w-0 gap-5 overflow-x-clip">
        {visible.map((tab) => (
          <button key={tab.id} type="button" onClick={() => onChange(tab.id)} className={tabClass(value === tab.id)}>
            <TabContent tab={tab} active={value === tab.id} />
          </button>
        ))}
      </div>
      {overflow.length > 0 && (
        <Menu className={cn("shrink-0", visible.length > 0 && "ml-5")} trigger={<button type="button">{moreButton(activeInMenu)}</button>}>
          {overflow.map((tab) => (
            <MenuItem key={tab.id} icon={tab.icon} active={tab.id === value} onClick={() => onChange(tab.id)}>
              {tab.label}
              {tab.count !== undefined && <span className="ml-1.5 rounded bg-surface-2 px-1.5 text-2xs text-subtle">{tab.count}</span>}
            </MenuItem>
          ))}
        </Menu>
      )}
      {/* Invisible copy used to measure every tab at its natural width; the
          zero-size box keeps it from widening the page. */}
      <div ref={measureRef} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 flex h-0 w-0 gap-5 overflow-hidden">
        {shown.map((tab) => (
          <span key={tab.id} className={tabClass(false)}>
            <TabContent tab={tab} active={false} />
          </span>
        ))}
        {moreButton(false)}
      </div>
    </div>
  );
}

// ---------- Overlays ----------

export function Modal({ open, onClose, title, description, children, footer, size = "md" }: { open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: "sm" | "md" | "lg" | "xl" }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  const widths = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-5xl" };
  return createPortal(
    <div className="animate-fade fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-[#0b1628]/45 backdrop-blur-[3px] sm:items-start sm:p-4 sm:pt-[8vh] dark:bg-black/65" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {/* A sheet rising from the bottom edge on phones, a centered dialog from sm up. */}
      <div role="dialog" aria-modal className={cn("animate-sheet flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-surface shadow-pop max-sm:max-w-none sm:max-h-none sm:rounded-2xl", widths[size])}>
        <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border-strong sm:hidden" />
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-[-0.01em]">{title}</h2>
            {description && <p className="mt-1 text-[13px] leading-relaxed text-subtle">{description}</p>}
          </div>
          <button onClick={onClose} className="-mr-1.5 flex size-8 shrink-0 items-center justify-center rounded-lg text-subtle hover:bg-surface-2 hover:text-fg">
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:overflow-visible sm:px-6">{children}</div>
        {footer && (
          <div className="pb-safe shrink-0 border-t border-border bg-surface-2/60">
            <div className="flex flex-col-reverse gap-2 px-4 py-3 sm:flex-row sm:justify-end sm:px-6 max-sm:[&>button]:h-11 max-sm:[&>button]:w-full max-sm:[&>button]:justify-center">{footer}</div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Minimal dropdown menu anchored to its trigger. It is rendered in a portal
 * with a fixed position, so cards with hidden overflow and table scrollers
 * never cut it; it opens upwards when there is no room below.
 */
export function Menu({ trigger, children, align = "end", side = "bottom", className }: { trigger: ReactNode; children: ReactNode; align?: "start" | "end"; side?: "bottom" | "top"; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left?: number; right?: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const place = () => {
      const r = ref.current!.getBoundingClientRect();
      const h = menuRef.current?.offsetHeight ?? 0;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const below = vh - r.bottom;
      const up = side === "top" ? r.top > h + 8 || r.top > below : below < h + 8 && r.top > below;
      const p: { top?: number; bottom?: number; left?: number; right?: number } = up ? { bottom: vh - r.top + 6 } : { top: r.bottom + 6 };
      if (align === "end") p.right = Math.max(8, vw - r.right);
      else p.left = Math.max(8, r.left);
      setPos(p);
    };
    place();
    // Measure again once the menu has its size.
    const raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  }, [open, align, side]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const close = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  return (
    <div ref={ref} className={cn("relative", className)}>
      <div
        onClick={() => {
          setPos(null);
          setOpen(!open);
        }}
      >
        {trigger}
      </div>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            onClick={() => setOpen(false)}
            style={{ position: "fixed", ...(pos ?? { top: -9999, left: -9999 }), visibility: pos ? "visible" : "hidden" }}
            className="animate-pop z-[60] max-h-[70vh] min-w-56 max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-border bg-surface p-1.5 shadow-pop"
          >
            {children}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function MenuItem({ icon, children, onClick, danger, shortcut, active }: { icon?: ReactNode; children: ReactNode; onClick?: () => void; danger?: boolean; shortcut?: ReactNode; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors [&_svg]:size-4 [&_svg]:shrink-0",
        danger ? "text-danger hover:bg-danger-soft" : "text-fg hover:bg-surface-2",
      )}
    >
      {icon && <span className={cn(!danger && "text-subtle")}>{icon}</span>}
      <span className="flex-1">{children}</span>
      {active && <Check className="text-accent" />}
      {shortcut}
    </button>
  );
}

export function MenuSeparator() {
  return <div className="my-1 h-px bg-border" />;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wider text-faint">{children}</div>;
}

// ---------- Confirm dialog (promise based) ----------

interface ConfirmOptions {
  title: string;
  description?: ReactNode;
  confirmText?: string;
  danger?: boolean;
  /** Require typing this text to confirm. */
  typeToConfirm?: string;
}

const ConfirmContext = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const [typed, setTyped] = useState("");
  const confirm = (o: ConfirmOptions) =>
    new Promise<boolean>((resolve) => {
      setTyped("");
      setState({ ...o, resolve });
    });
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  const blocked = !!state?.typeToConfirm && typed !== state.typeToConfirm;
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={() => close(false)}
        title={state?.title}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => close(false)}>
              {t("Cancel")}
            </Button>
            <Button variant={state?.danger ? "destructive" : "primary"} disabled={blocked} onClick={() => close(true)}>
              {state?.confirmText ?? t("Confirm")}
            </Button>
          </>
        }
      >
        <form
          className="space-y-4 text-[13px] leading-relaxed text-muted"
          onSubmit={(e) => {
            e.preventDefault();
            if (!blocked) close(true);
          }}
        >
          <div>{state?.description ?? t("Are you sure you want to continue?")}</div>
          {state?.typeToConfirm && (
            <Field label={<span className="font-normal text-muted">{tx("Type {text} to confirm", { text: <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-xs text-fg">{state.typeToConfirm}</code> })}</span>}>
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
            </Field>
          )}
        </form>
      </Modal>
    </ConfirmContext.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmContext);

// ---------- Data display ----------

export function CopyButton({ value, className }: { value: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={cn("flex size-8 shrink-0 items-center justify-center rounded-md text-subtle transition-colors hover:bg-surface-3 hover:text-fg", className)}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (await copy(value)) {
          setDone(true);
          toast.success(t("Copied to clipboard"));
          setTimeout(() => setDone(false), 1500);
        }
      }}
      title={t("Copy")}
    >
      {done ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
    </button>
  );
}

export function CopyField({ value, secret, label }: { value: string; secret?: boolean; label?: ReactNode }) {
  const [show, setShow] = useState(!secret);
  return (
    <div className="min-w-0">
      {label && <div className="mb-1.5 text-[13px] font-medium">{label}</div>}
      <div className="flex h-9 items-center gap-0.5 rounded-lg border border-border bg-surface-2/70 pl-3 pr-0.5">
        <code className="min-w-0 flex-1 truncate font-mono text-xs">{show ? value || "—" : "•".repeat(Math.min(value.length || 12, 28))}</code>
        {secret && (
          <button type="button" className="flex size-8 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-surface-3 hover:text-fg" onClick={() => setShow(!show)}>
            {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          </button>
        )}
        {value && <CopyButton value={value} />}
      </div>
    </div>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("scroll-subtle overflow-x-auto overflow-y-hidden", className)}>
      <table className="tabular w-full text-[13px] [&_tbody_tr]:border-t [&_tbody_tr]:border-border [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-surface-2/60 [&_td]:h-[52px] [&_td]:px-4 [&_td]:py-2.5 [&_th]:h-10 [&_th]:whitespace-nowrap [&_th]:bg-surface-2/70 [&_th]:px-4 [&_th]:text-left [&_th]:text-2xs [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wider [&_th]:text-subtle sm:[&_td:first-child]:pl-5 sm:[&_td:last-child]:pr-5 sm:[&_th:first-child]:pl-5 sm:[&_th:last-child]:pr-5">
        {children}
      </table>
    </div>
  );
}

export function DescriptionList({ items, className }: { items: [ReactNode, ReactNode][]; className?: string }) {
  return (
    <dl className={cn("divide-y divide-border", className)}>
      {items.map(([k, v], i) => (
        <div key={i} className="flex min-h-11 items-center justify-between gap-4 px-4 py-2.5 text-[13px] sm:px-5">
          <dt className="shrink-0 text-subtle">{k}</dt>
          <dd className="min-w-0 truncate text-right font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Stat({ label, value, sub, icon, tone, trend }: { label: ReactNode; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: string; trend?: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-card sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-xs font-medium leading-5 text-subtle sm:text-[13px]">{label}</div>
        {icon && <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent [&_svg]:size-[18px]", tone)}>{icon}</span>}
      </div>
      <div className="tabular mt-1 flex items-baseline gap-2 text-2xl font-semibold leading-8 tracking-[-0.025em] sm:text-[28px] sm:leading-9">
        {value}
        {trend}
      </div>
      {sub && <div className="mt-1.5 text-xs leading-relaxed text-subtle">{sub}</div>}
    </div>
  );
}

export function Meter({ value, max, className }: { value: number; max: number; className?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const tone = pct > 90 ? "bg-danger" : pct > 75 ? "bg-warning" : "bg-accent";
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-3", className)}>
      <div className={cn("h-full rounded-full transition-all", tone)} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  return (
    <span className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#3b82f6] to-[#1d4ed8] text-2xs font-semibold text-white ring-1 ring-white/15", className)}>
      {initials || "?"}
    </span>
  );
}

/** A tinted square holding an icon: the mark of a resource, a step or a section. */
export function IconTile({ children, tone = "accent", size = "md", className }: { children: ReactNode; tone?: "neutral" | "accent" | "success" | "warning" | "danger" | "info"; size?: "sm" | "md" | "lg"; className?: string }) {
  const tones = {
    neutral: "bg-surface-2 text-muted ring-border",
    accent: "bg-accent-soft text-accent ring-accent/15",
    success: "bg-success-soft text-success ring-success/15",
    warning: "bg-warning-soft text-warning ring-warning/20",
    danger: "bg-danger-soft text-danger ring-danger/15",
    info: "bg-info-soft text-info ring-info/15",
  };
  const sizes = { sm: "size-8 rounded-lg [&_svg]:size-4", md: "size-10 rounded-xl [&_svg]:size-[18px]", lg: "size-12 rounded-2xl [&_svg]:size-[22px]" };
  return <span className={cn("flex shrink-0 items-center justify-center ring-1 ring-inset", tones[tone], sizes[size], className)}>{children}</span>;
}
