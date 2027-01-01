import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Sidebar, miniCount } from "@/components/layout/sidebar";
import { clippedTabs } from "@/components/ui/section-tabs";
import { waitingTone, WAITING_CLASS } from "@/lib/board";
import { paletteSections } from "@/lib/palette";
import { projectLoadingKind } from "@/lib/project-loading";
import { codeVariants, looksLikeCode, projectCodeHits, type SearchHit } from "@/lib/search";
import type { Profile } from "@/types/database";

vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("@/components/chat/unread-provider", () => ({ useUnread: () => ({ unread: 4, refresh: () => {} }), UnreadBadge: () => null }));
vi.mock("@/components/notifications/notifications-provider", () => ({ useNotifications: () => ({ count: 2, refresh: () => {} }) }));
vi.mock("@/components/pwa/refresh", () => ({ RefreshButton: () => null }));
vi.mock("@/components/sync/sync-centre", () => ({ SyncIndicator: () => null }));
vi.mock("@/app/(app)/badge-actions", () => ({ refreshBadges: async () => ({ ok: false, error: "test" }) }));

const profile = { id: "me", first_name: "Sam", last_name: "Vella", email: "x@example.com", role: "admin", status: "active" } as unknown as Profile;
const sidebar = (collapsed: boolean) =>
  renderToStaticMarkup(createElement(Sidebar, { profile, avatarUrl: null, newRequests: 3, aftersales: true, attendance: true, ticketCount: 120, punchedIn: true, initialCollapsed: collapsed }));

describe("sidebar badges (computer)", () => {
  it("expanded: Notifications, Chats, Aftersales, Material requests counts and the punched-in dot", () => {
    const h = sidebar(false);
    expect(h).toContain('aria-label="2 unread notifications"');
    expect(h).toContain('aria-label="4 unread messages"');
    expect(h).toContain('aria-label="120 tickets for you"');
    expect(h).toContain(">99+<");
    expect(h).toContain('aria-label="3 new material requests"');
    expect(h).toContain('aria-label="punched in"');
  });
  it("collapsed: a small count on each icon (not just a dot), the full number in its label", () => {
    const h = sidebar(true);
    for (const [href, text] of [["/notifications", "2"], ["/chats", "4"], ["/aftersales", "9+"], ["/materials", "3"]]) expect(h).toMatch(new RegExp(`data-badge="${href}"[^>]*>${text.replace("+", "\\+")}<`));
    expect(h).toContain('aria-label="120 tickets for you"');
    expect(h).toContain('aria-label="punched in"');
    expect(miniCount(7)).toBe("7");
    expect(miniCount(10)).toBe("9+");
  });
  it("Profile once: the card at the bottom (labelled), no Profile row in the menu", () => {
    const h = sidebar(false);
    expect(h.match(/href="\/profile"/g)).toHaveLength(1);
    expect(h).toContain('aria-label="Profile — Sam Vella, Administrator"');
  });
});

describe("search: project codes", () => {
  it("recognises codes and the ways they're written", () => {
    expect(looksLikeCode("OG5376")).toBe(true);
    expect(looksLikeCode("val-001")).toBe(true);
    expect(looksLikeCode("VAL 001")).toBe(true);
    expect(looksLikeCode("5376")).toBe(false); // a ticket number
    expect(looksLikeCode("Solair")).toBe(false);
    expect(codeVariants("VAL 001")).toEqual(["val001", "val-001"]);
    expect(codeVariants("og5376")).toEqual(["og5376", "og-5376"]);
  });
  it("adds the project found by code (once), exact code first", () => {
    const rows = [
      { id: "p1", code: "VAL-001", name: "Valletta Office Fit-out", status: "active" },
      { id: "p2", code: null, name: "OG5376 - Solair", status: "on_hold" },
    ];
    expect(projectCodeHits(rows, "val 001", [])).toEqual([
      { kind: "project", id: "p1", title: "VAL-001 – Valletta Office Fit-out", subtitle: "Active", link: "/projects/p1/board", score: 1 },
      { kind: "project", id: "p2", title: "OG5376 - Solair", subtitle: "On hold", link: "/projects/p2/board", score: 0.95 },
    ]);
    const already: SearchHit[] = [{ kind: "project", id: "p1", title: "x", subtitle: null, link: "/", score: 1 }];
    expect(projectCodeHits(rows, "val001", already).map((h) => h.id)).toEqual(["p2"]);
  });
  it("a code shows the project first, above tasks that mention it", () => {
    const hit = (kind: SearchHit["kind"], title: string, score: number): SearchHit => ({ kind, id: title, title, subtitle: null, link: "/", score });
    const s = paletteSections({ query: "OG5376", actions: [], destinations: [], assigned: [], recent: [], results: [hit("task", "OG5376 snag list", 0.9), hit("project", "OG5376 – Solair", 0.95), hit("ticket", "OGT-1 · OG5376 leak", 0.8)] });
    expect(s.map((x) => x.label)).toEqual(["Projects", "Tickets", "Tasks"]);
    // Not a code: the usual order.
    expect(paletteSections({ query: "solair", actions: [], destinations: [], assigned: [], recent: [], results: [hit("task", "Solair snag", 0.9), hit("project", "Solair", 0.95), hit("ticket", "OGT-1 · Solair", 0.8)] }).map((x) => x.label)).toEqual(["Tickets", "Projects", "Tasks"]);
  });
  it("the footer hints can't be squeezed off the bottom", () => {
    expect(readFileSync("src/components/layout/search.tsx", "utf8")).toMatch(/hidden shrink-0 flex-wrap items-center[^"]*border-t/);
  });
});

describe("phone tab strip", () => {
  const view = { left: 0, right: 390 };
  const tabs = [
    { left: 16, right: 110 },
    { left: 114, right: 200 },
    { left: 204, right: 300 },
    { left: 304, right: 380 }, // fits the screen, but runs under the › button
    { left: 384, right: 460 }, // half off screen
  ];
  it("a tab that doesn't fully fit beside the › is hidden (never a cut label)", () => {
    expect(clippedTabs(view, tabs, { left: 0, right: 40 })).toEqual([false, false, false, true, true]);
    expect(clippedTabs(view, tabs.slice(0, 3))).toEqual([false, false, false]);
    // Scrolled: a tab cut at the left (behind the fade) is hidden too.
    expect(clippedTabs(view, [{ left: -30, right: 60 }, { left: 64, right: 150 }], { left: 16, right: 40 })).toEqual([true, false]);
  });
  it("snaps to whole tabs, › is a real button, computers unaffected", () => {
    const src = readFileSync("src/components/ui/section-tabs.tsx", "utf8");
    expect(src).toContain("snap-x snap-proximity");
    expect(src).toContain('aria-label="More tabs"');
    expect(src).toContain("md:pointer-events-auto md:opacity-100");
  });
});

describe("project loading screens", () => {
  const P = "11111111-2222-4333-8444-555555555555";
  it("match the tab being opened", () => {
    expect(projectLoadingKind(`/projects/${P}`)).toBe("board");
    expect(projectLoadingKind(`/projects/${P}/board`)).toBe("board");
    expect(projectLoadingKind(`/projects/${P}/kanban`)).toBe("kanban");
    expect(projectLoadingKind(`/projects/${P}/gantt`)).toBe("project");
    expect(projectLoadingKind("/projects")).toBe("list");
    expect(projectLoadingKind("/projects/new")).toBe("list");
  });
  it("Board and Kanban have their own skeletons", () => {
    expect(readFileSync("src/app/(app)/projects/[projectId]/board/loading.tsx", "utf8")).toContain("<BoardSkeleton />");
    expect(readFileSync("src/app/(app)/projects/[projectId]/kanban/loading.tsx", "utf8")).toContain("<KanbanSkeleton />");
  });
});

describe("Waiting (n) on the Board", () => {
  it("amber while waiting; red only when what it waits for is overdue", () => {
    expect(waitingTone([{ due_date: "2027-02-01" }], "2027-01-10")).toBe("waiting");
    expect(waitingTone([{ due_date: null }], "2027-01-10")).toBe("waiting");
    expect(waitingTone([{ due_date: "2027-01-09" }, { due_date: null }], "2027-01-10")).toBe("late");
    expect(waitingTone([], "2027-01-10")).toBe("clear");
    expect(WAITING_CLASS.waiting).toContain("amber");
    expect(WAITING_CLASS.waiting).not.toContain("destructive");
  });
});
