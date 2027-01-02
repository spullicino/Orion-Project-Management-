/**
 * Tender Inbox (database update 0078): statuses, labels, deadlines, filters and reading an import
 * (CSV or JSON, pasted or uploaded). Pure functions — no database, no React — so they're unit-tested.
 *
 * Scott watches Malta e-PPS himself; Orion never reads e-PPS, registers, bids or contacts anyone. He (or
 * a feed he runs) brings the applicable tenders in here.
 */

export const TENDER_STATUSES = [
  { key: "new", label: "New", tone: "info" },
  { key: "watch", label: "Watching", tone: "warning" },
  { key: "accepted", label: "Accepted", tone: "success" },
  { key: "rejected", label: "Rejected", tone: "neutral" },
  { key: "submitted", label: "Submitted", tone: "info" },
  { key: "won", label: "Won", tone: "success" },
  { key: "lost", label: "Lost", tone: "neutral" },
] as const;
export type TenderStatus = (typeof TENDER_STATUSES)[number]["key"];
export const TENDER_STATUS_KEYS = TENDER_STATUSES.map((s) => s.key) as [TenderStatus, ...TenderStatus[]];
export const TENDER_STATUS_LABEL = Object.fromEntries(TENDER_STATUSES.map((s) => [s.key, s.label])) as Record<TenderStatus, string>;
export const TENDER_STATUS_TONE = Object.fromEntries(TENDER_STATUSES.map((s) => [s.key, s.tone])) as Record<TenderStatus, "info" | "warning" | "success" | "neutral">;
/** Still waiting for a decision. */
export const isUndecided = (s: string) => s === "new" || s === "watch";
/** Being bid for (after Accept, before the result). */
export const isLive = (s: string) => s === "accepted" || s === "submitted";

export const REJECT_REASONS = [
  { value: "not_our_work", label: "Not our kind of work" },
  { value: "too_small", label: "Too small" },
  { value: "too_big", label: "Too big for us" },
  { value: "no_capacity", label: "No capacity" },
  { value: "deadline", label: "Not enough time" },
  { value: "requirements", label: "Can't meet the requirements" },
  { value: "low_margin", label: "Margin too low" },
  { value: "risk", label: "Too risky" },
  { value: "other", label: "Other" },
] as const;
export type RejectReason = (typeof REJECT_REASONS)[number]["value"];
export const REJECT_KEYS = REJECT_REASONS.map((r) => r.value) as [RejectReason, ...RejectReason[]];
export const REJECT_LABEL: Record<string, string> = Object.fromEntries(REJECT_REASONS.map((r) => [r.value, r.label]));

export const TASK_KINDS = [
  { key: "documents", label: "Download documents" },
  { key: "clarifications", label: "Clarifications" },
  { key: "site_visit", label: "Site visit" },
  { key: "pricing", label: "Pricing" },
  { key: "approval", label: "Internal approval" },
  { key: "submission", label: "Submission" },
  { key: "other", label: "Other" },
] as const;
export const TASK_KIND_LABEL: Record<string, string> = Object.fromEntries(TASK_KINDS.map((k) => [k.key, k.label]));

export const SOURCES = [
  { value: "epps", label: "Malta e-PPS" },
  { value: "manual", label: "Added by hand" },
  { value: "ted", label: "EU TED" },
  { value: "private", label: "Private tender" },
  { value: "feed", label: "Feed" },
] as const;
export const SOURCE_LABEL: Record<string, string> = Object.fromEntries(SOURCES.map((s) => [s.value, s.label]));

export const PEOPLE_ROLES = [
  { value: "lead", label: "Leads the bid" },
  { value: "member", label: "Works on it" },
  { value: "reviewer", label: "Reviews it" },
] as const;
export const PERSON_ROLE_LABEL: Record<string, string> = {
  ...Object.fromEntries(PEOPLE_ROLES.map((r) => [r.value, r.label])),
  owner: "Owner",
  backup: "Backup",
  approver: "Approver",
};

export const tenderRef = (n: number) => `TND-${n}`;

export type Tender = {
  id: string;
  number: number;
  source: string;
  reference: string;
  authority: string | null;
  customer_id: string | null;
  project_id: string | null;
  title: string;
  category_id: string | null;
  published_estimate: number | string | null;
  published_on: string | null;
  clarification_deadline: string | null;
  submission_deadline: string | null;
  url: string | null;
  documents: { name: string; url: string }[];
  fit_score: number | null;
  fit_reason: string | null;
  status: TenderStatus;
  reject_reason: string | null;
  decision_note: string | null;
  decided_by: string | null;
  decided_at: string | null;
  cancelled_at: string | null;
  owner_id: string | null;
  backup_id: string | null;
  approver_id: string | null;
  team_id: string | null;
  opportunity_id: string | null;
  changed_fields: Record<string, [unknown, unknown]>;
  changed_at: string | null;
  update_count: number;
  created_at: string;
  updated_at: string;
};

/** The columns every screen reads (never pricing — that's its own table, pricing grants only). */
export const TENDER_COLS =
  "id, number, source, reference, authority, customer_id, project_id, title, category_id, published_estimate, published_on, clarification_deadline, submission_deadline, url, documents, fit_score, fit_reason, status, reject_reason, decision_note, decided_by, decided_at, cancelled_at, owner_id, backup_id, approver_id, team_id, opportunity_id, changed_fields, changed_at, update_count, created_at, updated_at";

export type TenderRights = {
  id: string;
  edit: boolean;
  assign: boolean;
  decide: boolean;
  submit: boolean;
  outcome: boolean;
  approve: boolean;
  download: boolean;
  pricing_view: boolean;
  pricing_edit: boolean;
  remove: boolean;
  watching: boolean;
};

// ---------------------------------------------------------------- deadlines

const DAY = 86_400_000;
export type DeadlineState = "none" | "past" | "today" | "soon" | "week" | "later";

/** How close a deadline is: past, today (Malta), within 3 days, within a week, or later. */
export function deadlineState(iso: string | null | undefined, nowMs: number): DeadlineState {
  if (!iso) return "none";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "none";
  if (t <= nowMs) return "past";
  if (maltaDay(t) === maltaDay(nowMs)) return "today";
  if (t - nowMs <= 3 * DAY) return "soon";
  if (t - nowMs <= 7 * DAY) return "week";
  return "later";
}

export const maltaDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date(ms));

/** "Tue 10 Mar, 12:00" (Malta time). */
export function when(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(iso));
}

/** "in 3 days", "tomorrow", "today", "2 days ago". */
export function relativeDays(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return "";
  const a = Date.parse(maltaDay(Date.parse(iso)));
  const b = Date.parse(maltaDay(nowMs));
  const d = Math.round((a - b) / DAY);
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d === -1) return "yesterday";
  return d > 0 ? `in ${d} days` : `${-d} days ago`;
}

/** The deadline that matters next: clarifications (if still open) or submission. */
export function nextDeadline(t: Pick<Tender, "clarification_deadline" | "submission_deadline">, nowMs: number): { kind: "clarification" | "submission"; at: string } | null {
  if (t.clarification_deadline && Date.parse(t.clarification_deadline) > nowMs) return { kind: "clarification", at: t.clarification_deadline };
  if (t.submission_deadline) return { kind: "submission", at: t.submission_deadline };
  return null;
}

/** Needs attention: accepted and due within 3 days with open tasks, a decision needed within a week, or cancelled while live. */
export function tenderAttention(
  t: Pick<Tender, "status" | "submission_deadline" | "cancelled_at">,
  openTasks: number,
  nowMs: number,
): "cancelled" | "due-soon" | "decide" | null {
  if (t.cancelled_at && (isUndecided(t.status) || isLive(t.status))) return "cancelled";
  const s = deadlineState(t.submission_deadline, nowMs);
  if (t.status === "accepted" && openTasks > 0 && (s === "today" || s === "soon")) return "due-soon";
  if (isUndecided(t.status) && (s === "today" || s === "soon" || s === "week")) return "decide";
  return null;
}

// ---------------------------------------------------------------- inbox filters

export type InboxFilters = { view?: "open" | "decide" | "live" | "closed" | "all"; status?: TenderStatus; category?: string; q?: string; mine?: boolean };

export function parseInboxFilters(sp: Record<string, string | string[] | undefined>): InboxFilters {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const view = one("view");
  const status = one("status");
  const category = one("category");
  const q = one("q")?.trim().slice(0, 80);
  return {
    view: view && ["open", "decide", "live", "closed", "all"].includes(view) ? (view as InboxFilters["view"]) : undefined,
    status: status && (TENDER_STATUS_KEYS as string[]).includes(status) ? (status as TenderStatus) : undefined,
    category: category && /^[a-z0-9_]{2,40}$/.test(category) ? category : undefined,
    q: q || undefined,
    mine: one("mine") === "1" || undefined,
  };
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function applyInboxFilters<T extends Tender>(list: T[], f: InboxFilters, me: string, peopleOn: Record<string, string[]> = {}): T[] {
  const view = f.view ?? "open";
  const q = f.q ? fold(f.q) : null;
  return list.filter((t) => {
    if (f.status && t.status !== f.status) return false;
    if (!f.status) {
      if (view === "open" && !(isUndecided(t.status) || isLive(t.status))) return false;
      if (view === "decide" && !isUndecided(t.status)) return false;
      if (view === "live" && !isLive(t.status)) return false;
      if (view === "closed" && (isUndecided(t.status) || isLive(t.status))) return false;
    }
    if (f.category && t.category_id !== f.category) return false;
    if (f.mine && ![t.owner_id, t.backup_id, t.approver_id].includes(me) && !(peopleOn[t.id] ?? []).includes(me)) return false;
    if (q && !fold(`${tenderRef(t.number)} ${t.reference} ${t.title} ${t.authority ?? ""}`).includes(q)) return false;
    return true;
  });
}

/** Soonest deadline first (no deadline last), then newest. */
export function byDeadline<T extends Pick<Tender, "submission_deadline" | "number">>(a: T, b: T): number {
  const x = a.submission_deadline ? Date.parse(a.submission_deadline) : Infinity;
  const y = b.submission_deadline ? Date.parse(b.submission_deadline) : Infinity;
  return x === y ? b.number - a.number : x - y;
}

// ---------------------------------------------------------------- import

/** The fields an import row can carry (the database reads the same names). */
export const IMPORT_FIELDS = [
  "reference", "title", "authority", "category", "estimate", "published", "clarifications", "deadline",
  "url", "documents", "fit_score", "fit_reason", "status", "cancelled", "source",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
export type ImportRow = Partial<Record<ImportField, string>>;
export const IMPORT_LIMIT = 500;

/** Header names people (and e-PPS exports) use → our field. Compared without case, spaces or punctuation. */
const ALIASES: Record<ImportField, string[]> = {
  reference: ["reference", "ref", "refno", "referenceno", "referencenumber", "tenderreference", "tenderref", "tenderno", "tendernumber", "contractnumber", "contractno", "noticeno", "id"],
  title: ["title", "tendertitle", "name", "subject", "description", "contracttitle"],
  authority: ["authority", "contractingauthority", "client", "buyer", "department", "ministry", "entity", "organisation", "organization"],
  category: ["category", "workcategory", "type", "cpv"],
  estimate: ["estimate", "publishedestimate", "estimatedvalue", "estimatedvalueexclvat", "value", "budget", "estimatedcost"],
  published: ["published", "publishedon", "publicationdate", "datepublished", "publishdate"],
  clarifications: ["clarifications", "clarificationdeadline", "clarificationsdeadline", "questionsdeadline", "clarificationdate"],
  deadline: ["deadline", "submissiondeadline", "closingdate", "closing", "closingdatetime", "submissiondate", "closes", "tenderdeadline"],
  url: ["url", "link", "noticeurl", "noticelink", "tenderurl"],
  documents: ["documents", "docs", "documentlinks", "attachments"],
  fit_score: ["fitscore", "score", "fit"],
  fit_reason: ["fitreason", "reason", "why", "whyitfits", "notes"],
  status: ["status", "noticestatus"],
  cancelled: ["cancelled", "canceled", "withdrawn"],
  source: ["source"],
};
const HEADER: Record<string, ImportField> = Object.fromEntries(Object.entries(ALIASES).flatMap(([k, list]) => list.map((a) => [a, k as ImportField])));
const headerKey = (h: string) => h.toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]/g, "");
export const fieldForHeader = (h: string): ImportField | null => HEADER[headerKey(h)] ?? null;

/** Split CSV text into rows of cells (quotes, doubled quotes, line breaks inside quotes). */
export function parseCsv(text: string, delimiter?: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const d = delimiter ?? ([";", "\t", ","].map((c) => [c, firstLine.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0]);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === d) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

export type ParsedImport = { rows: ImportRow[]; columns: ImportField[]; ignored: string[]; problem: string | null };

/**
 * Read pasted or uploaded text: JSON (an array of tenders, or {"tenders": [...]}) or CSV with a header row
 * (comma, semicolon or tab). Unknown columns are listed and ignored. Nothing is checked against the
 * database here — the preview does that.
 */
export function parseImport(text: string): ParsedImport {
  const t = text.trim();
  if (!t) return { rows: [], columns: [], ignored: [], problem: "Paste the list or choose a file" };
  if (t.startsWith("[") || t.startsWith("{")) {
    let data: unknown;
    try {
      data = JSON.parse(t);
    } catch {
      return { rows: [], columns: [], ignored: [], problem: "That isn't valid JSON — check the brackets and quotes" };
    }
    const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { tenders?: unknown }).tenders) ? (data as { tenders: unknown[] }).tenders : null;
    if (!list) return { rows: [], columns: [], ignored: [], problem: 'Expected a list of tenders: [ {"reference": "…", "title": "…"} ]' };
    const columns = new Set<ImportField>();
    const ignored = new Set<string>();
    const rows: ImportRow[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const row: ImportRow = {};
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        const f = fieldForHeader(k);
        if (!f) { ignored.add(k); continue; }
        if (v == null || v === "") continue;
        row[f] = f === "documents" && Array.isArray(v) ? v.map((d) => (typeof d === "string" ? d : (d as { url?: string })?.url ?? "")).filter(Boolean).join(" | ") : String(v);
        columns.add(f);
      }
      rows.push(row);
    }
    return finish(rows, [...columns], [...ignored]);
  }
  const cells = parseCsv(t);
  if (cells.length < 2) return { rows: [], columns: [], ignored: [], problem: "Expected a header row and at least one tender" };
  const header = cells[0].map((h) => fieldForHeader(h));
  const ignored = cells[0].filter((_, i) => !header[i]).map((h) => h.trim()).filter(Boolean);
  if (!header.includes("reference")) return { rows: [], columns: [], ignored, problem: "No reference column — name one \"Reference\"" };
  const rows = cells.slice(1).map((r) => {
    const row: ImportRow = {};
    header.forEach((f, i) => {
      const v = (r[i] ?? "").trim();
      if (f && v) row[f] = row[f] && f === "documents" ? `${row[f]} | ${v}` : v;
    });
    return row;
  });
  return finish(rows, [...new Set(header.filter((h): h is ImportField => !!h))], ignored);
}

function finish(rows: ImportRow[], columns: ImportField[], ignored: string[]): ParsedImport {
  if (!rows.length) return { rows, columns, ignored, problem: "No tenders found" };
  if (rows.length > IMPORT_LIMIT) return { rows: [], columns, ignored, problem: `At most ${IMPORT_LIMIT} tenders at a time — split the list` };
  return { rows, columns, ignored, problem: null };
}

/** What the preview / import said about a row. */
export type ImportResult = { row_no: number; action: "new" | "updated" | "unchanged" | "cancelled" | "error"; reference: string | null; title: string | null; tender_id: string | null; changes: Record<string, [unknown, unknown]>; message: string | null };
export const IMPORT_ACTION_LABEL: Record<ImportResult["action"], string> = { new: "New", updated: "Updated", unchanged: "No change", cancelled: "Cancelled", error: "Problem" };

export function summarise(results: Pick<ImportResult, "action">[]) {
  const n = { new: 0, updated: 0, unchanged: 0, cancelled: 0, error: 0 };
  for (const r of results) n[r.action]++;
  return n;
}

/** Field names in plain English (changes, history). */
export const FIELD_LABEL: Record<string, string> = {
  reference: "Reference",
  authority: "Authority",
  title: "Title",
  category_id: "Category",
  published_estimate: "Published estimate",
  published_on: "Published",
  clarification_deadline: "Clarifications deadline",
  submission_deadline: "Submission deadline",
  url: "Link",
  documents: "Documents",
  fit_score: "Fit score",
  fit_reason: "Why it fits",
};

/** A stored file name: no folders, nothing odd, at most 120 characters, keeping the extension. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const clean = base.normalize("NFKD").replace(/[^\w.\- ]+/g, "").replace(/\s+/g, "_").replace(/^\.+/, "");
  const m = clean.match(/^(.*?)(\.[A-Za-z0-9]{1,8})?$/);
  const stem = (m?.[1] || "file").slice(0, 110);
  return `${stem}${m?.[2] ?? ""}` || "file";
}
