"use client";

import { InternalToggle } from "@/components/board/cells";

import { CalendarCheck, Diamond, FileDown, Share2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { saveMilestone } from "@/app/(app)/projects/gantt-actions";
import { useBoard } from "@/components/board/board-context";
import { FilterBar } from "@/components/board/filter-bar";
import { Button } from "@/components/ui/button";
import { filterTasks, todayISO } from "@/lib/board";
import { defaultRowsBy, type ColorBy, type GanttInput, type RowsBy, type Zoom } from "@/lib/gantt/layout";
import { cn, fullName } from "@/lib/utils";
import type { Milestone } from "@/types/board";
import { ExportDialog } from "./export-dialog";
import { MilestoneDialog, ShareDialog } from "./gantt-dialogs";
import { GanttChart } from "./gantt-chart";

function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex shrink-0 rounded-lg border bg-card p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("h-10 whitespace-nowrap rounded-md px-3 text-sm font-medium", value === o.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function GanttView() {
  const { board, tasks, filters, perms, patchTask, openTask, membersById, showInternal } = useBoard();
  const [zoom, setZoom] = useState<Zoom>("week");
  const [colorBy, setColorBy] = useState<ColorBy>("status");
  // Status-grouped projects (To do / In progress / Done): date order, so a task keeps its row when its status changes.
  const [rowsBy, setRowsBy] = useState<RowsBy>(() => defaultRowsBy(board.groups));
  const [todayKey, setTodayKey] = useState(0);
  const [milestone, setMilestone] = useState<{ open: boolean; value: Milestone | null }>({ open: false, value: null });
  const [exportOpen, setExportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  // The programme of works: internal (team-only) tasks are hidden unless switched on.
  const visible = useMemo(
    () => filterTasks(tasks, filters, perms.meId).filter((t) => showInternal || !t.is_internal),
    [tasks, filters, perms.meId, showInternal],
  );
  const input: GanttInput = useMemo(
    () => ({
      tasks: visible.map((t) => ({
        ...t,
        title: t.is_internal ? `🔒 ${t.title}` : t.title,
        owners: t.assignees.map((id) => fullName(membersById.get(id) ?? {})),
      })),
      groups: board.groups,
      milestones: board.milestones,
      labels: board.labels,
      projectStart: board.project.start_date,
      projectEnd: board.project.end_date,
      rowsBy,
    }),
    [visible, board, membersById, rowsBy],
  );
  const exportInput: GanttInput = useMemo(
    () => {
      const internal = new Set(tasks.filter((t) => t.is_internal).map((t) => t.id));
      return { ...input, tasks: input.tasks.filter((t) => !internal.has(t.id)).map((t) => ({ ...t, blocked_by: t.blocked_by.filter((id) => !internal.has(id)) })) };
    },
    [input, tasks],
  );
  const options = useMemo(() => ({ zoom, colorBy, today: todayISO(), showOwners: false }), [zoom, colorBy]);
  const undated = visible.filter((t) => !t.start_date && !t.due_date).length;

  return (
    <>
      <FilterBar />
      {/* Phones: one row of tools you can swipe sideways, so the chart stays near the top. */}
      <div className="-mx-4 mb-3 flex items-center gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] *:shrink-0 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
        <Segmented label="Zoom" value={zoom} onChange={setZoom} options={[{ value: "day", label: "Days" }, { value: "week", label: "Weeks" }, { value: "month", label: "Months" }]} />
        <Segmented label="Rows" value={rowsBy} onChange={setRowsBy} options={[{ value: "date", label: "In date order" }, { value: "group", label: "By group" }]} />
        <Segmented label="Colour bars by" value={colorBy} onChange={setColorBy} options={[{ value: "status", label: "By status" }, { value: "group", label: "By group" }]} />
        <Button variant="outline" onClick={() => setTodayKey((k) => k + 1)}>
          <CalendarCheck aria-hidden /> Today
        </Button>
        <InternalToggle />
        {perms.canManage && (
          <div className="flex gap-2 *:shrink-0 sm:flex-wrap lg:ml-auto">
            <Button variant="outline" onClick={() => setMilestone({ open: true, value: null })}>
              <Diamond aria-hidden /> Milestone
            </Button>
            <Button variant="outline" onClick={() => setExportOpen(true)}>
              <FileDown aria-hidden /> Export
            </Button>
            <Button onClick={() => setShareOpen(true)}>
              <Share2 aria-hidden /> Share with client
            </Button>
          </div>
        )}
      </div>
      <p className="mb-3 text-sm text-muted-foreground">
        {perms.canManage ? (
          <>
            <span className="hidden md:inline">Drag a bar to move it, or drag its ends to change dates. </span>
            <span className="md:hidden">Tap a bar to change its dates. </span>
          </>
        ) : null}
        Select a task to open it.{undated ? ` ${undated} ${undated === 1 ? "task has" : "tasks have"} no dates yet.` : ""}
      </p>

      <GanttChart
        input={input}
        options={options}
        canEdit={perms.canManage}
        scrollToTodayKey={todayKey}
        onOpenTask={(id) => openTask(id)}
        onChangeDates={(id, start, end) => void patchTask(id, { start_date: start, due_date: end })}
        onMilestoneClick={(id) => perms.canManage && setMilestone({ open: true, value: board.milestones.find((m) => m.id === id) ?? null })}
        onMoveMilestone={async (id, date) => {
          const m = board.milestones.find((x) => x.id === id);
          if (!m) return;
          const res = await saveMilestone(board.project.id, id, { title: m.title, date, color: m.color, description: m.description });
          if (!res.ok) toast.error(res.error);
        }}
      />

      <MilestoneDialog key={milestone.value?.id ?? "new"} projectId={board.project.id} milestone={milestone.value} open={milestone.open} onClose={() => setMilestone({ open: false, value: null })} />
      {/* Exports go to clients: never include internal tasks. */}
      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} project={board.project} input={exportInput} defaultColorBy={colorBy} defaultZoom={zoom} />
      <ShareDialog open={shareOpen} onClose={() => setShareOpen(false)} projectId={board.project.id} />
    </>
  );
}
