import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Boxes, FolderKanban, LayoutGrid, List, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import type { Project } from "../lib/types";
import { Badge, Button, Empty, ErrorBox, Field, IconTile, Input, Loading, Modal, PageHeader, SegmentedControl, Table } from "../components/ui";
import { timeAgo } from "../lib/utils";
import { t } from "../lib/i18n";

function useViewMode(key: string) {
  const [mode, setMode] = useState<"grid" | "list">(() => {
    try {
      return localStorage.getItem(key) === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, mode);
    } catch {
      /* ignore */
    }
  }, [key, mode]);
  return [mode, setMode] as const;
}

export function ProjectsPage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data, isLoading, error } = useQuery({ queryKey: ["projects"], queryFn: () => api.get<Project[]>("/projects") });
  const [q, setQ] = useState("");
  const [mode, setMode] = useViewMode("portdock.projects.view");
  const open = params.get("new") === "1";
  const setOpen = (v: boolean) => setParams(v ? { new: "1" } : {});
  const [form, setForm] = useState({ name: "", description: "" });

  const create = useMutation({
    mutationFn: () => api.post<Project>("/projects", form),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ["projects"] });
      toast.success(t("Project “{name}” created", { name: p.name }));
      nav(`/projects/${p.id}`);
    },
    onError: (e) => toast.error(e.message),
  });

  const list = useMemo(() => (data ?? []).filter((p) => `${p.name} ${p.description}`.toLowerCase().includes(q.toLowerCase())), [data, q]);

  return (
    <>
      <PageHeader
        title={t("Projects")}
        subtitle={t("Group applications, databases and services into environments.")}
        actions={
          <Button variant="primary" icon={<Plus />} onClick={() => setOpen(true)}>
            {t("New project")}
          </Button>
        }
      />
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data!.length === 0 ? (
        <Empty
          icon={<FolderKanban />}
          title={t("Create your first project")}
          description={t("A project holds the resources of one product or team, separated into environments like production and staging.")}
          action={
            <Button variant="primary" icon={<Plus />} onClick={() => setOpen(true)}>
              {t("New project")}
            </Button>
          }
        />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3 sm:mb-5">
            <div className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <Input className="pl-9" placeholder={t("Filter projects…")} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <span className="tabular hidden text-xs text-subtle sm:inline">
              {t("{shown} of {total}", { shown: list.length, total: data!.length })}
            </span>
            <SegmentedControl
              className="ml-auto shrink-0"
              value={mode}
              onChange={setMode}
              options={[
                { value: "grid", label: <LayoutGrid className="size-4" /> },
                { value: "list", label: <List className="size-4" /> },
              ]}
            />
          </div>
          {list.length === 0 ? (
            <Empty compact title={t("No matching projects")} description={t("Nothing matches “{query}”.", { query: q })} />
          ) : mode === "grid" ? (
            <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-4">
              {list.map((p) => (
                <Link key={p.id} to={`/projects/${p.id}`} className="group flex flex-col rounded-xl border border-border bg-surface p-4 shadow-card transition-[border,box-shadow,translate] hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-pop sm:p-5">
                  <div className="flex items-start gap-3.5">
                    <IconTile className="text-sm font-semibold uppercase">{p.name.slice(0, 2)}</IconTile>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">{p.name}</span>
                        <ArrowRight className="ml-auto size-4 shrink-0 text-faint transition-[color,translate] group-hover:translate-x-0.5 group-hover:text-accent" />
                      </div>
                      <p className="mt-1 line-clamp-2 min-h-10 text-[13px] leading-5 text-subtle">{p.description || t("No description")}</p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {(p.environments ?? []).map((e) => (
                      <Badge key={e.id} tone={e.name === "production" ? "accent" : "neutral"}>
                        {e.name}
                      </Badge>
                    ))}
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3.5 text-xs text-subtle">
                    <span className="flex items-center gap-1.5 font-medium text-muted">
                      <Boxes className="size-3.5 text-faint" />
                      {t("{n} resource|{n} resources", { n: p.resources })}
                    </span>
                    <span className="truncate">{t("Created {time}", { time: timeAgo(p.created_at) })}</span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-card">
              <Table>
                <thead>
                  <tr>
                    <th>{t("Project")}</th>
                    <th className="hidden md:table-cell">{t("Environments")}</th>
                    <th className="!text-right">{t("Resources")}</th>
                    <th className="hidden !text-right sm:table-cell">{t("Created")}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((p) => (
                    <tr key={p.id} className="cursor-pointer" onClick={() => nav(`/projects/${p.id}`)}>
                      <td className="w-full max-w-0 sm:w-auto sm:max-w-md">
                        <div className="truncate font-medium">{p.name}</div>
                        <div className="truncate text-xs text-subtle">{p.description || t("No description")}</div>
                      </td>
                      <td className="hidden md:table-cell">
                        <div className="flex flex-wrap gap-1.5">
                          {(p.environments ?? []).map((e) => (
                            <Badge key={e.id} tone={e.name === "production" ? "accent" : "neutral"}>
                              {e.name}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="text-right font-medium">{p.resources}</td>
                      <td className="hidden text-right text-subtle sm:table-cell">{timeAgo(p.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </>
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("Create project")}
        description={t("A production environment is created automatically. You can add staging or preview environments later.")}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>{t("Cancel")}</Button>
            <Button variant="primary" loading={create.isPending} disabled={!form.name} onClick={() => create.mutate()}>
              {t("Create project")}
            </Button>
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (form.name) create.mutate();
          }}
        >
          <Field label={t("Project name")} required>
            <Input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t("e.g. Payments Platform")} />
          </Field>
          <Field label={t("Description")} hint={t("Optional. Helps teammates understand what this project contains.")}>
            <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={t("Checkout, billing and ledger services")} />
          </Field>
        </form>
      </Modal>
    </>
  );
}
