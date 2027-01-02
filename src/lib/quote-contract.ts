/**
 * Win, convert, milestones and variations (Prompt 25D, database update 0083). Plain helpers, safe for the
 * browser and the server. Amounts only arrive for people who may see prices (the database decides).
 */

export type MilestoneStatus = "pending" | "ready" | "invoiced";
export type MilestoneTrigger = "on_acceptance" | "on_start" | "on_completion" | "on_date" | "manual";

export type ContractMilestone = {
  id: string;
  label: string;
  pct: number;
  trigger: MilestoneTrigger;
  due_date?: string;
  status: MilestoneStatus;
  due?: boolean;
  vo?: string;
  invoice_ref?: string;
  ready_at?: string;
  invoiced_at?: string;
  excl?: number;
  vat?: number;
  incl?: number;
};

export type ContractVariation = {
  quote_id: string;
  vo: string;
  ref: string;
  title: string;
  status: "draft" | "sent" | "withdrawn";
  sent?: boolean;
  answer?: "accepted" | "declined" | "changes_requested";
  excl?: number;
};

export type Totals = { excl: number; vat: number; incl: number };

export type QuoteContract = {
  id: string;
  quote_id: string;
  ref: string;
  title: string;
  rev: string;
  options: string[];
  signer?: string;
  created_at: string;
  created_by?: string;
  opportunity: { id: string; number: number; stage: string };
  project?: { id: string; name?: string; code?: string };
  maint_plan_id?: string;
  money?: { original: Totals; current: Totals };
  variations: ContractVariation[];
  milestones: ContractMilestone[];
  drafts: { id: string; status: "draft" | "requested" | "discarded"; items: number; project_id: string; request_id: string | null }[];
  rights: { manage: boolean; export: boolean; variation: boolean };
};

export type MaterialDraft = {
  id: string;
  quote: string;
  title: string;
  items: { name: string; quantity: number; unit: string; product_id?: string }[];
  created_at: string;
  created_by: string | null;
};

export const MILESTONE_STATUS: Record<MilestoneStatus, string> = { pending: "Not yet", ready: "Ready to invoice", invoiced: "Invoiced" };

export const TRIGGER_LABEL: Record<MilestoneTrigger, string> = {
  on_acceptance: "On acceptance",
  on_start: "When work starts",
  on_completion: "On completion",
  on_date: "On a date",
  manual: "When agreed",
};

export const WON_REASONS = [
  { value: "price", label: "Price" },
  { value: "relationship", label: "Relationship" },
  { value: "quality", label: "Quality" },
  { value: "speed", label: "Speed" },
  { value: "technical", label: "Technical" },
  { value: "other", label: "Other" },
] as const;

/** "VO-1 to QUO-1002" for a variation's banner. */
export const variationTitle = (vo: number, originalRef: string) => `VO-${vo} to ${originalRef}`;

/** What's left to invoice (excl. VAT): every milestone not invoiced yet. */
export function toInvoice(ms: ContractMilestone[]): Totals | null {
  if (ms.some((m) => m.excl === undefined)) return null;
  const left = ms.filter((m) => m.status !== "invoiced");
  const c = (f: (m: ContractMilestone) => number) => Math.round(left.reduce((s, m) => s + Math.round(f(m) * 100), 0)) / 100;
  return { excl: c((m) => m.excl ?? 0), vat: c((m) => m.vat ?? 0), incl: c((m) => m.incl ?? 0) };
}

/** Material lines the win dialog offers: materials / equipment with a quantity, in the accepted options. */
export function materialCandidates<T extends { id: string; kind: string; qty: number | null; option: string }>(lines: T[], accepted: string[]): T[] {
  const set = new Set(accepted);
  return lines.filter((l) => (l.kind === "material" || l.kind === "equipment") && l.qty !== null && l.qty > 0 && set.has(l.option));
}

// ------------------------------------------------------------------ CSV (milestones export)
export type MilestoneRow = {
  quote: string;
  variation: string | null;
  client: string | null;
  project: string | null;
  milestone: string;
  pct: number;
  trigger: MilestoneTrigger;
  due_date: string | null;
  due: boolean;
  status: MilestoneStatus;
  invoice_ref: string | null;
  excl: number;
  vat: number;
  incl: number;
};

/** A cell for a spreadsheet: quoted, and text that starts like a formula is made harmless. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "number" ? String(v) : String(v);
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

const euro = (n: number) => n.toFixed(2);

export function milestonesCsv(rows: MilestoneRow[]): string {
  const head = ["Quote", "Variation", "Client", "Project", "Milestone", "%", "When", "Due date", "Due now", "Status", "Invoice no.", "Excl. VAT", "VAT", "Incl. VAT"];
  const lines = rows.map((r) =>
    [
      r.quote,
      r.variation ?? "",
      r.client ?? "",
      r.project ?? "",
      r.milestone,
      r.pct,
      TRIGGER_LABEL[r.trigger] ?? r.trigger,
      r.due_date ?? "",
      r.due ? "Yes" : "",
      MILESTONE_STATUS[r.status] ?? r.status,
      r.invoice_ref ?? "",
      euro(r.excl),
      euro(r.vat),
      euro(r.incl),
    ]
      .map(csvCell)
      .join(","),
  );
  // A BOM so Excel reads € and accents right.
  return "\uFEFF" + [head.join(","), ...lines].join("\r\n") + "\r\n";
}
