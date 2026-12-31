import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { activeHref, moreNav, sidebarGroups, type Access } from "@/components/layout/nav-items";
import { moreCount } from "@/components/layout/bottom-tabs";
import { isOpenTask } from "@/lib/board";
import { paletteSections } from "@/lib/palette";
import { maltaGreeting } from "@/lib/today";
import { ageText, dailyUpdateDueAt, inScope, maltaTimeMs, mergeVisits, SCOPE_TEXT, type WorkItem } from "@/lib/work";

// Prompt 7B: queue fixes (Scott's live review of ca97ea7).
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("@/app/(app)/badge-actions", () => ({ refreshBadges: async () => ({ ok: false, error: "test" }) }));
vi.mock("@/components/chat/unread-provider", () => ({ UnreadBadge: () => null, useUnread: () => ({ unread: 0, refresh: () => {} }) }));

const src = (f: string) => readFileSync(f, "utf8");
const w = (over: Partial<WorkItem>): WorkItem => ({ key: "k", type: "task", title: "t", context: null, due: null, overdue: false, status: "", owner: null, ownerName: null, action: { label: "Open", href: "/x" }, ...over });

describe("1. All I can see includes work nobody has; each scope says what it shows", () => {
  it("unassigned rows are kept by All, not by Mine or My crew", () => {
    const rows = [w({ key: "a", owner: "me" }), w({ key: "nobody", owner: null, owners: [] })];
    expect(inScope(rows, "all", "me", new Set()).map((r) => r.key)).toEqual(["a", "nobody"]);
    expect(inScope(rows, "crew", "me", new Set(["x"])).map((r) => r.key)).toEqual(["a"]);
    expect(inScope(rows, "mine", "me", new Set()).map((r) => r.key)).toEqual(["a"]);
  });
  it("the loader stops dropping unassigned work for All (tickets, tasks, general tasks, plans, visits)", () => {
    const l = src("src/lib/data/work.ts");
    expect(l).toContain('else if (!all) q = q.not("assigned_to", "is", null);');
    expect(l).toContain("(all || t.task_assignees.length)");
    expect(l).toContain("(all || t.assignees.length)");
    expect(l).toContain("(all || p.assigned_to)");
    expect(l).toContain("(all || b.people.length)");
    expect(l).toContain('i.ownerName = "Nobody yet"');
  });
  it("subtitles per scope", () => {
    expect(SCOPE_TEXT.all).toContain("including tickets, tasks and visits nobody has been given yet");
    expect(SCOPE_TEXT.crew).toContain("Work nobody has yet is under All I can see");
    expect(src("src/app/(app)/work/page.tsx")).toContain("description={SCOPE_TEXT[scope]}");
  });
  it("overdue uses the same rules as Needs attention (ticket SLA, task due day, done column)", () => {
    const l = src("src/lib/data/work.ts");
    expect(l.match(/isOverdue\(t, nowMs\)/g)!.length).toBeGreaterThanOrEqual(2);
    expect(l.match(/!t\.status_labels\?\.is_done/g)!.length).toBeGreaterThanOrEqual(2);
  });
});

describe("2. Badges", () => {
  it("More shows the total of the red counts inside it — What's new never counts", () => {
    expect(moreCount({ unread: 0, newRequests: 0, showsMaterials: true, inboxActions: 0, workOverdue: 0 })).toBe(0);
    expect(moreCount({ unread: 1, newRequests: 2, showsMaterials: false, inboxActions: 3, workOverdue: 4 })).toBe(8);
    expect(src("src/components/whats-new.tsx")).toContain("rounded-full bg-primary ring-2 ring-background");
  });
  it("Inbox = Action required only; Needs attention has no badge and says why", () => {
    expect(src("src/lib/data/badges.ts")).toContain("(r) => r.items.length");
    expect(src("src/app/(app)/attention/page.tsx")).toContain("No red number on the menu for this list");
    expect(src("src/lib/help.ts")).toContain("**Needs attention** has no red number");
  });
  it("phone badges are asked for again on page changes (proven numbers only)", () => {
    const b = src("src/components/layout/bottom-tabs.tsx");
    expect(b).toContain("const res = await refreshBadges()");
    expect(b).toContain("}, [pathname]);");
    expect(b).toContain("mergeBadges(now, {");
  });
});

describe("3. Malta time", () => {
  it("a missing Daily Update counts from 16:00 Malta time, Monday–Saturday", () => {
    // Thursday 31 Dec 2026 (winter, UTC+1): 16:00 Malta = 15:00 UTC.
    expect(new Date(maltaTimeMs("2026-12-31", 16)).toISOString()).toBe("2026-12-31T15:00:00.000Z");
    expect(dailyUpdateDueAt("2026-12-31", Date.parse("2026-12-31T00:30:00Z"))).toBeNull(); // overnight
    expect(dailyUpdateDueAt("2026-12-31", Date.parse("2026-12-31T14:59:00Z"))).toBeNull(); // 15:59 Malta
    expect(dailyUpdateDueAt("2026-12-31", Date.parse("2026-12-31T15:00:00Z"))).toBe("2026-12-31T15:00:00.000Z");
    // Summer (UTC+2): 16:00 Malta = 14:00 UTC.
    expect(new Date(maltaTimeMs("2026-07-01", 16)).toISOString()).toBe("2026-07-01T14:00:00.000Z");
    // Sunday: never.
    expect(dailyUpdateDueAt("2027-01-03", Date.parse("2027-01-03T20:00:00Z"))).toBeNull();
    expect(src("src/lib/data/work.ts")).toContain("since: dueAt");
    expect(src("src/lib/data/today.ts")).toContain("dailyUpdateDueAt(today, nowMs) ? missing! : []");
  });
  it("ages count from Malta midnight; the greeting is by Malta's hour", () => {
    expect(ageText("2026-12-31", Date.parse("2026-12-31T01:00:00Z"))).toBe("2 h"); // midnight Malta = 23:00 UTC
    expect(maltaGreeting(Date.parse("2026-12-31T06:30:00Z"))).toBe("Good morning"); // 07:30 Malta
    expect(maltaGreeting(Date.parse("2026-12-31T11:30:00Z"))).toBe("Good afternoon"); // 12:30 Malta
    expect(maltaGreeting(Date.parse("2026-12-31T23:30:00Z"))).toBe("Good morning"); // 00:30 Malta
    expect(maltaGreeting(Date.parse("2026-07-01T16:30:00Z"))).toBe("Good evening"); // 18:30 Malta (summer)
  });
});

describe("4. Inbox: not what you did yourself; read in words; read isn't done", () => {
  it("self-caused notifications are left out of Mentions and Updates", () => {
    expect(src("src/app/(app)/inbox/page.tsx")).toContain("const mine = (n: Notification) => !!n.actor_id && n.actor_id === profile.id;");
    expect(src("src/app/(app)/notifications/actions.ts")).toContain("actor_id: (n as { actor_id?: string | null }).actor_id ?? null");
  });
  it("New / Read on notifications; New / Seen — not done yet on decisions; Done? re-checks the record", () => {
    const v = src("src/components/work/inbox-view.tsx");
    expect(v).toContain("showState");
    expect(src("src/components/notifications/notifications-list.tsx")).toContain('data-read-state="new"');
    expect(v).toContain("Seen — not done yet");
    expect(v).toContain("router.refresh()");
    expect(v).toContain("Not done yet —");
  });
});

describe("5. A visit for a ticket in the list shows on the ticket row", () => {
  it("merged: one row, with the visit time; grouped by the sooner of the two unless overdue", () => {
    const ticket = w({ key: "ticket:1", type: "ticket", due: null });
    const visit = w({ key: "visit:9", type: "visit", due: "2027-01-01T09:00:00Z", timed: true, about: "ticket:1" });
    const otherVisit = w({ key: "visit:8", type: "visit", due: "2027-01-02T09:00:00Z", about: "ticket:2" });
    const out = mergeVisits([ticket, visit, otherVisit]);
    expect(out.map((i) => i.key)).toEqual(["ticket:1", "visit:8"]);
    expect(out[0].visitAt).toBe("2027-01-01T09:00:00Z");
    expect(out[0].due).toBe("2027-01-01T09:00:00Z");
    const late = w({ key: "ticket:3", type: "ticket", due: "2026-12-30T09:00:00Z", overdue: true });
    const [kept] = mergeVisits([late, w({ key: "visit:7", type: "visit", due: "2027-01-01T09:00:00Z", about: "ticket:3" })]);
    expect(kept.due).toBe("2026-12-30T09:00:00Z");
    expect(src("src/components/work/work-list.tsx")).toContain("Visit booked:");
  });
});

describe("6. Active nav for My Tasks", () => {
  const TECH: Access = { role: "technician", aftersales: true };
  it("computers: My Work is lit on /my-tasks; phones: My Tasks (in More) is lit", () => {
    expect(activeHref("/my-tasks", sidebarGroups(TECH).flatMap((g) => g.items.map((i) => i.href)))).toBe("/work");
    expect(activeHref("/my-tasks", moreNav(TECH).map((i) => i.href))).toBe("/my-tasks");
    expect(activeHref("/work", moreNav(TECH).map((i) => i.href))).toBe("/work");
    expect(sidebarGroups(TECH).flatMap((g) => g.items.map((i) => i.href))).not.toContain("/my-tasks");
  });
  it("My Work has a clear My Tasks button", () => {
    expect(src("src/app/(app)/work/page.tsx")).toContain("Edit tasks in My Tasks");
  });
});

describe("7. Ctrl K", () => {
  it("Go to My Tasks; Assigned to me shows the My Tasks total and a See all row", () => {
    expect(src("src/components/layout/search.tsx")).toContain("MY_TASKS_ITEM, PROFILE_ITEM]");
    const s = paletteSections({ query: "", actions: [], destinations: [], assigned: [{ kind: "task", id: "1", title: "A", subtitle: null, link: "/x", score: 0 }], assignedTotal: 7, recent: [], results: [] });
    const a = s.find((x) => x.key === "assigned")!;
    expect(a.label).toBe("Assigned to me (7)");
    expect(a.items.at(-1)).toMatchObject({ type: "nav", title: "See all 7 in My Tasks", href: "/my-tasks" });
    expect(paletteSections({ query: "", actions: [], destinations: [], assigned: [], assignedTotal: 0, recent: [], results: [] }).find((x) => x.key === "assigned")!.items).toEqual([]);
  });
  it("open = not complete and not in a done column — the same on My Tasks, My Work, Today and Ctrl K", () => {
    expect(isOpenTask({ completed_at: null, status: { is_done: true } })).toBe(false);
    expect(isOpenTask({ completed_at: null, status: null })).toBe(true);
    expect(src("src/components/my-tasks/my-tasks-view.tsx")).toContain("done: !isOpenTask(t)");
    expect(src("src/components/layout/search.tsx")).toContain(".filter(isOpenTask)");
  });
  it("no stale results while the next search runs", () => {
    expect(src("src/components/layout/search.tsx")).toContain("tooShort || doneFor !== text ? [] : hits");
  });
});

describe("8. Inbox chips", () => {
  it("All has a count; phones get one compact row that scrolls", () => {
    expect(src("src/app/(app)/inbox/page.tsx")).toContain('{ key: "", label: "All", href: q({ type: null }), count: f.allTypes }');
    expect(src("src/components/work/facet-chips.tsx")).toContain("<ScrollRow label={label} current={chosen}>"); // 14C
    expect(src("src/components/lists/list-controls.tsx")).toContain("overflow-x-auto");
  });
});
