import { describe, expect, it } from "vitest";
import { buildGroups, startingChoice } from "@/lib/materials/deliveries";
import { reportCsv } from "@/lib/materials/report";
import { splitMaterialSchema } from "@/lib/validation/materials";
import type { MaterialDelivery, MaterialRequestDetail } from "@/types/materials";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const item = (n: number, extra: Record<string, unknown> = {}) => ({ id: id(n), position: n, name: `Item ${n}`, quantity: 2, unit: "pcs", note: null, delivered_qty: 0, product_id: null, delivery_id: null, ...extra });
const delivery = (n: number, source: "stores" | "supplier", supplier: string | null, status: MaterialDelivery["status"] = "waiting") =>
  ({ id: id(100 + n), request_id: id(0), number: n, source, supplier, status, po_number: null, expected_date: null, ordered_at: null, delivered_at: null, received_by: null, received_by_name: null, received_at: null, created_at: "" }) as MaterialDelivery;
const req = (items: ReturnType<typeof item>[], deliveries: MaterialDelivery[] = []) => ({ id: id(0), items, deliveries }) as unknown as MaterialRequestDetail;

describe("split by source", () => {
  it("starts from the worker's suggestion, or the current delivery", () => {
    const d = delivery(1, "supplier", "Electro Ltd");
    const r = req([item(1, { suggested_source: "stores" }), item(2, { delivery_id: d.id }), item(3)], [d]);
    expect(startingChoice(r, r.items[0])).toEqual({ source: "stores", supplier: "" });
    expect(startingChoice(r, r.items[1])).toEqual({ source: "supplier", supplier: "Electro Ltd" });
    expect(startingChoice(r, r.items[2])).toEqual({ source: "", supplier: "" });
  });

  it("groups items by source (supplier names ignore case) and needs every item placed", () => {
    const r = req([item(1), item(2), item(3)]);
    const c = { [id(1)]: { source: "stores" as const, supplier: "" }, [id(2)]: { source: "supplier" as const, supplier: "Electro Ltd" }, [id(3)]: { source: "supplier" as const, supplier: " electro ltd " } };
    const groups = buildGroups(r, c)!;
    expect(groups).toHaveLength(2);
    expect(groups[1]).toMatchObject({ source: "supplier", supplier: "Electro Ltd", items: [id(2), id(3)], id: null });
    expect(splitMaterialSchema.safeParse(groups).success).toBe(true);
    expect(buildGroups(r, { ...c, [id(3)]: { source: "", supplier: "" } })).toBeNull();
    expect(buildGroups(r, { ...c, [id(3)]: { source: "supplier", supplier: "  " } })).toBeNull();
  });

  it("keeps the existing delivery for an unchanged source, preferring one that isn't cancelled", () => {
    const old = delivery(1, "stores", null, "cancelled");
    const live = delivery(2, "stores", null, "picked");
    const r = req([item(1, { delivery_id: live.id })], [old, live]);
    expect(buildGroups(r, { [id(1)]: { source: "stores", supplier: "" } })![0].id).toBe(live.id);
  });

  it("refuses a supplier delivery without a name", () => {
    expect(splitMaterialSchema.safeParse([{ source: "supplier", supplier: "", items: [id(1)] }]).success).toBe(false);
  });
});

describe("materials report", () => {
  it("has a Source / Supplier column", () => {
    const csv = reportCsv([
      { product_id: null, name: "Cable", unit: "m", category: null, code: null, in_catalogue: false, delivered: 10, requested: 10, requests: [3], sources: ["Our stores", "Electro Ltd"], first_delivered: null, last_delivered: null },
    ]);
    expect(csv.split("\r\n")[0]).toContain("Source / Supplier");
    expect(csv.split("\r\n")[1]).toContain("Our stores; Electro Ltd");
  });
});
