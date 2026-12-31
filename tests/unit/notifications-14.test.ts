import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_TYPES, PREF_GROUPS, actionLabel, byDay, groupSummary, levelOf, presetOf, presetTypes, pushAllowed, searchPrefs, setLevel, typeInfo, typeLabel } from "@/lib/notify-model";
import { prefsSchema } from "@/lib/validation/notifications";
import { inboxSectionOf, inboxTypeOf, pickInboxSection } from "@/lib/work";

const src = (p: string) => readFileSync(p, "utf8");
const base = { push_enabled: true, email_digest: true, quiet_hours_from: null, quiet_hours_to: null };

describe("Prompt 14 · preference groups and levels", () => {
  it("the groups the brief asks for, covering every switchable type once", () => {
    // 14B: the same words as the Inbox / Notifications Type filters; Mentions and Chats split.
    expect(PREF_GROUPS.map((g) => g.label)).toEqual(["Tickets & visits", "Tasks", "Materials", "Punching & leave", "Mentions", "Chats", "Daily updates"]);
    const keys = ALL_TYPES.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    // Every type the database sends (app.notify and the due/maintenance jobs).
    for (const k of ["task.assigned", "ticket.assigned", "ticket.sla", "ticket.new", "ticket.customer", "booking.new", "booking.moved", "booking.cancelled", "booking.reminder", "booking.followup", "maint.due", "maint.overdue", "task.status", "task.comment", "task.due_soon", "task.overdue", "comment.nudge", "comment.reaction", "personal.due", "material.new", "material.status", "material.comment", "attendance.punch_out", "attendance.fix", "leave.request", "leave.decision", "mention", "chat.message", "daily.new", "daily.comment", "daily.reminder"])
      expect(keys, k).toContain(k);
  });
  it("Pop up / Bell only / Off are stored in the existing types column (no schema change)", () => {
    const t = typeInfo("task.status")!;
    expect(levelOf({}, t)).toBe("push");
    expect(setLevel({}, t, "bell")).toEqual({ "push:task.status": false });
    expect(setLevel({ "push:task.status": false }, t, "off")).toEqual({ "task.status": false });
    expect(setLevel({ "task.status": false }, t, "push")).toEqual({});
    // Chat messages are pop-ups only (not bell notifications): Off is the existing chat.message switch.
    const chat = typeInfo("chat.message")!;
    expect(setLevel({}, chat, "off")).toEqual({ "chat.message": false });
    expect(levelOf({ "chat.message": false }, chat)).toBe("off");
  });
  it("saves are validated against the full list (before: ticket/visit/leave switches failed)", () => {
    expect(prefsSchema.safeParse({ ...base, types: { "ticket.assigned": false, "push:booking.reminder": false, "leave.decision": false } }).success).toBe(true);
    expect(prefsSchema.safeParse({ ...base, types: presetTypes("urgent") }).success).toBe(true);
    expect(prefsSchema.safeParse({ ...base, types: { "made.up": true } }).success).toBe(false);
    expect(prefsSchema.safeParse({ ...base, types: { "push:made.up": false } }).success).toBe(false);
  });
});

describe("Prompt 14 · presets and the push rule", () => {
  it("Only urgent pops up for assignments, urgent tickets, today's visits and safety; nothing is switched off", () => {
    const u = presetTypes("urgent");
    expect(Object.values(u).every((v) => v === false)).toBe(true);
    const pops = ALL_TYPES.filter((t) => pushAllowed(u, t.key)).map((t) => t.key).sort();
    expect(pops).toEqual(["attendance.punch_out", "booking.cancelled", "booking.moved", "booking.new", "booking.reminder", "task.assigned", "ticket.assigned", "ticket.new", "ticket.sla"]);
    expect(ALL_TYPES.filter((t) => levelOf(u, t) === "off").map((t) => t.key)).toEqual(["chat.message"]); // chat pop-ups are its only form
  });
  it("Standard adds mentions, chats, client replies and things due; Everything is the default", () => {
    const s = presetTypes("standard");
    for (const k of ["mention", "chat.message", "ticket.customer", "task.overdue", "material.status", "leave.decision"]) expect(pushAllowed(s, k), k).toBe(true);
    for (const k of ["task.status", "comment.reaction", "daily.new", "maint.due"]) expect(pushAllowed(s, k), k).toBe(false);
    expect(presetTypes("all")).toEqual({});
    expect(presetOf({})).toBe("all");
    expect(presetOf(s)).toBe("standard");
    expect(presetOf({ ...s, "task.status": false })).toBeNull(); // Custom
  });
  it("administrators' messages always pop up; the sender skips bell-only types", () => {
    expect(pushAllowed({ announcement: false }, "announcement")).toBe(true);
    expect(pushAllowed(null, "task.status")).toBe(true);
    const push = src("src/lib/notify/push.ts");
    expect(push).toContain("const bellOnly = !!o.type && !pushAllowed(p?.types as Record<string, boolean> | undefined, o.type);");
    expect(push).toContain('select("user_id, push_enabled, quiet_hours_from, quiet_hours_to, types")');
  });
  it("summaries and search", () => {
    const tasks = PREF_GROUPS.find((g) => g.key === "tasks")!;
    expect(groupSummary({}, tasks)).toBe("All pop up");
    expect(groupSummary(presetTypes("standard"), tasks)).toBe("4 pop up · 3 bell only"); // task.assigned moved in, comment.nudge out to Mentions
    expect(groupSummary(Object.fromEntries(tasks.types.map((t) => [t.key, false])), tasks)).toBe("Off");
    expect(searchPrefs("leave").map((g) => g.key)).toEqual(["attendance"]);
    expect(searchPrefs("visit").flatMap((g) => g.types.map((t) => t.key))).toContain("booking.moved");
    expect(searchPrefs("zzz")).toEqual([]);
  });
});

describe("Prompt 14 · Profile screen copy (honest about the backend)", () => {
  const v = src("src/components/notifications/notification-settings.tsx");
  it("presets, groups with switches, search, System always on", () => {
    expect(v).toContain('aria-label="Find a setting"');
    expect(v).toContain("onClick={() => save({ ...prefs, types: presetTypes(p.key) })}");
    expect(v).toContain("Messages from an administrator — always on, and they pop up even in quiet hours.");
  });
  it("no 'phone' on a computer; Off really means not in the bell; quiet hours aren't sent later", () => {
    expect(v).toContain('const device = phone ? "this phone" : "this computer";');
    expect(v).not.toContain("You always see everything in the bell");
    expect(v).not.toContain(">Phone notifications<");
    expect(v).toContain("you don&apos;t get it at all — not even in the bell");
    expect(v).toContain("it isn&apos;t sent again later");
  });
});

describe("Prompt 14 · Inbox", () => {
  it("types: Tickets, Tasks, Materials, Punching, Chats; sections filter", () => {
    expect(inboxTypeOf("mention")).toBe("chats");
    expect(inboxTypeOf("attendance.punch_out")).toBe("attendance");
    expect(inboxSectionOf("mention")).toBe("mentions");
    expect(pickInboxSection("action")).toBe("action");
    expect(pickInboxSection("nope")).toBeNull();
  });
  it("rows say kind, title, project, time and action; days newest first", () => {
    expect(typeLabel("ticket.sla")).toBe("Ticket");
    expect(typeLabel("booking.moved")).toBe("Visit");
    expect(actionLabel("ticket.sla", "/aftersales/tickets/1")).toBe("Open ticket");
    expect(actionLabel("mention", "/chats/x")).toBe("Open chat");
    expect(actionLabel("material.status", "/materials/1")).toBe("Open request");
    expect(actionLabel("task.status", null)).toBeNull();
    const now = Date.parse("2027-01-14T10:00:00Z");
    const g = byDay([{ created_at: "2027-01-14T09:00:00Z" }, { created_at: "2027-01-13T22:30:00Z" }, { created_at: "2027-01-13T22:59:00Z" }, { created_at: "2027-01-11T08:00:00Z" }], now);
    // 22:30 and 22:59 UTC on the 13th are 23:30 / 23:59 in Malta: still the 13th (Yesterday).
    expect(g.map((d) => [d.label, d.items.length])).toEqual([["Today · Thu 14 Jan", 1], ["Yesterday · Wed 13 Jan", 2], ["Mon 11 Jan", 1]]);
  });
  it("Mark as read is for what's shown, never decisions; every unread is listed so counts match the badges", () => {
    const v = src("src/components/work/inbox-view.tsx");
    expect(v).toContain("{show !== \"action\" && unreadShown.length > 0 && (");
    expect(v).toContain("Mark as read never clears them.");
    expect(v).toContain("<strong className=\"tabular-nums\">{filtered ? unreadAll : bell}</strong>");
    const page = src("src/app/(app)/inbox/page.tsx");
    expect(page).toContain("loadInboxNotifications(nowMs)");
    expect(page).toContain('supabase.rpc("get_unread_total")');
    expect(page).toContain("const hiddenUnread = notifications.filter((n) => !n.read_at && !listed.includes(n)).map((n) => n.id);");
    expect(src("src/lib/data/badges.ts")).toContain('supabase.rpc("get_unread_total")');
  });
});
