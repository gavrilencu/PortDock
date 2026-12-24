import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { MFAEnforcement } from "./security";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  HeartPulse,
  Container,
  ChevronsUpDown,
  FolderKanban,
  KeyRound,
  Languages,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Rocket,
  Search,
  Server as ServerIcon,
  Settings,
  Sun,
  User as UserIcon,
  Users,
  X,
  Network,
} from "lucide-react";
import { api } from "../lib/api";
import type { AuthStatus, Server, User } from "../lib/types";
import { useLiveEvents } from "../lib/sse";
import { useTheme, type ThemeMode } from "../lib/theme";
import { cn } from "../lib/utils";
import { CommandPaletteProvider, useCommandPalette } from "./CommandPalette";
import { Avatar, Button, HeaderSlotProvider, Kbd, Menu, MenuItem, MenuLabel, MenuSeparator, Skeleton } from "./ui";
import { useFiringAlerts } from "../pages/Alerts";
import { SidebarUpdate } from "./updates";
import { getLocale, isLocale, LOCALES, setLocale, t, tk, useLocale } from "../lib/i18n";
import { useChangeLocale } from "./LanguagePicker";
import { Credits } from "./credits";
import { lazy, Suspense } from "react";

// The assistant (chat, Markdown renderer) loads after the page, and only then.
const ChatWidget = lazy(() => import("./assistant/ChatWidget").then((m) => ({ default: m.ChatWidget })));

const UserContext = createContext<User | null>(null);
export const useUser = () => useContext(UserContext)!;

export function useAuthStatus() {
  return useQuery({ queryKey: ["auth-status"], queryFn: () => api.get<AuthStatus>("/auth/status"), staleTime: 60_000 });
}

/** The PortDock icon (public/icon.png), the same in both themes. */
export function LogoMark({ className }: { className?: string }) {
  return <img src="/icon.png" alt="PortDock" draggable={false} className={cn("size-7 shrink-0 select-none rounded-lg", className)} />;
}

/** The PortDock wordmark: one image per theme (public/logo-on-light.png, logo-on-dark.png). */
export function Logo({ className, onDark }: { className?: string; onDark?: boolean }) {
  return (
    <span className={cn("inline-flex shrink-0 select-none", className)}>
      {!onDark && <img src="/logo-on-light.png" alt="PortDock" draggable={false} className="h-8 w-auto dark:hidden" />}
      <img src="/logo-on-dark.png" alt="PortDock" draggable={false} className={cn("h-8 w-auto", !onDark && "hidden dark:block")} />
    </span>
  );
}

const navGroups = [
  {
    label: tk("Platform"),
    items: [
      { to: "/", label: tk("Overview"), icon: LayoutDashboard, end: true },
      { to: "/projects", label: tk("Projects"), icon: FolderKanban },
      { to: "/topology", label: tk("Topology"), icon: Network },
      { to: "/deployments", label: tk("Deployments"), icon: Rocket },
    ],
  },
  {
    label: tk("Infrastructure"),
    items: [
      { to: "/servers", label: tk("Servers"), icon: ServerIcon },
      { to: "/containers", label: tk("Containers"), icon: Container },
      { to: "/uptime", label: tk("Uptime"), icon: HeartPulse },
      { to: "/alerts", label: tk("Alerts"), icon: BellRing },
    ],
  },
  {
    label: tk("Organization"),
    items: [
      { to: "/settings?tab=users", label: tk("Team"), icon: Users, match: "tab=users", adminOnly: true },
      { to: "/settings", label: tk("Settings"), icon: Settings, exclude: "tab=users" },
    ],
  },
];

const themeLabels: Record<ThemeMode, string> = { system: tk("System"), light: tk("Light"), dark: tk("Dark") };

/** Display name of an organization role (value stays unchanged). */
const orgRoleLabels: Record<string, string> = { owner: tk("Owner"), admin: tk("Admin"), member: tk("Member") };

function themeIcon(m: ThemeMode) {
  return m === "dark" ? <Moon /> : m === "light" ? <Sun /> : <Monitor />;
}

function Sidebar({ user, collapsed, onToggle, onNavigate, theme, setTheme, onLogout }: { user: User; collapsed: boolean; onToggle?: () => void; onNavigate?: () => void; theme: ThemeMode; setTheme: (m: ThemeMode) => void; onLogout: () => void }) {
  const openPalette = useCommandPalette();
  const location = useLocation();
  const locale = useLocale();
  const changeLocale = useChangeLocale();
  const firing = useFiringAlerts().data ?? [];
  const critical = firing.some((a) => a.severity === "critical");
  return (
    <aside className={cn("side-theme flex h-full max-w-[86vw] flex-col border-r border-border transition-[width] duration-200", collapsed ? "w-[68px]" : "w-[264px]")}>
      <div className={cn("flex h-14 shrink-0 items-center md:h-16", collapsed ? "justify-center px-2" : "px-4")}>
        <Link to="/" onClick={onNavigate} title={t("Self-hosted platform")} className="flex min-w-0 items-center rounded-lg">
          {collapsed ? <LogoMark className="size-8" /> : <Logo onDark className="[&_img]:h-10" />}
        </Link>
      </div>

      <div className={cn("pt-1", collapsed ? "px-3" : "px-3")}>
        <button
          onClick={() => {
            onNavigate?.();
            openPalette();
          }}
          className={cn(
            "flex h-10 w-full items-center gap-2.5 rounded-lg border border-border bg-surface-2 text-[13px] text-subtle transition-colors hover:border-border-strong hover:text-fg md:h-9",
            collapsed ? "justify-center" : "px-3",
          )}
          title={t("Search (Ctrl+K)")}
        >
          <Search className="size-4" />
          {!collapsed && (
            <>
              <span className="flex-1 text-left">{t("Search…")}</span>
              <Kbd>Ctrl K</Kbd>
            </>
          )}
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {navGroups.map((g) => (
          <div key={g.label} className="mt-6 first:mt-5">
            {!collapsed ? <div className="mb-1.5 px-3 text-2xs font-semibold uppercase tracking-[0.08em] text-faint">{t(g.label)}</div> : <div className="mx-2 mb-3 h-px bg-border" />}
            <div className="space-y-0.5">
              {g.items.filter((n) => user.role !== "member" || !(n as { adminOnly?: boolean }).adminOnly).map((n) => {
                const it = n as typeof n & { match?: string; exclude?: string; end?: boolean };
                return (
                  <NavLink
                    key={n.to}
                    to={n.to}
                    end={it.end}
                    onClick={onNavigate}
                    title={collapsed ? t(n.label) : undefined}
                    className={({ isActive }) => {
                      let active = isActive;
                      if (it.match) active = location.pathname === "/settings" && location.search.includes(it.match);
                      if (it.exclude && location.search.includes(it.exclude)) active = false;
                      return cn(
                        "group flex h-10 items-center gap-3 rounded-lg text-[13px] font-medium transition-colors md:h-9 [&_svg]:size-[18px]",
                        collapsed ? "justify-center" : "px-3",
                        active ? "bg-accent-soft text-fg [&_svg]:text-accent" : "text-muted hover:bg-surface-2 hover:text-fg [&_svg]:text-subtle hover:[&_svg]:text-fg",
                      );
                    }}
                  >
                    <span className="relative flex">
                      <n.icon />
                      {collapsed && n.to === "/alerts" && firing.length > 0 && <span className={cn("absolute -right-1 -top-1 size-2 rounded-full", critical ? "bg-danger" : "bg-warning")} />}
                    </span>
                    {!collapsed && <span className="flex-1">{t(n.label)}</span>}
                    {!collapsed && n.to === "/alerts" && firing.length > 0 && (
                      <span className={cn("min-w-5 rounded-full px-1.5 text-center text-2xs font-semibold leading-5 text-[#0b1628]", critical ? "bg-danger" : "bg-warning")}>{firing.length}</span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="pb-safe shrink-0 border-t border-border">
      <div className="space-y-1 px-3 py-3">
        <div className="pb-1">
          <SidebarUpdate collapsed={collapsed} />
        </div>
        {onToggle && (
          <button onClick={onToggle} title={collapsed ? t("Collapse sidebar") : undefined} className={cn("flex h-9 w-full items-center gap-3 rounded-lg text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-fg [&_svg]:size-[18px] [&_svg]:text-subtle", collapsed ? "justify-center" : "px-3")}>
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            {!collapsed && t("Collapse sidebar")}
          </button>
        )}
        <Menu
          side="top"
          align="start"
          trigger={
            <button className={cn("flex w-full items-center gap-3 rounded-lg py-2 text-left transition-colors hover:bg-surface-2", collapsed ? "justify-center" : "px-2.5")}>
              <Avatar name={user.name || user.email} />
              {!collapsed && (
                <>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="truncate text-[13px] font-medium">{user.name}</div>
                    <div className="truncate text-2xs text-subtle">{user.email}</div>
                  </div>
                  <ChevronsUpDown className="size-3.5 text-faint" />
                </>
              )}
            </button>
          }
        >
          <div className="px-2 py-1.5">
            <div className="text-[13px] font-medium">{user.name}</div>
            <div className="text-xs text-subtle">
              {user.email} · <span>{orgRoleLabels[user.role] ? t(orgRoleLabels[user.role]) : user.role}</span>
            </div>
          </div>
          <MenuSeparator />
          <Link to="/settings?tab=profile">
            <MenuItem icon={<UserIcon />}>{t("Profile")}</MenuItem>
          </Link>
          <Link to="/settings?tab=tokens">
            <MenuItem icon={<KeyRound />}>{t("API tokens")}</MenuItem>
          </Link>
          <MenuSeparator />
          <MenuLabel>{t("Theme")}</MenuLabel>
          {(["system", "light", "dark"] as const).map((m) => (
            <MenuItem key={m} icon={themeIcon(m)} active={theme === m} onClick={() => setTheme(m)}>
              <span>{t(themeLabels[m])}</span>
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuLabel>{t("Language")}</MenuLabel>
          {LOCALES.map((l) => (
            <MenuItem key={l.id} icon={<Languages />} active={locale === l.id} onClick={() => changeLocale(l.id)}>
              {l.label}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem icon={<LogOut />} onClick={onLogout}>
            {t("Sign out")}
          </MenuItem>
        </Menu>
      </div>
      </div>
    </aside>
  );
}

function SystemStatus() {
  const { data } = useQuery({ queryKey: ["servers"], queryFn: () => api.get<Server[]>("/servers"), refetchInterval: 60_000 });
  if (!data) return <Skeleton className="h-7 w-40" />;
  const down = data.filter((s) => s.status === "unreachable").length;
  return (
    <Link
      to="/servers"
      className="hidden h-8 items-center gap-2 rounded-full border border-border bg-surface px-3 text-xs font-medium text-muted shadow-xs transition-colors hover:border-border-strong hover:text-fg sm:flex"
    >
      <span className={cn("relative flex size-2 rounded-full", down ? "bg-danger" : "bg-success")}>
        <span className={cn("absolute inset-0 animate-ping rounded-full opacity-40", down ? "bg-danger" : "bg-success")} />
      </span>
      {down ? t("{n} server offline|{n} servers offline", { n: down }) : t("All systems operational")}
    </Link>
  );
}

const iconButton = "flex size-9 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg [&_svg]:size-[18px]";

function Topbar({ onMenu, slotRef, setTheme }: { onMenu: () => void; slotRef: (el: HTMLDivElement | null) => void; setTheme: (m: ThemeMode) => void }) {
  const user = useUser();
  const admin = user.role !== "member";
  const openPalette = useCommandPalette();
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-1.5 border-b border-border bg-surface/85 px-3 backdrop-blur-md sm:gap-2.5 sm:px-6 md:h-16 lg:px-8">
      <button onClick={onMenu} aria-label={t("More")} className={cn(iconButton, "md:hidden")}>
        <MenuIcon />
      </button>
      <Link to="/" className="md:hidden">
        <LogoMark />
      </Link>
      <div ref={slotRef} className="flex min-w-0 flex-1 items-center px-1.5 md:px-0" />
      <SystemStatus />
      <button onClick={openPalette} title={t("Search (Ctrl+K)")} className={cn(iconButton, "md:hidden")}>
        <Search />
      </button>
      <button onClick={() => setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark")} title={t("Theme")} className={iconButton}>
        <Sun className="hidden dark:block" />
        <Moon className="dark:hidden" />
      </button>
      <Menu
        trigger={
          <Button variant="primary" icon={<Plus />} className="max-sm:w-9 max-sm:justify-center max-sm:gap-0 max-sm:px-0">
            <span className="max-sm:hidden">{t("Create")}</span>
          </Button>
        }
      >
        <MenuLabel>{t("Create new")}</MenuLabel>
        <Link to="/projects?new=1">
          <MenuItem icon={<FolderKanban />}>{t("Project")}</MenuItem>
        </Link>
        {admin && (
          <Link to="/servers?new=1">
            <MenuItem icon={<ServerIcon />}>{t("Server")}</MenuItem>
          </Link>
        )}
        {admin && (
          <Link to="/settings?tab=users">
            <MenuItem icon={<Users />}>{t("Team member")}</MenuItem>
          </Link>
        )}
      </Menu>
    </header>
  );
}

const bottomNav = [
  { to: "/", label: tk("Overview"), icon: LayoutDashboard, end: true },
  { to: "/projects", label: tk("Projects"), icon: FolderKanban },
  { to: "/deployments", label: tk("Deployments"), icon: Rocket },
  { to: "/servers", label: tk("Servers"), icon: ServerIcon },
];

/** Phones: the four places people go most, one thumb away; the rest is in the drawer. */
function BottomNav({ onMore }: { onMore: () => void }) {
  const firing = useFiringAlerts().data ?? [];
  const item = "relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10.5px] font-medium transition-colors [&_svg]:size-5";
  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur-md md:hidden">
      <div className="flex px-1">
        {bottomNav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cn(item, isActive ? "text-accent" : "text-subtle")}>
            {({ isActive }) => (
              <>
                {isActive && <span className="absolute inset-x-5 top-0 h-0.5 rounded-b-full bg-accent" />}
                <n.icon />
                <span className="max-w-full truncate px-1">{t(n.label)}</span>
              </>
            )}
          </NavLink>
        ))}
        <button type="button" onClick={onMore} className={cn(item, "text-subtle")}>
          <span className="relative flex">
            <MenuIcon />
            {firing.length > 0 && <span className={cn("absolute -right-1 -top-1 size-2 rounded-full", firing.some((a) => a.severity === "critical") ? "bg-danger" : "bg-warning")} />}
          </span>
          <span className="max-w-full truncate px-1">{t("More")}</span>
        </button>
      </div>
    </nav>
  );
}

export function AppLayout() {
  const { data, isLoading } = useAuthStatus();
  const location = useLocation();
  const qc = useQueryClient();
  const [theme, setTheme] = useTheme();
  const [mobile, setMobile] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("portdock.sidebar") === "collapsed";
    } catch {
      return false;
    }
  });
  useLiveEvents();

  // The account's language wins; a language picked before signing in is saved to an account without one.
  const accountLocale = data?.user?.locale;
  useEffect(() => {
    if (!data?.user) return;
    if (isLocale(accountLocale)) {
      if (accountLocale !== getLocale()) setLocale(accountLocale);
    } else if (getLocale() !== "en") {
      api.patch("/auth/me", { locale: getLocale() }).catch(() => {});
    }
  }, [data?.user, accountLocale]);

  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem("portdock.sidebar", c ? "expanded" : "collapsed");
      } catch {
        /* ignore */
      }
      return !c;
    });
  const logout = async () => {
    await api.post("/auth/logout");
    qc.clear();
    window.location.href = "/login";
  };

  if (isLoading)
    return (
      <div className="flex h-full items-center justify-center">
        <LogoMark className="animate-pulse" />
      </div>
    );
  if (!data?.user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (data.mfa_setup_required)
    return (
      <UserContext.Provider value={data.user}>
        <MFAEnforcement onLogout={logout} />
      </UserContext.Provider>
    );

  return (
    <UserContext.Provider value={data.user}>
      <CommandPaletteProvider setTheme={setTheme} onLogout={logout}>
        <div className="flex h-full">
          <div className="hidden md:block">
            <Sidebar user={data.user} collapsed={collapsed} onToggle={toggle} theme={theme} setTheme={setTheme} onLogout={logout} />
          </div>
          {mobile && (
            <div className="animate-fade fixed inset-0 z-50 flex bg-[#0b1628]/50 backdrop-blur-[2px] md:hidden">
              <div className="animate-drawer h-full shadow-pop">
                <Sidebar user={data.user} collapsed={false} onNavigate={() => setMobile(false)} theme={theme} setTheme={setTheme} onLogout={logout} />
              </div>
              <div className="flex-1" onClick={() => setMobile(false)}>
                <button aria-label={t("Cancel")} className="m-3 flex size-9 items-center justify-center rounded-full bg-surface text-muted shadow-pop">
                  <X className="size-4" />
                </button>
              </div>
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <Topbar onMenu={() => setMobile(true)} slotRef={setSlot} setTheme={setTheme} />
            <main className="min-h-0 flex-1 overflow-y-auto">
              <HeaderSlotProvider value={slot}>
                <div className="flex min-h-full w-full flex-col px-4 pt-5 sm:px-6 sm:pt-7 lg:px-8">
                  <div className="flex-1">
                    <Outlet />
                  </div>
                  <footer className="mt-12 border-t border-border py-5 max-md:pb-24">
                    <Credits />
                  </footer>
                </div>
              </HeaderSlotProvider>
            </main>
            <BottomNav onMore={() => setMobile(true)} />
          </div>
        </div>
        <Suspense fallback={null}>
          <ChatWidget />
        </Suspense>
      </CommandPaletteProvider>
    </UserContext.Provider>
  );
}

export function AdminOnly({ children }: { children: ReactNode }) {
  const u = useUser();
  return u.role === "owner" || u.role === "admin" ? <>{children}</> : null;
}
