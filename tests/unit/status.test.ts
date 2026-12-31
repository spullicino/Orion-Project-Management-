import { describe, expect, it } from "vitest";
import * as aftersales from "@/lib/aftersales";
import * as health from "@/lib/health";
import * as leave from "@/lib/leave";
import * as maintenance from "@/lib/maintenance";
import * as status from "@/lib/status";
import * as general from "@/types/general-tasks";
import * as materials from "@/types/materials";

describe("one status vocabulary (lib/status.ts)", () => {
  it("the old names are the same objects as lib/status", () => {
    expect(aftersales.TICKET_STATUS).toBe(status.TICKET_STATUS);
    expect(aftersales.TICKET_PRIORITY).toBe(status.TICKET_PRIORITY);
    expect(aftersales.OPEN_STATUSES).toBe(status.OPEN_TICKET_STATUSES);
    expect(materials.MATERIAL_STATUS).toBe(status.MATERIAL_STATUS);
    expect(materials.OPEN_STATUSES).toBe(status.OPEN_MATERIAL_STATUSES);
    expect(leave.STATUS_LABEL).toBe(status.LEAVE_STATUS_LABEL);
    expect(general.GENERAL_STATUSES).toBe(status.GENERAL_STATUSES);
    expect(health.HEALTH_LABEL).toBe(status.HEALTH_LABEL);
    expect(maintenance.MAINT_KIND).toBe(status.MAINT_KIND);
  });
  it("keeps today's wording", () => {
    expect(status.TICKET_STATUSES.map((s) => status.TICKET_STATUS[s].label)).toEqual(["New", "Assigned", "In progress", "Waiting for customer", "Resolved", "Closed"]);
    expect(status.PROJECT_STATUSES.map((s) => status.PROJECT_STATUS[s].label)).toEqual(["Active", "On hold", "Completed", "Archived"]);
    expect(status.GENERAL_STATUSES.map((s) => s.label)).toEqual(["Not started", "Working on it", "Waiting", "Done"]);
    expect(status.LEAVE_STATUS_LABEL.rejected).toBe("Not approved");
    expect(status.HEALTH_LABEL).toEqual({ red: "At risk", amber: "Needs attention", green: "On track" });
  });
  it("every status has a label and colour", () => {
    for (const map of [status.TICKET_STATUS, status.TICKET_PRIORITY, status.MATERIAL_STATUS, status.PROJECT_STATUS, status.MAINT_KIND])
      for (const v of Object.values(map)) expect(v.label && v.tone).toBeTruthy();
    for (const g of status.GENERAL_STATUSES) expect(g.color).toMatch(/^#[0-9a-f]{6}$/);
  });
});

// ---------------------------------------------------------------- Prompt 4: colour meanings
import { createElement as h2 } from "react";
import { renderToStaticMarkup as html2 } from "react-dom/server";
import { readFileSync } from "node:fs";
import { StatusBadge } from "@/components/ui/status-badge";
import * as S from "@/lib/status";
import { PRIORITY_META, autoGroupFor, kanbanGroupTag, filterTasks, statusStage } from "@/lib/board";

const kinds = (table: Record<string, S.StatusStyle>) => Object.fromEntries(Object.entries(table).map(([k, v]) => [k, v.kind]));
const RED: S.ToneKind[] = ["danger", "alert"];

describe("colour meanings", () => {
  it("each status maps to grey / blue / amber / green as agreed", () => {
    expect(kinds(S.TICKET_STATUS)).toEqual({ new: "neutral", assigned: "info", in_progress: "info", waiting: "warning", resolved: "success", closed: "neutral" });
    expect(kinds(S.MATERIAL_STATUS)).toEqual({ requested: "neutral", ordered: "info", partly_delivered: "info", delivered: "success", rejected: "warning", cancelled: "neutral" });
    expect(kinds(S.PROJECT_STATUS)).toEqual({ active: "info", on_hold: "warning", completed: "success", archived: "neutral" });
    expect(kinds(S.LEAVE_STATUS)).toEqual({ pending: "warning", approved: "success", partly_approved: "success", rejected: "neutral", cancelled: "neutral" });
    expect(kinds(S.DELIVERY_STATUS)).toEqual({ waiting: "neutral", ordered: "info", picked: "info", partly_delivered: "info", delivered: "success", cancelled: "neutral" });
    expect(kinds(S.VARIATION_APPROVAL)).toEqual({ pending: "warning", approved: "success", rejected: "warning" });
    expect(S.GENERAL_STATUSES.map((g) => g.color)).toEqual([S.TONE_HEX.neutral, S.TONE_HEX.info, S.TONE_HEX.warning, S.TONE_HEX.success]);
    expect(S.HEALTH_KIND).toEqual({ green: "success", amber: "warning", red: "alert" });
  });
  it("red is only for exceptions: SLA breached, overdue maintenance; soft red for Urgent and At risk", () => {
    const allStatuses = [S.TICKET_STATUS, S.MATERIAL_STATUS, S.PROJECT_STATUS, S.LEAVE_STATUS, S.DELIVERY_STATUS, S.VARIATION_APPROVAL].flatMap((t) => Object.values(t));
    expect(allStatuses.filter((s) => RED.includes(s.kind!))).toEqual([]);
    expect(Object.entries(S.TICKET_PRIORITY).filter(([, v]) => RED.includes(v.kind!)).map(([k]) => k)).toEqual(["urgent"]);
    expect(S.TICKET_PRIORITY.urgent.kind).toBe("alert");
    expect(S.SLA_KIND.overdue).toBe("danger");
    expect(Object.entries(S.MAINT_DUE_KIND).filter(([, v]) => v === "danger").map(([k]) => k)).toEqual(["overdue"]);
    expect(S.HEALTH_KIND.amber).not.toMatch(/danger|alert/); // behind schedule is amber, never red
    expect(Object.values(S.MAINT_KIND).every((k) => k.tone === S.TONE.neutral)).toBe(true);
    // Board priority: only Critical is red; High amber.
    expect(PRIORITY_META.critical.color).toBe("#dc2626");
    expect(PRIORITY_META.high.color).toBe(S.TONE_HEX.warning);
  });
  it("every tone is used through the shared table (no ad-hoc solid red in the status components)", () => {
    for (const f of ["src/components/aftersales/pills.tsx", "src/components/materials/material-detail.tsx", "src/components/materials/materials-view.tsx", "src/components/aftersales/maintenance-view.tsx", "src/components/aftersales/maint-plan-view.tsx", "src/components/aftersales/maint-home.tsx", "src/components/overview/team-overview.tsx"])
      expect(readFileSync(f, "utf8"), f).not.toContain("bg-red-600 text-white");
  });
  it("labels stay the same words everywhere (database values untouched)", () => {
    expect(S.TICKET_STATUS.waiting.label).toBe("Waiting for customer");
    expect(S.LEAVE_STATUS_LABEL.pending).toBe("Waiting for approval");
    expect(Object.keys(S.TICKET_STATUS)).toEqual(["new", "assigned", "in_progress", "waiting", "resolved", "closed"]);
    expect(S.RISK_LABEL.amber).toBe(S.HEALTH_LABEL.amber); // the task mark and project health use the same words
  });
});

describe("StatusBadge adoption", () => {
  it("words always come with the colour; hex statuses become a dot + word", () => {
    const s = html2(h2(StatusBadge, { status: S.TICKET_STATUS.in_progress, srPrefix: "Status" }));
    expect(s).toContain(S.TONE.info);
    expect(s).toContain('<span class="sr-only">Status: </span>In progress');
    const dot = html2(h2(StatusBadge, { label: "Stuck", color: "#e2445c" }));
    expect(dot).toContain("bg-card");
    expect(dot).toContain("background-color:#e2445c");
    expect(dot).toContain("Stuck");
  });
  it("screens use the shared badge", () => {
    const uses = (f: string) => readFileSync(f, "utf8").includes("<StatusBadge");
    for (const f of ["src/components/aftersales/pills.tsx", "src/components/materials/material-detail.tsx", "src/components/materials/material-deliveries.tsx", "src/components/board/variations.tsx", "src/components/attendance/leave-view.tsx", "src/components/health-badge.tsx", "src/components/projects/projects-browser.tsx", "src/components/projects/project-header.tsx", "src/components/my-tasks/my-tasks-view.tsx", "src/components/my-tasks/my-tasks-list.tsx", "src/components/overview/team-overview.tsx"])
      expect(uses(f), f).toBe(true);
  });
  it("the ticket page shows status and priority once (the dropdowns), not also as header pills", () => {
    const t = readFileSync("src/components/aftersales/ticket-view.tsx", "utf8");
    expect(t).not.toContain("<StatusPill");
    expect(t).not.toContain("<PriorityPill");
    expect(t).toContain("TICKET_STATUSES.map");
    // Prompt 9: one status badge in the header; the controls are labelled as actions, not a second status.
    expect(t.match(/<StatusBadge/g)!.length).toBe(1);
    expect(t).toContain('statusSelect("Change status")');
  });
});

describe("Kanban: no second, conflicting status on a card", () => {
  const names = ["Not started", "Working on it", "Stuck", "Done"];
  it("hides the group when it's the column's word, labels it when it looks like a status", () => {
    expect(kanbanGroupTag("Done", "Done", names)).toEqual({ show: false, text: "" });
    expect(kanbanGroupTag("done ", "Done", names).show).toBe(false);
    expect(kanbanGroupTag("In progress", "Not started", names)).toEqual({ show: true, text: "Group: In progress" });
    expect(kanbanGroupTag("Done", "Working on it", names)).toEqual({ show: true, text: "Group: Done" });
    expect(kanbanGroupTag("First floor", "Stuck", names)).toEqual({ show: true, text: "First floor" });
  });
});

describe("status filters still work", () => {
  it("open lists are unchanged", () => {
    expect(S.OPEN_TICKET_STATUSES).toEqual(["new", "assigned", "in_progress", "waiting"]);
    expect(S.OPEN_MATERIAL_STATUSES).toEqual(["requested", "ordered", "partly_delivered"]);
    expect(typeof filterTasks).toBe("function");
  });
});

describe("Prompt 4B: default task status colours", () => {
  const sql = readFileSync("supabase/migrations/20270122000072_task_status_colours.sql", "utf8");
  it("new projects get Working on it blue and Stuck amber — the same hexes the app uses", () => {
    expect(sql).toContain(`('Working on it', '${S.TONE_HEX.info}', 1, false)`);
    expect(sql).toContain(`('Stuck', '${S.TONE_HEX.warning}', 2, false)`);
    expect(S.GENERAL_STATUSES.find((g) => g.value === "working")?.color).toBe(S.TONE_HEX.info); // general tasks already match
  });
  it("only exact old name + colour pairs are recoloured", () => {
    expect(sql).toContain("('Working on it', '#f59e0b', '#3b82f6'), ('Stuck', '#ef4444', '#f59e0b')");
    expect(sql).toContain("where l.name = m.name and l.color = m.old_color");
  });
  it("Kanban grouping and auto-move go by name / done flag, not colour", () => {
    const groups = [{ id: "todo", name: "To do", position: 0 }, { id: "prog", name: "In progress", position: 1 }, { id: "done", name: "Done", position: 2 }];
    for (const color of ["#f59e0b", "#3b82f6"]) {
      const working = { name: "Working on it", is_done: false, color };
      expect(autoGroupFor(working, groups)?.id).toBe("prog");
    }
    for (const color of ["#ef4444", "#f59e0b"]) expect(statusStage({ name: "Stuck", is_done: false, color } as never)).toBeNull();
  });
});
