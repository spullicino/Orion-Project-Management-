/**
 * Opportunities and the pipeline (database update 0077). Pure, so it can be tested: stages, reasons,
 * filters, the forecast and the CSV. The database decides who sees what — values here are only the ones
 * the person's pricing grants let the database return.
 */
import { maltaLocalToIso } from "@/lib/crm";

export const STAGES = [
  { key: "lead", label: "Lead", probability: 10 },
  { key: "enquiry", label: "Enquiry", probability: 20 },
  { key: "survey", label: "Survey", probability: 40 },
  { key: "quote", label: "Quoted", probability: 60 },
  { key: "negotiation", label: "Negotiation", probability: 80 },
  { key: "won", label: "Won", probability: 100 },
  { key: "lost", label: "Lost", probability: 0 },
] as const;
export type Stage = (typeof STAGES)[number]["key"];
export const STAGE_KEYS = STAGES.map((s) => s.key) as [Stage, ...Stage[]];
export const OPEN_STAGES: Stage[] = ["lead", "enquiry", "survey", "quote", "negotiation"];
export const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.key, s.label])) as Record<Stage, string>;
export const isOpen = (s: string) => (OPEN_STAGES as string[]).includes(s);
/** The stage after this one (open stages only; after Negotiation comes Won or Lost, chosen with a reason). */
export const nextStage = (s: Stage): Stage | null => (s === "negotiation" || !isOpen(s) ? null : OPEN_STAGES[OPEN_STAGES.indexOf(s) + 1]);
export const defaultProbability = (s: Stage) => STAGES.find((x) => x.key === s)!.probability;

export const WON_REASONS = [
  { value: "relationship", label: "Relationship / trust" },
  { value: "price", label: "Best price" },
  { value: "quality", label: "Quality / solution" },
  { value: "speed", label: "Could start sooner" },
  { value: "technical", label: "Technical compliance" },
  { value: "other", label: "Other" },
] as const;
export const LOST_REASONS = [
  { value: "price", label: "Price too high" },
  { value: "lost_to_competitor", label: "Went to a competitor" },
  { value: "no_decision", label: "No decision / cancelled" },
  { value: "timing", label: "Timing" },
  { value: "scope_changed", label: "Scope changed" },
  { value: "not_qualified", label: "Not for us (not qualified)" },
  { value: "other", label: "Other" },
] as const;
export const OUTCOME_LABEL: Record<string, string> = Object.fromEntries([...LOST_REASONS, ...WON_REASONS].map((r) => [r.value, r.label]));
OUTCOME_LABEL.price = "Price";

export const SOURCES = [
  { value: "referral", label: "Referral" },
  { value: "website", label: "Website" },
  { value: "tender", label: "Tender" },
  { value: "repeat", label: "Repeat client" },
  { value: "walk_in", label: "Walk-in / phone" },
  { value: "portal", label: "Client portal" },
  { value: "import", label: "Import" },
  { value: "other", label: "Other" },
] as const;

export const oppRef = (n: number) => `OPP-${n}`;

/** Euro, no cents: "€12,500". Values are always excluding VAT. */
export function euro(n: number | string | null | undefined): string {
  if (n === null || n === undefined || n === "") return "—";
  const v = typeof n === "string" ? Number(n) : n;
  if (!Number.isFinite(v)) return "—";
  return `€${Math.round(v).toLocaleString("en-GB")}`;
}

export type Opportunity = {
  id: string;
  number: number;
  title: string;
  stage: Stage;
  category_id: string | null;
  source: string | null;
  customer_id: string | null;
  site_id: string | null;
  contact_id: string | null;
  prospect_name: string | null;
  prospect_contact: string | null;
  prospect_phone: string | null;
  prospect_email: string | null;
  owner_id: string | null;
  team_id: string | null;
  probability: number;
  expected_close: string | null;
  next_action: string | null;
  next_action_at: string | null;
  published_estimate: number | string | null;
  outcome_reason: string | null;
  outcome_note: string | null;
  closed_at: string | null;
  notes: string | null;
  project_id: string | null;
  ticket_id: string | null;
  converted_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};
export type Pricing = {
  opportunity_id: string;
  value: number | string | null;
  cost: number | string | null;
  margin: number | string | null;
  discount_pct: number | string;
  approval: "not_needed" | "requested" | "approved" | "rejected";
  approval_note: string | null;
  approved_by: string | null;
  approved_at: string | null;
};
export const APPROVAL_LABEL: Record<Pricing["approval"], string> = {
  not_needed: "No discount to approve",
  requested: "Discount waiting for approval",
  approved: "Discount approved",
  rejected: "Discount rejected",
};

/** Who it's for, in words: the client, else the prospect. */
export const whoFor = (o: Pick<Opportunity, "prospect_name">, customerName?: string | null) => customerName || o.prospect_name || "—";

// ------------------------------------------------------------------ Filters (from the address bar)
export type PipelineFilters = { owner?: string; team?: string; category?: string; stage?: Stage | "open" | "closed"; from?: string; to?: string; q?: string };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;
export function parseFilters(sp: Record<string, string | string[] | undefined>): PipelineFilters {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : undefined);
  const f: PipelineFilters = {};
  const owner = one("owner");
  if (owner && (owner === "me" || UUID.test(owner))) f.owner = owner;
  const team = one("team");
  if (team && UUID.test(team)) f.team = team;
  const category = one("category");
  if (category && /^[a-z0-9_]{2,40}$/.test(category)) f.category = category;
  const stage = one("stage");
  if (stage && ((STAGE_KEYS as string[]).includes(stage) || stage === "open" || stage === "closed")) f.stage = stage as PipelineFilters["stage"];
  const from = one("from");
  if (from && DATE.test(from)) f.from = from;
  const to = one("to");
  if (to && DATE.test(to)) f.to = to;
  const q = one("q");
  if (q) f.q = q.slice(0, 100);
  return f;
}

export function applyFilters<T extends Opportunity>(list: T[], f: PipelineFilters, me: string, names: Record<string, string> = {}): T[] {
  const q = f.q?.toLowerCase();
  return list.filter((o) => {
    if (f.owner && o.owner_id !== (f.owner === "me" ? me : f.owner)) return false;
    if (f.team && o.team_id !== f.team) return false;
    if (f.category && o.category_id !== f.category) return false;
    if (f.stage === "open" && !isOpen(o.stage)) return false;
    if (f.stage === "closed" && isOpen(o.stage)) return false;
    if (f.stage && f.stage !== "open" && f.stage !== "closed" && o.stage !== f.stage) return false;
    if ((f.from || f.to) && !o.expected_close) return false;
    if (f.from && o.expected_close! < f.from) return false;
    if (f.to && o.expected_close! > f.to) return false;
    if (q) {
      const hay = [oppRef(o.number), o.title, o.prospect_name, o.customer_id ? names[o.customer_id] : null].filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

// ------------------------------------------------------------------ Forecast
export type Forecast = {
  count: number;
  /** Open opportunities whose value this person may see, summed (euro excl. VAT). */
  open: number;
  /** The same, weighted by probability. */
  weighted: number;
  won: number;
  /** Opportunities whose value is hidden from this person (no pricing grant) or not entered. */
  hidden: number;
  byStage: Record<Stage, { count: number; value: number }>;
};
/** Sums only values present in `pricing` — the rows the database returned for this person. */
export function forecast(list: Opportunity[], pricing: Record<string, Pick<Pricing, "value">>): Forecast {
  const byStage = Object.fromEntries(STAGES.map((s) => [s.key, { count: 0, value: 0 }])) as Forecast["byStage"];
  const f: Forecast = { count: list.length, open: 0, weighted: 0, won: 0, hidden: 0, byStage };
  for (const o of list) {
    const raw = pricing[o.id]?.value;
    const v = raw === null || raw === undefined || raw === "" ? null : Number(raw);
    byStage[o.stage].count++;
    if (v === null || !Number.isFinite(v)) {
      if (o.stage !== "lost") f.hidden++;
      continue;
    }
    byStage[o.stage].value += v;
    if (isOpen(o.stage)) {
      f.open += v;
      f.weighted += (v * o.probability) / 100;
    } else if (o.stage === "won") f.won += v;
  }
  f.open = Math.round(f.open * 100) / 100;
  f.weighted = Math.round(f.weighted * 100) / 100;
  f.won = Math.round(f.won * 100) / 100;
  return f;
}

/** Margin as a percentage of the value (null when either is missing or the value is 0). */
export function marginPct(value: number | string | null | undefined, cost: number | string | null | undefined): number | null {
  const v = Number(value), c = Number(cost);
  if (value === null || value === undefined || cost === null || cost === undefined || !Number.isFinite(v) || !Number.isFinite(c) || v <= 0) return null;
  return Math.round(((v - c) / v) * 1000) / 10;
}

// ------------------------------------------------------------------ Next action
export type NextState = "none" | "overdue" | "today" | "later";
export function nextActionState(at: string | null, nowMs: number): NextState {
  if (!at) return "none";
  const t = Date.parse(at);
  if (t < nowMs) return "overdue";
  const day = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "Europe/Malta" });
  return day(t) === day(nowMs) ? "today" : "later";
}
export { maltaLocalToIso };

// ------------------------------------------------------------------ CSV
/** A cell that a spreadsheet won't run as a formula. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export type ExportRow = Opportunity & { customer: string | null; owner: string | null; category: string | null; team: string | null };
export function toCsv(rows: ExportRow[], pricing: Record<string, Pricing> | null): string {
  const head = ["Ref", "Title", "Client / prospect", "Stage", "Category", "Owner", "Team", "Probability %", "Expected close", "Next action", "Published estimate (EUR)"];
  if (pricing) head.push("Value excl. VAT (EUR)", "Cost (EUR)", "Margin (EUR)", "Discount %", "Discount approval");
  const lines = [head.map(csvCell).join(",")];
  for (const o of rows) {
    const cells: unknown[] = [oppRef(o.number), o.title, o.customer ?? o.prospect_name, STAGE_LABEL[o.stage], o.category, o.owner, o.team, o.probability, o.expected_close, o.next_action, o.published_estimate];
    if (pricing) {
      const p = pricing[o.id];
      cells.push(p?.value ?? "", p?.cost ?? "", p?.margin ?? "", p ? p.discount_pct : "", p ? APPROVAL_LABEL[p.approval] : "");
    }
    lines.push(cells.map(csvCell).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

export const foldClient = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(ltd|limited|plc|co)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
/** Existing clients whose name is close to what was typed (the same words, or one containing the other). */
export function similarClients<T extends { id: string; name: string }>(name: string, customers: T[], limit = 3): T[] {
  const n = foldClient(name);
  if (n.length < 3) return [];
  return customers.filter((c) => {
    const f = foldClient(c.name);
    return f === n || (n.length >= 4 && f.length >= 3 && (f.includes(n) || n.includes(f)));
  }).slice(0, limit);
}
