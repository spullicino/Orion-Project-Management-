import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Prompt 9: one detail shell (header + sticky next actions + More) for Ticket, Task, General task, Project.
const src = (f: string) => readFileSync(f, "utf8");
const shell = src("src/components/detail/detail-shell.tsx");
const ticket = src("src/components/aftersales/ticket-view.tsx");
const task = src("src/components/board/task-drawer.tsx");
const general = src("src/components/my-tasks/general-task-sheet.tsx");
const project = src("src/components/projects/project-header.tsx");

describe("the shared shell", () => {
  it("header: reference, title, status, meta (where / who / when), section links; toolbar sticks on computers", () => {
    expect(shell).toContain("export function DetailHeader(");
    expect(shell).toContain("data-detail-toolbar");
    expect(shell).toContain("md:sticky md:flex");
    // A sibling of the header, so it sticks for the whole page (a sticky element sticks within its parent).
    expect(shell.indexOf("data-detail-toolbar")).toBeLessThan(shell.indexOf("data-detail-header>"));
    expect(shell).toContain("export function SectionLinks(");
  });
  it("phones: opaque footer above the tab bar / at the panel's bottom, safe-area aware, hidden while typing", () => {
    expect(shell).toContain("export function StickyActions(");
    expect(shell).toContain("bg-card");
    expect(shell).toContain('"bottom-[calc(4rem+env(safe-area-inset-bottom))] pb-2"');
    expect(shell).toContain('document.addEventListener("focusin", onIn);');
    expect(shell).toContain('typing && "hidden"');
    expect(shell).toContain("md:hidden");
  });
  it("More: destructive items last, red, after a divider", () => {
    expect(shell).toContain("const danger = shown.filter((i) => i.destructive);");
    expect(shell).toContain("{danger.length > 0 && routine.length > 0 && <DropdownMenuSeparator />}");
    expect(shell).toContain("destructive={i.destructive}");
  });
  it("people: avatar with the name beside it", () => {
    expect(shell).toContain("export function PersonChip(");
    expect(src("src/components/board/cells.tsx")).toContain("withNames ? (");
  });
  it("selects in the footer use 16px text (no zoom on iPhone)", () => {
    expect(shell).toContain("absolute inset-0 cursor-pointer text-base opacity-0");
  });
});

describe("Ticket", () => {
  it("phones: Reply / Status / Assign (or Take it) at the bottom; Reply goes straight to the box", () => {
    expect(ticket).toContain('<StickyActions label="Ticket actions">');
    expect(ticket).toContain('{statusSelect("Status")}');
    expect(ticket).toContain('assignSelect("Assign")');
    expect(ticket).toContain("box.focus({ preventScroll: true });");
  });
  it("one status (header badge), the resolve flow unchanged, sections to jump to", () => {
    expect(ticket).toContain('if (status === "resolved" && canTellClosed) {');
    expect(ticket).toContain('{ id: "ticket-conversation", label: "Conversation"');
    expect(ticket).toContain('{ id: "ticket-visits", label: "Visits", count: visitCount }');
  });
  it("Delete only in More (manager, type-to-confirm), not beside the composer", () => {
    expect(ticket).toContain('label: "Delete ticket…"');
    expect(ticket).toContain("typeToConfirm: ticketRef(ticket.number)");
    expect(ticket).not.toContain("<Trash2 aria-hidden /> Delete ticket");
  });
});

describe("Task (project)", () => {
  it("Start → Done (→ Reopen) and Reassign for people who can change tasks; technicians get Comment as the main action", () => {
    // The database lets only project managers change a task (app.can_edit_tasks) — same as My Tasks.
    expect(task).toContain("const canAct = realPerms.canEdit;");
    expect(task).toContain("!/\\bnot\\b/i.test(l.name)");
    expect(task).toContain('variant={canAct ? "outline" : "default"} onClick={goComment}');
    expect(task).toContain('<StickyActions inSheet label="Task actions" className="-bottom-10">');
    expect(task).toContain("<Play aria-hidden /> Start");
    expect(task).toContain("<RotateCcw aria-hidden /> Reopen");
    expect(task).toContain("<UserRound aria-hidden /> Reassign");
  });
  it("Insert / Move / Duplicate / Copy / Variation in More; Delete last, red, still confirmed", () => {
    for (const k of ['key: "above"', 'key: "duplicate"', 'key: "copy"', 'key: "variation"']) expect(task).toContain(k);
    expect(task).toContain('label: "Delete task…"');
    expect(task).toContain("An administrator can restore it from the Recycle bin for 30 days.");
    expect(task).not.toContain("<Trash2 aria-hidden /> Delete task");
  });
  it("status, owners and due are in the header, not repeated in the fields", () => {
    expect(task).toContain('{ key: "owner", icon: UserRound, label: "Owners", value: <OwnerPicker task={task} withNames /> }');
    expect(task).not.toContain('<Field label="Status">');
    expect(task).not.toContain('<Field label="Owners">');
    expect(task).not.toContain('<Field label="Due">');
  });
});

describe("General task", () => {
  it("Start / Done / Reopen, Comment, Reassign; Delete in More", () => {
    expect(general).toContain('<StickyActions inSheet label="Task actions" className="-bottom-6">');
    expect(general).toContain('onClick={() => void saveStatus("working")} data-primary-action');
    expect(general).toContain('label: "Delete task…"');
    expect(general).not.toContain("<Trash2 aria-hidden /> Delete task");
  });
});

describe("Project and Daily Update", () => {
  it("project header: code, name, status/health, client, dates, managed by (name), crew; + Update (Prompt 11)", () => {
    expect(project).toContain('label: "Managed by"');
    expect(project).toContain("<PersonChip name={fullName(lead)}");
    expect(project).toContain("<Plus aria-hidden /> Update");
    expect(src("src/app/(app)/projects/[projectId]/layout.tsx")).toContain("<ProjectHeader canPost={canPost} />");
  });
  it("Daily Update: Post update stays at the bottom on phones", () => {
    const f = src("src/components/diary/daily-update-form.tsx");
    expect(f).toContain('<StickyActions label="Post the update">');
    expect(f).toContain('<Button type="submit" size="lg" disabled={saving || processing > 0} data-primary-action className="flex-1">');
  });
});
