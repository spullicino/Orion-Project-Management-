/** Job visit helpers shared by the screens, the server and the PDF (no server-only code). */
import type { RemoteMethod, VisitLogKind, VisitMode } from "@/types/database";

export const REMOTE_METHOD: Record<RemoteMethod, { label: string; emoji: string; refHint: string }> = {
  phone: { label: "Phone call", emoji: "📞", refHint: "e.g. number called" },
  remote_desktop: { label: "Remote desktop", emoji: "🖥", refHint: "e.g. AnyDesk / TeamViewer ID" },
  email: { label: "Email or WhatsApp", emoji: "✉️", refHint: "e.g. who you wrote to" },
  other: { label: "Other", emoji: "💬", refHint: "How it was done" },
};
export const REMOTE_METHODS = Object.keys(REMOTE_METHOD) as RemoteMethod[];

export const LOG_KIND: Record<VisitLogKind, string> = { travel: "Travel", onsite: "On site", pause: "Pause", remote: "Remote" };

export type TimeLog = { kind: VisitLogKind; started_at: string; ended_at: string | null };

/** Minutes of one kind of time, counting a running timer up to `nowMs`. */
export function minutesOf(logs: TimeLog[], kind: VisitLogKind, nowMs: number) {
  return Math.round(logs.filter((l) => l.kind === kind).reduce((n, l) => n + Math.max(0, (l.ended_at ? Date.parse(l.ended_at) : nowMs) - Date.parse(l.started_at)) / 60000, 0));
}

/** "Remote support" or "On site" for a visit. */
export const visitModeLabel = (mode: VisitMode) => (mode === "remote" ? "Remote support" : "On site");

/**
 * A start and end (ISO, Malta time) from a day, a start time and either an end time
 * or a duration in minutes. An end time before the start means it ran past midnight.
 */
export function manualRange(day: string, start: string, end: string | null, durationMin: number | null): { start: string; end: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(start)) return null;
  const s = maltaToUtc(day, start);
  if (!s) return null;
  let e: Date | null = null;
  if (durationMin != null) {
    if (!Number.isFinite(durationMin) || durationMin <= 0) return null;
    e = new Date(s.getTime() + durationMin * 60000);
  } else if (end && /^\d{2}:\d{2}$/.test(end)) {
    e = maltaToUtc(day, end);
    if (e && e <= s) e = new Date(e.getTime() + 86400000);
  }
  return e ? { start: s.toISOString(), end: e.toISOString() } : null;
}

/** A wall-clock time in Malta on a day, as a Date (works across summer/winter time). */
export function maltaToUtc(day: string, hhmm: string): Date | null {
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  if ([y, m, d, hh, mm].some((n) => !Number.isFinite(n)) || hh > 23 || mm > 59) return null;
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  // Malta's offset at that moment (+1 or +2 hours).
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Malta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  let offsetMin = get("hour") * 60 + get("minute") - (hh * 60 + mm);
  if (offsetMin > 720) offsetMin -= 1440;
  if (offsetMin <= -720) offsetMin += 1440;
  return new Date(guess - offsetMin * 60000);
}
