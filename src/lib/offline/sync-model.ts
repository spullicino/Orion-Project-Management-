/**
 * The Sync Centre's view of everything saved on this device and not yet on the server (Prompt 20).
 * Pure functions only (no browser APIs), so the rules can be unit-tested.
 */

export type SyncKind = "daily" | "material" | "punch" | "visit";

/**
 * waiting   — will be sent automatically (now, or at the next try)
 * syncing   — being sent right now
 * failed    — the server refused it; the person can try again or remove it
 * attention — a conflict: the server already has something that disagrees (a punch, a visit's timer).
 *             Never resolved automatically — the person decides.
 * blocked   — waits for an earlier change on the same visit that needs attention (order is kept)
 */
export type SyncState = "waiting" | "syncing" | "failed" | "attention" | "blocked";

export type SyncEntry = {
  key: string;
  kind: SyncKind;
  /** "Punch in", "Daily update", "Material request", "Visit · Start work"… */
  title: string;
  /** Project, ticket or job name. */
  where: string;
  /** The related record (or where it will appear). */
  href: string;
  created_at: number;
  attempts: number;
  /** Already in safe wording (see safeError). */
  error?: string;
  next_retry_at?: number;
  state: SyncState;
  /** The record itself is saved; only photos/files are still on their way. */
  recordSaved?: boolean;
  photos?: { done: number; total: number };
  files?: { done: number; total: number };
  /** 0–100 while sending. */
  percent?: number;
  /** A punch is never removed without this wording being shown first. */
  discardWarning: string;
};

export type RecentSync = { key: string; kind: SyncKind; title: string; where: string; href: string; at: number };

/** Waits between automatic tries: 30 s, 1, 2, 4, 8 min, then every 15 min. */
export function retryDelay(attempts: number) {
  return Math.min(15 * 60_000, 30_000 * 2 ** Math.max(0, attempts - 1));
}

/** Due for an automatic try? (Sync now / Retry ignore the wait.) */
export function isDue(item: { next_retry_at?: number }, now: number) {
  return !item.next_retry_at || item.next_retry_at <= now;
}

/** Plain, safe wording for an error: never a stack trace, SQL or an internal code. */
export function safeError(msg?: string | null): string | undefined {
  if (!msg) return undefined;
  const m = String(msg);
  if (/SIGNED_OUT|sign in again|JWT|refresh token|not authenticated/i.test(m)) return "Please sign in again — it sends once you have.";
  if (/failed to fetch|networkerror|network error|load failed|fetch failed|timed? ?out|timeout|no connection|ECONN|aborted|offline|upload failed \(0\)/i.test(m))
    return "Couldn't reach the server (weak or no signal). It will try again by itself.";
  if (/violates|duplicate key|PGRST|syntax error|relation "|column "|does not exist|schema cache|TypeError|ReferenceError|undefined|null value|\bat \S+ \(|https?:\/\/|\{|\}/i.test(m))
    return "The server couldn't save it. Try again — tell your administrator if it keeps happening.";
  return m.length > 180 ? `${m.slice(0, 177)}…` : m;
}

/** A refused punch or visit change is a conflict: the server has something that disagrees. */
export function isConflict(kind: SyncKind, msg?: string | null) {
  if (!msg) return false;
  if (kind === "punch") return /already punched in|not punched in|later punch|more than a day old|ask a manager/i.test(msg);
  if (kind === "visit") return /signed|locked|finished|already|later|can't change this visit/i.test(msg);
  return false;
}

const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" });
const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Malta" });

/** "10:42" today, "Tue 3 Jan, 10:42" otherwise (Malta time). */
export function whenText(ms: number, now: number) {
  const same = DAY.format(new Date(ms)) === DAY.format(new Date(now));
  return same ? TIME.format(new Date(ms)) : `${DAY.format(new Date(ms))}, ${TIME.format(new Date(ms))}`;
}

/** "in 2 min", "in 30 s", "now". */
export function nextTryText(at: number | undefined, now: number) {
  if (!at || at <= now) return "now";
  const s = Math.round((at - now) / 1000);
  if (s < 60) return `in ${s} s`;
  return `in ${Math.round(s / 60)} min`;
}

export const STATE_LABEL: Record<SyncState, string> = {
  waiting: "Waiting",
  syncing: "Syncing",
  failed: "Failed — retry",
  attention: "Needs attention",
  blocked: "Waiting for the change above",
};

/** Most urgent first: needs attention, failed, syncing, waiting; oldest first within each. */
export function sortEntries(entries: SyncEntry[]) {
  const rank: Record<SyncState, number> = { attention: 0, failed: 1, syncing: 2, waiting: 3, blocked: 4 };
  return [...entries].sort((a, b) => rank[a.state] - rank[b.state] || a.created_at - b.created_at);
}

export function summarize(entries: SyncEntry[]) {
  const attention = entries.filter((e) => e.state === "attention").length;
  const failed = entries.filter((e) => e.state === "failed").length;
  return { total: entries.length, attention, failed, problems: attention + failed, waiting: entries.length - attention - failed };
}

/** Recently sent: last 24 hours, newest first, at most 30. */
export function keepRecent(list: RecentSync[], now: number) {
  return list.filter((r) => now - r.at < 24 * 3600_000).sort((a, b) => b.at - a.at).slice(0, 30);
}

// ---------- Turning the queues into Sync Centre rows ----------

type Meta = { attempts?: number; last_error?: string; next_retry_at?: number };
type Photo = { uploaded: boolean };
export type DailyLike = Meta & {
  client_ref: string;
  project_id: string | null;
  project_name: string;
  work_date: string;
  created_at: number;
  status: "pending" | "failed";
  update_id?: string;
  photos: Photo[];
  files?: Photo[];
};
export type MaterialLike = Meta & { client_ref: string; project_name: string; items: unknown[]; created_at: number; status: "pending" | "failed"; created?: boolean; photos: Photo[] };
export type PunchLike = Meta & { client_ref: string; kind: "in" | "out"; client_time: string; created_at?: number; status?: "pending" | "failed" | "conflict" };
export type VisitLike = Meta & { key: string; visit_id: string; title: string; label?: string; href?: string; created_at?: number; status?: "pending" | "failed" | "conflict" };
export type Progress = { done: number; total: number; photosDone: number; photosTotal: number };

const count = (xs: Photo[] | undefined) => (xs?.length ? { done: xs.filter((x) => x.uploaded).length, total: xs.length } : undefined);

function stateOf(status: string | undefined, sending: boolean): SyncState {
  if (sending) return "syncing";
  if (status === "conflict") return "attention";
  if (status === "failed") return "failed";
  return "waiting";
}

const DAY_FMT = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function toEntries(input: {
  daily: DailyLike[];
  materials: MaterialLike[];
  punches: PunchLike[];
  visits: VisitLike[];
  progress: Record<string, Progress>;
  sending: Set<string>;
}): SyncEntry[] {
  const pct = (ref: string) => {
    const p = input.progress[ref];
    return p && p.total ? Math.round((p.done / p.total) * 100) : undefined;
  };
  const daily = input.daily.map<SyncEntry>((d) => {
    const photos = count(d.photos);
    const files = count(d.files);
    const live = input.progress[d.client_ref];
    const lost = [photos && photos.total - photos.done ? `${photos.total - photos.done} photo${photos.total - photos.done === 1 ? "" : "s"}` : "", files && files.total - files.done ? `${files.total - files.done} file${files.total - files.done === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
    return {
      key: d.client_ref,
      kind: "daily",
      title: `Daily update · ${DAY_FMT.format(new Date(`${d.work_date}T00:00:00Z`))}`,
      where: d.project_name,
      href: d.update_id && d.project_id ? `/projects/${d.project_id}/diary?date=${d.work_date}#update-${d.update_id}` : "/daily-update",
      created_at: d.created_at,
      attempts: d.attempts ?? 0,
      error: safeError(d.last_error),
      next_retry_at: d.next_retry_at,
      state: stateOf(d.status, input.sending.has(d.client_ref) || !!live),
      recordSaved: !!d.update_id,
      photos: live?.photosTotal ? { done: live.photosDone, total: live.photosTotal } : photos,
      files,
      percent: pct(d.client_ref),
      discardWarning: d.update_id
        ? `The update itself is already saved. ${lost || "Nothing else"} still on this device will be lost.`
        : "This daily update hasn't reached the server. Everything in it — text, photos and files — will be lost.",
    };
  });
  const materials = input.materials.map<SyncEntry>((m) => ({
    key: m.client_ref,
    kind: "material",
    title: `Material request · ${m.items.length} ${m.items.length === 1 ? "item" : "items"}`,
    where: m.project_name,
    href: "/materials",
    created_at: m.created_at,
    attempts: m.attempts ?? 0,
    error: safeError(m.last_error),
    next_retry_at: m.next_retry_at,
    state: stateOf(m.status, input.sending.has(m.client_ref) || !!input.progress[m.client_ref]),
    recordSaved: !!m.created,
    photos: count(m.photos),
    percent: pct(m.client_ref),
    discardWarning: m.created ? "The request itself is already saved. Its photos still on this device will be lost." : "This material request hasn't reached the server and will be lost.",
  }));
  const punches = input.punches.map<SyncEntry>((p) => ({
    key: p.client_ref,
    kind: "punch",
    title: `Punch ${p.kind}`,
    where: "Time & Attendance",
    href: "/attendance",
    created_at: p.created_at ?? Date.parse(p.client_time),
    attempts: p.attempts ?? 0,
    error: safeError(p.last_error),
    next_retry_at: p.next_retry_at,
    state: stateOf(p.status, input.sending.has(p.client_ref)),
    discardWarning: `This punch ${p.kind} will NOT be recorded. If it was real, ask your manager to add it in Time & Attendance.`,
  }));
  // A visit change waits behind an earlier one on the same visit that didn't go (order is kept).
  const stuck = new Set<string>();
  const visits = input.visits.map<SyncEntry>((v) => {
    let state = stateOf(v.status, input.sending.has(v.key));
    if (state === "waiting" && stuck.has(v.visit_id)) state = "blocked";
    if (v.status === "conflict" || v.status === "failed") stuck.add(v.visit_id);
    return {
      key: v.key,
      kind: "visit",
      title: v.title,
      where: v.label ?? "Visit",
      href: v.href ?? "/aftersales/visits",
      created_at: v.created_at ?? 0,
      attempts: v.attempts ?? 0,
      error: safeError(v.last_error),
      next_retry_at: v.next_retry_at,
      state,
      discardWarning: "This change to the visit hasn't reached the server and will be lost.",
    };
  });
  return sortEntries([...daily, ...materials, ...punches, ...visits]);
}
