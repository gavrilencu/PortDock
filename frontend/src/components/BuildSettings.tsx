import type { ReactNode } from "react";
import { Box, Boxes, Code2, Container, FileCode, Globe, Sparkles, SquareTerminal, Wand2 } from "lucide-react";
import { BUILD_PACKS, buildPack } from "../lib/buildpacks";
import type { BuildPack, BuildSuggestion } from "../lib/types";
import { cn } from "../lib/utils";
import { t } from "../lib/i18n";
import { Badge, Field, Input } from "./ui";

export interface BuildValues {
  build_pack: BuildPack;
  dockerfile_path: string;
  compose_path: string;
  compose_service: string;
  install_command: string;
  build_command: string;
  start_command: string;
  publish_directory: string;
  docker_image: string;
  port: number;
}

const icons: Record<string, ReactNode> = {
  auto: <Wand2 />,
  dockerfile: <Container />,
  compose: <Boxes />,
  node: <Code2 />,
  bun: <Code2 />,
  python: <Code2 />,
  go: <Code2 />,
  static: <Globe />,
  shell: <SquareTerminal />,
  nixpacks: <Box />,
};

/** Deployment type picker plus the fields that type needs. */
export function BuildSettings<T extends BuildValues>({ value, onChange, suggestion, hidePort }: { value: T; onChange: (patch: Partial<BuildValues>) => void; suggestion?: BuildSuggestion | null; hidePort?: boolean }) {
  const info = buildPack(value.build_pack);
  const has = (f: string) => info.fields.includes(f as never) && !(hidePort && f === "port");
  const choose = (id: BuildPack) => {
    const next = buildPack(id);
    const patch: Partial<BuildValues> = { build_pack: id };
    if (next.defaultPort && (value.port === 0 || value.port === buildPack(value.build_pack).defaultPort || value.port === 3000)) patch.port = next.defaultPort;
    onChange(patch);
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <span className="text-[13px] font-medium">{t("Deployment type")}</span>
          {suggestion && (
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-subtle">
              <Sparkles className="size-3.5 shrink-0 text-accent" /> <span className="min-w-0">{suggestion.reason}</span>
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {BUILD_PACKS.map((b) => {
            const active = value.build_pack === b.id;
            const suggested = suggestion?.build_pack === b.id;
            return (
              <button
                type="button"
                key={b.id}
                onClick={() => choose(b.id)}
                title={t(b.description)}
                aria-pressed={active}
                className={cn(
                  "relative flex min-h-11 items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] [&_svg]:size-4 [&_svg]:shrink-0",
                  active ? "border-accent bg-accent-soft" : "border-border bg-surface hover:border-border-strong hover:bg-surface-2/60",
                )}
              >
                <span className={cn(active ? "text-accent" : "text-faint")}>{icons[b.id] ?? <FileCode />}</span>
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{t(b.label)}</span>
                {/* On two narrow columns the word does not fit next to the name: there it is a dot in the corner. */}
                {suggested && (
                  <>
                    <Badge tone="accent" className="max-sm:hidden">
                      {t("Suggested")}
                    </Badge>
                    <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-accent sm:hidden" title={t("Suggested")} />
                  </>
                )}
              </button>
            );
          })}
        </div>
        <p className="mt-2.5 text-xs leading-relaxed text-subtle">{t(info.description)}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {has("dockerfile_path") && (
          <Field label={t("Dockerfile path")} hint={t("Relative to the base directory.")}>
            <Input value={value.dockerfile_path} onChange={(e) => onChange({ dockerfile_path: e.target.value })} />
          </Field>
        )}
        {has("compose") && (
          <>
            <Field label={t("Compose file")} hint={t("Relative to the base directory.")}>
              <Input value={value.compose_path} onChange={(e) => onChange({ compose_path: e.target.value })} />
            </Field>
            <Field label={t("Exposed service")} hint={t("Receives the domain. Defaults to the first service.")}>
              <Input value={value.compose_service} onChange={(e) => onChange({ compose_service: e.target.value })} placeholder="web" />
            </Field>
          </>
        )}
        {has("base_image") && (
          <Field label={t("Base image")} hint={t("Any Docker image; your commands run inside it.")}>
            <Input value={value.docker_image} onChange={(e) => onChange({ docker_image: e.target.value })} placeholder="debian:bookworm-slim" />
          </Field>
        )}
        {has("install") && (
          <Field label={t("Install command")} hint={value.build_pack === "shell" ? t("Runs once during the image build.") : t("Leave empty to use the default.")}>
            <Input className="font-mono text-xs" value={value.install_command} onChange={(e) => onChange({ install_command: e.target.value })} placeholder={info.placeholders?.install ?? t("auto")} />
          </Field>
        )}
        {has("build") && (
          <Field label={t("Build command")} hint={t("Leave empty to use the default.")}>
            <Input className="font-mono text-xs" value={value.build_command} onChange={(e) => onChange({ build_command: e.target.value })} placeholder={info.placeholders?.build ?? t("auto")} />
          </Field>
        )}
        {has("start") && (
          <Field label={t("Start command")} required={info.startRequired} hint={info.startRequired ? t("The long-running process of your application.") : t("Overrides the default start command.")}>
            <Input className="font-mono text-xs" value={value.start_command} onChange={(e) => onChange({ start_command: e.target.value })} placeholder={info.placeholders?.start ?? t("auto")} />
          </Field>
        )}
        {has("publish") && (
          <Field label={t("Output directory")} hint={t("Folder with the built static files.")}>
            <Input value={value.publish_directory} onChange={(e) => onChange({ publish_directory: e.target.value })} placeholder="dist" />
          </Field>
        )}
        {has("port") && (
          <Field label={t("Port")} hint={t("The port your application listens on inside the container.")}>
            <Input type="number" value={value.port} onChange={(e) => onChange({ port: Number(e.target.value) })} />
          </Field>
        )}
      </div>
    </div>
  );
}

/** Applies a detection result to build values. */
export function applySuggestion(s: BuildSuggestion): Partial<BuildValues> {
  return {
    build_pack: s.build_pack,
    port: s.port || 3000,
    install_command: s.install_command ?? "",
    build_command: s.build_command ?? "",
    start_command: s.start_command ?? "",
    publish_directory: s.publish_directory ?? "dist",
    ...(s.compose_path ? { compose_path: s.compose_path } : {}),
  };
}
