import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalOf } from "@/lib/list-url";
import {
  ALL_TYPES, CATEGORIES, PREF_GROUPS, PRESETS, categoryOf, chipVisible, facets, highlightParts, inboxEmpty, inInboxWindow, listHref,
  notificationFacets, notificationsEmpty, pickCategory, pickNotificationShow, presetTypes, searchSettings, typeInfo,
} from "@/lib/notify-model";
import { INBOX_SECTIONS, INBOX_TYPES, inboxSectionOf, inboxTypeOf } from "@/lib/work";

vi.mock("server-only", () => ({}));
const sent: { endpoint: string; payload: string }[] = [];
vi.mock("web-push", () => ({ setVapidDetails: () => {}, sendNotification: async (s: { endpoint: string }, payload: string) => void sent.push({ endpoint: s.endpoint, payload }) }));
const db = { notes: [] as Record<string, unknown>[], prefs: [] as Record<string, unknown>[] };
vi.mock("@/lib/supabase/admin", () => {
  const table = (rows: () => Record<string, unknown>[]) => {
    const q = { select: () => q, in: () => q, eq: () => q, update: () => q, delete: () => q, then: (ok: (r: unknown) => unknown) => Promise.resolve(ok({ data: rows(), error: null })) };
    return q;
  };
  return {
    createAdminClient: () => ({
      rpc: async (fn: string) => ({ data: fn === "claim_push_batch" ? db.notes : [], error: null }),
      from: (t: string) => table(() => (t === "push_subscriptions" ? [{ id: "s1", user_id: "u1", endpoint: "https://push/u1", p256dh: "k", auth: "a" }] : t === "notification_preferences" ? db.prefs : [])),
    }),
  };
});

const src = (p: string) => readFileSync(p, "utf8");
const migrations = readdirSync("supabase/migrations").map((f) => src(`supabase/migrations/${f}`)).join("\n");

describe("14B · 7. every Profile setting is something the app really sends", () => {
  it("each type on Profile is created by the database (or the test button)", () => {
    for (const t of ALL_TYPES) expect(migrations.includes(`'${t.key}'`), t.key).toBe(true);
    // Off works because they all go through app.notify, which skips a type set to false.
    expect(migrations).toContain("(np.types ->> p_type) = 'false'");
  });
  it("no 'safety' claim (there's no safety notification); the forgotten punch-out is named instead", () => {
    expect(PRESETS.map((p) => p.hint).join(" ")).not.toMatch(/safety/i);
    expect(src("src/lib/help.ts")).not.toMatch(/today's visits, safety/);
    expect(PRESETS[0].hint).toContain("forgotten punch-out");
  });
});

describe("14B · 7. the push sender does what Pop up / Bell only / quiet hours say", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "pub";
    process.env.VAPID_PRIVATE_KEY = "priv";
    sent.length = 0;
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => vi.useRealTimers());
  const note = (type: string) => ({ id: `n-${type}`, user_id: "u1", type, title: type, body: null, link: null, project_id: null });
  const run = async (types: string[], prefs: Record<string, unknown> | null, maltaTime = "12:00") => {
    vi.setSystemTime(new Date(`2027-01-14T${maltaTime}:00+01:00`));
    db.notes = types.map(note);
    db.prefs = prefs ? [{ user_id: "u1", push_enabled: true, quiet_hours_from: null, quiet_hours_to: null, types: {}, ...prefs }] : [];
    const { sendPendingPush } = await import("@/lib/notify/push");
    const r = await sendPendingPush();
    return { ...r, titles: sent.map((s) => JSON.parse(s.payload).title as string) };
  };
  it("Pop up: sent; Bell only: not sent (it's in the bell)", async () => {
    const r = await run(["task.assigned", "task.status"], { types: { "push:task.status": false } });
    expect(r.titles).toEqual(["task.assigned"]);
    expect(r.skipped).toBe(1);
  });
  it("Only urgent: a routine update waits in the bell, an assignment pops up", async () => {
    expect((await run(["task.comment", "ticket.assigned"], { types: presetTypes("urgent") })).titles).toEqual(["ticket.assigned"]);
  });
  it("Pop-ups on all my devices off: nothing", async () => {
    expect((await run(["task.assigned"], { push_enabled: false })).titles).toEqual([]);
  });
  it("quiet hours 22:00–07:00: nothing at 23:30 except administrators' messages; normal at 12:00", async () => {
    const quiet = { quiet_hours_from: "22:00", quiet_hours_to: "07:00" };
    expect((await run(["task.assigned", "announcement"], quiet, "23:30")).titles).toEqual(["announcement"]);
    sent.length = 0;
    expect((await run(["task.assigned"], quiet, "12:00")).titles).toEqual(["task.assigned"]);
  });
  it("no saved settings: everything pops up", async () => {
    expect((await run(["material.comment"], null)).titles).toEqual(["material.comment"]);
  });
});

describe("14B · 4. one taxonomy for the Inbox, Notifications and Profile", () => {
  it("the Type filters and Profile groups use the same words", () => {
    expect(INBOX_TYPES).toBe(CATEGORIES);
    for (const g of PREF_GROUPS) if (g.key !== "mentions") expect(CATEGORIES.find((c) => c.key === g.key)?.label, g.key).toBe(g.label);
    // Mentions is a Show filter on both lists and a group on Profile; Chats is its own group.
    expect(INBOX_SECTIONS.map((s) => s.label)).toContain("Mentions");
    expect(PREF_GROUPS.find((g) => g.key === "chats")!.types.map((t) => t.key)).toEqual(["chat.message"]);
    expect(PREF_GROUPS.find((g) => g.key === "mentions")!.types.map((t) => t.key)).toEqual(["mention", "comment.nudge"]);
  });
  it("every Profile type falls in its own group's category on the lists", () => {
    for (const g of PREF_GROUPS) for (const t of g.types) if (g.key !== "mentions" && t.key !== "comment.nudge") expect(categoryOf(t.key), t.key).toBe(g.key);
  });
  it("a mention goes where it was written; maintenance is a ticket thing (was 'Other')", () => {
    expect(categoryOf("mention", "/chats/abc")).toBe("chats");
    expect(categoryOf("mention", "/projects/p/board?task=t")).toBe("tasks");
    expect(categoryOf("mention", "/projects/p/diary?entry=d")).toBe("daily");
    expect(categoryOf("mention", "/aftersales/tickets/1")).toBe("tickets");
    expect(categoryOf("maint.due")).toBe("tickets");
    expect(inboxTypeOf("maint.overdue")).toBe("tickets");
    expect(categoryOf("announcement")).toBe("system");
    expect(inboxSectionOf("comment.nudge")).toBe("mentions");
  });
  it("Punching & leave is a filter on Notifications too", () => {
    const rows = [{ type: "leave.request", link: null, read_at: null }, { type: "task.status", link: null, read_at: null }];
    expect(notificationFacets(rows, null, "attendance").shown).toHaveLength(1);
  });
});

describe("14B · 5/6. chip counts agree in both directions", () => {
  // A spread of rows: every type, read and unread, mentions from several places.
  const rows = ALL_TYPES.flatMap((t, i) => [
    { id: `${i}a`, type: t.key, link: t.key === "mention" ? "/chats/x" : null, read_at: null, created_at: "2027-01-14T10:00:00Z", actor_id: null },
    { id: `${i}b`, type: t.key, link: t.key === "mention" ? "/projects/p/board?task=t" : null, read_at: i % 3 ? "2027-01-14T11:00:00Z" : null, created_at: "2027-01-13T10:00:00Z", actor_id: null },
  ]);
  const shows = [null, "unread", "action", "mentions"] as const;
  const cats = [null, ...CATEGORIES.map((c) => c.key)];
  it("each chip's number is exactly what tapping it lists, whatever the other row says", () => {
    for (const s of shows)
      for (const c of cats) {
        const f = notificationFacets(rows, s, c);
        for (const k of ["unread", "action", "mentions"] as const) expect(f.shows[k], `${s}/${c} → ${k}`).toBe(notificationFacets(rows, k, c).shown.length);
        for (const x of CATEGORIES) expect(f.categories[x.key], `${s}/${c} → ${x.key}`).toBe(notificationFacets(rows, s, x.key).shown.length);
        expect(f.everything).toBe(notificationFacets(rows, null, c).shown.length);
        expect(f.allTypes).toBe(notificationFacets(rows, s, null).shown.length);
        // Types split the list exactly (each row has one category).
        expect(Object.values(f.categories).reduce((a, b) => a + b, 0)).toBe(f.allTypes);
      }
  });
  it("Inbox sections split the list exactly too", () => {
    const r = [{ s: "action", c: "materials" }, { s: "updates", c: "materials" }, { s: "mentions", c: "chats" }, { s: "updates", c: "tasks" }] as const;
    const f = facets([...r], { shows: INBOX_SECTIONS.map((x) => ({ key: x.key, test: (y: (typeof r)[number]) => y.s === x.key })), cat: (y) => y.c, show: "updates", category: "materials" });
    expect(f.shows).toEqual({ action: 1, mentions: 0, updates: 1 });
    expect(f.categories.materials).toBe(1);
    expect(f.categories.tasks).toBe(1);
    expect(f.allTypes).toBe(2);
  });
  it("empty, not-chosen chips are hidden; a chosen empty one stays (to undo it)", () => {
    expect(chipVisible(0, false)).toBe(false);
    expect(chipVisible(0, true)).toBe(true);
    expect(chipVisible(3, false)).toBe(true);
  });
  it("empty messages say which filter is on", () => {
    expect(inboxEmpty("mentions", "Tasks")).toBe("No mentions in Tasks in the last 7 days, and none unread.");
    expect(inboxEmpty("action", "Materials")).toBe("No decisions waiting in Materials.");
    expect(inboxEmpty("all", null)).toMatch(/all caught up/);
    expect(notificationsEmpty("unread", "Punching & leave")).toBe("Nothing unread in Punching & leave. 🎉");
    expect(notificationsEmpty(null, null)).toBe("You're all caught up. 🎉");
  });
});

describe("14B · 8. Inbox window and canonical URLs", () => {
  const now = Date.parse("2027-01-14T12:00:00Z");
  it("the last 7 days, plus anything unread however old", () => {
    expect(inInboxWindow({ read_at: "x", created_at: "2027-01-08T12:00:00Z" }, now)).toBe(true);
    expect(inInboxWindow({ read_at: "x", created_at: "2027-01-06T12:00:00Z" }, now)).toBe(false);
    expect(inInboxWindow({ read_at: null, created_at: "2026-11-01T12:00:00Z" }, now)).toBe(true);
  });
  it("unknown, empty, repeated or extra filters don't match the clean URL (the page redirects)", () => {
    const clean = (show: string | null, type: string | null) => listHref("/inbox", { show, type });
    expect(canonicalOf("/inbox", { type: "tasks", show: "mentions" })).toBe(clean("mentions", "tasks"));
    expect(canonicalOf("/inbox", { type: "bogus" })).not.toBe(clean(null, pickCategory("bogus")));
    expect(canonicalOf("/inbox", { type: "" })).not.toBe(clean(null, pickCategory("")));
    expect(canonicalOf("/inbox", { show: ["action", "updates"] })).not.toBe(clean("action", null));
    expect(canonicalOf("/inbox", { foo: "1" })).not.toBe(clean(null, null));
    expect(pickNotificationShow("unread")).toBe("unread");
    expect(pickNotificationShow("other")).toBeNull();
    for (const p of ["src/app/(app)/inbox/page.tsx", "src/app/(app)/notifications/page.tsx"]) expect(src(p)).toMatch(/if \(canonicalOf\("\/(inbox|notifications)", sp\) !== q\(\{\}\)\) redirect\(q\(\{\}\)\);/);
  });
  it("Inbox explains why Notifications has more (deterministic, one line per reason)", () => {
    const page = src("src/app/(app)/inbox/page.tsx");
    expect(page).toContain("Why Notifications shows more");
    expect(page).toContain("one row per request");
    expect(page).toContain("data-inbox-window");
    expect(src("src/app/(app)/notifications/actions.ts")).toContain('.or(`read_at.is.null,created_at.gte.${since}`)');
  });
  it("one day heading everywhere", () => {
    expect(src("src/components/work/inbox-view.tsx")).toContain('<DayHeading as="h3" label={d.label} />');
    expect(src("src/components/notifications/notifications-list.tsx")).toContain("<DayHeading label={d.label} />");
  });
});

describe("14B · 1. Profile search covers everything and highlights", () => {
  it("parts beyond the groups", () => {
    const only = (q: string) => Object.entries(searchSettings(q).parts).filter(([, v]) => v).map(([k]) => k);
    expect(only("quiet")).toEqual(["quiet"]);
    expect(only("email")).toEqual(["email"]);
    expect(only("test")).toEqual(["device"]);
    expect(only("permission")).toEqual(["device"]);
    expect(only("urgent")).toEqual(["presets"]);
    expect(only("administrator")).toEqual(["system"]);
    expect(only("")).toHaveLength(6);
    expect(searchSettings("leave").groups.map((g) => g.key)).toEqual(["attendance"]);
    expect(searchSettings("zzz").any).toBe(false);
  });
  it("highlights the searched words", () => {
    expect(highlightParts("Quiet hours", "quiet")).toEqual([{ text: "Quiet", hit: true }, { text: " hours", hit: false }]);
    expect(highlightParts("A visit I'm on is moved", "visit moved").filter((p) => p.hit).map((p) => p.text)).toEqual(["visit", "moved"]);
    expect(highlightParts("x (y)", "(y")).toEqual([{ text: "x ", hit: false }, { text: "(y", hit: true }, { text: ")", hit: false }]);
  });
});

describe("14B · 3/7. device state, quiet hours and email in plain words", () => {
  const v = src("src/components/notifications/notification-settings.tsx");
  const hook = src("src/components/notifications/use-push-device.ts");
  it("this device: not set up / blocked / on, the permission, a test pop-up", () => {
    for (const w of ['word: "Not set up"', 'word: "Blocked"', 'word: "On"', 'word: "Not available yet"']) expect(v).toContain(w);
    expect(v).toContain('const PERMISSION_LABEL: Record<PushPermission, string> = { granted: "Allowed", denied: "Blocked", default: "Not asked yet"');
    expect(v).toContain("Show a test pop-up here");
    expect(hook).toContain("reg.showNotification(");
  });
  it("no phone instructions on a computer", () => {
    const computer = hook.slice(hook.indexOf("const COMPUTER_ADVICE"), hook.indexOf("const STEP_ADVICE"));
    expect(computer).not.toMatch(/phone|Android|Play services/i);
    expect(hook).toContain("(isPhone() ? STEP_ADVICE : COMPUTER_ADVICE)[step](err)");
    expect(v).toContain('{phone ? "If your phone asks, tap Allow." : "If your browser asks, click Allow."}');
    expect(v).not.toContain("README");
  });
  it("quiet hours: a switch (off clears both), every day, half-set warned", () => {
    expect(v).toContain('aria-label="Quiet hours"');
    expect(v).toContain("quiet_hours_from: v ? DEFAULT_QUIET.from : null, quiet_hours_to: v ? DEFAULT_QUIET.to : null");
    expect(v).toContain("weekends included (different days aren&apos;t possible)");
    expect(v).toContain("Set both times, or turn quiet hours off.");
  });
  it("email: when, where, and honest when the server can't send", () => {
    expect(v).toContain("Sent at about 6:30 in the morning (7:30 in summer), Malta time, to");
    expect(v).toContain("Email isn't set up on this server yet");
    expect(src("vercel.json")).toContain('"schedule": "30 5 * * *"'); // 05:30 UTC = 06:30 CET / 07:30 CEST
    expect(src("src/app/(app)/notifications/actions.ts")).toContain("emailAvailable: emailConfigured(),");
  });
  it("chat messages are pop-up only (no Bell only choice)", () => {
    expect(typeInfo("chat.message")!.pushOnly).toBe(true);
  });
});
