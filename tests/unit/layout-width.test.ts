import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BUILTIN_META, TASK_MIN, boardColumns, columnEnd } from "@/components/board/columns";
import { projectTabs } from "@/components/board/project-tabs";
import { SectionTabs } from "@/components/ui/section-tabs";
import { PAGE_WIDTH_CLASS, pageWidth } from "@/lib/page-width";

vi.mock("next/navigation", () => ({ usePathname: () => "/projects/p1/chat" }));
const src = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

describe("page widths", () => {
  it("work surfaces are wide; forms, settings, Help and the rest keep the readable column", () => {
    for (const p of ["/projects/p1/board", "/projects/p1/gantt", "/projects/p1/chat", "/projects/p1/settings", "/schedule", "/materials", "/aftersales/maintenance", "/aftersales/customers"])
      expect(pageWidth(p), p).toBe("wide");
    for (const p of ["/home", "/projects", "/projects/new", "/help", "/notifications", "/profile", "/daily-update", "/my-tasks", "/aftersales", "/aftersales/maintenance/plan1", "/aftersales/customers/c1", "/admin", "/clients"])
      expect(pageWidth(p), p).toBe("default");
    expect(PAGE_WIDTH_CLASS).toEqual({ wide: "max-w-[1600px]", default: "max-w-6xl" });
  });
  it("reading pages narrow themselves inside the page", () => {
    for (const page of ["help", "notifications", "projects/[projectId]/settings"]) expect(src(`src/app/(app)/${page}/page.tsx`)).toContain("max-w-3xl");
  });
  it("the app layout uses the width rule", () => {
    const layout = src("src/app/(app)/layout.tsx");
    expect(layout).toContain("<AppMain>");
    expect(layout).not.toMatch(/<main[\s>]/);
  });
});

describe("Board columns", () => {
  it("the Task column has a minimum but no maximum, so long titles can't push columns away", () => {
    const { template, minWidth, builtins } = boardColumns([], 0);
    expect(template.startsWith(`minmax(${TASK_MIN}px,1fr) `)).toBe(true);
    expect(builtins).toEqual(["status", "owners", "priority", "start_date", "due_date", "progress", "dependencies"]);
    expect(minWidth).toBe(TASK_MIN + Object.values(BUILTIN_META).reduce((n, c) => n + c.width, 0));
    expect(src("src/components/board/board-view.tsx")).not.toContain("min-w-max");
  });
  it("Progress is in view at 1280, 1440 and 1920 (table room = screen − menu − padding)", () => {
    for (const screen of [1280, 1440, 1920]) {
      const room = Math.min(screen - 256, 1600) - 64;
      expect(columnEnd([], "progress")!, `${screen}px`).toBeLessThanOrEqual(room);
    }
    // At 1440 every built-in column fits; only custom columns may scroll (with Task pinned).
    expect(boardColumns([], 0).minWidth).toBeLessThanOrEqual(1440 - 256 - 64);
    expect(boardColumns([], 3).minWidth).toBeGreaterThan(boardColumns([], 0).minWidth);
  });
  it("hidden columns are left out, and Progress moves left", () => {
    expect(columnEnd(["progress"], "progress")).toBeNull();
    expect(columnEnd(["owners", "priority"], "progress")!).toBeLessThan(columnEnd([], "progress")!);
    expect(boardColumns(["owners"], 2).template.split(" ")).toHaveLength(1 + 6 + 2);
  });
});

describe("project tabs", () => {
  it("same tabs and names; Settings only for people who manage the project", () => {
    expect(projectTabs("p1", true).map((t) => t.label)).toEqual(["Dashboard", "Board", "Kanban", "Gantt", "Calendar", "Daily updates", "Photos", "Files", "Material requests", "Variations", "Chat", "Settings"]);
    expect(projectTabs("p1", false).map((t) => t.label)).not.toContain("Settings");
    expect(projectTabs("p1", true).at(-2)).toMatchObject({ href: "/projects/p1/chat" });
  });
  it("computers: wraps instead of hiding tabs; labels never cut; phones: scrolls with a 'more' fade", () => {
    const s = renderToStaticMarkup(h(SectionTabs, { tabs: projectTabs("p1", true), label: "Project views" }));
    expect(s).toMatch(/<ul class="[^"]*md:flex-wrap/);
    expect(s).toMatch(/<nav[^>]*class="[^"]*overflow-x-auto[^"]*md:overflow-visible/);
    expect(s.match(/whitespace-nowrap/g)).toHaveLength(12);
    expect(s).toMatch(/<a(?=[^>]*aria-current="page")(?=[^>]*href="\/projects\/p1\/chat")/);
    // The fade/› appears once the browser measures there's more to scroll (not in server HTML).
    expect(src("src/components/ui/section-tabs.tsx")).toContain("data-more-tabs");
  });
});
