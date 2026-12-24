import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { encode } from "uqr";
import { Check, Download, KeyRound, LaptopMinimal, LogOut, RefreshCw, ShieldCheck, ShieldOff, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { TwoFactorStatus, UserSession } from "../lib/types";
import { t } from "../lib/i18n";
import { cn, timeAgo } from "../lib/utils";
import { useUser } from "./Layout";
import { Badge, Button, Card, CopyButton, Field, IconTile, Input, Loading, Modal, PasswordInput, Table, useConfirm } from "./ui";

// ---- QR code ----

export function QRCode({ value, size = 176 }: { value: string; size?: number }) {
  const path = useMemo(() => {
    const { data } = encode(value, { ecc: "M", border: 0 });
    let d = "";
    data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
    return { d, n: data.length };
  }, [value]);
  // Always dark-on-white: authenticator apps can't read inverted codes reliably.
  return (
    <div className="inline-flex shrink-0 rounded-xl border border-border bg-white p-3 shadow-xs">
      <svg width={size} height={size} viewBox={`0 0 ${path.n} ${path.n}`} shapeRendering="crispEdges" role="img" aria-label={t("QR code")}>
        <path d={path.d} fill="#0a0a0a" />
      </svg>
    </div>
  );
}

// ---- recovery codes ----

export function RecoveryCodes({ codes }: { codes: string[] }) {
  const text = codes.join("\n");
  const download = () => {
    const blob = new Blob([`${t("PortDock recovery codes — {host}", { host: location.host })}\n${t("Each code can be used once.")}\n\n${text}\n`], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "portdock-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div>
      <div className="tabular grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-border bg-surface-2/70 px-4 py-4 text-center font-mono text-[13px] tracking-wide sm:px-5">
        {codes.map((c) => (
          <span key={c} className="break-all">
            {c}
          </span>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button icon={<Download />} className="flex-1 justify-center sm:flex-none" onClick={download}>
          {t("Download")}
        </Button>
        <CopyButton value={text} className="size-9 rounded-lg border border-border bg-surface shadow-xs hover:bg-surface-2" />
      </div>
    </div>
  );
}

// ---- enrollment flow ----

type SetupData = { secret: string; otpauth_url: string };

function CodeInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <Input
      className="h-12 text-center font-mono text-lg tracking-[0.4em]"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      placeholder="000000"
      value={value}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
    />
  );
}

/** Three steps: confirm password → scan & verify → save recovery codes. */
export function TwoFactorSetup({ onDone }: { onDone: () => void }) {
  const user = useUser();
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);

  const start = useMutation({
    mutationFn: () => api.post<SetupData>("/auth/2fa/setup", { password }),
    onSuccess: setSetup,
    onError: (e) => toast.error(e.message),
  });
  const enable = useMutation({
    mutationFn: () => api.post<{ recovery_codes: string[] }>("/auth/2fa/enable", { code }),
    onSuccess: (r) => setCodes(r.recovery_codes),
    onError: (e) => toast.error(e.message),
  });
  const finish = () => {
    qc.invalidateQueries({ queryKey: ["auth-status"] });
    qc.invalidateQueries({ queryKey: ["2fa"] });
    qc.invalidateQueries({ queryKey: ["sessions"] });
    toast.success(t("Two-factor authentication is on"));
    onDone();
  };

  if (codes)
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-success/25 bg-success-soft px-4 py-3 text-[13px] leading-relaxed">
          <Check className="mt-0.5 size-4 shrink-0 text-success" /> <span className="text-muted">{t("Two-factor authentication is enabled. Other browsers signed in with your password were signed out.")}</span>
        </div>
        <div>
          <div className="text-[13px] font-semibold">{t("Save your recovery codes")}</div>
          <p className="mt-1 text-[13px] leading-relaxed text-subtle">{t("If you lose your device, each code signs you in once. They won't be shown again.")}</p>
        </div>
        <RecoveryCodes codes={codes} />
        <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px]">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="size-4 shrink-0 accent-[var(--accent)]" />
          {t("I have stored these codes somewhere safe")}
        </label>
        <div className="flex justify-end">
          <Button variant="primary" className="w-full justify-center sm:w-auto" disabled={!saved} onClick={finish}>
            {t("Done")}
          </Button>
        </div>
      </div>
    );

  if (!setup)
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          start.mutate();
        }}
      >
        <p className="text-[13px] leading-relaxed text-subtle">
          {t("Use an authenticator app such as Microsoft Authenticator, Google Authenticator, 1Password or Bitwarden. Each sign-in will ask for a 6-digit code from the app.")}
        </p>
        {user.has_password && (
          <Field label={t("Confirm your password")}>
            <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="current-password" />
          </Field>
        )}
        <div className="flex justify-end">
          <Button type="submit" variant="primary" className="w-full justify-center sm:w-auto" loading={start.isPending} disabled={user.has_password && !password}>
            {t("Continue")}
          </Button>
        </div>
      </form>
    );

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        enable.mutate();
      }}
    >
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
        <QRCode value={setup.otpauth_url} />
        <div className="min-w-0 flex-1 space-y-3 text-[13px]">
          <div>
            <div className="font-semibold">{t("1. Scan the QR code")}</div>
            <p className="mt-0.5 text-subtle">{t("Open your authenticator app and add a new account.")}</p>
          </div>
          <div>
            <div className="text-subtle">{t("Can't scan? Enter this key manually:")}</div>
            <div className="mt-1.5 flex items-center gap-1 rounded-lg border border-border bg-surface-2/70 py-1 pl-3 pr-1">
              <code className="min-w-0 flex-1 break-all font-mono text-xs leading-relaxed">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code>
              <CopyButton value={setup.secret} />
            </div>
          </div>
        </div>
      </div>
      <Field label={t("2. Enter the 6-digit code from the app")}>
        <CodeInput value={code} onChange={setCode} autoFocus />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" variant="primary" className="w-full justify-center sm:w-auto" loading={enable.isPending} disabled={code.length !== 6}>
          {t("Verify and enable")}
        </Button>
      </div>
    </form>
  );
}

// ---- settings cards ----

export function TwoFactorCard() {
  const user = useUser();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["2fa"], queryFn: () => api.get<TwoFactorStatus>("/auth/2fa") });
  const [modal, setModal] = useState<"setup" | "disable" | "codes" | null>(null);
  const [form, setForm] = useState({ password: "", code: "" });
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const close = () => {
    setModal(null);
    setForm({ password: "", code: "" });
    setNewCodes(null);
  };
  const disable = useMutation({
    mutationFn: () => api.post("/auth/2fa/disable", form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["2fa"] });
      qc.invalidateQueries({ queryKey: ["auth-status"] });
      toast.success(t("Two-factor authentication turned off"));
      close();
    },
    onError: (e) => toast.error(e.message),
  });
  const regen = useMutation({
    mutationFn: () => api.post<{ recovery_codes: string[] }>("/auth/2fa/recovery-codes", { code: form.code }),
    onSuccess: (r) => {
      setNewCodes(r.recovery_codes);
      qc.invalidateQueries({ queryKey: ["2fa"] });
    },
    onError: (e) => toast.error(e.message),
  });

  if (status.isLoading) return <Loading rows={2} />;
  const s = status.data!;
  const sso = user.auth_source !== "" && !user.has_password;

  return (
    <Card
      title={t("Two-factor authentication")}
      description={t("Protect your account with a time-based code from an authenticator app, in addition to your password.")}
    >
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <IconTile tone={s.enabled ? "success" : "neutral"}>{s.enabled ? <ShieldCheck /> : <ShieldOff />}</IconTile>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] font-semibold">
              {t("Authenticator app")} {s.enabled ? <Badge tone="success">{t("Enabled")}</Badge> : <Badge>{t("Off")}</Badge>}
              {s.required && <Badge tone="warning">{t("Required by your organization")}</Badge>}
            </div>
            <div className={cn("mt-1 text-xs leading-relaxed", s.enabled && s.recovery_codes_left <= 3 ? "text-warning" : "text-subtle")}>
              {s.enabled
                ? s.recovery_codes_left <= 3
                  ? t("{n} of 10 recovery code left — generate new ones soon.|{n} of 10 recovery codes left — generate new ones soon.", { n: s.recovery_codes_left })
                  : t("{n} of 10 recovery code left.|{n} of 10 recovery codes left.", { n: s.recovery_codes_left })
                : sso
                  ? t("You sign in with single sign-on; multi-factor authentication is handled by your identity provider.")
                  : t("Anyone with your password can currently sign in.")}
            </div>
          </div>
        </div>
        {s.enabled ? (
          <div className="flex flex-wrap gap-2 sm:shrink-0">
            <Button icon={<RefreshCw />} className="flex-1 justify-center sm:flex-none" onClick={() => setModal("codes")}>
              {t("Recovery codes")}
            </Button>
            {!s.required && (
              <Button variant="danger" className="flex-1 justify-center sm:flex-none" onClick={() => setModal("disable")}>
                {t("Turn off")}
              </Button>
            )}
          </div>
        ) : (
          <Button variant="primary" className="w-full justify-center sm:w-auto" icon={<Smartphone />} onClick={() => setModal("setup")}>
            {t("Set up")}
          </Button>
        )}
      </div>

      <Modal open={modal === "setup"} onClose={close} title={t("Set up two-factor authentication")} size="md">
        <TwoFactorSetup onDone={close} />
      </Modal>

      <Modal
        open={modal === "disable"}
        onClose={close}
        title={t("Turn off two-factor authentication?")}
        description={t("Your account will be protected by your password only.")}
        footer={
          <Button variant="destructive" loading={disable.isPending} disabled={!form.code} onClick={() => disable.mutate()}>
            {t("Turn off")}
          </Button>
        }
      >
        <div className="space-y-4">
          {user.has_password && (
            <Field label={t("Password")}>
              <PasswordInput value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" />
            </Field>
          )}
          <Field label={t("Authentication or recovery code")}>
            <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="font-mono" autoComplete="one-time-code" />
          </Field>
        </div>
      </Modal>

      <Modal
        open={modal === "codes"}
        onClose={close}
        title={t("Recovery codes")}
        description={newCodes ? t("Store these somewhere safe. Your previous codes no longer work.") : t("Generating new codes invalidates the old ones.")}
        footer={
          newCodes ? (
            <Button variant="primary" onClick={close}>
              {t("Done")}
            </Button>
          ) : (
            <Button variant="primary" loading={regen.isPending} disabled={form.code.length !== 6} onClick={() => regen.mutate()}>
              {t("Generate new codes")}
            </Button>
          )
        }
      >
        {newCodes ? (
          <RecoveryCodes codes={newCodes} />
        ) : (
          <Field label={t("Current code from your authenticator app")}>
            <CodeInput value={form.code} onChange={(v) => setForm({ ...form, code: v })} autoFocus />
          </Field>
        )}
      </Modal>
    </Card>
  );
}

/** Best-effort, dependency-free user-agent summary ("Chrome on Windows"). */
export function describeUA(ua: string): string {
  if (!ua) return t("Unknown device");
  const browser =
    /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /curl|Go-http|python/i.test(ua) ? t("API client") : t("Browser");
  const os = /Windows/.test(ua) ? "Windows" : /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? t("{browser} on {os}", { browser, os }) : browser;
}

export function methodLabel(m: string): { label: string; tone: "neutral" | "success" | "info" | "warning" } {
  if (m.startsWith("sso:")) return { label: `SSO · ${m.slice(4)}`, tone: "info" };
  if (m.startsWith("ldap:")) return { label: `LDAP · ${m.slice(5).replace(/\+.*/, "")}${m.includes("+totp") ? " + 2FA" : ""}`, tone: m.includes("+totp") ? "success" : "info" };
  if (m === "password+totp") return { label: t("Password + 2FA"), tone: "success" };
  if (m === "password+recovery") return { label: t("Recovery code"), tone: "warning" };
  return { label: t("Password"), tone: "neutral" };
}

export function SessionsCard() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api.get<UserSession[]>("/auth/sessions") });
  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/auth/sessions/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sessions"] });
      toast.success(t("Session signed out"));
    },
    onError: (e) => toast.error(e.message),
  });
  const others = useMutation({
    mutationFn: () => api.post("/auth/sessions/revoke-others"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sessions"] });
      toast.success(t("Signed out of all other sessions"));
    },
    onError: (e) => toast.error(e.message),
  });
  if (sessions.isLoading) return <Loading rows={2} />;
  const list = sessions.data ?? [];
  return (
    <Card
      // A long description next to actions: below 16rem of room the actions go under the title instead of squeezing it.
      className="[&>header>div:first-child]:basis-64"
      title={t("Active sessions")}
      description={t("Browsers currently signed in to your account. Sign out any session you don't recognise.")}
      actions={
        list.length > 1 && (
          <Button icon={<LogOut />} loading={others.isPending} onClick={async () => (await confirm({ title: t("Sign out of all other sessions?"), confirmText: t("Sign out") })) && others.mutate()}>
            {t("Sign out others")}
          </Button>
        )
      }
    >
      <Table>
        <thead>
          <tr>
            <th>{t("Device")}</th>
            <th className="hidden md:table-cell">{t("Sign-in method")}</th>
            <th className="hidden lg:table-cell">{t("IP address")}</th>
            <th className="hidden md:table-cell">{t("Last active")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map((s) => {
            const m = methodLabel(s.method);
            const phone = /iPhone|iPad|Android/.test(s.user_agent);
            return (
              <tr key={s.id}>
                <td>
                  <div className="flex items-start gap-3 py-0.5 md:items-center">
                    <IconTile size="sm" tone={s.current ? "success" : "neutral"}>
                      {phone ? <Smartphone /> : <LaptopMinimal />}
                    </IconTile>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                        {describeUA(s.user_agent)} {s.current && <Badge tone="success">{t("This device")}</Badge>}
                      </div>
                      <div className="mt-0.5 text-xs text-subtle">{t("Signed in {time}", { time: timeAgo(s.created_at) })}</div>
                      {/* What the hidden columns hold, for small screens. */}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle md:hidden">
                        <Badge tone={m.tone}>{m.label}</Badge>
                        <span>{s.current ? t("Now") : timeAgo(s.last_seen_at)}</span>
                      </div>
                      <div className="mt-1 break-all font-mono text-xs text-subtle lg:hidden">{s.ip || "—"}</div>
                    </div>
                  </div>
                </td>
                <td className="hidden md:table-cell">
                  <Badge tone={m.tone}>{m.label}</Badge>
                </td>
                <td className="hidden font-mono text-xs text-muted lg:table-cell">{s.ip || "—"}</td>
                <td className="hidden whitespace-nowrap text-xs text-muted md:table-cell">{s.current ? t("Now") : timeAgo(s.last_seen_at)}</td>
                <td className="text-right align-top md:align-middle">
                  {!s.current && (
                    <Button size="sm" onClick={() => revoke.mutate(s.id)}>
                      {t("Sign out")}
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </Card>
  );
}

export function SecuritySettings() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <TwoFactorCard />
      <SessionsCard />
    </div>
  );
}

// ---- enforced enrollment (organization policy) ----

export function MFAEnforcement({ onLogout }: { onLogout: () => void }) {
  const qc = useQueryClient();
  return (
    <div className="relative flex min-h-full items-center justify-center bg-canvas px-4 py-8 sm:py-12">
      <div className="bg-grid pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <div className="relative w-full max-w-[520px] rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-8">
        <IconTile size="lg">
          <KeyRound />
        </IconTile>
        <h1 className="mt-5 text-xl font-semibold tracking-[-0.02em] sm:text-2xl">{t("Set up two-factor authentication")}</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-subtle sm:text-sm">{t("Your organization requires two-factor authentication. Set it up to continue to PortDock.")}</p>
        <div className="mt-6">
          <TwoFactorSetup onDone={() => qc.invalidateQueries({ queryKey: ["auth-status"] })} />
        </div>
        <div className="mt-6 flex justify-end border-t border-border pt-4">
          <Button variant="ghost" icon={<LogOut />} onClick={onLogout}>
            {t("Sign out")}
          </Button>
        </div>
      </div>
    </div>
  );
}
