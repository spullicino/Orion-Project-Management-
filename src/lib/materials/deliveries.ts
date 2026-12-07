import type { MaterialItem, MaterialRequestDetail } from "@/types/materials";

export type Choice = { source: "" | "stores" | "supplier"; supplier: string };
const keyOf = (c: Choice) => (c.source === "stores" ? "stores" : `supplier:${c.supplier.trim().toLowerCase()}`);

/** Where each item comes from, before a manager splits. */
export function startingChoice(r: MaterialRequestDetail, i: MaterialItem): Choice {
  const d = (r.deliveries ?? []).find((x) => x.id === i.delivery_id);
  if (d) return { source: d.source, supplier: d.supplier ?? "" };
  if (i.suggested_source) return { source: i.suggested_source, supplier: i.suggested_supplier ?? "" };
  return { source: "", supplier: "" };
}

/** Group a request's items into deliveries, keeping the existing delivery where the source didn't change. */
export function buildGroups(r: MaterialRequestDetail, choices: Record<string, Choice>) {
  const groups = new Map<string, { id: string | null; source: "stores" | "supplier"; supplier: string | null; items: string[] }>();
  for (const i of r.items) {
    const c = choices[i.id];
    if (!c?.source || (c.source === "supplier" && !c.supplier.trim())) return null;
    const k = keyOf(c);
    if (!groups.has(k)) groups.set(k, { id: null, source: c.source, supplier: c.source === "supplier" ? c.supplier.trim() : null, items: [] });
    groups.get(k)!.items.push(i.id);
  }
  // Reuse a delivery with the same source (not cancelled first), so its status, PO and documents stay.
  const used = new Set<string>();
  const existing = [...(r.deliveries ?? [])].sort((a, b) => Number(a.status === "cancelled") - Number(b.status === "cancelled"));
  for (const [k, g] of groups) {
    const d = existing.find((x) => !used.has(x.id) && keyOf({ source: x.source, supplier: x.supplier ?? "" }) === k);
    if (d) {
      g.id = d.id;
      used.add(d.id);
    }
  }
  return [...groups.values()];
}

