/**
 * "Materials needed" in the Daily Update form: rows of item / quantity + unit / needed by. Posting the
 * update turns them into ordinary material requests (one per needed-by date), linked to the update.
 */

export type NeedRow = {
  /** Stable key for the row (React), never sent. */
  key: string;
  name: string;
  product_id: string | null;
  /** As typed. */
  quantity: string;
  unit: string;
  /** YYYY-MM-DD or "" (no date: "as soon as it can be sent"). */
  needed_by: string;
};

export type NeedRequest = { needed_by: string | null; items: { name: string; quantity: number; unit: string; note: null; product_id: string | null }[] };

export const MAX_NEED_ROWS = 30;

/** The quantity every row starts with (and an item gets when its box is empty). */
export const DEFAULT_QTY = "1";

export function blankNeed(key: string): NeedRow {
  return { key, name: "", product_id: null, quantity: DEFAULT_QTY, unit: "pcs", needed_by: "" };
}

/** The item's name changed: an empty quantity becomes 1 again (never 0, never blank for a named item). */
export function withName(r: NeedRow, name: string, productId: string | null = r.product_id, unit?: string): NeedRow {
  const next: NeedRow = { ...r, name, product_id: productId, ...(unit ? { unit } : {}) };
  if (!r.quantity.trim()) next.quantity = DEFAULT_QTY;
  return next;
}

/** A row nobody has started (no item, quantity still the starting 1 or empty): ignored when posting or saving. */
export const isBlankNeed = (r: NeedRow) => !r.name.trim() && (!r.quantity.trim() || r.quantity.trim() === DEFAULT_QTY);

/** Same product, same unit and same needed-by date = the same line of a request. */
const sameLine = (a: NeedRow, b: NeedRow) =>
  (a.product_id && b.product_id ? a.product_id === b.product_id : a.name.trim().toLowerCase() === b.name.trim().toLowerCase()) &&
  a.unit.trim().toLowerCase() === b.unit.trim().toLowerCase() &&
  (a.needed_by || "") === (b.needed_by || "");

/** The earlier row this one repeats (index), or -1. */
export function duplicateOf(rows: NeedRow[], i: number): number {
  const r = rows[i];
  if (!r || !r.name.trim()) return -1;
  return rows.findIndex((x, j) => j < i && x.name.trim() !== "" && sameLine(x, r));
}

const qty = (s: string) => Number(s.replace(",", "."));
const fmt = (n: number) => String(Math.round(n * 1000) / 1000);

/**
 * A product was picked in row i that's already listed (same product, unit and date): its quantity is added
 * to the earlier row and row i is removed. Returns null when it isn't a repeat.
 */
export function mergeDuplicate(rows: NeedRow[], i: number): { rows: NeedRow[]; into: number; total: string } | null {
  const d = duplicateOf(rows, i);
  if (d < 0) return null;
  const add = Number.isFinite(qty(rows[i].quantity)) && qty(rows[i].quantity) > 0 ? qty(rows[i].quantity) : 1;
  const base = Number.isFinite(qty(rows[d].quantity)) && qty(rows[d].quantity) > 0 ? qty(rows[d].quantity) : 0;
  const total = fmt(base + add);
  const next = rows.map((x, j) => (j === d ? { ...x, quantity: total } : x)).filter((_, j) => j !== i);
  return { rows: next, into: d, total };
}

/**
 * What's missing, per row (`needs.<i>.name`, `needs.<i>.quantity`, `needs.<i>.needed_by`). Empty rows are fine:
 * only a row that was started has to be finished.
 */
export function needErrors(rows: NeedRow[], today: string): Record<string, string> {
  const errors: Record<string, string> = {};
  rows.forEach((r, i) => {
    if (isBlankNeed(r)) return;
    const d = duplicateOf(rows, i);
    if (d >= 0) errors[`needs.${i}.name`] = `Already in material ${d + 1} — change the quantity there instead`;
    if (!r.name.trim()) errors[`needs.${i}.name`] = "Say which item is needed";
    const q = Number(r.quantity.replace(",", "."));
    if (!r.quantity.trim()) errors[`needs.${i}.quantity`] = "How many?";
    else if (!Number.isFinite(q) || q <= 0 || q > 1_000_000) errors[`needs.${i}.quantity`] = "Enter a number above 0";
    if (r.needed_by && r.needed_by < today) errors[`needs.${i}.needed_by`] = "That date has passed";
  });
  return errors;
}

/** The material requests to make: one per needed-by date (rows without a date together), in row order. */
export function groupNeeds(rows: NeedRow[]): NeedRequest[] {
  const out = new Map<string, NeedRequest>();
  for (const r of rows) {
    if (isBlankNeed(r) || !r.name.trim()) continue;
    const q = Number(r.quantity.replace(",", "."));
    if (!Number.isFinite(q) || q <= 0) continue;
    const k = r.needed_by || "";
    const req = out.get(k) ?? { needed_by: r.needed_by || null, items: [] };
    req.items.push({ name: r.name.trim().slice(0, 200), quantity: q, unit: r.unit.trim() || "pcs", note: null, product_id: r.product_id });
    out.set(k, req);
  }
  return [...out.values()];
}

/** "2 items → 1 material request" for the Post bar. */
export function needSummary(groups: NeedRequest[]): string {
  if (!groups.length) return "";
  const items = groups.reduce((n, g) => n + g.items.length, 0);
  return `${items} ${items === 1 ? "item" : "items"} → ${groups.length} material ${groups.length === 1 ? "request" : "requests"}`;
}
