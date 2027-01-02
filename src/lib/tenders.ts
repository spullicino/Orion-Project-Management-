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
  // 0079: accepted, then decided not to submit.
  { key: "no_bid", label: "No bid", tone: "neutral" },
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
  /** 0079 (absent before it). */
  export?: boolean;
  /** Orion-internal (not an external / JV account) — 0079. */
  internal?: boolean;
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

// ---------------------------------------------------------------- 24D: messages, clarifications, checklist, outcome, exports

export const VISIBILITIES = [
  { value: "internal", label: "Internal", hint: "Orion only" },
  { value: "shared", label: "Shared with partners", hint: "Also the JV / external people on this tender" },
] as const;
export type Visibility = (typeof VISIBILITIES)[number]["value"];
export const VISIBILITY_LABEL: Record<string, string> = Object.fromEntries(VISIBILITIES.map((v) => [v.value, v.label]));

export const CLARIFICATION_STATUSES = [
  { value: "draft", label: "To ask", tone: "warning" },
  { value: "asked", label: "Asked", tone: "info" },
  { value: "answered", label: "Answered", tone: "success" },
  { value: "closed", label: "Closed", tone: "neutral" },
] as const;
export type ClarificationStatus = (typeof CLARIFICATION_STATUSES)[number]["value"];
export const CLARIFICATION_STATUS_KEYS = CLARIFICATION_STATUSES.map((c) => c.value) as [ClarificationStatus, ...ClarificationStatus[]];
export const CLARIFICATION_LABEL: Record<string, string> = Object.fromEntries(CLARIFICATION_STATUSES.map((c) => [c.value, c.label]));
export const CLARIFICATION_TONE: Record<string, "info" | "warning" | "success" | "neutral"> = Object.fromEntries(CLARIFICATION_STATUSES.map((c) => [c.value, c.tone]));

export type Clarification = {
  id: string;
  tender_id: string;
  number: number;
  question: string;
  asked_at: string | null;
  answer: string | null;
  answered_at: string | null;
  deadline: string | null;
  owner_id: string | null;
  status: ClarificationStatus;
  visibility: Visibility;
};

/** A question not asked yet whose deadline has passed or is within two days. */
export function clarificationDue(c: Pick<Clarification, "status" | "deadline">, nowMs: number): "late" | "soon" | null {
  if (c.status !== "draft" || !c.deadline) return null;
  const t = Date.parse(c.deadline);
  if (t < nowMs) return "late";
  return t - nowMs <= 2 * DAY ? "soon" : null;
}

export const WON_REASONS = [
  { value: "price", label: "Best price" },
  { value: "relationship", label: "Relationship" },
  { value: "quality", label: "Quality / brand" },
  { value: "speed", label: "Speed" },
  { value: "technical", label: "Technical solution" },
  { value: "other", label: "Other" },
] as const;
export const LOST_REASONS = [
  { value: "price", label: "Price" },
  { value: "lost_to_competitor", label: "Lost to a competitor" },
  { value: "no_decision", label: "No award / cancelled" },
  { value: "timing", label: "Timing" },
  { value: "scope_changed", label: "Scope changed" },
  { value: "not_qualified", label: "Not compliant / not qualified" },
  { value: "other", label: "Other" },
] as const;
export const NO_BID_REASONS = [
  { value: "no_capacity", label: "No capacity" },
  { value: "deadline", label: "Not enough time" },
  { value: "requirements", label: "Can't meet the requirements" },
  { value: "low_margin", label: "Margin too low" },
  { value: "risk", label: "Too risky" },
  { value: "partner", label: "Partner / supplier fell through" },
  { value: "other", label: "Other" },
] as const;
export type Outcome = "won" | "lost" | "no_bid";
export const OUTCOME_REASONS: Record<Outcome, readonly { value: string; label: string }[]> = { won: WON_REASONS, lost: LOST_REASONS, no_bid: NO_BID_REASONS };
export const OUTCOME_REASON_LABEL: Record<string, Record<string, string>> = {
  won: Object.fromEntries(WON_REASONS.map((r) => [r.value, r.label])),
  lost: Object.fromEntries(LOST_REASONS.map((r) => [r.value, r.label])),
  no_bid: Object.fromEntries(NO_BID_REASONS.map((r) => [r.value, r.label])),
};
export const isClosedStatus = (s: string) => s === "rejected" || s === "won" || s === "lost" || s === "no_bid";

export type ChecklistItem = {
  id: string;
  title: string;
  kind: "document" | "step";
  required: boolean;
  hint: string | null;
  position: number;
  done_at: string | null;
  done_by: string | null;
  file_id: string | null;
};

/** How far the checklist is: ready when every required item is ticked. */
export function checklistProgress(items: Pick<ChecklistItem, "required" | "done_at">[]) {
  const required = items.filter((i) => i.required);
  const requiredDone = required.filter((i) => i.done_at).length;
  return { total: items.length, done: items.filter((i) => i.done_at).length, required: required.length, requiredDone, ready: requiredDone === required.length };
}

/** Whether a submission came in after the deadline. */
export const submittedLate = (submittedAt: string | null, deadline: string | null) => !!submittedAt && !!deadline && Date.parse(submittedAt) > Date.parse(deadline);

// Exports: only the columns people may see. Pricing columns only when the export includes pricing, and only
// filled for tenders the database said may show it.
export type ExportTender = Tender & {
  category: string | null;
  owner: string | null;
  pricing?: { bid_price: number | string | null; cost: number | string | null; margin: number | string | null } | null;
  submission?: { submitted_at: string | null; receipt_reference: string | null } | null;
  outcome?: { outcome: string; reason: string; competitor: string | null; winning_price: number | string | null } | null;
};

export const EXPORT_HEAD = ["Ref", "Reference", "Source", "Title", "Authority", "Category", "Status", "Published estimate (EUR excl. VAT)",
  "Published", "Clarifications close", "Submission deadline", "Owner", "Fit", "Cancelled", "Submitted", "Receipt", "Outcome reason", "Competitor", "Winning price (EUR)"];
export const EXPORT_PRICING_HEAD = ["Our bid (EUR excl. VAT)", "Cost (EUR)", "Margin (EUR)"];

/** Malta date and time for an export cell ("2027-03-10 12:00"). */
export function exportTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .format(d)
    .replace(",", "");
}

export function exportCells(t: ExportTender, withPricing: boolean): unknown[] {
  const o = t.outcome;
  const cells: unknown[] = [
    tenderRef(t.number), t.reference, SOURCE_LABEL[t.source] ?? t.source, t.title, t.authority, t.category, TENDER_STATUS_LABEL[t.status] ?? t.status,
    t.published_estimate, t.published_on, exportTime(t.clarification_deadline), exportTime(t.submission_deadline), t.owner, t.fit_score,
    t.cancelled_at ? "Yes" : "", exportTime(t.submission?.submitted_at), t.submission?.receipt_reference ?? "",
    o ? (OUTCOME_REASON_LABEL[o.outcome]?.[o.reason] ?? o.reason) : t.reject_reason ? (REJECT_LABEL[t.reject_reason] ?? t.reject_reason) : "",
    o?.competitor ?? "", o?.winning_price ?? "",
  ];
  if (withPricing) cells.push(t.pricing?.bid_price ?? "", t.pricing?.cost ?? "", t.pricing?.margin ?? "");
  return cells;
}

const cell = (v: unknown): string => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // no formulas in Excel
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function tendersCsv(rows: ExportTender[], withPricing: boolean): string {
  const head = withPricing ? [...EXPORT_HEAD, ...EXPORT_PRICING_HEAD] : EXPORT_HEAD;
  const lines = [head.map(cell).join(",")];
  for (const t of rows) lines.push(exportCells(t, withPricing).map(cell).join(","));
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------- 24E: what Accept will make (the same rules as tender_accept)
const shift = (iso: string | null, days: number) => (iso ? new Date(Date.parse(iso) + days * DAY).toISOString() : null);

/**
 * The preview shown before Accept: one opportunity (stage Enquiry, closing on the submission date) and the
 * six tasks with the due dates tender_accept gives them. The owner is the tender's owner from routing when
 * they have CRM — otherwise the person accepting (the database decides; the preview says so).
 */
export function acceptPlan(t: Pick<Tender, "title" | "clarification_deadline" | "submission_deadline" | "owner_id" | "approver_id">, nowMs: number) {
  const sub = t.submission_deadline;
  const clar = t.clarification_deadline;
  const tomorrow = new Date(nowMs + DAY).toISOString();
  const first = sub && Date.parse(sub) < nowMs + DAY ? sub : tomorrow;
  return {
    opportunity: { title: t.title.slice(0, 200), stage: "Enquiry", expectedClose: sub },
    tasks: [
      { kind: "documents", title: "Download the tender documents", due: first, who: "owner" as const },
      { kind: "clarifications", title: "Send clarification questions", due: shift(clar, -1), who: "owner" as const },
      { kind: "site_visit", title: "Site visit", due: shift(clar ?? sub, -2), who: "owner" as const },
      { kind: "pricing", title: "Price the bid", due: shift(sub, -5), who: "owner" as const },
      { kind: "approval", title: "Internal approval of the bid", due: shift(sub, -2), who: "approver" as const },
      { kind: "submission", title: "Submit the bid on e-PPS", due: sub, who: "owner" as const },
    ],
  };
}

/** Watch: the date to look at it again (default a week, never after the submission deadline). */
export function defaultRevisit(t: Pick<Tender, "submission_deadline">, nowMs: number): string {
  let ms = nowMs + 7 * DAY;
  if (t.submission_deadline) ms = Math.min(ms, Date.parse(t.submission_deadline) - 2 * DAY);
  return maltaDay(Math.max(ms, nowMs + DAY));
}

/** The first moment after today in Malta (ISO): "due today or earlier" is due before it. */
export function endOfMaltaDay(nowMs: number): string {
  const today = maltaDay(nowMs);
  // The next Malta day starts between 22:00 and 23:00 UTC of today's date.
  for (let h = 20; h <= 26; h++) {
    const t = Date.parse(`${today}T00:00:00Z`) + h * 3600000;
    if (maltaDay(t) !== today) return new Date(t).toISOString();
  }
  return new Date(Date.parse(`${today}T23:00:00Z`)).toISOString();
}
