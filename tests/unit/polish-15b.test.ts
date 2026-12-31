import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { countOf, noMatch } from "@/lib/empty-copy";
import { dueLabel } from "@/lib/maintenance";
import { slaInfo } from "@/lib/aftersales";
import { extraCode, formatDate } from "@/lib/utils";
import { railLabel } from "@/components/layout/nav-items";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (p: string) => readFileSync(p, "utf8");

describe("15B · no match: echo the search, say what's still there, offer to clear", () => {
  it("echoes the query and counts the rest", () => {
    expect(noMatch({ noun: "products", query: "  zzz ", total: 131 })).toEqual({
      title: "No products match “zzz”",
      description: "0 of 131 products — the rest are still there.",
      clearLabel: "Clear search",
      alsoClearAll: false,
    });
  });
  it("names other filters and offers Clear all filters as well", () => {
    const n = noMatch({ noun: "plans", query: "boiler", filters: ["Type: Renewal"], total: 12, list: "Overdue" });
    expect(n.title).toBe("No plans match “boiler”");
    expect(n.description).toBe("0 of 12 plans in “Overdue” — the rest are still there. Also filtered by Type: Renewal.");
    expect(n.alsoClearAll).toBe(true);
  });
  it("without a search it's about the filters", () => {
    const n = noMatch({ noun: "requests", filters: ["Urgent only"], total: 1, list: "Open" });
    expect(n.title).toBe("No requests match these filters");
    expect(n.description).toBe("0 of 1 request in “Open” — the rest are still there. Filters on: Urgent only.");
    expect(n.clearLabel).toBe("Clear filters");
  });
  it("0 of 131 products", () => {
    expect(countOf(0, 131, "products", true)).toBe("0 of 131 products");
    expect(countOf(131, 131, "products", true)).toBe("131 products");
    expect(countOf(1, 1, "products", false)).toBe("1 product");
  });
  it("Maintenance and Products use it, with the search box ×", () => {
    for (const f of ["src/components/aftersales/maintenance-view.tsx", "src/components/products/products-view.tsx"]) {
      const s = src(f);
      expect(s).toContain("noMatch({");
      expect(s).toContain("<SearchBox");
    }
    expect(src("src/components/products/products-view.tsx")).toContain("<ActiveFilters");
    // Phones grouped by due date: a search with no results says so once (not "Nothing overdue 👍").
    expect(src("src/components/aftersales/maintenance-view.tsx")).toContain(") : searching && !active.length ? (");
  });
  it("the search box × is a full 44px and keeps focus", () => {
    const s = src("src/components/lists/list-controls.tsx");
    expect(s).toMatch(/onMouseDown=\{keepFocus\} onClick=\{onClear\} aria-label="Clear search"[^>]*size-11/);
    for (const f of ["src/components/projects/projects-browser.tsx", "src/components/aftersales/tickets-browser.tsx", "src/components/aftersales/customers-view.tsx"]) expect(src(f)).toContain("<SearchBox");
  });
});

describe("15B · Materials empty is accurate", () => {
  const s = src("src/components/materials/materials-view.tsx");
  it("'match these filters' only when the tab has requests without them", () => {
    expect(s).toContain("if (filterLabels.length && inTab > 0)");
  });
  it("See all requests says how many and clears the filters too", () => {
    expect(s).toContain('label: `See all requests (${list.length})`, onClick: () => setUrl({ show: "all", project: null, urgent: null })');
  });
});

describe("15B · tab numbers are labelled when filtered", () => {
  const s = src("src/components/lists/list-controls.tsx");
  it("a line under the tabs, and 'x of y' on hover / for screen readers", () => {
    expect(s).toContain("Tab numbers count only what matches your search and filters.");
    expect(s).toContain("match your search and filters`");
  });
  it.each([
    ["src/components/aftersales/maintenance-view.tsx", "filtered={searching}"],
    ["src/components/materials/materials-view.tsx", "filtered={!!projectFilter || urgentOnly}"],
    ["src/components/my-tasks/my-tasks-view.tsx", "filtered={!!projectFilter || !!kindFilter}"],
    ["src/components/aftersales/tickets-browser.tsx", "filtered={filtersOn > 0}"],
  ])("%s", (f, needle) => expect(src(f)).toContain(needle));
});

describe("15B · loading", () => {
  it("Products has its own loading screen", () => {
    expect(src("src/app/(app)/products/loading.tsx")).toContain("ProductsSkeleton");
    expect(src("src/components/ui/page-skeletons.tsx")).toContain('label="Loading products"');
  });
  it("Projects loading follows the Cards / List choice on this device", () => {
    const s = src("src/app/(app)/projects/loading.tsx");
    expect(s).toContain("useSyncExternalStore(subscribeLayout, readLayout");
    expect(s).toContain('"projects-list"');
  });
});

describe("15B · metadata", () => {
  it("dates carry the year, in words", () => {
    expect(formatDate("2027-01-05")).toBe("5 Jan 2027");
    expect(formatDate("2026-12-31T23:30:00Z")).toBe("1 Jan 2027");
  });
  it("a code isn't repeated when the name has it", () => {
    expect(extraCode("VAL-001 Valletta fit-out", "VAL-001")).toBeNull();
    expect(extraCode("Valletta fit-out", "VAL-001")).toBe("VAL-001");
    expect(extraCode("Adaptor X00001", "x00001")).toBeNull();
    expect(extraCode("Anything", "  ")).toBeNull();
  });
  it("overdue reads 'overdue by …' everywhere", () => {
    expect(dueLabel("2026-12-28", "2026-12-31")).toBe("Overdue by 3 days");
    expect(dueLabel("2026-12-30", "2026-12-31")).toBe("Overdue by 1 day");
    const now = Date.parse("2026-12-31T12:00:00Z");
    const at = (h: number) => new Date(now + h * 3_600_000).toISOString();
    expect(slaInfo({ status: "open", first_response_at: null, first_response_due: at(-2), resolve_due: at(20), paused_since: null } as never, now)?.label).toBe("Reply overdue by 2 h");
    expect(slaInfo({ status: "open", first_response_at: at(-30), first_response_due: at(-40), resolve_due: at(-72), paused_since: null } as never, now)?.label).toBe("Fix overdue by 3 days");
    expect(src("src/components/projects/projects-browser.tsx")).toContain('{p.overdue_count === 1 ? "task" : "tasks"} overdue');
  });
  it("Maintenance explains Plan / Due / Given to, and says 'Not given to anyone'", () => {
    const s = src("src/components/aftersales/maintenance-view.tsx");
    expect(s).toContain("data-maint-legend");
    expect(s).not.toContain('{p.assigned_name ?? "Nobody"}');
  });
  it("project health on phones is a warning sign, not just a dot", () => {
    expect(src("src/components/projects/projects-browser.tsx")).not.toMatch(/size-2\.5 shrink-0 rounded-full sm:hidden/);
  });
});

describe("15B · hit areas", () => {
  const css = src("src/app/globals.css");
  it("a 44px invisible hit area utility, used by switches and filter chips", () => {
    expect(css).toContain("@utility hit-44");
    expect(css).toContain("top: min(0px, calc((100% - 44px) / 2));");
    expect(src("src/components/ui/switch.tsx")).toContain("hit-44");
    expect(src("src/components/ui/switch.tsx")).not.toContain("after:-inset-2");
    expect(src("src/components/lists/list-controls.tsx").match(/className="hit-44 /g)?.length).toBe(2);
  });
  it("chips and tabs stay 44px on tablets", () => {
    for (const f of ["src/components/lists/list-controls.tsx", "src/components/ui/filter-chips.tsx", "src/components/work/facet-chips.tsx"]) expect(src(f)).not.toMatch(/md:h-(8|9)\b/);
  });
  it("inline links get vertical padding", () => {
    expect(css).toMatch(/> a\[href\]:not\(\[class\*="flex"\]\)[^{]*\{\s*padding-block: 0\.875rem;/);
  });
  it("Product Edit / Retire have words on wider screens", () => {
    const s = src("src/components/products/products-view.tsx");
    expect(s).toContain('<span className="hidden sm:inline">Edit</span>');
    expect(s).toContain('{p.active ? "Retire" : "Bring back"}');
  });
  it("the collapsed menu shows short names on wide screens", () => {
    expect(railLabel("Material requests")).toBe("Materials");
    expect(railLabel("Projects")).toBe("Projects");
    expect(src("src/components/layout/sidebar.tsx")).toContain("data-rail-label");
  });
});

describe("15B · release notes", () => {
  it("What's new leads with it", () => {
    const i = WHATS_NEW.findIndex((e) => e.id === "2027-01-21-polish-fixes");
    expect(i).toBeGreaterThanOrEqual(0);
    expect(WHATS_NEW[i + 1].id).toBe("2027-01-20-polish");
  });
});
