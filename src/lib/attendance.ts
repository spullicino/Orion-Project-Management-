/** Time & Attendance: shifts and timesheets from punches (pure — used on the server, in the browser and in tests). */

export type PunchPlace = "on_site" | "away" | "no_location";
export type PunchSource = "app" | "offline" | "manager";

export type Punch = {
  id: string;
  user_id: string;
  kind: "in" | "out";
  at: string; // ISO
  place: PunchPlace;
  location_name: string | null;
  distance_m: number | null;
  accuracy_m: number | null;
  lat: number | null;
  lng: number | null;
  project_id: string | null;
  note: string | null;
  source: PunchSource;
  edited_at: string | null;
  edit_reason: string | null;
  original_at: string | null;
  /** A project was chosen: at its site, away from it, or the project has no site set (null: no project or no location). */
  project_place?: "at_project" | "away_from_project" | "no_project_location" | null;
  project_location_name?: string | null;
  project_distance_m?: number | null;
};

/** A shift still open after this long is treated as a forgotten punch-out. */
export const OPEN_SHIFT_LIMIT_H = 16;

const TZ = "Europe/Malta";
const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });

/** YYYY-MM-DD in Malta. */
export const maltaDate = (iso: string | number | Date) => dateFmt.format(new Date(iso));
/** HH:MM in Malta. */
export const maltaTime = (iso: string | number | Date) => timeFmt.format(new Date(iso));

/** Minutes Malta is ahead of UTC at that moment (60 in winter, 120 in summer). */
function maltaOffsetMin(ms: number) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return Math.round((asUtc - Math.floor(ms / 60000) * 60000) / 60000);
}

/** "2026-11-28T08:30" (Malta clock time) → ISO instant. */
export function maltaLocalToISO(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let ms = naive - maltaOffsetMin(naive) * 60000;
  ms = naive - maltaOffsetMin(ms) * 60000;
  return new Date(ms).toISOString();
}

/** ISO instant → "2026-11-28T08:30" in Malta (for <input type="datetime-local">). */
export const isoToMaltaLocal = (iso: string) => `${maltaDate(iso)}T${maltaTime(iso)}`;

export type Shift = {
  userId: string;
  in: Punch | null;
  out: Punch | null;
  /** Worked minutes (null when it can't be known: a missing punch). */
  minutes: number | null;
  /** Still punched in now. */
  ongoing: boolean;
  missingIn: boolean;
  missingOut: boolean;
};

/** Pairs each person's punches into shifts (in → out). */
export function pairShifts(punches: Punch[], nowMs: number): Shift[] {
  const byUser = new Map<string, Punch[]>();
  for (const p of punches) byUser.set(p.user_id, [...(byUser.get(p.user_id) ?? []), p]);
  const shifts: Shift[] = [];
  for (const [userId, list] of byUser) {
    const sorted = [...list].sort((a, b) => a.at.localeCompare(b.at) || (a.kind === "in" ? -1 : 1));
    let open: Punch | null = null;
    for (const p of sorted) {
      if (p.kind === "in") {
        if (open) shifts.push({ userId, in: open, out: null, minutes: null, ongoing: false, missingIn: false, missingOut: true });
        open = p;
      } else if (open) {
        shifts.push({ userId, in: open, out: p, minutes: Math.max(0, Math.round((Date.parse(p.at) - Date.parse(open.at)) / 60000)), ongoing: false, missingIn: false, missingOut: false });
        open = null;
      } else {
        shifts.push({ userId, in: null, out: p, minutes: null, ongoing: false, missingIn: true, missingOut: false });
      }
    }
    if (open) {
      const mins = Math.round((nowMs - Date.parse(open.at)) / 60000);
      const ongoing = mins >= 0 && mins < OPEN_SHIFT_LIMIT_H * 60;
      shifts.push({ userId, in: open, out: null, minutes: ongoing ? mins : null, ongoing, missingIn: false, missingOut: !ongoing });
    }
  }
  return shifts;
}

export type DayRow = {
  date: string; // YYYY-MM-DD (Malta), the day the shift started
  userId: string;
  firstIn: string | null;
  lastOut: string | null;
  workedMin: number;
  breakMin: number;
  shifts: Shift[];
  punches: Punch[];
  ongoing: boolean;
  flags: { away: number; noLocation: number; edited: number; offline: number; offProject: number; missingIn: boolean; missingOut: boolean };
};

/** One row per person per day (newest day first, then by person order given). */
export function dayRows(shifts: Shift[]): DayRow[] {
  const rows = new Map<string, DayRow>();
  for (const s of shifts) {
    const start = s.in ?? s.out!;
    const date = maltaDate(start.at);
    const key = `${date}|${s.userId}`;
    const row =
      rows.get(key) ??
      ({ date, userId: s.userId, firstIn: null, lastOut: null, workedMin: 0, breakMin: 0, shifts: [], punches: [], ongoing: false, flags: { away: 0, noLocation: 0, edited: 0, offline: 0, offProject: 0, missingIn: false, missingOut: false } } as DayRow);
    row.shifts.push(s);
    rows.set(key, row);
  }
  for (const row of rows.values()) {
    row.shifts.sort((a, b) => (a.in ?? a.out)!.at.localeCompare((b.in ?? b.out)!.at));
    let prevEnd: string | null = null;
    for (const s of row.shifts) {
      for (const p of [s.in, s.out]) if (p) row.punches.push(p);
      if (s.in && (!row.firstIn || s.in.at < row.firstIn)) row.firstIn = s.in.at;
      if (s.out && (!row.lastOut || s.out.at > row.lastOut)) row.lastOut = s.out.at;
      row.workedMin += s.minutes ?? 0;
      if (prevEnd && s.in) row.breakMin += Math.max(0, Math.round((Date.parse(s.in.at) - Date.parse(prevEnd)) / 60000));
      prevEnd = s.out?.at ?? null;
      row.ongoing ||= s.ongoing;
      row.flags.missingIn ||= s.missingIn;
      row.flags.missingOut ||= s.missingOut;
    }
    for (const p of row.punches) {
      if (p.place === "away") row.flags.away++;
      if (p.place === "no_location") row.flags.noLocation++;
      if (p.edited_at || p.source === "manager") row.flags.edited++;
      if (p.source === "offline") row.flags.offline++;
      if (p.project_place === "away_from_project") row.flags.offProject++;
    }
  }
  return [...rows.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** 485 → "8h 05m". */
export function hm(min: number) {
  const m = Math.max(0, Math.round(min));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}
/** 485 → 8.08 (for spreadsheets). */
export const decimalHours = (min: number) => Math.round((min / 60) * 100) / 100;

/** "on site" · "away · 1.2 km from Head office" · "no location". */
export function placeLabel(p: Pick<Punch, "place" | "distance_m" | "location_name">) {
  if (p.place === "on_site") return p.location_name ? `On site · ${p.location_name}` : "On site";
  if (p.place === "no_location") return "No location";
  if (p.distance_m == null || !p.location_name) return "Not at a work location";
  const d = p.distance_m >= 1000 ? `${(p.distance_m / 1000).toFixed(1)} km` : `${p.distance_m} m`;
  return `Away · ${d} from ${p.location_name}`;
}

const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

/** The chosen project's site: "At the project site · Mosta site" · "Not at the project site · 3.2 km from Mosta site" · null. */
export function projectPlaceLabel(p: Pick<Punch, "project_place" | "project_location_name" | "project_distance_m">) {
  if (p.project_place === "at_project") return `At the project site${p.project_location_name ? ` · ${p.project_location_name}` : ""}`;
  if (p.project_place === "away_from_project")
    return `Not at the project site${p.project_distance_m != null && p.project_location_name ? ` · ${km(p.project_distance_m)} from ${p.project_location_name}` : ""}`;
  if (p.project_place === "no_project_location") return "The project has no site location set";
  return null;
}

export const mapLink = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;

/** "35.8989, 14.5146" (as copied from Google Maps) → numbers. */
export function parseCoords(s: string): { lat: number; lng: number } | null {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(s);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** Monday of the week (Malta) containing the date. */
export function weekStart(date: string) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export function addDaysISO(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const num = "(-?\\d{1,3}(?:\\.\\d+)?)";
const sep = "\\s*(?:,|%2C|\\s)\\s*\\+?";
const pair = (a: string, b: string) => {
  const lat = Number(a);
  const lng = Number(b);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? { lat, lng } : null;
};

/**
 * A place from what someone pasted: coordinates ("35.8989, 14.5146"), or a full
 * Google Maps link (address bar or a place's link). Short share links
 * (maps.app.goo.gl/…) have no position in them — see isShortMapsLink.
 */
export function parseMapsLocation(text: string): { lat: number; lng: number } | null {
  const s = text.trim();
  if (!s) return null;
  const plain = parseCoords(s) ?? parseDms(s);
  if (plain) return plain;
  if (!/^https?:\/\//i.test(s)) return null;
  let decoded = s;
  try {
    decoded = decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    /* keep as is */
  }
  // EU consent page: the real link is in ?continue=
  const cont = /[?&]continue=([^&]+)/.exec(s);
  if (cont) {
    try {
      const inner = parseMapsLocation(decodeURIComponent(cont[1]));
      if (inner) return inner;
    } catch {
      /* ignore */
    }
  }
  const patterns = [
    // The pin itself (place links): …!3d35.8989!4d14.5146
    new RegExp(`!3d${num}!4d${num}`),
    // ?q=35.8989,14.5146 · query= · ll= · destination= · center=
    new RegExp(`[?&](?:q|query|ll|sll|destination|daddr|center)=${num}${sep}${num}`),
    // /maps/search/35.8989,+14.5146 · /maps/place/35.8989,14.5146 · /maps/dir//35.8,14.5
    new RegExp(`/(?:search|place|dir)/+${num}${sep}${num}`),
    // The map's centre: /@35.8989,14.5146,17z
    new RegExp(`@${num},${num}`),
  ];
  for (const re of patterns) {
    const m = re.exec(decoded) ?? re.exec(s);
    if (m) {
      const p = pair(m[1], m[2]);
      if (p) return p;
    }
  }
  return null;
}

/** Google Maps short share links, which must be opened to find the place. */
export const isShortMapsLink = (text: string) => /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i.test(text.trim());

/** 35°53'56.0"N 14°30'52.6"E (how Google Maps sometimes shows a pin) → numbers. */
export function parseDms(text: string): { lat: number; lng: number } | null {
  const part = `(\\d{1,3})\\s*°\\s*(?:(\\d{1,2}(?:\\.\\d+)?)\\s*['′’]\\s*)?(?:(\\d{1,2}(?:\\.\\d+)?)\\s*(?:"|″|”|'')\\s*)?([NSEW])`;
  const m = new RegExp(`^\\s*${part}[\\s,+]+${part}\\s*$`, "i").exec(text.replace(/%C2%B0/gi, "°"));
  if (!m) return null;
  const val = (d: string, mi?: string, se?: string, h?: string) => {
    const v = Number(d) + Number(mi ?? 0) / 60 + Number(se ?? 0) / 3600;
    return /[SW]/i.test(h ?? "") ? -v : v;
  };
  const a = { v: val(m[1], m[2], m[3], m[4]), h: m[4].toUpperCase() };
  const b = { v: val(m[5], m[6], m[7], m[8]), h: m[8].toUpperCase() };
  const [la, lo] = "NS".includes(a.h) && "EW".includes(b.h) ? [a, b] : "EW".includes(a.h) && "NS".includes(b.h) ? [b, a] : [null, null];
  if (!la || !lo) return null;
  const lat = Math.round(la.v * 1e6) / 1e6;
  const lng = Math.round(lo.v * 1e6) / 1e6;
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
