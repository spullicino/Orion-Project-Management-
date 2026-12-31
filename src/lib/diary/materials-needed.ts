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

export function blankNeed(key: string): NeedRow {
  return { key, name: "", product_id: null, quantity: "", unit: "pcs", needed_by: "" };
}

/**
 * The item's name changed: a quantity of 1 is filled in when an item is first given (never 0), and taken
 * away again if the name is cleared while it's still that automatic 1.
 */
export function withName(r: NeedRow, name: string, productId: string | null = r.product_id, unit?: string): NeedRow {
  const next: NeedRow = { ...r, name, product_id: productId, ...(unit ? { unit } : {}) };
  if (name.trim() && !r.quantity.trim()) next.quantity = "1";
  if (!name.trim() && r.quantity === "1") next.quantity = "";
  return next;
}

/** A row nobody has started (ignored when posting). */
export const isBlankNeed = (r: NeedRow) => !r.name.trim() && !r.quantity.trim();

/**
 * What's missing, per row (`needs.<i>.name`, `needs.<i>.quantity`, `needs.<i>.needed_by`). Empty rows are fine:
 * only a row that was started has to be finished.
 */
export function needErrors(rows: NeedRow[], today: string): Record<string, string> {
  const errors: Record<string, string> = {};
  rows.forEach((r, i) => {
    if (isBlankNeed(r)) return;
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
