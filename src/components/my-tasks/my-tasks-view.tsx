"use client";

import { StatusBadge } from "@/components/ui/status-badge";
import { Briefcase, Check, CheckCircle2, MessageSquare, Plus, SearchX, X } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { updateGeneralTask } from "@/app/(app)/my-tasks/general-actions";
import { Button } from "@/components/ui/button";
import { bucketMyTasks, DUE_STYLES, dueState, shortDate, isOpenTask, todayISO } from "@/lib/board";
import { ActiveFilters, FilterBar, FilterSelect, sortChip, SortSelect, useUrlState, ViewTabs, type FilterChip } from "@/components/lists/list-controls";
import { GAVE_VIEWS, inTaskView, pick, sortTasks, TASK_SORTS, TASK_VIEWS, type TaskFacts, type TaskView } from "@/lib/list-views";
import Link from "next/link";
import { cn, fullName } from "@/lib/utils";
import type { MyTask } from "@/types/board";
import type { AppRole } from "@/types/database";
import { GENERAL_STATUSES, type GeneralTask } from "@/types/general-tasks";
import { GeneralTaskSheet, type PickClient, type PickPerson, type PickProject } from "./general-task-sheet";
import { NewTaskSheet } from "./new-task-sheet";
import { TaskItem } from "./my-tasks-list";

type Item = { kind: "project"; task: MyTask; completed_at: string | null; done?: boolean; due_date: string | null } | { kind: "general"; task: GeneralTask; completed_at: string | null; due_date: string | null };

function GeneralItem({ task, canTick, showPeople, onOpen, onChanged }: { task: GeneralTask; canTick: boolean; showPeople: boolean; onOpen: () => void; onChanged: () => void }) {
  const [done, setDone] = useState(task.status === "done");
  const [pending, start] = useTransition();
  const state = dueState(task.due_date, done);
  const status = GENERAL_STATUSES.find((s) => s.value === task.status)!;
  return (
    <li className="flex items-stretch overflow-hidden rounded-xl border bg-card">
      {canTick && (
        <button
          type="button"
          disabled={pending}
          aria-pressed={done}
          aria-label={done ? `Mark “${task.title}” as not done` : `Mark “${task.title}” as done`}
          className="flex w-14 shrink-0 items-center justify-center border-r hover:bg-accent"
          onClick={() =>
            start(async () => {
              const next = !done;
              setDone(next);
              const res = await updateGeneralTask(task.id, { status: next ? "done" : "working" });
              if (!res.ok) {
                setDone(!next);
                toast.error(res.error);
              } else {
                if (next) toast.success("Nice work! Task marked as done.");
                onChanged();
              }
            })
          }
        >
          <span className={cn("flex size-7 items-center justify-center rounded-full border-2", done ? "border-success bg-success text-white" : "border-muted-foreground/40")}>
            {done && <Check className="size-4" aria-hidden />}
          </span>
        </button>
      )}
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 px-4 py-3 text-left hover:bg-accent/40">
        <span className={cn("block font-medium", done && "text-muted-foreground line-through")}>{task.title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Briefcase className="size-3.5" aria-hidden />
            {task.client ? `General · ${task.client.name}` : "General"}
          </span>
          <StatusBadge label={status.label} color={status.color} srPrefix="Status" />
          {task.due_date && <span className={DUE_STYLES[state]}>{shortDate(task.due_date)}</span>}
          {task.comment_count > 0 && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <MessageSquare className="size-3.5" aria-hidden /> {task.comment_count}
            </span>
          )}
          <span className="text-muted-foreground">{showPeople ? `→ ${task.assignees.map((a) => fullName(a)).join(", ")}` : `from ${task.creator_name}`}</span>
        </span>
      </button>
    </li>
  );
}

export function MyTasksView({
  projectTasks,
  general,
  me,
  canEditProjectTasks,
  people,
  clients,
  projects = [],
  openId,
  initialProject = null,
}: {
  initialProject?: string | null;
  projectTasks: MyTask[];
  general: GeneralTask[] | null; // null: database update 0026 not run yet
  me: { id: string; role: AppRole };
  canEditProjectTasks: boolean;
  people: PickPerson[];
  clients: PickClient[];
  projects?: PickProject[];
  openId: string | null;
}) {
  const router = useRouter();
  const isManagerPlus = me.role === "admin" || me.role === "manager";
  const [open, setOpen] = useState<string | "new" | null>(openId);
  // Opened from a link (?general=new or ?general=<id>): once it's closed, drop that from the address so a
  // refresh or Back doesn't open it again (Prompt 16).
  useEffect(() => {
    if (open !== null) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("general")) return;
    url.searchParams.delete("general");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
  }, [open]);
  const refresh = () => router.refresh();

  const mineGeneral = useMemo(() => (general ?? []).filter((t) => t.assignees.some((a) => a.id === me.id)), [general, me.id]);
  const gave = useMemo(() => (general ?? []).filter((t) => t.created_by === me.id), [general, me.id]);
  const items: Item[] = useMemo(
    () => [
      // A task in a "done" column counts as done here too (the same rule as My Work and Ctrl K).
      ...projectTasks.map((t) => ({ kind: "project" as const, task: t, completed_at: t.completed_at, done: !isOpenTask(t), due_date: t.due_date })),
      ...mineGeneral.map((t) => ({ kind: "general" as const, task: t, completed_at: t.completed_at, due_date: t.due_date })),
    ],
    [projectTasks, mineGeneral],
  );
  // Saved views (in the address, so My Work and Today can link straight to one), sort and filters.
  const [params, setParams] = useUrlState();
  // Assigned to me / Tasks I gave: in the address (?tab=gave) — the page heading follows it, and a
  // reload or a shared link opens the same tab.
  const tab: "mine" | "gave" = params.get("tab") === "gave" && (isManagerPlus || gave.length > 0) ? "gave" : "mine";
  const view = pick(TASK_VIEWS, params.get("view"), "mine");
  const sort = pick(TASK_SORTS, params.get("sort"), "due");
  const projectFilter = params.get("project") ?? "";
  const kindFilter = params.get("kind") ?? "";
  const today = todayISO();
  const facts = (it: Item): TaskFacts =>
    it.kind === "project"
      ? { done: !!it.completed_at || !!it.done, due: it.due_date, statusName: it.task.status?.name ?? null, priority: it.task.priority, project: it.task.project.name, title: it.task.title }
      : { done: !!it.completed_at, due: it.due_date, statusName: GENERAL_STATUSES.find((s) => s.value === it.task.status)?.label ?? null, priority: it.task.priority, project: it.task.client?.name ?? "General", title: it.task.title };
  const filtered = items.filter((it) => (!projectFilter || (it.kind === "project" ? it.task.project_id === projectFilter : projectFilter === "general")) && (!kindFilter || it.kind === kindFilter));
  const counts = Object.fromEntries(TASK_VIEWS.map((v) => [v.key, filtered.filter((it) => inTaskView(facts(it), v.key, today)).length])) as Record<TaskView, number>;
  const inView = filtered.filter((it) => inTaskView(facts(it), view, today));
  const buckets = sort === "due" ? bucketMyTasks(inView) : [{ key: "sorted", label: TASK_SORTS.find((s) => s.key === sort)!.label, tasks: sortTasks(inView, facts, sort) }];
  const projectOptions = [...new Map(projectTasks.map((t) => [t.project_id, t.project.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label }));
  if (mineGeneral.length) projectOptions.push({ value: "general", label: "General tasks (no project)" });
  // Tasks I gave: Still open / Done / All, who it was given to, sort — in the address too.
  const gaveView = pick(GAVE_VIEWS, params.get("given"), "open");
  const gaveSort = pick(TASK_SORTS, params.get("gsort"), "due");
  const gaveWho = params.get("to") ?? "";
  const gavePeople = [...new Map(gave.flatMap((t) => t.assignees.map((a) => [a.id, fullName(a)] as const))).entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label }));
  // The list (and its count) is the chosen view: Still open / Done / All.
  const gaveShown = sortTasks(
    gave.filter((t) => (!gaveWho || t.assignees.some((a) => a.id === gaveWho)) && (gaveView === "all" || (gaveView === "done" ? !!t.completed_at : !t.completed_at))),
    (t) => ({ done: !!t.completed_at, due: t.due_date, statusName: null, priority: t.priority, project: null, title: t.title }),
    gaveSort,
  );
  const gaveChips: FilterChip[] = [
    ...(gaveWho ? [{ key: "to", label: `Given to ${gavePeople.find((p) => p.value === gaveWho)?.label ?? "…"}`, onRemove: () => setParams({ to: null }) }] : []),
    ...sortChip(TASK_SORTS, gaveSort, "due", () => setParams({ gsort: null })),
  ];
  const chips: FilterChip[] = [];
  if (projectFilter) chips.push({ key: "project", label: `Project: ${projectOptions.find((o) => o.value === projectFilter)?.label ?? "…"}`, onRemove: () => setParams({ project: null }) });
  chips.push(...sortChip(TASK_SORTS, sort, "due", () => setParams({ sort: null })));
  if (kindFilter) chips.push({ key: "kind", label: kindFilter === "general" ? "General tasks only" : "Project tasks only", onRemove: () => setParams({ kind: null }) });
  const openTask = open && open !== "new" ? ((general ?? []).find((t) => t.id === open) ?? null) : null;
  const gaveOpen = gave.filter((t) => !t.completed_at);
  const gaveDone = gave.filter((t) => t.completed_at);

  return (
    <div className="grid gap-5">
      {(isManagerPlus || gave.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Which tasks" className="inline-flex rounded-lg border bg-card p-0.5">
            {[
              { v: "mine" as const, label: "Assigned to me" },
              { v: "gave" as const, label: `Tasks I gave${gaveOpen.length ? ` (${gaveOpen.length})` : ""}` },
            ].map((t) => (
              <Link
                key={t.v}
                href={t.v === "gave" ? "/my-tasks?tab=gave" : "/my-tasks"}
                role="tab"
                aria-selected={tab === t.v}
                data-tasks-tab={t.v}
                className={cn("inline-flex h-11 items-center rounded-md px-3 text-sm font-medium md:h-10", tab === t.v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {t.label}
              </Link>
            ))}
          </div>
          {isManagerPlus && general !== null && (
            <Button className="ml-auto" onClick={() => setOpen("new")}>
              <Plus aria-hidden /> New task
            </Button>
          )}
        </div>
      )}

      {tab === "mine" ? (
        items.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="Nothing assigned to you right now 🎉"
            description="Project tasks and general tasks given to you show here, soonest due first. Your project boards show everything else."
            action={{ label: "Open your projects", icon: Briefcase, href: "/projects" }}
            secondaryAction={isManagerPlus && general !== null ? { label: "New task", icon: Plus, onClick: () => setOpen("new") } : undefined}
          />
        ) : (
          <>
          <ViewTabs label="Which tasks" filtered={!!projectFilter || !!kindFilter} tabs={TASK_VIEWS.map((v) => ({ key: v.key, label: v.label, count: counts[v.key], total: items.filter((it) => inTaskView(facts(it), v.key, today)).length }))} current={view} onPick={(k) => setParams({ view: k === "mine" ? null : k })} />
          <FilterBar activeCount={chips.length}>
            <SortSelect value={sort} options={TASK_SORTS} onChange={(k) => setParams({ sort: k === "due" ? null : k })} />
            {projectOptions.length > 1 && <FilterSelect label="Project" all="All projects" value={projectFilter} onChange={(v) => setParams({ project: v || null })} options={projectOptions} />}
            {mineGeneral.length > 0 && projectTasks.length > 0 && (
              <FilterSelect label="Kind" all="Project and general tasks" value={kindFilter} onChange={(v) => setParams({ kind: v || null })} options={[{ value: "project", label: "Project tasks only" }, { value: "general", label: "General tasks only" }]} />
            )}
          </FilterBar>
          <ActiveFilters count={inView.length} noun={inView.length === 1 ? "task" : "tasks"} chips={chips} onClearAll={() => setParams({ project: null, kind: null, sort: null })} />
          {view === "blocked" && <p className="-mt-2 text-sm text-muted-foreground">Blocked = a project task set to “Stuck”, or a general task set to “Waiting”.</p>}
          {inView.length === 0 && (
            chips.some((c) => c.key !== "sort") && !filtered.some((it) => inTaskView(facts(it), view, today)) && items.some((it) => inTaskView(facts(it), view, today)) ? (
              <EmptyState
                kind="filtered"
                icon={SearchX}
                title="No tasks match these filters"
                description={`You have tasks in “${TASK_VIEWS.find((v) => v.key === view)?.label}”, but not with ${chips.filter((c) => c.key !== "sort").map((c) => c.label).join(" and ")}.`}
                action={{ label: "Clear filters", icon: X, onClick: () => setParams({ project: null, kind: null }) }}
              />
            ) : (
              <EmptyState
                icon={CheckCircle2}
                title={view === "overdue" ? "Nothing overdue 👍" : view === "today" ? "Nothing due today" : view === "blocked" ? "Nothing is blocked" : view === "nodate" ? "Every task has a date" : "Nothing in this list"}
                description={view === "blocked" ? "Tasks set to Stuck (projects) or Waiting (general) show here." : view === "nodate" ? "Tasks without a due date show here, so they don't get forgotten." : `Your other open ${counts.mine === 1 ? "task is" : "tasks are"} in “Mine (open)”.`}
                action={view !== "mine" ? { label: `View assigned (${counts.mine})`, onClick: () => setParams({ view: null }) } : undefined}
              />
            )
          )}
          {buckets.map((b) => (
            <section key={b.key} aria-labelledby={`bucket-${b.key}`}>
              <h2 id={`bucket-${b.key}`} className={cn("mb-2 text-sm font-semibold uppercase tracking-wide", b.key === "overdue" ? "text-destructive" : "text-muted-foreground")}>
                {b.label} <span className="font-normal">({b.tasks.length})</span>
              </h2>
              <ul className="grid gap-2">
                {b.tasks.map((it) =>
                  it.kind === "project" ? (
                    <TaskItem key={it.task.id} task={it.task} canEdit={canEditProjectTasks} />
                  ) : (
                    <GeneralItem key={it.task.id} task={it.task} canTick showPeople={false} onOpen={() => setOpen(it.task.id)} onChanged={refresh} />
                  ),
                )}
              </ul>
            </section>
          ))}
          </>
        )
      ) : (
        <div className="grid gap-5">
          {gave.length === 0 ? (
            <EmptyState
              icon={Plus}
              title="You haven't given any general tasks yet"
              description="General tasks are jobs for a colleague that aren't on a project board — a quote, an errand, a call. You'll follow their progress here."
              action={isManagerPlus && general !== null ? { label: "New task", icon: Plus, onClick: () => setOpen("new") } : undefined}
              secondaryAction={{ label: "View tasks assigned to me", href: "/my-tasks" }}
            />
          ) : (
            <>
              <ViewTabs label="Which tasks you gave" tabs={GAVE_VIEWS.map((v) => ({ key: v.key, label: v.label, count: v.key === "open" ? gaveOpen.length : v.key === "done" ? gaveDone.length : gave.length }))} current={gaveView} onPick={(k) => setParams({ given: k === "open" ? null : k })} />
              <FilterBar activeCount={gaveChips.length}>
                <SortSelect value={gaveSort} options={TASK_SORTS.filter((s) => s.key === "due" || s.key === "name")} onChange={(k) => setParams({ gsort: k === "due" ? null : k })} />
                <FilterSelect label="Given to" all="Everyone" value={gaveWho} onChange={(v) => setParams({ to: v || null })} options={gavePeople} />
              </FilterBar>
              <ActiveFilters count={gaveShown.length} noun={gaveShown.length === 1 ? "task" : "tasks"} chips={gaveChips} onClearAll={() => setParams({ to: null, gsort: null })} />
              {gaveShown.length === 0 && (
                gaveWho ? (
                  <EmptyState kind="filtered" size="sm" icon={SearchX} title="None for this person here" description="Tasks you gave to other people are still in this list." action={{ label: "Clear filters", icon: X, onClick: () => setParams({ to: null }) }} />
                ) : (
                  <EmptyState size="sm" icon={CheckCircle2} title={gaveView === "open" ? "Nothing still open — everything you gave is done 👍" : gaveView === "done" ? "Nothing done in the last 30 days" : "No tasks"} action={gaveView !== "all" ? { label: "See all you gave", onClick: () => setParams({ given: "all" }) } : undefined} />
                )
              )}
            </>
          )}
          {[
            { key: "open", label: "Still open", list: gaveShown.filter((t) => !t.completed_at) },
            { key: "done", label: "Done (last 30 days)", list: gaveShown.filter((t) => t.completed_at) },
          ]
            .filter((g) => g.list.length)
            .map((g) => (
              <section key={g.key} aria-labelledby={`gave-${g.key}`}>
                <h2 id={`gave-${g.key}`} className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  {g.label} <span className="font-normal">({g.list.length})</span>
                </h2>
                <ul className="grid gap-2">
                  {g.list.map((t) => (
                    <GeneralItem key={t.id} task={t} canTick={false} showPeople onOpen={() => setOpen(t.id)} onChanged={refresh} />
                  ))}
                </ul>
              </section>
            ))}
        </div>
      )}

      {open === "new" && (
        <NewTaskSheet
          onClose={() => {
            setOpen(null);
            if (openId) router.replace("/my-tasks", { scroll: false });
          }}
          onCreated={refresh}
          people={people}
          clients={clients}
          projects={projects}
          initialProject={initialProject}
        />
      )}
      {open && open !== "new" && openTask && (
        <GeneralTaskSheet
          key={open}
          task={openTask}
          open
          onClose={() => {
            setOpen(null);
            if (openId) router.replace("/my-tasks", { scroll: false });
          }}
          onChanged={refresh}
          me={me}
          people={people}
          clients={clients}
          projects={projects}
        />
      )}
    </div>
  );
}
