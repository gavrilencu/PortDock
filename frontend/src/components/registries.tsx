import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, CircleCheck, Container as ContainerIcon, Pencil, Plus, PlugZap, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { Registry, RegistryKind } from "../lib/types";
import { t } from "../lib/i18n";
import { Button, Card, Empty, Field, Input, Loading, Modal, PasswordInput, useConfirm } from "./ui";

// Card keeps its header actions beside the title; on phones a long description gets squeezed,
// so there the text takes the whole row and the actions go under it.
const stackHead = "max-sm:[&>header>div:first-child]:basis-full";

// A tint of the design tokens per kind of registry, so the marks stay apart in both themes.
const kindColors: Record<string, string> = {
  dockerhub: "bg-accent-soft text-accent ring-accent/20",
  ghcr: "bg-surface-3 text-fg ring-border-strong/60",
  gitlab: "bg-danger-soft text-danger ring-danger/20",
  ecr: "bg-warning-soft text-warning ring-warning/25",
  harbor: "bg-success-soft text-success ring-success/20",
  quay: "bg-info-soft text-info ring-info/20",
  generic: "bg-surface-2 text-muted ring-border-strong/60",
};
const kindLetters: Record<string, string> = { dockerhub: "DH", ghcr: "GH", gitlab: "GL", ecr: "ECR", harbor: "HB", quay: "Q", generic: "OCI" };

export function RegistryMark({ kind, className = "size-10 text-[11px]" }: { kind: string; className?: string }) {
  return <span className={`flex shrink-0 items-center justify-center rounded-lg font-semibold tracking-tight ring-1 ring-inset ${kindColors[kind] ?? kindColors.generic} ${className}`}>{kindLetters[kind] ?? "OCI"}</span>;
}

export function useRegistries() {
  return useQuery({ queryKey: ["registries"], queryFn: () => api.get<{ registries: Registry[]; kinds: RegistryKind[] }>("/registries") });
}

type Form = Partial<Registry> & { password?: string };

function RegistryModal({ initial, kinds, onClose }: { initial: Form | null; kinds: RegistryKind[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Form>({});
  const [tested, setTested] = useState(false);
  useEffect(() => {
    setF(initial ?? {});
    setTested(false);
  }, [initial]);
  const kind = kinds.find((k) => k.kind === f.kind);
  const editing = !!f.id;
  const upd = (patch: Form) => {
    setF({ ...f, ...patch });
    setTested(false);
  };

  const test = useMutation({
    mutationFn: () => api.post("/registries/test", f),
    onSuccess: () => {
      setTested(true);
      toast.success(t("Credentials are valid"));
    },
    onError: (e) => toast.error(e.message),
  });
  const save = useMutation({
    mutationFn: () => (editing ? api.patch(`/registries/${f.id}`, f) : api.post("/registries", f)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["registries"] });
      toast.success(editing ? t("Registry updated") : t("Registry added"));
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Modal
      open={!!initial}
      onClose={onClose}
      size="lg"
      title={editing ? t("Edit {name}", { name: f.name ?? "" }) : kind ? t("Add {name}", { name: kind.name }) : t("Add container registry")}
      description={kind ? kind.hint : t("Built images are pushed here and every server pulls from it — required for fast multi-server deployments.")}
      footer={
        kind && (
          <>
            <Button icon={tested ? <CircleCheck className="text-success" /> : <PlugZap />} loading={test.isPending} onClick={() => test.mutate()}>
              {t("Test connection")}
            </Button>
            <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
              {editing ? t("Save changes") : t("Add registry")}
            </Button>
          </>
        )
      }
    >
      {!kind ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {kinds.map((k) => (
            <button
              key={k.kind}
              onClick={() => upd({ kind: k.kind, host: k.host })}
              className="group flex min-h-14 items-center gap-3 rounded-xl border border-border bg-surface p-3 text-left transition-colors hover:border-accent/60 hover:bg-accent-soft/40 focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-[var(--ring)]"
            >
              <RegistryMark kind={k.kind} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold">{k.name}</div>
                <div className="truncate font-mono text-2xs text-subtle">{k.host || t("custom host")}</div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-faint group-hover:text-accent" />
            </button>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Registry host")} hint={kind.kind === "ecr" ? "<account>.dkr.ecr.<region>.amazonaws.com" : t("Without https://")}>
            <Input value={f.host ?? ""} onChange={(e) => upd({ host: e.target.value })} disabled={!!kind.host && kind.kind !== "generic"} className="font-mono text-xs" placeholder="registry.example.com" />
          </Field>
          <Field label={t("Namespace")} hint={t("Prefix for image names: user, organization, project or group/project.")}>
            <Input value={f.namespace ?? ""} onChange={(e) => upd({ namespace: e.target.value })} className="font-mono text-xs" placeholder={kind.kind === "ecr" ? t("optional") : "acme"} />
          </Field>
          <Field label={kind.username_label}>
            <Input value={f.username ?? ""} onChange={(e) => upd({ username: e.target.value })} autoComplete="off" />
          </Field>
          <Field label={kind.password_label} hint={editing && f.password_set ? t("Leave empty to keep the stored secret.") : t("Stored encrypted; passed to docker login over stdin.")}>
            <PasswordInput value={f.password ?? ""} onChange={(e) => upd({ password: e.target.value })} placeholder={editing && f.password_set ? "••••••••" : ""} autoComplete="new-password" />
          </Field>
          <Field label={t("Display name")} className="sm:col-span-2">
            <Input value={f.name ?? ""} onChange={(e) => upd({ name: e.target.value })} placeholder={kind.name} />
          </Field>
          <div className="rounded-xl border border-border bg-surface-2/50 px-4 py-3 text-xs leading-relaxed text-muted sm:col-span-2">
            {t("Images will be pushed as")}{" "}
            <code className="break-all font-mono text-fg">
              {(f.host || "host") + "/" + [f.namespace || (["dockerhub", "ghcr", "quay"].includes(kind.kind) ? (f.username || "").toLowerCase() : ""), "<app-name>"].filter(Boolean).join("/")}:&lt;commit&gt;
            </code>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function RegistriesSettings() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const q = useRegistries();
  const [edit, setEdit] = useState<Form | null>(null);
  const del = useMutation({
    mutationFn: (id: number) => api.del(`/registries/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["registries"] });
      toast.success(t("Registry removed"));
    },
    onError: (e) => toast.error(e.message),
  });
  const test = useMutation({
    mutationFn: (id: number) => api.post(`/registries/${id}/test`),
    onSuccess: () => toast.success(t("Connection successful")),
    onError: (e) => toast.error(e.message),
  });
  if (q.isLoading) return <Loading />;
  const { registries, kinds } = q.data!;
  return (
    <Card
      className={stackHead}
      title={t("Container registries")}
      description={t("Push built images once and pull them on every server. Also used to pull private images.")}
      actions={
        registries.length > 0 && (
          <Button size="sm" variant="primary" icon={<Plus />} onClick={() => setEdit({})}>
            {t("Add registry")}
          </Button>
        )
      }
    >
      {registries.length === 0 ? (
        <div className="p-4 sm:p-5">
          <Empty
            compact
            icon={<ContainerIcon />}
            title={t("No registries")}
            description={t("Connect Docker Hub, GitHub Container Registry, GitLab, Amazon ECR, Harbor, Quay or any OCI registry.")}
            action={
              <Button variant="primary" icon={<Plus />} onClick={() => setEdit({})}>
                {t("Add registry")}
              </Button>
            }
          />
        </div>
      ) : (
        // A short list of things with actions: stacked rows instead of a table.
        <div className="divide-y divide-border">
          {registries.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 sm:px-5">
              <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
                <RegistryMark kind={r.kind} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{r.name}</div>
                  <div className="truncate font-mono text-xs text-subtle">
                    {r.host} · {r.username || t("anonymous")}
                  </div>
                  <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
                    <span className="min-w-0 truncate">
                      {t("Namespace")} <span className="font-mono text-fg">{r.namespace || "—"}</span>
                    </span>
                    <span>
                      {t("Applications")} <span className="tabular font-medium text-fg">{r.apps}</span>
                    </span>
                  </div>
                </div>
              </div>
              <div className="ml-auto flex items-center gap-1 max-sm:w-full max-sm:pl-[52px]">
                <Button size="sm" icon={<PlugZap />} loading={test.isPending && test.variables === r.id} onClick={() => test.mutate(r.id)} className="max-sm:mr-auto">
                  {t("Test")}
                </Button>
                <Button size="icon-sm" variant="ghost" title={t("Edit")} onClick={() => setEdit({ ...r, password: "" })}>
                  <Pencil />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title={t("Remove")}
                  onClick={async () => (await confirm({ title: t("Remove {name}?", { name: r.name }), description: t("Images already pushed are not deleted from the registry."), danger: true, confirmText: t("Remove") })) && del.mutate(r.id)}
                >
                  <Trash2 className="text-danger" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <RegistryModal initial={edit} kinds={kinds} onClose={() => setEdit(null)} />
    </Card>
  );
}
