"use client";

import { notFound } from "next/navigation";
import { useState } from "react";
import { GanttChart } from "@/components/gantt/gantt-chart";
import { ExportDialog } from "@/components/gantt/export-dialog";
import { solairInput } from "@/dev/solair-fixture";
import { autoZoom, type GanttInput, type RowsBy } from "@/lib/gantt/layout";

// A small project grouped by status (To do / In progress / Done).
const statusGroups = [{ id: "s-todo", name: "To do", color: "#94a3b8" }, { id: "s-wip", name: "In progress", color: "#f59e0b" }, { id: "s-done", name: "Done", color: "#22c55e" }];
const st = (id: string, title: string, group: string, status: string, start: string, due: string, progress: number) =>
  ({ id, title, group_id: group, status_id: status, start_date: start, due_date: due, progress, completed_at: status === "l4" ? "x" : null, blocked_by: [] });
const byStatus: GanttInput = {
  ...solairInput,
  groups: statusGroups,
  milestones: [],
  tasks: [
    st("t1", "Strip out", "s-done", "l4", "2026-11-02", "2026-11-06", 100),
    st("t2", "First fix electrical", "s-wip", "l2", "2026-11-09", "2026-11-20", 60),
    st("t3", "Plumbing", "s-wip", "l2", "2026-11-12", "2026-11-25", 40),
    st("t4", "Plastering", "s-todo", "l1", "2026-11-23", "2026-12-04", 0),
    st("t5", "Tiling", "s-todo", "l1", "2026-12-01", "2026-12-11", 0),
    st("t6", "Basement kitchen works", "s-done", "l4", "2026-11-16", "2026-11-27", 100),
  ],
};

/** Development-only: the Solair programme on the Gantt, with the export dialog (no database). */
export default function GanttExportPreview() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<RowsBy>("date");
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <main className="mx-auto max-w-6xl px-4 py-6">
      <button type="button" className="mb-4 rounded border px-3 py-2" onClick={() => setOpen(true)}>
        Export…
      </button>
      <GanttChart input={solairInput} options={{ zoom: autoZoom(solairInput, "2026-11-22"), colorBy: "status", today: "2026-11-22", showOwners: false }} canEdit={false} />
      <h2 className="mt-8 mb-2 font-semibold">Grouped by status</h2>
      <button type="button" id="rows-toggle" className="mb-2 rounded border px-3 py-2" onClick={() => setRows(rows === "date" ? "group" : "date")}>
        Rows: {rows}
      </button>
      <div id="status-gantt">
        <GanttChart input={{ ...byStatus, rowsBy: rows }} options={{ zoom: "week", colorBy: "status", today: "2026-11-22", showOwners: false }} canEdit={false} key={rows} />
      </div>
      <ExportDialog
        open={open}
        onClose={() => setOpen(false)}
        project={{ name: "OG5376 - Solair Apartments", code: "OG5376", client_id: null, client: null }}
        input={solairInput}
        defaultColorBy="status"
        defaultZoom="day"
      />
    </main>
  );
}
