import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addDaysISO } from "@/components/forms/quick-date";
import { searchItems, withRecent } from "@/lib/recents";
import { fieldErrors } from "@/lib/validation/field-errors";
import { materialFormErrors } from "@/lib/validation/material-form";
import { createProjectSchema } from "@/lib/validation/projects";
import { generalTaskCreateSchema } from "@/lib/validation/general-tasks";
import { newTicketSchema } from "@/lib/validation/aftersales";
import { createActions } from "@/components/layout/nav-items";

// Prompt 10: one create pattern, searchable pickers with recents, inline validation.
const src = (f: string) => readFileSync(f, "utf8");
const sheet = src("src/components/forms/form-sheet.tsx");
const picker = src("src/components/forms/search-picker.tsx");
const field = src("src/components/forms/field.tsx");
const project = src("src/components/projects/new-project-sheet.tsx");
const task = src("src/components/my-tasks/new-task-sheet.tsx");
const ticket = src("src/components/aftersales/new-ticket-dialog.tsx");
const material = src("src/components/materials/material-form.tsx");

describe("recent first", () => {
  it("withRecent: newest first, no repeats, capped", () => {
    expect(withRecent(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(withRecent(["a", "b"], ["c", "a"])).toEqual(["c", "a", "b"]);
    expect(withRecent(["a", "b", "c"], "d", 3)).toEqual(["d", "a", "b"]);
    expect(withRecent([], "")).toEqual([]);
  });
  const items = [
    { id: "1", label: "Tina Borg", sub: "Technician" },
    { id: "2", label: "Mark Vella", sub: "Manager" },
    { id: "3", label: "Ada Camilleri", sub: "Admin", keywords: "ada@example.com" },
    { id: "4", label: "Martina Zammit", sub: "Technician" },
  ];
  it("no search: recents (in order, unknown ids skipped), then the rest A–Z", () => {
    const r = searchItems(items, "", ["4", "gone", "2"]);
    expect(r.recent.map((i) => i.id)).toEqual(["4", "2"]);
    expect(r.rest.map((i) => i.label)).toEqual(["Ada Camilleri", "Tina Borg"]);
  });
  it("search: every word, across name / sub-line / keywords; names starting with it first", () => {
    expect(searchItems(items, "mar", ["1"]).rest.map((i) => i.id)).toEqual(["2", "4"]);
    expect(searchItems(items, "tina", []).rest.map((i) => i.id)).toEqual(["1", "4"]);
    expect(searchItems(items, "tech borg", []).rest.map((i) => i.id)).toEqual(["1"]);
    expect(searchItems(items, "example.com", []).rest.map((i) => i.id)).toEqual(["3"]);
    expect(searchItems(items, "zzz", []).rest).toEqual([]);
    expect(searchItems(items, "mar", ["2"]).recent).toEqual([]);
  });
});

describe("dates", () => {
  it("addDaysISO crosses months, years and leap days", () => {
    expect(addDaysISO("2027-01-31", 1)).toBe("2027-02-01");
    expect(addDaysISO("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysISO("2028-02-28", 1)).toBe("2028-02-29");
  });
  it("Today / Tomorrow / No date chips, plus another day", () => {
    const q = src("src/components/forms/quick-date.tsx");
    expect(q).toContain('{ v: today, label: "Today" }');
    expect(q).toContain('{ v: tomorrow, label: "Tomorrow" }');
    expect(q).toContain('type="date"');
    expect(q).toContain("aria-pressed");
  });
});

describe("validation messages beside the field", () => {
  it("field errors keyed by path, first message wins", () => {
    const r = createProjectSchema.safeParse({ name: "", start_date: "2027-02-10", end_date: "2027-02-01", status: "active", color: "#2d57a3", member_ids: [] });
    expect(r.success).toBe(false);
    const e = fieldErrors(r.error!);
    expect(e.name).toBe("Give the project a name");
    expect(e.end_date).toBe("End date must be after the start date");
  });
  it("general task needs someone; ticket needs a subject", () => {
    expect(fieldErrors(generalTaskCreateSchema.safeParse({ title: "x", assignee_ids: [] }).error!).assignee_ids).toBe("Choose who should do it");
    expect(fieldErrors(newTicketSchema.safeParse({ subject: " ", priority: "normal", category_id: null, customer_id: null, contact_id: null, site_id: null, assigned_to: null }).error!).subject).toBe("Write a short subject");
  });
  it("material form: project, at least one item, each half-filled row says what's missing", () => {
    expect(materialFormErrors({ needProject: true, projectId: "", items: [{ name: "", quantity: "" }] })).toEqual({ project: "Choose the project it's for", items: "Add at least one item — what it is and how many" });
    expect(materialFormErrors({ needProject: false, projectId: "", items: [{ name: "Plasterboard", quantity: "4" }, { name: "", quantity: "" }, { name: "", quantity: "2" }, { name: "Screws", quantity: "0" }, { name: "Tape", quantity: "" }] })).toEqual({
      "items.2.name": "Say what the item is",
      "items.3.quantity": "The quantity must be more than 0",
      "items.4.quantity": "Enter how many",
    });
  });
  it("Field: red * + screen-reader 'required', error linked to the control, first error focused (opening More options)", () => {
    expect(field).toContain('<span className="sr-only"> (required)</span>');
    expect(field).toContain('"aria-invalid": error ? true : undefined');
    expect(field).toContain("`${id}-error`");
    expect(field).toContain("if (fold && !fold.open) fold.open = true;");
  });
});

describe("one create pattern", () => {
  it("bottom sheet on phones, centred window on computers, footer always on screen", () => {
    expect(sheet).toContain("inset-x-0 bottom-[var(--vv-bottom,0px)] max-h-[min(94dvh,var(--vv-max,94dvh))] rounded-t-2xl");
    expect(sheet).toContain("md:left-1/2 md:top-1/2");
    expect(sheet).toContain("overflow-y-auto");
    expect(sheet).toContain("shrink-0 border-t bg-card");
    expect(sheet).toContain("env(safe-area-inset-bottom)");
    // A stray tap outside doesn't throw away what was typed; nor does closing while saving.
    expect(sheet).toContain("onFocusOutside={(e) => e.preventDefault()}");
    expect(sheet).toContain("onPointerDownOutside={(e) => {");
    expect(sheet).toContain("if (busy) return;");
    // A portalled picker's form (quick-add customer) doesn't submit the outer form.
    expect(sheet).toContain("if (e.target !== e.currentTarget) return;");
  });
  it("every create form uses it, with a submit in the footer", () => {
    for (const f of [project, task, ticket, material]) {
      expect(f).toContain("<FormSheet");
      expect(f).toContain("<SheetSubmit");
      expect(f).toContain("v.check()");
    }
    expect(src("src/app/(app)/projects/new/page.tsx")).toContain("<NewProjectSheet");
  });
});

describe("pickers instead of long dropdowns", () => {
  it("SearchPicker: search box, Recent group, keyboard, add-new, bottom sheet on phones", () => {
    expect(picker).toContain("export function SearchPicker(");
    expect(picker).toContain("export function MultiSearchPicker(");
    expect(picker).toContain("export function SearchPickerButton(");
    expect(picker).toContain('data-picker-group="recent"');
    expect(picker).toContain('e.key === "ArrowDown"');
    expect(picker).toContain("addNew.onAdd(q.trim())");
    expect(picker).toContain("inset-x-0 top-[var(--vv-top,3rem)] h-[var(--vv-h,calc(100dvh-3rem))]");
  });
  it("New project: starts today, searchable customer + members, advanced folded away", () => {
    expect(project).toContain("useState(todayISO())");
    expect(project).toContain('recentKey="customers"');
    expect(project).toContain("<MultiSearchPicker");
    expect(project).toContain("<MoreOptions");
    expect(project).not.toContain("<NativeSelect");
  });
  it("New task: assignee search with recents, Today / Tomorrow / No date, project inherited", () => {
    expect(task).toContain('recentKey="people"');
    expect(task).toContain("<QuickDate");
    expect(task).toContain("initialProject");
    expect(createActions({ role: "manager", aftersales: false } as never, { pathname: "/projects/20000000-0000-4000-8000-000000000001/board" }).find((a) => a.key === "task")?.href).toBe("/my-tasks?general=new&project=20000000-0000-4000-8000-000000000001");
    expect(createActions({ role: "manager", aftersales: false } as never, { pathname: "/home" }).find((a) => a.key === "task")?.href).toBe("/my-tasks?general=new");
  });
  it("New ticket: subject required, searchable site and assignee, photos uploaded after it's opened", () => {
    expect(ticket).toContain('id="nt-subject" label="Subject" required');
    expect(ticket).toContain('title="Which site?"');
    expect(ticket).toContain('recentKey="people"');
    expect(ticket).toContain("uploadTicketFile(res.data!.id, f, null)");
    expect(src("src/app/(app)/aftersales/actions.ts")).toContain("data: { number: data.number, id: data.id }");
  });
  it("Material: project search, recent products, needed-by chips, deliver to, Send & add another", () => {
    expect(material).toContain('recentKey="projects"');
    expect(material).toContain("<QuickDate");
    expect(material).toContain('label="Deliver to / notes"');
    expect(material).toContain("Send &amp; add another");
    expect(material).not.toContain("<Dialog");
    expect(src("src/components/materials/product-picker.tsx")).toContain('pushRecent("products", p.id)');
  });
  it("ticket Assign, project members and maintenance technician are searchable too", () => {
    expect(src("src/components/aftersales/ticket-view.tsx")).toContain("<SearchPickerButton");
    expect(src("src/components/projects/project-settings.tsx")).toContain('title="Add someone to the project"');
    expect(src("src/components/aftersales/maint-plan-dialog.tsx")).toContain('title={kind === "renewal" ? "Who looks after it?" : "Which technician?"}');
  });
});
