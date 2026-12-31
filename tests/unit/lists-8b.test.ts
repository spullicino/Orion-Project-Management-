import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GAVE_VIEWS, MAINT_SORTS, PROJECT_SORTS, TASK_SORTS, TICKET_SORTS, MATERIAL_SORTS } from "@/lib/list-views";

// Prompt 8B: list fixes (Scott's live review of 176934d).
const src = (f: string) => readFileSync(f, "utf8");
const browser = src("src/components/aftersales/tickets-browser.tsx");
const controls = src("src/components/lists/list-controls.tsx");

describe("1. resolved / closed tickets are never changed from the list", () => {
  it("bulk leaves them out, says how many, and asks first when any are ticked (and from 10)", () => {
    expect(browser).toContain("const closedPicked = pickedRows.filter((t) => !quickStatus(t.status));");
    expect(browser).toContain("const ids = pickedRows.filter((t) => quickStatus(t.status)).map((t) => t.id);");
    expect(browser).toContain('resolved or closed ticket")} will be left as');
    expect(browser).toContain("(ids.length >= CONFIRM_FROM || closedPicked.length > 0) && !(await confirm(");
    expect(browser).toContain("resolved / closed — won&apos;t change");
  });
  it("their rows show priority and assignee as text (no inline selects)", () => {
    expect(browser).toContain('data-readonly="priority"');
    expect(browser).toContain('data-readonly="assignee"');
  });
  it("the server refuses them too (only open statuses are updated); Undo still sends each ticket's old values", () => {
    const a = src("src/app/(app)/aftersales/actions.ts");
    expect(a).toContain('.eq("id", c.id).in("status", ["new", "assigned", "in_progress", "waiting"])');
    expect(browser).toContain("const undo: TicketChange[] = before.map((t) => ({ id: t.id, patch:");
  });
});

describe("2. tab strips on phones", () => {
  it("a fade on each side with more to see; the chosen tab is scrolled into view (deep links too)", () => {
    expect(controls).toContain('data-scroll-fade="left"');
    expect(controls).toContain('data-scroll-fade="right"');
    expect(controls).toContain("querySelector<HTMLElement>('[aria-selected=\"true\"], [aria-current=\"page\"]')");
    expect(controls).toContain("}, [current]);");
    expect(controls).toContain('<ScrollRow label={label} role="tablist" current={current}>');
  });
});

describe("3. Back steps through list states", () => {
  it("client lists push history (no step when nothing changed); Tickets pushes too", () => {
    expect(controls).toContain('window.history.pushState(null, "", qs ? `${pathname}?${qs}` : pathname);');
    expect(controls).toContain("if (qs === now) return;");
    expect(controls).toContain("router.push(next ? `${pathname}?${next}` : pathname, { scroll: false });");
  });
  it("search: filters at once, one history step after a pause, and Back puts the box back", () => {
    expect(controls).toContain("export const SEARCH_DEBOUNCE_MS = 400;");
    expect(controls).toContain("if (value !== sent.current) {");
    for (const f of ["src/components/projects/projects-browser.tsx", "src/components/aftersales/maintenance-view.tsx", "src/components/aftersales/customers-view.tsx"]) expect(src(f), f).toContain("search.text.trim().toLowerCase()");
  });
});

describe("4. Tasks I gave", () => {
  it("in the address (?tab=gave), with its own subtitle, views, sort and filter", () => {
    expect(GAVE_VIEWS.map((v) => v.key)).toEqual(["open", "done", "all"]);
    const v = src("src/components/my-tasks/my-tasks-view.tsx");
    expect(v).toContain('params.get("tab") === "gave"');
    expect(v).toContain('href={t.v === "gave" ? "/my-tasks?tab=gave" : "/my-tasks"}');
    expect(v).toContain('<ViewTabs label="Which tasks you gave"');
    expect(src("src/app/(app)/my-tasks/page.tsx")).toContain('description={gaveTab ? "General tasks you gave to colleagues');
  });
});

describe("5–6. controls, chips and labels", () => {
  it("the Filters number is the chips (sort is a removable chip); Clear all shows from 1 chip and folds the panel", () => {
    expect(controls).toContain("label: `Sorted: ${options.find((o) => o.key === value)?.label ?? value}`");
    expect(controls).toContain("{chips.length > 0 && onClearAll && (");
    expect(controls).toContain("if (activeCount === 0 && before.current > 0) setOpen(false);");
    for (const f of ["src/components/aftersales/tickets-browser.tsx", "src/components/projects/projects-browser.tsx", "src/components/aftersales/maintenance-view.tsx", "src/components/materials/materials-view.tsx", "src/components/my-tasks/my-tasks-view.tsx", "src/components/aftersales/customers-view.tsx"]) {
      expect(src(f), f).toMatch(/activeCount=\{(chips|gaveChips)\.length\}/);
      expect(src(f), f).toContain("sortChip(");
    }
  });
  it("search + Filters on one row where there's a search", () => {
    for (const f of ["src/components/projects/projects-browser.tsx", "src/components/aftersales/customers-view.tsx", "src/components/aftersales/maintenance-view.tsx", "src/components/aftersales/tickets-browser.tsx"]) expect(src(f), f).toMatch(/<FilterBar[\s\S]*?search=\{/);
  });
  it("Templates tab has a number; sort labels short enough not to cut off", () => {
    expect(src("src/components/projects/projects-browser.tsx")).toContain('{ key: "templates", label: "Templates", count: templateList.length }');
    for (const o of [...TICKET_SORTS, ...TASK_SORTS, ...MATERIAL_SORTS, ...PROJECT_SORTS, ...MAINT_SORTS]) expect(`Sort: ${o.label}`.length, o.label).toBeLessThanOrEqual(22);
  });
  it("Today's Blockers / At risk say they're the headlines, and link to the full Needs attention list", () => {
    const t = src("src/components/today/team-day.tsx");
    expect(t).toContain("Headlines only · full list in Needs attention →");
    expect(t.match(/aside: toAttention/g)!.length).toBe(2);
  });
});
