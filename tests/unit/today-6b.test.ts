import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { releaseStaleFocus } from "@/components/layout/sidebar";
import { MyDayView } from "@/components/today/my-day";
import { ATTENTION_HREF, CompanyDayView, CrewDayView, RISK_LIMIT } from "@/components/today/team-day";
import type { MyDay, TeamDay } from "@/lib/data/today";
import { pickDueGroup, planGroup } from "@/lib/maintenance";
import { inProjectView, pickMaintView, pickProjectView } from "@/lib/list-views";
import { isStale, needsAttention, previewText, STALE_AFTER_MS } from "@/lib/today";

// Prompt 6B: Today small fixes (Scott's live review of 49ba672).
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/app/(app)/attendance/actions", () => ({ punch: async () => ({ ok: false, error: "test" }), acknowledgeAttendanceNotice: async () => ({ ok: true }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/app/(app)/notifications/actions", () => ({ loadNotificationCount: async () => ({ ok: false, error: "test" }) }));
vi.mock("@/app/(app)/chats/actions", () => ({ loadUnreadTotal: async () => ({ ok: false, error: "test" }) }));
vi.mock("@/app/(app)/badge-actions", () => ({ refreshBadges: async () => ({ ok: false, error: "test" }) }));
vi.mock("@/components/pwa/refresh", () => ({ RefreshButton: () => null }));

const NOW = Date.parse("2026-12-31T10:30:00Z");
const src = (f: string) => readFileSync(f, "utf8");
const order = (html: string) => [...html.matchAll(/data-today-section="([^"]+)"/g)].map((m) => m[1]);
const pos = (html: string, s: string) => html.indexOf(s);
const health = (level: "red" | "amber" | "green", red = 0) => ({ level, red, amber: 0, open: 1, past_end: false });
const project = (id: string, level: "red" | "amber" | "green", red = 0) => ({ id, name: `Project ${id}`, color: "#123456", health: health(level, red) }) as unknown as TeamDay["projects"][number];

const zeroTickets = { open: 0, unassigned: 0, unscheduled: 0, waiting: 0, overdue: 0, dueSoon: 0 };
const team = (over: Partial<TeamDay> = {}): TeamDay => ({
  today: "2026-12-31",
  tickets: zeroTickets,
  bookings: { today: 0, clashes: 0, clashDay: null, nobody: 0, nobodyDay: null },
  crew: { inNow: 2, forgot: 0, away: 0, notIn: 0, onLeave: 0 },
  updates: { posted: 3, missing: [] },
  materials: { open: 0, waiting: 0, late: 0 },
  projects: [],
  maintenance: { overdue: 0, undated: 0 },
  approvals: { people: 0, leave: 0, fixes: 0 },
  recent: [],
  ...over,
});

describe("1. empty sections never bury exceptions", () => {
  it("Company: an empty Needs decision folds into All clear at the end; At risk comes first, before the numbers", () => {
    const html = renderToStaticMarkup(createElement(CompanyDayView, { day: team({ tickets: { ...zeroTickets, open: 4, overdue: 2 } }), nowMs: NOW }));
    expect(order(html)).toEqual(["risk", "operation", "recent"]);
    expect(html).toMatch(/data-today-clear="decisions"/);
    expect(pos(html, 'data-today-section="risk"')).toBeLessThan(pos(html, 'data-today-section="operation"'));
    expect(pos(html, 'data-today-clear=')).toBeGreaterThan(pos(html, 'data-today-section="recent"'));
  });
  it("Crew: empty Dispatch and Crew fold away; Blockers then the board", () => {
    const html = renderToStaticMarkup(createElement(CrewDayView, { day: team({ materials: { open: 3, waiting: 0, late: 1 } }) }));
    expect(order(html)).toEqual(["blockers", "board"]);
    expect(html).toMatch(/data-today-clear="dispatch crew"/);
  });
  it("exception sections sit in independent columns (a long list leaves no hole beside a short one)", () => {
    const html = renderToStaticMarkup(createElement(CrewDayView, { day: team({ tickets: { ...zeroTickets, unassigned: 1, overdue: 1 } }) }));
    expect(html).toContain("lg:columns-2");
    expect(html).toContain("[&amp;&gt;section]:break-inside-avoid");
  });
  it("At risk shows the first rows and folds the rest behind “Show N more”", () => {
    const html = renderToStaticMarkup(
      createElement(CompanyDayView, {
        day: team({
          tickets: { open: 9, unassigned: 0, unscheduled: 0, waiting: 2, overdue: 1, dueSoon: 1 },
          maintenance: { overdue: 1, undated: 2 },
          materials: { open: 1, waiting: 0, late: 1 },
          bookings: { today: 0, clashes: 2, clashDay: "2027-01-01", nobody: 0, nobodyDay: null },
        }),
        nowMs: NOW,
      }),
    );
    expect(RISK_LIMIT).toBe(5);
    expect(html).toMatch(/data-today-more="2"/);
    expect(html).toContain("Show 2 more");
  });
  it("My day: no next visit and nothing unscheduled → no empty cards, one All clear line at the end", () => {
    const day: MyDay = { today: "2026-12-31", lastPunch: null, allocation: null, updateProject: null, items: [], unscheduled: [], undatedTasks: 0, laterTasks: 0, update: null };
    const html = renderToStaticMarkup(createElement(MyDayView, { day, userId: "me", nowMs: NOW, noticeSeen: true, attendance: true, aftersales: true }));
    expect(order(html)).toEqual(["punch", "today", "update"]);
    expect(html).toMatch(/data-today-clear="next unscheduled"/);
    expect(pos(html, "data-today-clear=")).toBeGreaterThan(pos(html, 'data-today-section="update"'));
  });
  it("Company keeps a clear link to the team updates feed", () => {
    const html = renderToStaticMarkup(createElement(CompanyDayView, { day: team(), nowMs: NOW }));
    expect(html).toMatch(/href="\/daily-update\/team"[^>]*data-today-link="team-updates"|data-today-link="team-updates"[^>]*href="\/daily-update\/team"/);
  });
});

describe("2. every link lands filtered, as labelled", () => {
  it("more projects → Projects › Need attention, with its heading and the same rule", () => {
    const projects = needsAttention([project("a", "amber"), project("g", "green"), project("r1", "red", 1), project("r3", "red", 3), project("b", "amber"), project("c", "amber")]);
    expect(projects.map((p) => p.id)).toEqual(["r3", "r1", "a", "b", "c"]);
    const html = renderToStaticMarkup(createElement(CompanyDayView, { day: team({ projects }), nowMs: NOW }));
    expect((html.match(/data-today-row="project"/g) ?? []).length).toBe(3);
    expect(html).toContain(`href="${ATTENTION_HREF}"`);
    expect(ATTENTION_HREF).toBe("/projects?view=attention");
    // Prompt 8: ?view=attention opens the "At risk" saved view — the same rule (amber/red health; only active projects have one).
    expect(pickProjectView("attention")).toBe("risk");
    const all = [project("a", "amber"), project("g", "green"), project("r1", "red", 1)].map((p) => ({ ...p, status: "active" as const }));
    expect(all.filter((p) => inProjectView(p, "risk")).map((p) => p.id).sort()).toEqual(needsAttention(all).map((p) => p.id).sort());
  });
  it("maintenance → the Maintenance list showing only that group, labelled “Date to confirm” / “Overdue”", () => {
    const html = renderToStaticMarkup(createElement(CompanyDayView, { day: team({ maintenance: { overdue: 1, undated: 2 } }), nowMs: NOW }));
    expect(html).toContain('href="/aftersales/maintenance?show=overdue"');
    expect(html).toContain('href="/aftersales/maintenance?show=undated"');
    expect(html).toContain("Maintenance: date to confirm");
    expect(pickDueGroup("undated")).toBe("undated");
    expect(pickDueGroup("x")).toBeNull();
    // Prompt 8: ?show= opens that saved view (tab), counted with the same group rule.
    expect(pickMaintView("undated")).toBe("undated");
    expect(pickMaintView("overdue")).toBe("overdue");
    expect(pickMaintView("soon")).toBe("upcoming");
    expect(src("src/components/aftersales/maintenance-view.tsx")).toContain('const view = pickMaintView(params.get("show"));');
  });
  it("approvals land on their labelled section", () => {
    const html = renderToStaticMarkup(createElement(CompanyDayView, { day: team({ approvals: { people: 1, leave: 2, fixes: 3 } }), nowMs: NOW }));
    expect(html).toContain('href="/admin#pending"');
    expect(html).toContain('href="/attendance/leave#to-approve"');
    expect(html).toContain('href="/attendance/days#corrections"');
    expect(src("src/app/(app)/admin/page.tsx")).toContain('id="pending"');
    expect(src("src/components/attendance/leave-view.tsx")).toContain('id="to-approve"');
    expect(src("src/components/attendance/punch-fixes.tsx")).toContain('id="corrections"');
  });
  it("clashes name the day the link opens", () => {
    const html = renderToStaticMarkup(createElement(CrewDayView, { day: team({ bookings: { today: 0, clashes: 2, clashDay: "2027-01-01", nobody: 0, nobodyDay: null } }) }));
    expect(html).toContain('href="/schedule?view=day&amp;date=2027-01-01"');
    expect(html).toContain("first on Fri 1 Jan");
  });
});

describe("3. counts match their list on first load, and a kept copy is never shown as current", () => {
  it("maintenance: a plan with no next date is “Date to confirm”, not overdue (same rule as the list)", () => {
    expect(planGroup({ next_due: null, due: "2026-11-01", remind_days: 14 }, "2026-12-31")).toBe("undated");
    expect(planGroup({ next_due: "2026-11-01", due: "2026-11-01", remind_days: 14 }, "2026-12-31")).toBe("overdue");
    const loader = src("src/lib/data/today.ts");
    expect(loader).toContain('planGroup(p, today) === "overdue"');
    expect(loader).toContain('planGroup(p, today) === "undated"');
    expect(src("src/components/aftersales/maintenance-view.tsx")).toContain("planGroup(p, today) === g.key");
  });
  it("Today shown from the browser's memory (Back) refreshes, dimmed as “Updating…” meanwhile", () => {
    expect(isStale(NOW, NOW + STALE_AFTER_MS - 1)).toBe(false);
    expect(isStale(NOW, NOW + STALE_AFTER_MS + 1)).toBe(true);
    expect(src("src/app/(app)/home/page.tsx")).toContain("<FreshToday renderedAt={nowMs}>{body}</FreshToday>");
    const fresh = src("src/components/today/fresh-today.tsx");
    expect(fresh).toContain("router.refresh()");
    expect(fresh).toContain('"pageshow"');
    expect(fresh).toContain("Updating…");
  });
});

describe("4. one highlighted menu item after Back", () => {
  const el = (attrs: Record<string, string>, tag = "A") => {
    let blurred = false;
    return { tagName: tag, getAttribute: (k: string) => attrs[k] ?? null, blur: () => (blurred = true), get blurred() { return blurred; } };
  };
  it("a menu link that kept focus (not the current page) lets go; the current one and outside elements keep it", () => {
    const old = el({ href: "/aftersales/maintenance" });
    const menu = { contains: (x: unknown) => x === old || x === current };
    const current = el({ href: "/home", "aria-current": "page" });
    expect(releaseStaleFocus(menu, old as unknown as Element)).toBe(true);
    expect(old.blurred).toBe(true);
    expect(releaseStaleFocus(menu, current as unknown as Element)).toBe(false);
    expect(releaseStaleFocus(menu, el({}) as unknown as Element)).toBe(false);
    expect(releaseStaleFocus(null, old as unknown as Element)).toBe(false);
  });
  it("wired to page changes and to pages restored by Back", () => {
    const s = src("src/components/layout/sidebar.tsx");
    expect(s).toContain("releaseStaleFocus(asideRef.current, document.activeElement)");
    expect(s).toContain('window.addEventListener("pageshow", restore)');
    expect(s).toContain("}, [pathname]);");
  });
});

describe("5. sticky headers are opaque", () => {
  it("phone top bar and other sticky bars have a solid background (no see-through text)", () => {
    expect(src("src/components/layout/mobile-header.tsx")).toContain("sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-card px-4");
    for (const f of ["src/components/layout/mobile-header.tsx", "src/components/board/filter-bar.tsx", "src/components/diary/diary-card.tsx", "src/app/portal/layout.tsx", "src/components/attendance/leave-balances-view.tsx"]) {
      const stickyLines = src(f).split("\n").filter((l) => l.includes("sticky"));
      for (const l of stickyLines) expect(l).not.toMatch(/bg-(card|background)\/\d+/);
    }
  });
});

describe("6. truncation and the project tag", () => {
  it("message previews: one space for line breaks, a single clean …, never half a word", () => {
    expect(previewText("Line one\n\nline   two")).toBe("Line one line two");
    expect(previewText("Short and done...")).toBe("Short and done…");
    const saved = `${"word ".repeat(39)}halfwo`; // 201 chars, cut mid-word when saved
    expect(previewText(saved.slice(0, 200))).toMatch(/word…$/);
    expect(previewText(saved.slice(0, 200))).not.toContain("……");
    expect(previewText(null)).toBe("");
  });
  it("names beside pills wrap to two lines; the pill doesn't shrink", () => {
    const html = renderToStaticMarkup(createElement(CompanyDayView, { day: team({ projects: [project("long", "red", 2)] }), nowMs: NOW }));
    expect(html).toMatch(/line-clamp-2 break-words font-medium">Project long</);
    expect(src("src/components/today/team-day.tsx")).toContain('<HealthBadge level={p.health!.level} className="shrink-0" />');
  });
  it("the project tag is one component on Today and Notifications", () => {
    expect(src("src/components/notifications/notifications-list.tsx")).toContain("<ProjectTag name={project}");
    expect(src("src/components/today/my-day.tsx")).toContain("<ProjectTag name={i.project.name} color={i.project.color} />");
    expect(src("src/components/today/my-day.tsx")).toContain("<ProjectTag name={day.allocation.name}");
  });
});

describe("7. loading skeleton shaped like Today", () => {
  it("header, then section blocks with the measured card heights", () => {
    const s = src("src/app/(app)/home/loading.tsx");
    for (const h of ["h-[206px] lg:h-[190px]", "h-[256px] lg:h-[190px]", "h-[260px]", "h-[123px]"]) expect(s).toContain(h);
    expect(s).toContain('className="grid gap-6 lg:grid-cols-2"');
  });
});
