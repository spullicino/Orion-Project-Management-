import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (p: string) => readFileSync(p, "utf8");
const css = src("src/app/globals.css");

/** oklch lightness of a token in the light (:root) or dark (.dark) block. */
function lightness(block: ":root" | ".dark", token: string) {
  const start = css.indexOf(`${block} {`);
  const body = css.slice(start, css.indexOf("}", start));
  const m = body.match(new RegExp(`--${token}:\\s*oklch\\(([\\d.]+)`));
  return m ? Number(m[1]) : NaN;
}

describe("15 · loading never looks like 'no records'", () => {
  const skeletons = src("src/components/ui/page-skeletons.tsx");
  it.each([
    ["aftersales", "TicketsSkeleton"],
    ["my-tasks", "MyTasksSkeleton"],
    ["schedule", "ScheduleSkeleton"],
    ["materials", "MaterialsSkeleton"],
  ])("/%s has a layout-matched loading screen", (route, name) => {
    const file = `src/app/(app)/${route}/loading.tsx`;
    expect(existsSync(file)).toBe(true);
    expect(src(file)).toContain(name);
    expect(skeletons).toContain(`export function ${name}`);
  });
  it("projects and the board keep theirs", () => {
    expect(src("src/app/(app)/projects/loading.tsx")).toMatch(/BoardSkeleton[\s\S]*KanbanSkeleton/);
  });
  it("every loading area says Loading… in words, for eyes and screen readers", () => {
    const sk = src("src/components/ui/skeleton.tsx");
    expect(sk).toContain('role="status"');
    expect(sk).toContain("data-loading-label");
    expect(sk).toContain("{label}…");
    expect(sk).not.toContain("sr-only");
  });
  it("switching a ticket tab shows Loading, not an empty box", () => {
    expect(src("src/components/aftersales/tickets-browser.tsx")).toContain('<LoadingArea label="Loading tickets" kind="tickets-tab">');
  });
});

describe("15 · empty and filtered-empty say what, why and what next", () => {
  const es = src("src/components/ui/empty-state.tsx");
  it("the empty box marks which kind it is", () => {
    expect(es).toContain("data-empty={kind}");
  });
  it.each([
    ["src/components/aftersales/tickets-browser.tsx", ["New ticket", "Clear filters"]],
    ["src/components/aftersales/schedule-view.tsx", ["Add visit", "Clear filters"]],
    ["src/components/materials/materials-view.tsx", ["Request material", "Clear filters"]],
    ["src/components/my-tasks/my-tasks-view.tsx", ["View assigned", "Clear filters"]],
    ["src/components/projects/projects-browser.tsx", ["Clear search"]],
    ["src/components/aftersales/maintenance-view.tsx", ["New plan", "Clear all filters"]],
    ["src/components/board/board-view.tsx", ["Clear filters"]],
  ])("%s", (file, actions) => {
    const s = src(file);
    expect(s).toContain("<EmptyState");
    for (const a of actions) expect(s).toMatch(new RegExp(`label: [\`"]${a}`));
    if (actions.includes("Clear filters") || actions.includes("Clear search")) expect(s).toContain('kind="filtered"');
  });
  it("the projects page offers New project or View assigned tasks", () => {
    const s = src("src/app/(app)/projects/page.tsx");
    expect(s).toContain('label: "New project"');
    expect(s).toContain('label: "View assigned tasks"');
  });
  it("New ticket in an empty list opens the same form", () => {
    expect(src("src/components/aftersales/new-ticket-dialog.tsx")).toContain("window.addEventListener(NEW_TICKET_EVENT, show)");
  });
  it("an error is a red alert card, never a dashed empty box", () => {
    const e = src("src/app/(app)/error.tsx");
    expect(e).toContain('role="alert"');
    expect(e).toContain("data-error-state");
    expect(e).not.toContain("border-dashed");
  });
});

describe("15 · readable, hittable, keyboard-visible", () => {
  it("muted text is darker in light mode and lighter in dark mode than before", () => {
    expect(lightness(":root", "muted-foreground")).toBeLessThanOrEqual(0.45);
    expect(lightness(".dark", "muted-foreground")).toBeGreaterThanOrEqual(0.75);
  });
  it("there's a strong focus outline for keyboards", () => {
    expect(css).toMatch(/:focus-visible\s*\{\s*outline:\s*3px solid var\(--ring\);\s*outline-offset:\s*2px;/);
  });
  it("switches have a 44px hit area", () => {
    expect(src("src/components/ui/switch.tsx")).toContain("hit-44");
  });
  it("buttons are 44px on phones", () => {
    const b = src("src/components/ui/button.tsx");
    expect(b).toMatch(/default:\s*"h-11/);
    expect(b).toMatch(/icon:\s*"size-11/);
  });
  it("ticket tick boxes sit in a 44px box", () => {
    const t = src("src/components/aftersales/tickets-browser.tsx");
    expect(t.match(/<label className="[^"]*size-11[^"]*">\s*<input type="checkbox"/g)?.length).toBe(2);
  });
  it("the schedule month on phones says what each mark is (not colour alone)", () => {
    const s = src("src/components/aftersales/schedule-view.tsx");
    expect(s).toContain("●{list.length}");
    expect(s).toContain("🔧{plans.length}");
    expect(s).toContain("✓{dueTasks.length}");
    expect(s).toContain("maintenance due");
  });
  it("no 10px metadata on the lists touched", () => {
    for (const f of ["src/components/aftersales/schedule-view.tsx", "src/components/attendance/leave-view.tsx"]) expect(src(f)).not.toMatch(/text-\[10px\]/);
  });
});

describe("15 · words that suit a computer as well as a phone", () => {
  it("no visible 'Tap …' instructions left outside phone-only text", () => {
    // Lines with "Tap"/"tap" as a word, minus comments, code names, phone-only (md:hidden / iPhone / phone ?) text.
    const out = execSync(`grep -rnE "\\b[Tt]ap\\b" src/components src/app --include=*.tsx || true`, { encoding: "utf8" });
    const left = out
      .split("\n")
      .filter(Boolean)
      .filter((l) => !/\/\/|\/\*|\*\s|\{\/\*/.test(l))
      .filter((l) => !/src\/app\/dev\//.test(l))
      .filter((l) => !/md:hidden|iPhone|In Chrome|phone \?|setTap|const tap|tap ===|tap\(|tap !==|\[tap,|one-tap|double tap|Share/.test(l))
      .filter((l) => !/aria-label="Task name column width/.test(l))
      .filter((l) => !/click or tap here/.test(l));
    expect(left).toEqual([]);
  });
});

describe("15 · release notes", () => {
  it("What's new leads with this, linked to Help", () => {
    expect(WHATS_NEW.find((e) => e.id === "2027-01-20-polish")?.help).toBe("/help#lists");
    expect(WHATS_NEW[0].help).toBe("/help#lists");
    expect(src("src/lib/help.ts")).toContain("Loading, empty or a problem — how to tell");
  });
});
