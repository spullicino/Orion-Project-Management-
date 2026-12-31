/**
 * Notifications (Prompt 14): what each notification type is, the preference groups and presets, the push
 * rule, and how the Inbox and Notifications pages group and label rows. Pure — used by the server (push
 * sender, validation), the browser and tests.
 *
 * Preferences are stored in notification_preferences.types (jsonb, no schema change):
 *   types["<type>"] === false       → off: not created at all (no bell, no push) — the database's app.notify
 *   types["push:<type>"] === false  → bell only: it's in the bell 🔔 (and the morning email if unread), no pop-up
 *   missing                         → on, and it pops up
 * Chat messages aren't bell notifications: "chat.message" is only the pop-up switch (the database's chat push).
 */

export type Level = "push" | "bell" | "off";
export type Urgency = "urgent" | "standard" | "routine";

export type TypeInfo = { key: string; label: string; urgency: Urgency; /** chat.message: pop-up only (no bell). */ pushOnly?: boolean };
export type PrefGroup = { key: string; label: string; hint: string; types: TypeInfo[] };

export const PREF_GROUPS: PrefGroup[] = [
  {
    key: "assignments",
    label: "Assignments & schedule",
    hint: "Work given to you and the visits you're booked on.",
    types: [
      { key: "task.assigned", label: "Someone gives me a task", urgency: "urgent" },
      { key: "ticket.assigned", label: "A ticket is given to me", urgency: "urgent" },
      { key: "booking.new", label: "I'm booked on a visit", urgency: "urgent" },
      { key: "booking.moved", label: "A visit I'm on is moved", urgency: "urgent" },
      { key: "booking.cancelled", label: "A visit I'm on is cancelled, or I'm taken off it", urgency: "urgent" },
      { key: "booking.reminder", label: "Reminder the day before a visit", urgency: "urgent" },
      { key: "booking.followup", label: "The visit was yesterday and the ticket is still open", urgency: "routine" },
    ],
  },
  {
    key: "tickets",
    label: "Tickets & maintenance",
    hint: "Aftersales tickets, deadlines and maintenance plans.",
    types: [
      { key: "ticket.sla", label: "A ticket's reply or fix is due soon, or overdue", urgency: "urgent" },
      { key: "ticket.new", label: "A new ticket nobody has yet (Aftersales managers)", urgency: "urgent" },
      { key: "ticket.customer", label: "The client writes on my ticket", urgency: "standard" },
      { key: "maint.overdue", label: "A maintenance plan is overdue", urgency: "standard" },
      { key: "maint.due", label: "A maintenance visit, service or renewal is coming up", urgency: "routine" },
    ],
  },
  {
    key: "tasks",
    label: "Tasks",
    hint: "Your project tasks, comments on them, and personal to-dos.",
    types: [
      { key: "task.overdue", label: "My tasks are overdue", urgency: "standard" },
      { key: "task.due_soon", label: "My tasks are due today or tomorrow", urgency: "standard" },
      { key: "comment.nudge", label: "Someone is waiting for my reply on a task comment", urgency: "standard" },
      { key: "personal.due", label: "My personal to-dos are due", urgency: "standard" },
      { key: "task.comment", label: "Comments on my tasks", urgency: "routine" },
      { key: "task.status", label: "Status changes on my tasks", urgency: "routine" },
      { key: "comment.reaction", label: "Someone reacts to my task comment", urgency: "routine" },
    ],
  },
  {
    key: "materials",
    label: "Materials",
    hint: "Material requests on your projects.",
    types: [
      { key: "material.status", label: "Updates on my material requests (ordered, delivered…)", urgency: "standard" },
      { key: "material.new", label: "New material requests on my projects (managers)", urgency: "routine" },
      { key: "material.comment", label: "Comments on material requests", urgency: "routine" },
    ],
  },
  {
    key: "punching",
    label: "Punching & leave",
    hint: "Time & Attendance and leave.",
    types: [
      { key: "attendance.punch_out", label: "I'm still punched in after 12 hours", urgency: "urgent" },
      { key: "attendance.fix", label: "Punch corrections (asked for, approved)", urgency: "standard" },
      { key: "leave.request", label: "Someone asked for leave (approvers)", urgency: "standard" },
      { key: "leave.decision", label: "My leave was approved, not approved or cancelled", urgency: "standard" },
    ],
  },
  {
    key: "chats",
    label: "Chats & mentions",
    hint: "Messages in chats you can read (mute a chat to silence just that one).",
    types: [
      { key: "mention", label: "Someone @mentions me", urgency: "standard" },
      { key: "chat.message", label: "New chat messages pop up", urgency: "standard", pushOnly: true },
    ],
  },
  {
    key: "daily",
    label: "Daily updates",
    hint: "Daily site updates and the reminder to post yours.",
    types: [
      { key: "daily.reminder", label: "Reminder to post my daily update (technicians)", urgency: "standard" },
      { key: "daily.new", label: "New daily updates on my projects (managers)", urgency: "routine" },
      { key: "daily.comment", label: "Comments on my daily updates (and ones I commented on)", urgency: "routine" },
    ],
  },
];

/** Messages from an administrator: always on, always pop up (even in quiet hours). */
export const SYSTEM_TYPES = ["announcement", "test"];

export const ALL_TYPES = PREF_GROUPS.flatMap((g) => g.types);
export const TYPE_KEYS = ALL_TYPES.map((t) => t.key);
export const typeInfo = (key: string) => ALL_TYPES.find((t) => t.key === key);
export const pushKey = (type: string) => `push:${type}`;
/** Every key a saved `types` may hold. */
export const PREF_KEYS = new Set([...TYPE_KEYS, ...TYPE_KEYS.map(pushKey)]);

export type Types = Record<string, boolean>;

export function levelOf(types: Types, t: TypeInfo): Level {
  if (types[t.key] === false) return "off";
  if (t.pushOnly) return "push";
  return types[pushKey(t.key)] === false ? "bell" : "push";
}

/** A new `types` with one type at a level (only the keys that differ from "on, pops up" are kept). */
export function setLevel(types: Types, t: TypeInfo, level: Level): Types {
  const next = { ...types };
  delete next[t.key];
  delete next[pushKey(t.key)];
  if (level === "off" || (t.pushOnly && level === "bell")) next[t.key] = false;
  else if (level === "bell") next[pushKey(t.key)] = false;
  return next;
}

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

export type Preset = "urgent" | "standard" | "all";
export const PRESETS: { key: Preset; label: string; hint: string }[] = [
  { key: "urgent", label: "Only urgent", hint: "Pops up only for work given to you, urgent tickets, today's visits and safety. Everything else waits in the bell 🔔." },
  { key: "standard", label: "Standard", hint: "Also pops up for mentions, chats, client replies and things due. Routine updates wait in the bell." },
  { key: "all", label: "Everything", hint: "Everything pops up as it happens." },
];

const POPS: Record<Preset, Urgency[]> = { urgent: ["urgent"], standard: ["urgent", "standard"], all: ["urgent", "standard", "routine"] };

/** A preset never switches anything off: everything stays in the bell; it only chooses what pops up. */
export function presetTypes(p: Preset): Types {
  let t: Types = {};
  for (const x of ALL_TYPES) t = setLevel(t, x, POPS[p].includes(x.urgency) ? "push" : "bell");
  return t;
}

/** Which preset the settings are (null: changed by hand — "Custom"). */
export function presetOf(types: Types): Preset | null {
  const same = (a: Types, b: Types) => TYPE_KEYS.every((k) => levelOf(a, typeInfo(k)!) === levelOf(b, typeInfo(k)!));
  return PRESETS.map((p) => p.key).find((p) => same(types, presetTypes(p))) ?? null;
}

/** "All on", "Off", "3 pop up · 2 bell only"… */
export function groupSummary(types: Types, g: PrefGroup) {
  const levels = g.types.map((t) => levelOf(types, t));
  const pop = levels.filter((l) => l === "push").length;
  const bell = levels.filter((l) => l === "bell").length;
  if (!pop && !bell) return "Off";
  if (pop === levels.length) return "All pop up";
  return [pop && `${pop} pop up`, bell && `${bell} bell only`, levels.length - pop - bell && `${levels.length - pop - bell} off`].filter(Boolean).join(" · ");
}

/** Find a setting: by its words or its group's. */
export function searchPrefs(q: string): PrefGroup[] {
  const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return PREF_GROUPS;
  const hit = (s: string) => words.every((w) => s.toLowerCase().includes(w));
  return PREF_GROUPS.map((g) => (hit(`${g.label} ${g.hint}`) ? g : { ...g, types: g.types.filter((t) => hit(`${t.label} ${g.label}`)) })).filter((g) => g.types.length);
}

/**
 * Does this notification pop up? Off and bell-only types don't; administrators' messages always do.
 * (The master switch, devices and quiet hours are checked by the sender.)
 */
export function pushAllowed(types: Types | null | undefined, type: string) {
  if (SYSTEM_TYPES.includes(type)) return true;
  const t = types ?? {};
  return t[type] !== false && t[pushKey(type)] !== false;
}

// ---------------------------------------------------------------------------
// Rows: type, action, day groups
// ---------------------------------------------------------------------------

/** The row's first line: what kind of thing it is. */
export function typeLabel(type: string) {
  const head = type.split(".")[0];
  if (type === "mention") return "Mention";
  if (head === "ticket") return "Ticket";
  if (head === "booking") return "Visit";
  if (head === "maint") return "Maintenance";
  if (head === "task" || head === "comment") return "Task";
  if (head === "personal") return "To-do";
  if (head === "material") return "Materials";
  if (head === "attendance") return "Punching";
  if (head === "leave") return "Leave";
  if (head === "daily") return "Daily update";
  if (type === "announcement") return "From the office";
  return "Update";
}

/** The row's action, in words ("Open ticket"). */
export function actionLabel(type: string, link: string | null) {
  if (!link) return null;
  if (link.startsWith("/chats")) return "Open chat";
  const l = typeLabel(type);
  return l === "Update" || l === "From the office" ? "Open" : `Open ${l === "Materials" ? "request" : l === "Daily update" ? "update" : l.toLowerCase()}`;
}

const maltaDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date(iso));

/** Newest day first: Today, Yesterday, then "Mon 29 Dec" (Malta days). Items keep their order. */
export function byDay<T extends { created_at: string }>(items: T[], nowMs: number): { day: string; label: string; items: T[] }[] {
  const today = maltaDay(new Date(nowMs).toISOString());
  const yesterday = maltaDay(new Date(nowMs - 86_400_000).toISOString());
  const out: { day: string; label: string; items: T[] }[] = [];
  for (const n of items) {
    const d = maltaDay(n.created_at);
    let g = out.find((x) => x.day === d);
    if (!g) {
      const label = d === today ? "Today" : d === yesterday ? "Yesterday" : new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
      g = { day: d, label, items: [] };
      out.push(g);
    }
    g.items.push(n);
  }
  return out.sort((a, b) => b.day.localeCompare(a.day));
}
