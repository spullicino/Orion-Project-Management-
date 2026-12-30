/** Messages are saved cut to their first 200 characters — a body that long may be longer. */
export const BODY_SAVED_LIMIT = 200;

/**
 * Can a notification be ticked off (✓ Mark as read) without opening it? Only when the
 * whole message is already on screen: no files (📎), the saved text isn't cut short,
 * and the text isn't cut by the list's 2-line limit (`clamped`, measured on the phone).
 */
export function wholeMessageShown(n: { body: string | null; files?: number; docs?: number }, clamped: boolean) {
  if ((n.files ?? 0) + (n.docs ?? 0) > 0) return false;
  if ((n.body?.length ?? 0) >= BODY_SAVED_LIMIT) return false;
  return !clamped;
}

const plural = (k: number, noun: string) => `${k} ${noun}${k === 1 ? "" : "s"}`;
/** "2 attachments"; daily updates count photos and files apart ("3 photos · 1 file"). */
export function fileLabel(n: { type: string; files?: number; docs?: number }) {
  const k = n.files ?? 0;
  if (n.type !== "daily.new") return plural(k, "attachment");
  const d = n.docs ?? 0;
  return [k ? plural(k, "photo") : null, d ? plural(d, "file") : null].filter(Boolean).join(" · ");
}

/**
 * The project's name, unless the title already says it (e.g. "… posted a daily update · Solair").
 * Shown on the 🔔 list and added to phone notifications so people know which project it's about.
 */
export function projectLabel(title: string, project: string | null | undefined): string | null {
  if (!project) return null;
  return title.toLowerCase().includes(project.toLowerCase()) ? null : project;
}

/** Phone notification text: "Project · body" (or just the project when there's no body). */
export function pushBody(title: string, body: string | null, project: string | null | undefined): string {
  const p = projectLabel(title, project);
  if (!p) return body ?? "";
  return body ? `${p} · ${body}` : p;
}

/**
 * Unread means one thing everywhere — read_at is empty: the menu badge, the
 * row's look and "Mark all as read" all use this.
 */
export const isUnread = (n: { read_at: string | null }) => !n.read_at;

/**
 * How a row looks. Read rows used to differ from unread only by a slightly
 * lighter weight (medium vs semibold), so a fully read list still looked bold.
 * Now: unread = semibold, dark text, blue icon, light-blue background, a blue
 * bar on the left and a dot; read = normal weight, grey text and icon, none of those.
 */
export function notificationLook(n: { read_at: string | null; type: string }) {
  const unread = isUnread(n);
  return {
    unread,
    row: unread ? "bg-primary/5 shadow-[inset_3px_0_0_var(--color-primary)]" : "",
    title: unread ? "font-semibold text-foreground" : "font-normal text-muted-foreground",
    icon: n.type === "task.overdue" && unread ? "bg-destructive/10 text-destructive" : unread ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
  };
}

/**
 * Show "Mark all as read" only when something is unread: on screen, or counted
 * by the badge (all of your notifications, not just the ones loaded).
 */
export const showMarkAllRead = (items: { read_at: string | null }[], badgeCount: number) => items.some(isUnread) || badgeCount > 0;
