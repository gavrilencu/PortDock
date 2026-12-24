import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, CircleCheck, ExternalLink, Pencil, Plus, Save, ShieldCheck, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import { t } from "../lib/i18n";
import type { Settings, SSOPreset, SSOProvider } from "../lib/types";
import { LDAPCard } from "./ldap";
import { Badge, Button, Card, CopyField, Empty, Field, Input, Loading, Modal, PasswordInput, Select, Switch, useConfirm } from "./ui";

// The marks carry the providers' own brand colors, which no token can express.
const kindColors: Record<string, string> = {
  entra: "bg-[#0078d4] text-white",
  google: "bg-white text-[#4285f4] border border-border",
  okta: "bg-[#00297a] text-white",
  keycloak: "bg-[#4d4d4d] text-white",
  authentik: "bg-[#fd4b2d] text-white",
  gitlab: "bg-[#fc6d26] text-white",
  oidc: "bg-accent text-accent-fg",
};

export function ProviderMark({ kind, name, className = "size-8 text-xs" }: { kind: string; name: string; className?: string }) {
  const letters = kind === "entra" ? "MS" : name.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "ID";
  return <span className={`flex shrink-0 items-center justify-center rounded-md font-semibold ${kindColors[kind] ?? kindColors.oidc} ${className}`}>{letters}</span>;
}

type Form = Partial<SSOProvider> & { client_secret?: string };

function PolicyCard() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.get<Settings>("/settings") });
  const [f, setF] = useState({ require_2fa: "off", password_login: "true" });
  useEffect(() => {
    if (settings.data) setF({ require_2fa: settings.data.require_2fa || "off", password_login: settings.data.password_login || "true" });
  }, [settings.data]);
  const save = useMutation({
    mutationFn: () => api.patch<Settings>("/settings", f),
    onSuccess: (s) => {
      qc.setQueryData(["settings"], s);
      qc.invalidateQueries({ queryKey: ["auth-status"] });
      toast.success(t("Security policy saved"));
    },
    onError: (e) => toast.error(e.message),
  });
  if (settings.isLoading) return <Loading rows={2} />;
  const dirty = f.require_2fa !== (settings.data!.require_2fa || "off") || f.password_login !== (settings.data!.password_login || "true");
  return (
    <Card
      title={t("Sign-in policy")}
      description={t("Applies to every member of this instance.")}
      actions={
        <Button size="sm" variant="primary" icon={<Save />} disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
          {t("Save")}
        </Button>
      }
    >
      <div className="grid gap-5 p-4 sm:p-5 md:grid-cols-2 md:gap-6">
        <Field label={t("Require two-factor authentication")} hint={t("Users without 2FA must enroll at their next sign-in. Single sign-on sessions rely on the identity provider's MFA.")}>
          <Select value={f.require_2fa} onChange={(e) => setF({ ...f, require_2fa: e.target.value })}>
            <option value="off">{t("Optional")}</option>
            <option value="admins">{t("Required for owners and admins")}</option>
            <option value="all">{t("Required for everyone")}</option>
          </Select>
        </Field>
        <div className="rounded-lg border border-border bg-surface-2/40 p-3.5 md:self-start">
          <Switch
            checked={f.password_login !== "false"}
            onChange={(v) => setF({ ...f, password_login: v ? "true" : "false" })}
            label={t("Allow password sign-in")}
            description={t("Turn off to enforce single sign-on. The owner can always use their password as a break-glass account.")}
          />
        </div>
      </div>
    </Card>
  );
}

/** A titled group of fields inside the provider dialog. */
function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <div className="border-b border-border bg-surface-2/50 px-4 py-2.5 text-[13px] font-semibold">{title}</div>
      <div className="grid gap-4 p-4 sm:grid-cols-2">{children}</div>
    </div>
  );
}

function ProviderModal({ initial, presets, redirectBase, onClose }: { initial: Form | null; presets: SSOPreset[]; redirectBase: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Form>({});
  const [issuerOK, setIssuerOK] = useState<string | null>(null);
  useEffect(() => {
    setF(initial ?? {});
    setIssuerOK(null);
  }, [initial]);
  const editing = !!f.id;
  const preset = presets.find((p) => p.kind === f.kind);

  const save = useMutation({
    mutationFn: () => (editing ? api.patch<SSOProvider>(`/sso/providers/${f.id}`, f) : api.post<SSOProvider>("/sso/providers", f)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sso-providers"] });
      toast.success(editing ? t("Provider updated") : t("Provider added — users can now sign in with it"));
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  const discover = useMutation({
    mutationFn: () => api.post<{ issuer: string; authorization_endpoint: string }>("/sso/discover", { issuer: f.issuer }),
    onSuccess: (m) => setIssuerOK(m.authorization_endpoint),
    onError: (e) => {
      setIssuerOK(null);
      toast.error(e.message);
    },
  });

  const choose = (p: SSOPreset) =>
    setF({ kind: p.kind, name: p.kind === "oidc" ? "" : p.name, issuer: p.issuer, scopes: p.scopes, groups_claim: p.groups_claim, enabled: true, trust_email: false, default_role: "member" });

  const slug = f.slug || (f.name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const redirect = redirectBase.replace("{slug}", slug || "<slug>");

  return (
    <Modal
      open={!!initial}
      onClose={onClose}
      size="lg"
      title={editing ? t("Edit {name}", { name: f.name ?? "" }) : f.kind ? (preset ? t("Add {name}", { name: preset.name }) : t("Add provider")) : t("Add identity provider")}
      description={f.kind ? preset?.docs : t("Choose your identity provider. Any OpenID Connect provider is supported.")}
      footer={
        f.kind && (
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {editing ? t("Save changes") : t("Add provider")}
          </Button>
        )
      }
    >
      {!f.kind ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {presets.map((p) => (
            <button
              key={p.kind}
              type="button"
              onClick={() => choose(p)}
              className="group flex min-h-14 items-center gap-3 rounded-lg border border-border bg-surface p-3 text-left transition-colors hover:border-accent hover:bg-accent-soft focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]"
            >
              <ProviderMark kind={p.kind} name={p.name} />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{p.name}</span>
              <ChevronRight className="size-4 shrink-0 text-faint transition-colors group-hover:text-accent" />
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Display name")} hint={t("Shown on the sign-in button.")}>
              <Input value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Contoso SSO" autoFocus />
            </Field>
            <Field label={t("Slug")} hint={t("Part of the redirect URI. Can't contain spaces.")}>
              <Input value={f.slug ?? ""} onChange={(e) => setF({ ...f, slug: e.target.value })} placeholder={slug || "contoso"} className="font-mono text-xs" />
            </Field>
          </div>
          <Field label={t("Redirect URI")} hint={t("Register this exact URL with your identity provider.")}>
            <CopyField value={redirect} />
          </Field>
          <Field
            label={t("Issuer URL")}
            hint={
              issuerOK ? (
                <span className="flex items-center gap-1 text-success">
                  <CircleCheck className="size-3.5" /> {t("Discovery document found")}
                </span>
              ) : (
                preset?.issuer.includes("{") && <span className="break-all">{t("Replace the placeholders in {issuer}.", { issuer: preset.issuer })}</span>
              )
            }
          >
            <div className="flex gap-2">
              <Input value={f.issuer ?? ""} onChange={(e) => (setF({ ...f, issuer: e.target.value }), setIssuerOK(null))} placeholder="https://login.microsoftonline.com/<tenant-id>/v2.0" className="min-w-0 font-mono text-xs" />
              <Button loading={discover.isPending} disabled={!f.issuer || f.issuer.includes("{")} onClick={() => discover.mutate()}>
                {t("Test")}
              </Button>
            </div>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Client ID")}>
              <Input value={f.client_id ?? ""} onChange={(e) => setF({ ...f, client_id: e.target.value })} className="font-mono text-xs" />
            </Field>
            <Field label={t("Client secret")} hint={editing && f.client_secret_set ? t("Leave empty to keep the current secret.") : t("Stored encrypted.")}>
              <PasswordInput value={f.client_secret ?? ""} onChange={(e) => setF({ ...f, client_secret: e.target.value })} placeholder={editing && f.client_secret_set ? "••••••••" : ""} />
            </Field>
          </div>

          <Section title={t("Provisioning & access")}>
            <Switch checked={!!f.auto_register} onChange={(v) => setF({ ...f, auto_register: v })} label={t("Create accounts automatically")} description={t("Just-in-time provisioning on first sign-in. Otherwise only invited users can sign in.")} />
            <Field label={t("Default role")}>
              <Select value={f.default_role ?? "member"} onChange={(e) => setF({ ...f, default_role: e.target.value as "admin" | "member" })}>
                <option value="member">{t("Member")}</option>
                <option value="admin">{t("Admin")}</option>
              </Select>
            </Field>
            <Field label={t("Allowed email domains")} hint={t("Comma-separated. Empty allows any domain.")}>
              <Input value={f.allowed_domains ?? ""} onChange={(e) => setF({ ...f, allowed_domains: e.target.value })} placeholder="contoso.com, contoso.eu" />
            </Field>
            <Switch checked={f.trust_email === true} onChange={(v) => setF({ ...f, trust_email: v })} label={t("Link existing member accounts by email")} description={t("Only when the provider doesn't send email_verified (e.g. Entra ID) and every user of it is trusted. Owners and administrators always connect single sign-on from their profile.")} />
          </Section>

          <Section title={t("Role mapping")}>
            <Field label={t("Admin groups")} hint={t("Members of these groups become admins; everyone else gets the default role. Synced on every sign-in. Empty disables mapping.")}>
              <Input value={f.admin_groups ?? ""} onChange={(e) => setF({ ...f, admin_groups: e.target.value })} placeholder="platform-admins, 5f1c…-group-object-id" />
            </Field>
            <Field label={t("Groups claim")} hint={t("Name of the claim that lists the user's groups.")}>
              <Input value={f.groups_claim ?? ""} onChange={(e) => setF({ ...f, groups_claim: e.target.value })} placeholder="groups" className="font-mono text-xs" />
            </Field>
            <Field label={t("Scopes")} className="sm:col-span-2">
              <Input value={f.scopes ?? ""} onChange={(e) => setF({ ...f, scopes: e.target.value })} className="font-mono text-xs" />
            </Field>
          </Section>
        </div>
      )}
    </Modal>
  );
}

function ProvidersCard() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const q = useQuery({
    queryKey: ["sso-providers"],
    queryFn: () => api.get<{ providers: SSOProvider[]; presets: SSOPreset[]; redirect_base: string }>("/sso/providers"),
  });
  const [edit, setEdit] = useState<Form | null>(null);
  const toggle = useMutation({
    mutationFn: (p: SSOProvider) => api.patch(`/sso/providers/${p.id}`, { enabled: !p.enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sso-providers"] }),
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/sso/providers/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sso-providers"] });
      toast.success(t("Provider removed"));
    },
    onError: (e) => toast.error(e.message),
  });
  if (q.isLoading) return <Loading />;
  const { providers, presets, redirect_base } = q.data!;
  return (
    <Card
      className="@container"
      title={t("Single sign-on")}
      description={t("Let your team sign in with your company identity provider over OpenID Connect.")}
      actions={
        providers.length > 0 && (
          <Button size="sm" variant="primary" icon={<Plus />} onClick={() => setEdit({})}>
            {t("Add provider")}
          </Button>
        )
      }
    >
      {providers.length === 0 ? (
        <div className="p-4 sm:p-5">
          <Empty
            compact
            icon={<ShieldCheck />}
            title={t("No identity providers")}
            description={t("Connect Microsoft Entra ID, Okta, Google Workspace, Keycloak or any OpenID Connect provider.")}
            action={
              <Button variant="primary" icon={<Plus />} onClick={() => setEdit({})}>
                {t("Add provider")}
              </Button>
            }
          />
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {providers.map((p) => (
            <li key={p.id} className="flex flex-col gap-3 px-4 py-3.5 sm:px-5 @2xl:flex-row @2xl:items-center @2xl:gap-5">
              <div className={`flex min-w-0 flex-1 items-center gap-3 @2xl:min-w-[45%] ${p.enabled ? "" : "opacity-60"}`}>
                <ProviderMark kind={p.kind} name={p.name} className="size-9 text-xs" />
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium">{p.name}</div>
                  <a href={p.issuer} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1 font-mono text-2xs text-subtle hover:text-accent">
                    <span className="truncate">{p.issuer}</span> <ExternalLink className="size-3 shrink-0" />
                  </a>
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <Badge tone={p.auto_register ? "info" : "neutral"}>{p.auto_register ? t("Automatic · {role}", { role: p.default_role === "admin" ? t("admin") : t("member") }) : t("Invited users only")}</Badge>
                  {p.admin_groups && <Badge>{t("Admin groups mapped")}</Badge>}
                  <Badge>
                    <Users /> <span className="tabular">{p.users}</span>
                  </Badge>
                  {p.allowed_domains && <span className="w-full truncate text-xs text-subtle @2xl:max-w-56">{p.allowed_domains}</span>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="mr-2 flex">
                    <Switch checked={p.enabled} onChange={() => toggle.mutate(p)} />
                  </span>
                  <Button size="icon-sm" variant="ghost" onClick={() => setEdit({ ...p, client_secret: "" })} title={t("Edit")} aria-label={t("Edit")}>
                    <Pencil />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title={t("Remove")}
                    aria-label={t("Remove")}
                    onClick={async () =>
                      (await confirm({
                        title: t("Remove {name}?", { name: p.name }),
                        description: t("Users who only sign in through this provider will no longer be able to sign in. Their accounts are kept."),
                        danger: true,
                        confirmText: t("Remove"),
                      })) && del.mutate(p.id)
                    }
                  >
                    <Trash2 className="text-danger" />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ProviderModal initial={edit} presets={presets} redirectBase={redirect_base} onClose={() => setEdit(null)} />
    </Card>
  );
}

export function AuthenticationSettings() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <PolicyCard />
      <ProvidersCard />
      <LDAPCard />
    </div>
  );
}
