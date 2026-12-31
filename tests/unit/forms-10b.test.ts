import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { viewportBox } from "@/components/forms/use-visual-viewport";
import { materialFormErrors } from "@/lib/validation/material-form";

// Prompt 10B: the same form pattern everywhere, keyboard-safe, no accidental loss.
const src = (f: string) => readFileSync(f, "utf8");
const sheet = src("src/components/forms/form-sheet.tsx");
const field = src("src/components/forms/field.tsx");
const picker = src("src/components/forms/search-picker.tsx");
const booking = src("src/components/aftersales/booking-dialog.tsx");
const maint = src("src/components/aftersales/maint-plan-dialog.tsx");
const daily = src("src/components/diary/daily-update-form.tsx");
const material = src("src/components/materials/material-form.tsx");

describe("keyboard-safe sheets", () => {
  it("viewportBox: how much the keyboard covers", () => {
    expect(viewportBox(844, null)).toEqual({ height: 844, offsetTop: 0, keyboard: 0 });
    expect(viewportBox(844, { height: 844, offsetTop: 0 })).toEqual({ height: 844, offsetTop: 0, keyboard: 0 });
    // iPhone keyboard open: 508px visible, page not scrolled.
    expect(viewportBox(844, { height: 508, offsetTop: 0 }).keyboard).toBe(336);
    // …and the page scrolled up by the browser: the covered part is what's below the visible part.
    expect(viewportBox(844, { height: 508, offsetTop: 120 }).keyboard).toBe(216);
  });
  it("the form sheet sits on the keyboard and is never taller than what's visible; the field typed in stays in view", () => {
    expect(sheet).toContain('"--vv-bottom": `${vv.keyboard}px`');
    expect(sheet).toContain("bottom-[var(--vv-bottom,0px)]");
    expect(sheet).toContain('el.scrollIntoView({ block: "nearest" })');
  });
  it("pickers: search at the top on phones (whatever the list's length), list ends at the keyboard", () => {
    expect(picker).toContain("top-[var(--vv-top,3rem)] h-[var(--vv-h,calc(100dvh-3rem))]");
    expect(picker).toContain('"--vv-h": `${Math.round(vv.height - 48)}px`');
    // The search box comes before the list in the sheet.
    expect(picker.indexOf("data-picker-search")).toBeLessThan(picker.indexOf('role="listbox"'));
  });
});

describe("no accidental loss", () => {
  it("outside tap/focus never closes; Esc / × / Cancel ask first when something was entered", () => {
    expect(sheet).toContain("onFocusOutside={(e) => e.preventDefault()}");
    expect(sheet).toContain("onPointerDownOutside={(e) => {");
    expect(sheet).toContain("if (dirty) setConfirming(true);");
    expect(sheet).toContain("Discard what you&apos;ve entered?");
    expect(sheet).toContain("Keep editing");
    expect(sheet).toContain("export function SheetCancel(");
    expect(sheet).toContain("data-sheet-close");
  });
  it("Esc on an open list (e.g. the product list) closes only that list", () => {
    expect(sheet).toContain('el.getAttribute("role") === "combobox" && el.getAttribute("aria-expanded") === "true") || !!el.closest("[data-list-open]")');
    expect(sheet).toContain("if (inOpenList()) return;");
    const product = src("src/components/materials/product-picker.tsx");
    expect(product).toContain('if (e.key === "Escape" && showList)');
    expect(product).toContain("data-product-close");
    expect(picker).toContain("onEscapeKeyDown={(e) => e.stopPropagation()}");
  });
  it("every sheet form says when it's dirty and uses SheetCancel", () => {
    for (const f of [
      "src/components/projects/new-project-sheet.tsx",
      "src/components/my-tasks/new-task-sheet.tsx",
      "src/components/aftersales/new-ticket-dialog.tsx",
      "src/components/materials/material-form.tsx",
      "src/components/aftersales/booking-dialog.tsx",
      "src/components/aftersales/maint-plan-dialog.tsx",
    ]) {
      const s = src(f);
      expect(s, f).toContain("dirty={dirty}");
      expect(s, f).toContain("<SheetCancel />");
      expect(s, f).toContain("useValidation(");
    }
  });
});

describe("validation on blur and on submit", () => {
  it("shown after Create, or after typing in a field and leaving it; worked out from the values", () => {
    expect(field).toContain("export function useValidation(");
    expect(field).toContain("submitted || touched[key]");
    expect(field).toContain("onInput={() => (typed.current = true)}");
    expect(field).toContain("export function useDirty(");
  });
  it("messages read the same way (no full stops)", () => {
    const e = materialFormErrors({ needProject: true, projectId: "", items: [{ name: "x", quantity: "" }] });
    for (const m of Object.values(e)) expect(m.endsWith(".")).toBe(false);
    for (const s of [daily, booking, maint]) expect(s).not.toMatch(/errors\.\w+ = "[^"]*\."/);
  });
});

describe("Visit booking and Maintenance plan use the form pattern", () => {
  it("booking: sheet, required ticket/plan + date + time, searchable target and people, extras folded", () => {
    expect(booking).toContain("<FormSheet");
    expect(booking).not.toContain("<Dialog");
    expect(booking).toContain('label="Ticket or maintenance plan" required');
    expect(booking).toContain('label="Date" required');
    expect(booking).toContain('label="Time" required');
    expect(booking).toContain("<MultiSearchPicker");
    expect(booking).toContain('recentKey="book-targets"');
    expect(booking).toContain("<MoreOptions");
  });
  it("maintenance plan: sheet, required name + customer, searchable site / technician / project, extras folded", () => {
    expect(maint).toContain("<FormSheet");
    expect(maint).not.toContain("<Dialog");
    expect(maint).toContain('label="Name" required');
    expect(maint).toContain('label="Customer" required');
    expect(maint).toContain('title="Which site?"');
    expect(maint).toContain('title="Which project?"');
    expect(maint).toContain("<MoreOptions");
  });
});

describe("Daily Update", () => {
  it("Project and What did you do are marked required; project is searchable with Other job pinned", () => {
    expect(daily).toContain('<Field id="d-project" label="Project" required');
    expect(daily).toContain('<Field id="d-work" label="What did you do?" required');
    expect(daily).toContain('pinned={[{ id: OTHER, label: "Other job (not a project)"');
    // The project is a searchable picker (units in Materials needed are a short list, a select is fine there).
    const projectField = daily.slice(daily.indexOf('<Field id="d-project"'), daily.indexOf("</Field>", daily.indexOf('<Field id="d-project"')));
    expect(projectField).toContain("<SearchPicker");
    expect(projectField).not.toContain("<NativeSelect");
    expect(picker).toContain("pinned?: PickItem[]");
  });
});

describe("recents, footer, loading", () => {
  it("Recent is labelled wherever recents are listed first; hints don't promise it", () => {
    expect(picker).toContain('data-picker-group="recent"');
    expect(src("src/components/aftersales/customer-picker.tsx")).toContain('data-picker-group="recent"');
    expect(src("src/components/materials/product-picker.tsx")).toContain("Recent");
    for (const f of ["src/components/projects/new-project-sheet.tsx", "src/components/my-tasks/new-task-sheet.tsx", "src/components/aftersales/new-ticket-dialog.tsx"]) {
      expect(src(f)).not.toContain("Recent picks come first");
    }
  });
  it("material footer: one row on phones with short labels; picker lists have a close ×", () => {
    expect(sheet).toContain('className="flex flex-nowrap items-center justify-end gap-2');
    expect(material).toContain('<span className="md:hidden">Send &amp; next</span>');
    expect(material).toContain('aria-label="Send & add another"');
    expect(picker).toContain("data-picker-close");
  });
  it("forms show their frame while loading", () => {
    expect(sheet).toContain("export function FormSheetSkeleton(");
    expect(src("src/app/(app)/projects/new/loading.tsx")).toContain("<FormSheetSkeleton");
    expect(src("src/components/materials/materials-view.tsx")).toContain('<FormSheetSkeleton title="New material request" />');
  });
});
