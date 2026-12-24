import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, CircleAlert, CircleCheck, Network, Pencil, Plus, PlugZap, Trash2, UserSearch, Users } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import { t } from "../lib/i18n";
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PasswordInput, Select, Switch, Textarea, useConfirm } from "./ui";

type Directory = {
  id: number;
  name: string;
  slug: string;
  kind: string;
  host: string;
  port: number;
  security: "ldaps" | "starttls" | "none";
  skip_verify: boolean;
  ca_cert: string;
  bind_dn: string;
  bind_password_set: boolean;
  base_dn: string;
  user_filter: string;
  email_attr: string;
  name_attr: string;
  groups_attr: string;
  required_groups: string;
  admin_groups: string;
  nested_groups: boolean;
  auto_register: boolean;
  default_role: "member" | "admin";
  enabled: boolean;
  users: number;
};
type Preset = { kind: string; name: string; port: number; security: string; user_filter: string; email_attr: string; name_attr: string; groups_attr: string; nested_groups: boolean; bind_hint: string; base_hint: string };
type Form = Partial<Directory> & { bind_password?: string };
type TestResult = { message: string; user?: { identity: { dn: string; username: string; email: string; name: string; groups: string[] }; role: string; allowed: boolean; password_checked: boolean } };

const marks: Record<string, string> = { ad: "AD", openldap: "LD", freeipa: "IPA", generic: "LDAP" };

/** The short mark of a directory type, in the accent tint. */
function DirectoryMark({ kind }: { kind: string }) {
  return <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-[10px] font-semibold tracking-wide text-accent ring-1 ring-inset ring-accent/15">{marks[kind] ?? "LDAP"}</span>;
}

/** A titled group of fields inside the directory dialog. */
function Section({ title, children, className }: { title: ReactNode; children: ReactNode; className: string }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <div className="border-b border-border bg-surface-2/50 px-4 py-2.5 text-[13px] font-semibold">{title}</div>
      <div className={`grid gap-4 p-4 ${className}`}>{children}</div>
    </div>
  );
}

function DirectoryModal({ initial, presets, onClose }: { initial: Form | null; presets: Preset[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Form>({});
  const [test, setTest] = useState<TestResult | null>(null);
  const [probe, setProbe] = useState({ username: "", password: "" });
  useEffect(() => {
    setF(initial ?? {});
    setTest(null);
    setProbe({ username: "", password: "" });
  }, [initial]);
  const preset = presets.find((p) => p.kind === f.kind);
  const upd = (patch: Form) => {
    setF({ ...f, ...patch });
    setTest(null);
  };
  const choose = (p: Preset) =>
    setF({ kind: p.kind, name: p.kind === "generic" ? "" : p.name, port: p.port, security: p.security as Directory["security"], user_filter: p.user_filter, email_attr: p.email_attr, name_attr: p.name_attr, groups_attr: p.groups_attr, nested_groups: p.nested_groups, auto_register: true, default_role: "member", enabled: true });

  const runTest = useMutation({
    mutationFn: () => api.post<TestResult>("/ldap/test", { ...f, username: probe.username, password: probe.password }),
    onSuccess: setTest,
    onError: (e) => {
      setTest(null);
      toast.error(e.message);
    },
  });
  const save = useMutation({
    mutationFn: () => (f.id ? api.patch(`/ldap/directories/${f.id}`, f) : api.post("/ldap/directories", f)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ldap"] });
      qc.invalidateQueries({ queryKey: ["login-providers"] });
      toast.success(f.id ? t("Directory updated") : t("Directory added — users can sign in with their directory account"));
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Modal
      open={!!initial}
      onClose={onClose}
      size={preset ? "xl" : "lg"}
      title={f.id ? t("Edit {name}", { name: f.name ?? "" }) : preset ? t("Add {name}", { name: preset.name }) : t("Add LDAP directory")}
      description={preset ? t("Users sign in with their directory username (or email) and password. A service account looks the user up; their own password is verified with a bind.") : t("Choose your directory type.")}
      footer={
        preset && (
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {f.id ? t("Save changes") : t("Add directory")}
          </Button>
        )
      }
    >
      {!preset ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {presets.map((p) => (
            <button
              key={p.kind}
              type="button"
              onClick={() => choose(p)}
              className="group flex min-h-14 items-center gap-3 rounded-lg border border-border bg-surface p-3 text-left transition-colors hover:border-accent hover:bg-accent-soft focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]"
            >
              <DirectoryMark kind={p.kind} />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{p.name}</span>
              <ChevronRight className="size-4 shrink-0 text-faint transition-colors group-hover:text-accent" />
            </button>
          ))}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6">
          <div className="min-w-0 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("Display name")} hint={t("Shown on the sign-in page.")}>
                <Input value={f.name ?? ""} onChange={(e) => upd({ name: e.target.value })} placeholder="Corporate AD" />
              </Field>
              <div className="sm:pt-6">
                <Switch checked={f.enabled !== false} onChange={(v) => upd({ enabled: v })} label={t("Enabled")} description={t("Allow sign-in with this directory.")} />
              </div>
            </div>
            <Section title={t("Connection")} className="grid-cols-2 md:grid-cols-[minmax(0,1fr)_110px_150px]">
              <Field label={t("Host")} hint={f.kind === "ad" ? t("A domain controller or the domain name (DNS round-robin).") : undefined} className="col-span-2 md:col-span-1">
                <Input value={f.host ?? ""} onChange={(e) => upd({ host: e.target.value })} placeholder="dc01.corp.example" className="font-mono text-xs" />
              </Field>
              <Field label={t("Port")}>
                <Input type="number" value={f.port ?? ""} onChange={(e) => upd({ port: Number(e.target.value) })} />
              </Field>
              <Field label={t("Security")}>
                <Select value={f.security} onChange={(e) => upd({ security: e.target.value as Directory["security"], port: e.target.value === "ldaps" ? 636 : 389 })}>
                  <option value="ldaps">LDAPS (TLS)</option>
                  <option value="starttls">StartTLS</option>
                  <option value="none">{t("None (insecure)")}</option>
                </Select>
              </Field>
              {f.security !== "none" && (
                <>
                  <Field label={t("CA certificate (PEM)")} hint={t("For directories signed by an internal CA (e.g. AD Certificate Services).")} className="col-span-2">
                    <Textarea rows={3} className="font-mono text-2xs" value={f.ca_cert ?? ""} onChange={(e) => upd({ ca_cert: e.target.value })} placeholder="-----BEGIN CERTIFICATE-----" />
                  </Field>
                  <div className="col-span-2 md:col-span-1 md:pt-6">
                    <Switch checked={!!f.skip_verify} onChange={(v) => upd({ skip_verify: v })} label={t("Skip verification")} description={t("Lab use only.")} />
                  </div>
                </>
              )}
              {f.security === "none" && (
                <p className="col-span-2 flex items-start gap-2 rounded-lg border border-warning/25 bg-warning-soft px-3 py-2.5 text-xs leading-relaxed text-warning md:col-span-3">
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                  {t("Passwords would travel unencrypted. Use LDAPS or StartTLS in production.")}
                </p>
              )}
            </Section>
            <Section title={t("Search")} className="sm:grid-cols-2">
              <Field label={t("Service account (bind DN)")} hint={preset.bind_hint ? <span className="break-all">{preset.bind_hint}</span> : t("Leave empty for anonymous search.")}>
                <Input value={f.bind_dn ?? ""} onChange={(e) => upd({ bind_dn: e.target.value })} className="font-mono text-xs" />
              </Field>
              <Field label={t("Service account password")} hint={f.id && f.bind_password_set ? t("Leave empty to keep the stored password.") : t("Stored encrypted.")}>
                <PasswordInput value={f.bind_password ?? ""} onChange={(e) => upd({ bind_password: e.target.value })} placeholder={f.id && f.bind_password_set ? "••••••••" : ""} />
              </Field>
              <Field label={t("Base DN")} hint={<span className="break-all">{preset.base_hint}</span>} className="sm:col-span-2">
                <Input value={f.base_dn ?? ""} onChange={(e) => upd({ base_dn: e.target.value })} placeholder={preset.base_hint} className="font-mono text-xs" />
              </Field>
              <Field label={t("User filter")} hint={t("{username} is replaced (escaped) with what the user types.")} className="sm:col-span-2">
                <Input value={f.user_filter ?? ""} onChange={(e) => upd({ user_filter: e.target.value })} className="font-mono text-xs" />
              </Field>
              <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3 sm:gap-3">
                <Field label={t("Email attribute")}>
                  <Input value={f.email_attr ?? ""} onChange={(e) => upd({ email_attr: e.target.value })} className="font-mono text-xs" />
                </Field>
                <Field label={t("Name attribute")}>
                  <Input value={f.name_attr ?? ""} onChange={(e) => upd({ name_attr: e.target.value })} className="font-mono text-xs" />
                </Field>
                <Field label={t("Groups attribute")}>
                  <Input value={f.groups_attr ?? ""} onChange={(e) => upd({ groups_attr: e.target.value })} className="font-mono text-xs" />
                </Field>
              </div>
            </Section>
            <Section title={t("Access & roles")} className="sm:grid-cols-2">
              <Field label={t("Required groups")} hint={t("Only members may sign in. CN or full DN, comma-separated. Empty = any account.")}>
                <Input value={f.required_groups ?? ""} onChange={(e) => upd({ required_groups: e.target.value })} placeholder="PortDock-Users" />
              </Field>
              <Field label={t("Admin groups")} hint={t("Members become admins; synced at every sign-in.")}>
                <Input value={f.admin_groups ?? ""} onChange={(e) => upd({ admin_groups: e.target.value })} placeholder="PortDock-Admins, Domain Admins" />
              </Field>
              <Switch checked={f.auto_register !== false} onChange={(v) => upd({ auto_register: v })} label={t("Create accounts automatically")} description={t("On first sign-in. Otherwise only invited emails can sign in.")} />
              {f.kind === "ad" && <Switch checked={f.nested_groups !== false} onChange={(v) => upd({ nested_groups: v })} label={t("Nested groups")} description={t("Resolve membership through nested AD groups.")} />}
              <Field label={t("Default role")}>
                <Select value={f.default_role ?? "member"} onChange={(e) => upd({ default_role: e.target.value as "member" | "admin" })}>
                  <option value="member">{t("Member")}</option>
                  <option value="admin">{t("Admin")}</option>
                </Select>
              </Field>
            </Section>
          </div>

          <div className="min-w-0 lg:sticky lg:top-0 lg:self-start">
            <div className="rounded-xl border border-border bg-surface-2/40 p-4">
              <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold">
                <PlugZap className="size-4 text-accent" />
                {t("Test")}
              </div>
              <div className="space-y-3">
                <Field label={t("Username (optional)")}>
                  <Input value={probe.username} onChange={(e) => setProbe({ ...probe, username: e.target.value })} placeholder="jdoe" autoComplete="off" />
                </Field>
                <Field label={t("Password (optional)")} hint={t("With a password the full sign-in is verified.")}>
                  <PasswordInput value={probe.password} onChange={(e) => setProbe({ ...probe, password: e.target.value })} autoComplete="new-password" />
                </Field>
                <Button className="w-full justify-center" icon={probe.username ? <UserSearch /> : <PlugZap />} loading={runTest.isPending} onClick={() => runTest.mutate()}>
                  {probe.username ? t("Test user") : t("Test connection")}
                </Button>
              </div>
              {test && (
                <div className="mt-4 space-y-2.5 text-xs">
                  <div className="flex gap-2 rounded-lg border border-success/25 bg-success-soft px-3 py-2 leading-relaxed text-success">
                    <CircleCheck className="mt-0.5 size-3.5 shrink-0" /> <span className="min-w-0 break-words">{test.message}</span>
                  </div>
                  {test.user && (
                    <div className="space-y-1.5 rounded-lg border border-border bg-surface p-3">
                      <div className="text-[13px] font-medium">
                        {test.user.identity.name} <span className="font-normal text-subtle">({test.user.identity.username})</span>
                      </div>
                      <div className="break-all text-subtle">{test.user.identity.email || <span className="text-danger">{t("no email attribute")}</span>}</div>
                      <div className="break-all font-mono text-2xs text-faint">{test.user.identity.dn}</div>
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        <Badge tone={test.user.allowed ? "success" : "danger"}>{test.user.allowed ? t("Allowed") : t("Not in required groups")}</Badge>
                        <Badge tone="accent">{test.user.role === "admin" ? t("Admin") : test.user.role === "member" ? t("Member") : test.user.role}</Badge>
                        {test.user.password_checked && <Badge tone="success">{t("Password OK")}</Badge>}
                      </div>
                      <div className="pt-0.5 text-subtle">{t("{n} group|{n} groups", { n: test.user.identity.groups.length })}</div>
                      <div className="max-h-28 space-y-0.5 overflow-y-auto font-mono text-2xs text-faint">
                        {test.user.identity.groups.map((g) => (
                          <div key={g} className="truncate" title={g}>
                            {g}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function LDAPCard() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const q = useQuery({ queryKey: ["ldap"], queryFn: () => api.get<{ directories: Directory[]; presets: Preset[] }>("/ldap/directories") });
  const [edit, setEdit] = useState<Form | null>(null);
  const toggle = useMutation({
    mutationFn: (d: Directory) => api.patch(`/ldap/directories/${d.id}`, { enabled: !d.enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ldap"] }),
    onError: (e) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/ldap/directories/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ldap"] }),
    onError: (e) => toast.error(e.message),
  });
  if (q.isLoading) return <Loading />;
  const { directories, presets } = q.data!;
  return (
    <Card
      className="@container"
      title="LDAP & Active Directory"
      description={t("Sign in with directory accounts. Local accounts keep working as a fallback; 2FA policies still apply.")}
      actions={
        directories.length > 0 && (
          <Button size="sm" variant="primary" icon={<Plus />} onClick={() => setEdit({})}>
            {t("Add directory")}
          </Button>
        )
      }
    >
      {directories.length === 0 ? (
        <div className="p-4 sm:p-5">
          <Empty
            compact
            icon={<Network />}
            title={t("No directories")}
            description={t("Connect Microsoft Active Directory, OpenLDAP or FreeIPA.")}
            action={
              <Button variant="primary" icon={<Plus />} onClick={() => setEdit({})}>
                {t("Add directory")}
              </Button>
            }
          />
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {directories.map((d) => (
            <li key={d.id} className="flex flex-col gap-3 px-4 py-3.5 sm:px-5 @2xl:flex-row @2xl:items-center @2xl:gap-5">
              <div className={`flex min-w-0 flex-1 items-center gap-3 ${d.enabled ? "" : "opacity-60"}`}>
                <DirectoryMark kind={d.kind} />
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium">{d.name}</div>
                  <div className="truncate font-mono text-2xs text-subtle" title={`${d.host}:${d.port} · ${d.base_dn}`}>
                    {d.host}:{d.port} · {d.base_dn}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <Badge tone={d.security === "none" ? "danger" : d.skip_verify ? "warning" : "success"}>{d.security === "none" ? t("Unencrypted") : d.security === "ldaps" ? "LDAPS" : "StartTLS"}</Badge>
                  <Badge>
                    <Users /> <span className="tabular">{d.users}</span>
                  </Badge>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="mr-2 flex">
                    <Switch checked={d.enabled} onChange={() => toggle.mutate(d)} />
                  </span>
                  <Button size="icon-sm" variant="ghost" title={t("Edit")} aria-label={t("Edit")} onClick={() => setEdit({ ...d, bind_password: "" })}>
                    <Pencil />
                  </Button>
                  <Button size="icon-sm" variant="ghost" title={t("Remove")} aria-label={t("Remove")} onClick={async () => (await confirm({ title: t("Remove {name}?", { name: d.name }), description: t("Directory users can no longer sign in. Their PortDock accounts are kept."), danger: true, confirmText: t("Remove") })) && del.mutate(d.id)}>
                    <Trash2 className="text-danger" />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <DirectoryModal initial={edit} presets={presets} onClose={() => setEdit(null)} />
    </Card>
  );
}
