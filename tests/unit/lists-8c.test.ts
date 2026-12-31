import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Prompt 8C: list blockers (Scott's live review of 93662c9).
const src = (f: string) => readFileSync(f, "utf8");
const controls = src("src/components/lists/list-controls.tsx");
const tickets = src("src/components/aftersales/tickets-browser.tsx");

describe("1. Aftersales: Clear all and chip × change the address, list and counts", () => {
  it("each change builds on the last address asked for, not an older render's", () => {
    expect(controls).toContain("const next = apply(intended.current, patch);");
    expect(controls).not.toContain("const next = apply(qs, patch);");
  });
  it("a change that didn't land is asked for again once loading ends; Back / Forward win", () => {
    expect(controls).toContain("if (pending || url === intended.current) return;");
    expect(controls).toContain("go(intended.current);");
    expect(controls).toContain('window.addEventListener("popstate", onPop);');
  });
  it("chips, Clear all and the search × don't take focus, so the search box can't send its text mid-click", () => {
    expect(controls).toContain("const keepFocus = (e: React.MouseEvent) => e.preventDefault();");
    expect(controls.match(/onMouseDown=\{keepFocus\}/g)!.length).toBe(3);
  });
  it("Clear all empties the box and clears every ticket filter in one step", () => {
    expect(tickets).toContain("search.reset();\n          set({ q: null, category: null, priority: null, customer: null, who: null, sort: null });");
  });
  it("while the list catches up it says Updating… instead of an old count", () => {
    expect(tickets).toContain("pending={pending}");
    expect(controls).toContain("data-list-loading");
    expect(controls).toContain("data-result-count={pending ? undefined : count}");
  });
});

describe("2. Tasks I gave: the count and list are the chosen view", () => {
  it("Still open with nothing open shows 0 tasks and an empty state", () => {
    const v = src("src/components/my-tasks/my-tasks-view.tsx");
    expect(v).toContain('(gaveView === "all" || (gaveView === "done" ? !!t.completed_at : !t.completed_at))');
    expect(v).toContain("{gaveShown.length === 0 && (");
    expect(v).toContain("Nothing still open — everything you gave is done");
  });
});

describe("3. Phone tab strips: a visible sign on each side with more", () => {
  it("fade + round arrow per side (tap to scroll), gone at the ends", () => {
    expect(controls).toContain('{(["left", "right"] as const).map((side) =>');
    expect(controls).toContain("more[side] ? (");
    expect(controls).toContain("ref.current?.scrollBy(");
    expect(controls).toContain("<ChevronRight");
  });
  it("the chosen tab is brought clear of the arrows, not just on screen", () => {
    expect(controls).toContain("const FADE_PX = 64;");
    expect(controls).toContain("left < el.scrollLeft + edgeL || left + on.offsetWidth > el.scrollLeft + el.clientWidth - edgeR");
  });
});

describe("4. small fixes", () => {
  it("short search placeholders (detail in the title); Clear all doesn't wrap", () => {
    expect(tickets).toContain('placeholder="Search tickets"');
    expect(src("src/components/projects/projects-browser.tsx")).toContain('placeholder="Search projects"');
    expect(src("src/components/aftersales/maintenance-view.tsx")).toContain('placeholder="Search plans"');
    expect(src("src/components/aftersales/customers-view.tsx")).toContain('placeholder="Search clients"');
    expect(controls).toContain("shrink-0 items-center whitespace-nowrap px-2");
  });
  it("Materials: grouping works with any sort (sorted inside each project)", () => {
    const m = src("src/components/materials/materials-view.tsx");
    expect(m).toContain("const grouped = !projectId && groupOn && !projectFilter;");
    expect(m).toContain("(sorted inside each)");
  });
  it("Templates count reads templates", () => {
    expect(src("src/components/projects/projects-browser.tsx")).toContain('noun={templates ? (shown.length === 1 ? "template" : "templates")');
  });
});
