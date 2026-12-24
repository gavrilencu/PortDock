import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Code2, Eye, EyeOff, FileCode2, Hammer, KeyRound, Lock, Plus, RotateCw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { ApplicationDetail, EnvVar } from "../lib/types";
import { Badge, Button, Card, Empty, Input, Loading, SegmentedControl, Switch, Tabs, Textarea, useConfirm } from "./ui";
import { cn } from "../lib/utils";
import { t } from "../lib/i18n";
import { useComposeServices } from "./Domains";
import { RefCheckButton, refText, SecretRefFields, useSecretStoreNames, type RefDraft } from "./secretstores";

const noRef: RefDraft = { ref_store_id: 0, ref_path: "", ref_key: "" };

// One variable: name, value and actions side by side on a wide screen, stacked below.
const row = "grid gap-2 px-4 py-3.5 sm:px-5 lg:grid-cols-[14rem_minmax(0,1fr)_auto] lg:items-center lg:gap-3 lg:py-3";

// Variables read from a secret manager have no value to edit as text.
function toDotEnv(vars: EnvVar[]) {
  return vars
    .filter((v) => !v.ref_store_id)
    .map((v) => {
      const needsQuote = /[\s#"'\n]/.test(v.value);
      const val = needsQuote ? `"${v.value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"` : v.value;
      return `${v.key}=${val}`;
    })
    .join("\n");
}

/**
 * Variables of an application, service or database. For docker compose
 * applications each compose service has its own variables (on top of the
 * application-wide ones), and `app` enables applying changes with a restart.
 */
export function EnvEditor({ owner, supportsBuild = false, supportsPreview = false, app }: { owner: string; supportsBuild?: boolean; supportsPreview?: boolean; app?: ApplicationDetail }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const key = ["envs", owner];
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => api.get<EnvVar[]>(`${owner}/envs`) });
  const compose = app?.build_pack === "compose";
  const services = useComposeServices(app?.id ?? 0, compose).data?.services ?? [];
  const [service, setService] = useState("");
  const [changed, setChanged] = useState(false);
  const [scope, setScope] = useState<"production" | "preview">("production");
  const [dev, setDev] = useState(false);
  const [bulk, setBulk] = useState("");
  const [draft, setDraft] = useState({ key: "", value: "", is_build: false, is_secret: false });
  const stores = useSecretStoreNames().data ?? [];
  const [fromStore, setFromStore] = useState(false);
  const [ref, setRef] = useState<RefDraft>(noRef);
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [edits, setEdits] = useState<Record<number, string>>({});

  const isPreview = scope === "preview";
  const vars = (data ?? []).filter((v) => v.is_preview === isPreview && (v.service ?? "") === service);
  const fromCompose = Object.entries(services.find((s) => s.name === service)?.env ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const refresh = () => {
    setChanged(true);
    return qc.invalidateQueries({ queryKey: key });
  };

  const apply = useMutation({
    mutationFn: () => api.post(`/applications/${app!.id}/apply-env`),
    onSuccess: () => {
      setChanged(false);
      qc.invalidateQueries({ queryKey: ["deployments"] });
      qc.invalidateQueries({ queryKey: ["application", app!.id] });
      toast.success(t("Restarting with the new variables"), { description: t("Follow it in Deployments. Nothing is rebuilt.") });
    },
    onError: (e) => toast.error(e.message),
  });

  const add = useMutation({
    mutationFn: () =>
      api.post<EnvVar>(`${owner}/envs`, fromStore ? { key: draft.key, is_build: draft.is_build, ...ref, is_preview: isPreview, service } : { ...draft, is_preview: isPreview, service }),
    onSuccess: () => {
      setDraft({ key: "", value: "", is_build: false, is_secret: false });
      setRef(noRef);
      refresh();
      toast.success(t("Variable added"));
    },
    onError: (e) => toast.error(e.message),
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Partial<EnvVar> }) => api.patch<EnvVar>(`/envs/${id}`, body),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.del(`/envs/${id}`),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const saveBulk = useMutation({
    mutationFn: () => api.put<EnvVar[]>(`${owner}/envs`, { content: bulk, is_preview: isPreview, service }),
    onSuccess: () => {
      refresh();
      setDev(false);
      toast.success(t("Environment saved"));
    },
    onError: (e) => toast.error(e.message),
  });

  if (isLoading) return <Loading />;

  const serviceName = service || app?.compose_service || t("main service");
  return (
    <div className="space-y-4">
      {compose && services.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-[13px] font-medium text-muted">{t("Variables of")}</span>
          {/* Many services: the row scrolls sideways instead of widening the page. */}
          <div className="scroll-none min-w-0 max-w-full overflow-x-auto">
          <SegmentedControl
            className="max-w-none [&>button]:normal-case"
            value={service}
            onChange={(v) => {
              setService(v);
              setDev(false);
            }}
            options={[{ value: "", label: t("Application") }, ...services.map((s) => ({ value: s.name, label: s.name }))]}
          />
          </div>
        </div>
      )}
      {app && !isPreview && (
        <div className={cn("flex flex-col gap-3 rounded-xl border px-4 py-3 text-[13px] sm:flex-row sm:items-center", changed ? "border-info/25 bg-info-soft" : "border-border bg-surface shadow-card")}>
          <span className="flex min-w-0 flex-1 items-start gap-3 leading-relaxed text-muted">
            <RotateCw className={cn("mt-0.5 size-4 shrink-0", changed ? "text-info" : "text-faint")} />
            <span className="min-w-0">
            {changed ? t("Variables saved. Restart the application to use them now — the next deployment uses them anyway.") : t("Changes are saved right away and used by the next deployment. Restart to apply them now, without a rebuild.")}
            </span>
          </span>
          <Button variant={changed ? "primary" : "secondary"} className="shrink-0 max-sm:w-full max-sm:justify-center" icon={<RotateCw />} loading={apply.isPending} onClick={() => apply.mutate()}>
            {t("Restart with new variables")}
          </Button>
        </div>
      )}
      {supportsPreview && (
        <Tabs
          className="mb-2"
          value={scope}
          onChange={setScope}
          tabs={[
            { id: "production", label: t("Production") },
            { id: "preview", label: t("Preview deployments") },
          ]}
        />
      )}
      <Card
        title={isPreview ? t("Preview variables") : service ? t("Variables of {service}", { service }) : t("Environment variables")}
        description={
          isPreview
            ? t("Override production values for pull request previews.")
            : service
              ? t("Given only to the {service} container. They override the values from docker-compose.yml and can be used as ${VAR} in its build args.", { service })
              : compose
                ? t("Available as ${VAR} in docker-compose.yml and given to the main service ({service}). Encrypted at rest.", { service: serviceName })
                : t("Encrypted at rest. Changes apply on the next deployment.")
        }
        actions={
          dev ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setDev(false)}>
                {t("Cancel")}
              </Button>
              <Button size="sm" variant="primary" icon={<Save className="size-3.5" />} loading={saveBulk.isPending} onClick={() => saveBulk.mutate()}>
                {t("Save all")}
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              icon={<Code2 className="size-3.5" />}
              onClick={() => {
                setBulk(toDotEnv(vars));
                setDev(true);
              }}
            >
              {t("Developer view")}
            </Button>
          )
        }
      >
        {dev ? (
          <div className="p-4 sm:p-5">
            <Textarea className="min-h-[45dvh]" value={bulk} onChange={(e) => setBulk(e.target.value)} rows={16} placeholder={"DATABASE_URL=postgres://...\nAPI_KEY=secret"} />
            <p className="mt-2 text-xs leading-relaxed text-subtle">{isPreview ? t("Paste a .env file. Saving replaces all preview variables; build/secret flags are kept for existing keys.") : t("Paste a .env file. Saving replaces all production variables; build/secret flags are kept for existing keys.")}</p>
            {vars.some((v) => v.ref_store_id) && (
              <p className="mt-1 text-xs leading-relaxed text-subtle">
                {t("{n} variable read from a secret manager is not shown here and is kept.|{n} variables read from a secret manager are not shown here and are kept.", { n: vars.filter((v) => v.ref_store_id).length })}
              </p>
            )}
          </div>
        ) : (
          <div className="divide-y divide-border">
            {vars.length === 0 && (
              <div className="p-4 sm:p-5">
                <Empty compact icon={<KeyRound />} title={t("No variables yet")} description={t("Add a variable below or paste a .env file in developer view.")} />
              </div>
            )}
            {vars.map((v) => {
              const hidden = v.is_secret && !revealed[v.id];
              const edited = edits[v.id];
              return (
                <div key={v.id} className={row}>
                  <code className="min-w-0 truncate font-mono text-[13px] font-medium" title={v.key}>
                    {v.key}
                  </code>
                  {v.ref_store_id ? (
                    <div className="flex h-9 min-w-0 items-center gap-2 rounded-lg border border-dashed border-border-strong bg-surface-2/50 px-3" title={t("Read from the secret manager when a deployment starts")}>
                      <KeyRound className="size-3.5 shrink-0 text-faint" />
                      <code className="truncate font-mono text-[13px] text-muted">{refText(stores, v)}</code>
                    </div>
                  ) : (
                    <div className="relative min-w-0">
                      <Input
                        className="font-mono text-[13px]"
                        type={hidden ? "password" : "text"}
                        value={edited ?? v.value}
                        onChange={(e) => setEdits({ ...edits, [v.id]: e.target.value })}
                      />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1 lg:justify-end">
                    {v.is_build && <Badge tone="info"><Hammer className="size-3" />{t("build")}</Badge>}
                    {v.ref_store_id ? (
                      <Badge tone="accent"><KeyRound className="size-3" />{t("secret manager")}</Badge>
                    ) : (
                      v.is_secret && <Badge tone="warning"><Lock className="size-3" />{t("secret")}</Badge>
                    )}
                    {/* On a phone the badges stay on the left and the actions go to the right edge. */}
                    <span className="flex-1 lg:hidden" />
                    {!!v.ref_store_id && <RefCheckButton owner={owner} v={v} />}
                    {edited !== undefined && edited !== v.value && (
                      <Button
                        size="sm"
                        variant="primary"
                        className="max-lg:h-9"
                        onClick={() =>
                          update.mutate(
                            { id: v.id, body: { value: edited } },
                            { onSuccess: () => setEdits(({ [v.id]: _, ...rest }) => rest) },
                          )
                        }
                      >
                        {t("Save")}
                      </Button>
                    )}
                    {v.is_secret && !v.ref_store_id && (
                      <Button size="icon" variant="ghost" title={hidden ? t("Show") : t("Hide")} onClick={() => setRevealed({ ...revealed, [v.id]: !revealed[v.id] })}>
                        {hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                      </Button>
                    )}
                    {supportsBuild && (
                      <Button size="icon" variant="ghost" title={t("Toggle build-time")} onClick={() => update.mutate({ id: v.id, body: { is_build: !v.is_build } })}>
                        <Hammer className={cn("size-4", v.is_build && "text-info")} />
                      </Button>
                    )}
                    {!v.ref_store_id && (
                      <Button size="icon" variant="ghost" title={t("Toggle secret")} onClick={() => update.mutate({ id: v.id, body: { is_secret: !v.is_secret } })}>
                        <Lock className={cn("size-4", v.is_secret && "text-warning")} />
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      title={t("Delete")}
                      aria-label={t("Delete")}
                      onClick={async () => {
                        if (await confirm({ title: t("Delete {key}?", { key: v.key }), danger: true, confirmText: t("Delete") })) remove.mutate(v.id);
                      }}
                    >
                      <Trash2 className="size-4 text-danger" />
                    </Button>
                  </div>
                </div>
              );
            })}
            {fromCompose.length > 0 && (
              <div className="bg-surface-2/40 px-4 py-4 sm:px-5">
                <div className="mb-3 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-faint">
                  <FileCode2 className="size-3.5" />
                  {t("From docker-compose.yml")}
                </div>
                <div className="space-y-2">
                  {fromCompose.map(([k, val]) => {
                    const overridden = vars.some((v) => v.key === k);
                    return (
                      <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 lg:grid-cols-[14rem_minmax(0,1fr)_auto]">
                        <code className={cn("min-w-0 truncate font-mono text-[13px]", overridden && "text-faint line-through")}>{k}</code>
                        <code className={cn("min-w-0 truncate font-mono text-xs text-muted max-lg:order-last max-lg:col-span-2 lg:text-[13px]", overridden && "text-faint line-through")} title={val}>
                          {val || "—"}
                        </code>
                        {overridden ? (
                          <Badge>{t("overridden")}</Badge>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => setDraft({ key: k, value: val, is_build: false, is_secret: false })}>
                            {t("Override")}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <form
              className="flex flex-col gap-3 bg-surface-2/50 px-4 py-4 sm:px-5 lg:flex-row lg:flex-wrap lg:items-center"
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.key) add.mutate();
              }}
            >
              <Input className="font-mono text-[13px] lg:w-56" placeholder="KEY" value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_") })} />
              {stores.length > 0 && (
                <SegmentedControl
                  value={fromStore ? "store" : "value"}
                  onChange={(v) => setFromStore(v === "store")}
                  className="self-start [&>button]:normal-case"
                  options={[
                    { value: "value", label: t("Value") },
                    { value: "store", label: t("Secret manager") },
                  ]}
                />
              )}
              {fromStore ? (
                <SecretRefFields owner={owner} stores={stores} value={ref} onChange={setRef} />
              ) : (
                <Input className="font-mono text-[13px] lg:min-w-48 lg:flex-1" placeholder={t("value")} value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
              )}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                {supportsBuild && <Switch checked={draft.is_build} onChange={(is_build) => setDraft({ ...draft, is_build })} label={t("Build")} />}
                {!fromStore && <Switch checked={draft.is_secret} onChange={(is_secret) => setDraft({ ...draft, is_secret })} label={t("Secret")} />}
              </div>
              <Button type="submit" variant="primary" className="max-lg:h-10 max-lg:justify-center" icon={<Plus className="size-4" />} loading={add.isPending} disabled={!draft.key || (fromStore && (!ref.ref_store_id || !ref.ref_path))}>
                {t("Add")}
              </Button>
            </form>
          </div>
        )}
      </Card>
    </div>
  );
}
