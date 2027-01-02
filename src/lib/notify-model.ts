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

/**
 * One taxonomy for the Inbox, Notifications and Profile (14B). Profile groups use the same keys and
 * labels as the Type filters; Mentions is its own group here and a "Show" filter on the two lists.
 * Assignment kinds (a task or ticket given to me, visits I'm booked on) sit first in their own group.
 */
export const PREF_GROUPS: PrefGroup[] = [
  {
    key: "tickets",
    label: "Tickets & visits",
    hint: "Aftersales tickets given to you, their deadlines, your visits and maintenance plans.",
    types: [
      { key: "ticket.assigned", label: "A ticket is given to me", urgency: "urgent" },
      { key: "ticket.sla", label: "A ticket's reply or fix is due soon, or overdue", urgency: "urgent" },
      { key: "ticket.new", label: "A new ticket nobody has yet (Aftersales managers)", urgency: "urgent" },
      { key: "booking.new", label: "I'm booked on a visit", urgency: "urgent" },
      { key: "booking.moved", label: "A visit I'm on is moved", urgency: "urgent" },
      { key: "booking.cancelled", label: "A visit I'm on is cancelled, or I'm taken off it", urgency: "urgent" },
      { key: "booking.reminder", label: "Reminder the day before a visit", urgency: "urgent" },
      { key: "ticket.customer", label: "The client writes on my ticket", urgency: "standard" },
      { key: "maint.overdue", label: "A maintenance plan is overdue", urgency: "standard" },
      { key: "maint.due", label: "A maintenance visit, service or renewal is coming up", urgency: "routine" },
      { key: "booking.followup", label: "The visit was yesterday and the ticket is still open", urgency: "routine" },
    ],
  },
  {
    key: "tasks",
    label: "Tasks",
    hint: "Project tasks given to you, comments on them, and personal to-dos.",
    types: [
      { key: "task.assigned", label: "Someone gives me a task", urgency: "urgent" },
      { key: "task.overdue", label: "My tasks are overdue", urgency: "standard" },
      { key: "task.due_soon", label: "My tasks are due today or tomorrow", urgency: "standard" },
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
    key: "attendance",
    label: "Punching & leave",
    hint: "Time & Attendance and leave.",
    types: [
      { key: "attendance.punch_out", label: "I'm still punched in after 12 hours (forgot to punch out?)", urgency: "urgent" },
      { key: "attendance.fix", label: "Punch corrections (asked for, approved)", urgency: "standard" },
      { key: "leave.request", label: "Someone asked for leave (approvers)", urgency: "standard" },
      { key: "leave.decision", label: "My leave was approved, not approved or cancelled", urgency: "standard" },
    ],
  },
  {
    key: "mentions",
    label: "Mentions",
    hint: "Someone writes @your name — in a chat, a task, a ticket or a daily update — or waits for your reply.",
    types: [
      { key: "mention", label: "Someone @mentions me", urgency: "standard" },
      { key: "comment.nudge", label: "Someone is waiting for my reply on a task comment", urgency: "standard" },
    ],
  },
  {
    key: "chats",
    label: "Chats",
    hint: "Messages in chats you can read (mute a chat to silence just that one). @mentions are under Mentions.",
    types: [{ key: "chat.message", label: "New chat messages pop up", urgency: "standard", pushOnly: true }],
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

// ---------------------------------------------------------------------------
// Categories: the Type filter on the Inbox and Notifications (the same words as Profile's groups)
// ---------------------------------------------------------------------------

export type Category = "tickets" | "tasks" | "materials" | "attendance" | "chats" | "daily" | "people" | "tenders" | "quotes" | "system";
export const CATEGORIES: { key: Category; label: string }[] = [
  { key: "tickets", label: "Tickets & visits" },
  { key: "tasks", label: "Tasks" },
  { key: "materials", label: "Materials" },
  { key: "attendance", label: "Punching & leave" },
  { key: "chats", label: "Chats" },
  { key: "daily", label: "Daily updates" },
  { key: "people", label: "New users" },
  { key: "tenders", label: "Tenders" },
  { key: "quotes", label: "Quotes" },
  { key: "system", label: "System" },
];
export const pickCategory = (v: string | undefined | null) => CATEGORIES.find((c) => c.key === v)?.key ?? null;
export const categoryLabel = (c: Category) => CATEGORIES.find((x) => x.key === c)!.label;

/** A notification's category. A mention goes where it was written (its link): a chat, a task, a ticket… */
export function categoryOf(type: string, link?: string | null): Category {
  const head = type.split(".")[0];
  if (type === "mention") {
    const l = link ?? "";
    if (!l || l.startsWith("/chats")) return "chats";
    if (/diary|daily/.test(l)) return "daily";
    if (l.startsWith("/aftersales")) return "tickets";
    if (l.startsWith("/materials")) return "materials";
    return "tasks";
  }
  if (head === "chat") return "chats";
  if (head === "ticket" || head === "booking" || head === "maint") return "tickets";
  if (head === "task" || head === "comment" || head === "personal") return "tasks";
  if (head === "material") return "materials";
  if (head === "leave" || head === "attendance") return "attendance";
  if (head === "daily") return "daily";
  // Tender Inbox (database update 0078): tender_new, tender_updated, tender_deadline…
  if (type.startsWith("tender")) return "tenders";
  // Quotes (database update 0081): quote_approval, quote_decision, quote_viewed, quote_status.
  if (type.startsWith("quote")) return "quotes";
  return "system";
}

/** Mentions (a "Show" filter on both lists): an @mention, or someone waiting for your reply. */
export const MENTION_TYPES = ["mention", "comment.nudge", "tender_mention"];
/**
 * Notifications that asked you to decide or start something. Their live, still-open versions are the
 * Inbox's Action required (one row per request, however many notifications it had).
 */
export const ACTION_TYPES = ["leave.request", "attendance.fix", "material.new", "ticket.assigned", "task.assigned"];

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
  { key: "urgent", label: "Only urgent", hint: "Pops up only for work given to you, urgent and new tickets, visits you're booked on, and a forgotten punch-out. Everything else waits in the bell 🔔." },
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

/** Newest day first: "Today · Thu 31 Dec", "Yesterday · Wed 30 Dec", then "Mon 28 Dec" (Malta days). Items keep their order. The same headings everywhere. */
export function byDay<T extends { created_at: string }>(items: T[], nowMs: number): { day: string; label: string; items: T[] }[] {
  const today = maltaDay(new Date(nowMs).toISOString());
  const yesterday = maltaDay(new Date(nowMs - 86_400_000).toISOString());
  const out: { day: string; label: string; items: T[] }[] = [];
  for (const n of items) {
    const d = maltaDay(n.created_at);
    let g = out.find((x) => x.day === d);
    if (!g) {
      const date = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
      const label = d === today ? `Today · ${date}` : d === yesterday ? `Yesterday · ${date}` : date;
      g = { day: d, label, items: [] };
      out.push(g);
    }
    g.items.push(n);
  }
  return out.sort((a, b) => b.day.localeCompare(a.day));
}

// ---------------------------------------------------------------------------
// Facets (14B): chip counts that agree in both directions
// ---------------------------------------------------------------------------

/**
 * Counts for two rows of chips — Show (sections; may overlap, e.g. Unread and Mentions) and Type
 * (categories; every row has exactly one). Each Show count respects the chosen Type and each Type count
 * the chosen Show, so a chip's number is always what tapping it lists. `shown` is the list itself.
 */
export function facets<T>(rows: T[], opt: { shows: { key: string; test: (r: T) => boolean }[]; cat: (r: T) => Category; show: string | null; category: Category | null }) {
  const showTest = (r: T) => !opt.show || !!opt.shows.find((s) => s.key === opt.show)?.test(r);
  const catTest = (r: T) => !opt.category || opt.cat(r) === opt.category;
  return {
    /** Show → Everything / All (with the chosen Type). */
    everything: rows.filter(catTest).length,
    shows: Object.fromEntries(opt.shows.map((s) => [s.key, rows.filter((r) => catTest(r) && s.test(r)).length])) as Record<string, number>,
    /** Type → All (with the chosen Show). */
    allTypes: rows.filter(showTest).length,
    categories: Object.fromEntries(CATEGORIES.map((c) => [c.key, rows.filter((r) => showTest(r) && opt.cat(r) === c.key).length])) as Record<Category, number>,
    shown: rows.filter((r) => showTest(r) && catTest(r)),
  };
}

/** A chip is listed when it has something, or it's the one chosen (so you can see and undo it). */
export const chipVisible = (count: number, selected: boolean) => count > 0 || selected;

// ---------------------------------------------------------------------------
// The Inbox's window (14B): the last 7 days, plus anything still unread
// ---------------------------------------------------------------------------

export const INBOX_DAYS = 7;
/** Notifications are kept this long (the database's cleanup_old_data). */
export const KEPT_DAYS = 90;
export const inInboxWindow = (n: { read_at: string | null; created_at: string }, nowMs: number) => !n.read_at || Date.parse(n.created_at) >= nowMs - INBOX_DAYS * 86_400_000;
export const shortDate = (ms: number) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Malta" }).format(new Date(ms));

// ---------------------------------------------------------------------------
// Find a setting (14B): every part of Profile → Notifications
// ---------------------------------------------------------------------------

export type SettingPart = "device" | "master" | "presets" | "system" | "quiet" | "email";
const PART_WORDS: Record<SettingPart, string> = {
  device: "pop-ups on this phone this computer device browser permission allow allowed blocked test pop-up turn on notifications",
  master: "pop-ups on all my devices phones computers everywhere switch off",
  presets: "what pops up preset only urgent standard everything",
  system: "system messages from an administrator announcement office always on",
  quiet: "quiet hours night sleep do not disturb times silent every day weekend",
  email: "daily email summary digest morning mail inbox",
};
const words = (q: string) => q.toLowerCase().trim().split(/\s+/).filter(Boolean);

/** Which parts and groups match the search (all of them when it's empty). */
export function searchSettings(q: string) {
  const w = words(q);
  const parts = Object.fromEntries((Object.keys(PART_WORDS) as SettingPart[]).map((k) => [k, !w.length || w.every((x) => PART_WORDS[k].includes(x))])) as Record<SettingPart, boolean>;
  const groups = searchPrefs(q);
  return { parts, groups, any: groups.length > 0 || Object.values(parts).some(Boolean) };
}

/** Text split so the searched words can be highlighted (<mark>). */
export function highlightParts(text: string, q: string): { text: string; hit: boolean }[] {
  const w = words(q).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!w.length) return [{ text, hit: false }];
  const re = new RegExp(`(${w.join("|")})`, "gi");
  return text
    .split(re)
    .filter((t) => t)
    .map((t) => ({ text: t, hit: w.some((x) => new RegExp(`^${x}$`, "i").test(t)) }));
}

// ---------------------------------------------------------------------------
// The Notifications page's filters (14B)
// ---------------------------------------------------------------------------

export type IndexRow = { id: string; type: string; link: string | null; read_at: string | null; created_at: string; actor_id: string | null };

/** ?show= on Notifications. They overlap: an unread mention is in all three. */
export const NOTIFICATION_SHOWS = [
  { key: "unread", label: "Unread", test: (r: Pick<IndexRow, "read_at" | "type">) => !r.read_at },
  { key: "action", label: "Action required", test: (r: Pick<IndexRow, "read_at" | "type">) => ACTION_TYPES.includes(r.type) },
  { key: "mentions", label: "Mentions", test: (r: Pick<IndexRow, "read_at" | "type">) => MENTION_TYPES.includes(r.type) },
] as const;
export type NotificationShow = (typeof NOTIFICATION_SHOWS)[number]["key"];
export const pickNotificationShow = (v: string | undefined | null): NotificationShow | null => NOTIFICATION_SHOWS.find((s) => s.key === v)?.key ?? null;
export const NOTIFICATIONS_PAGE = 40;

export function notificationFacets<T extends Pick<IndexRow, "read_at" | "type" | "link">>(rows: T[], show: NotificationShow | null, category: Category | null) {
  return facets(rows, { shows: NOTIFICATION_SHOWS.map((s) => ({ key: s.key as string, test: (r: T) => s.test(r) })), cat: (r) => categoryOf(r.type, r.link), show, category });
}

/** The canonical URL of a list (unknown or empty filters dropped; fixed order). */
export function listHref(base: string, params: Record<string, string | null | undefined>) {
  const u = new URLSearchParams();
  for (const k of Object.keys(params).sort()) if (params[k]) u.set(k, params[k]!);
  return u.size ? `${base}?${u}` : base;
}

/** Empty messages that say which filter is on (14B). */
export function inboxEmpty(section: "action" | "mentions" | "updates" | "all", typeLabel: string | null) {
  const inT = typeLabel ? ` in ${typeLabel}` : "";
  if (section === "action") return typeLabel ? `No decisions waiting${inT}.` : "Nothing waiting for your decision. 👍";
  if (section === "mentions") return typeLabel ? `No mentions${inT} in the last ${INBOX_DAYS} days, and none unread.` : `No one has mentioned you in the last ${INBOX_DAYS} days.`;
  if (section === "updates") return typeLabel ? `No updates${inT} in the last ${INBOX_DAYS} days, and none unread.` : `No updates in the last ${INBOX_DAYS} days, and none unread.`;
  return typeLabel ? `Nothing${inT} — no decisions waiting, and no mentions or updates in the last ${INBOX_DAYS} days.` : `You're all caught up — nothing waiting, and no news in the last ${INBOX_DAYS} days. 🎉`;
}

export function notificationsEmpty(show: NotificationShow | null, typeLabel: string | null) {
  const inT = typeLabel ? ` in ${typeLabel}` : "";
  if (show === "unread") return `Nothing unread${inT}. 🎉`;
  if (show === "action") return `No notifications asking for a decision${inT} in the last ${KEPT_DAYS} days.`;
  if (show === "mentions") return `No mentions${inT} in the last ${KEPT_DAYS} days.`;
  return typeLabel ? `No notifications${inT} in the last ${KEPT_DAYS} days.` : "You're all caught up. 🎉";
}
