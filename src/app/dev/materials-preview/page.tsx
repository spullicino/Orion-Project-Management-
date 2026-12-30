"use client";

import { notFound, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { OutboxProvider } from "@/components/diary/outbox-provider";
import { MaterialsView } from "@/components/materials/materials-view";
import { DevMain } from "@/dev/dev-main";
import { addDays, todayISO } from "@/lib/board";
import type {
  MaterialListItem,
  MaterialRequestDetail,
} from "@/types/materials";

const t = todayISO();
const now = new Date().toISOString();
const P = { id: "p1", name: "Valletta Office Fit-out", color: "#2d57a3" };
const tina = { id: "u3", first_name: "Tina", last_name: "Camilleri" };
const list: MaterialListItem[] = [
  {
    id: "r3",
    number: 3,
    status: "requested",
    needed_by: addDays(t, 1),
    urgent: true,
    supplier: null,
    po_number: null,
    expected_date: null,
    created_at: now,
    updated_at: now,
    delivered_at: null,
    project: P,
    requested_by: tina,
    item_count: 2,
    summary: "Plasterboard 12.5mm ×40 sheets, Drywall screws ×2 boxes",
    photo_count: 1,
    comment_count: 1,
    doc_count: 1,
    late: false,
  },
  {
    id: "r2",
    number: 2,
    status: "ordered",
    needed_by: addDays(t, -1),
    urgent: false,
    supplier: "Build Supplies Ltd",
    po_number: "PO-881",
    expected_date: addDays(t, 2),
    created_at: now,
    updated_at: now,
    delivered_at: null,
    project: P,
    requested_by: tina,
    item_count: 1,
    summary: "Cement ×20 bags",
    photo_count: 0,
    comment_count: 0,
    late: true,
  },
  {
    id: "r1",
    number: 1,
    status: "delivered",
    needed_by: addDays(t, -6),
    urgent: false,
    supplier: "Malta Timber",
    po_number: null,
    expected_date: null,
    created_at: now,
    updated_at: now,
    delivered_at: now,
    project: P,
    requested_by: tina,
    item_count: 3,
    summary:
      "Timber battens 50x25 ×60 lengths, Wood glue ×4 pcs, Screws 4x40 ×5 boxes",
    photo_count: 0,
    comment_count: 0,
    late: false,
  },
];
const detail: MaterialRequestDetail = {
  id: "r3",
  project_id: "p1",
  number: 3,
  status: "requested",
  requested_by: "u3",
  needed_by: addDays(t, 1),
  urgent: true,
  delivery_note: "Back gate on St Paul's Street. Call Tina on arrival.",
  supplier: null,
  po_number: null,
  expected_date: null,
  reject_reason: null,
  copied_from: null,
  ordered_at: null,
  delivered_at: null,
  created_at: now,
  updated_at: now,
  project: { ...P, code: "VAL-001", client: "Harbour Holdings Ltd" },
  requester: { ...tina, phone: "+356 7900 0000", email: "tech1@orion.test" },
  items: [
    {
      id: "i1",
      position: 1,
      name: "Plasterboard 12.5mm",
      quantity: 40,
      unit: "sheets",
      note: "Moisture resistant (green) for the bathrooms",
      delivered_qty: 0,
      delivery_id: null,
      suggested_source: "supplier",
      suggested_supplier: "Build Supplies Ltd",
    },
    {
      id: "i2",
      position: 2,
      name: "Drywall screws 3.5x25",
      quantity: 2,
      unit: "boxes",
      note: null,
      delivered_qty: 0,
      delivery_id: null,
      suggested_source: "stores",
    },
  ],
  photos: [],
  comments: [
    {
      id: "c1",
      body: "Is 15mm OK instead? 12.5 is out of stock this week.",
      created_at: now,
      author_id: "u2",
      author: { first_name: "Mark", last_name: "Borg" },
    },
  ],
  events: [
    { kind: "created", detail: null, created_at: now, actor: tina },
    { kind: "document", detail: "a delivery note", created_at: now, actor: tina },
  ],
  documents: [
    { id: "d1", kind: "delivery_note", file_name: "IMG_2041.jpg", mime_type: "image/jpeg", size_bytes: 820000, uploaded_by: "u3", uploaded_by_name: "Tina Camilleri", created_at: now },
  ],
};

// ?split=1: the same request split between our stores and two suppliers.
const D = (n: number, source: "stores" | "supplier", supplier: string | null, status: "waiting" | "ordered" | "picked" | "delivered", extra: Record<string, unknown> = {}) => ({
  id: `d${n}`, request_id: "r3", number: n, source, supplier, status, po_number: null, expected_date: null, ordered_at: null, delivered_at: null,
  received_by: null, received_by_name: null, received_at: null, created_at: now, ...extra,
});
const splitDetail: MaterialRequestDetail = {
  ...detail,
  status: "partly_delivered",
  items: [
    { ...detail.items[0], delivery_id: "d1" },
    { ...detail.items[1], delivery_id: "d2", delivered_qty: 2 },
    { id: "i3", position: 3, name: "Cable 2.5mm² twin & earth", quantity: 100, unit: "m", note: null, delivered_qty: 0, delivery_id: "d3" },
    { id: "i4", position: 4, name: "Back boxes 35mm", quantity: 30, unit: "pcs", note: null, delivered_qty: 0, delivery_id: "d3" },
  ],
  deliveries: [
    D(1, "supplier", "Build Supplies Ltd", "ordered", { po_number: "PO-912", expected_date: addDays(t, 2) }),
    D(2, "stores", null, "delivered", { received_by_name: "Tina Camilleri", received_at: now }),
    D(3, "supplier", "Electro Ltd", "waiting"),
  ],
  events: [
    ...detail.events,
    { kind: "split", detail: "Build Supplies Ltd, Our stores, Electro Ltd", created_at: now, actor: { first_name: "Mark", last_name: "Borg" } },
    { kind: "delivery_ordered", detail: "Build Supplies Ltd · expected 9 Dec · PO PO-912", created_at: now, actor: { first_name: "Mark", last_name: "Borg" } },
    { kind: "delivery_delivered", detail: "Our stores", created_at: now, actor: tina },
  ],
};
const splitList: MaterialListItem[] = [
  {
    ...list[0],
    status: "partly_delivered",
    summary: "Plasterboard 12.5mm ×40 sheets, Drywall screws ×2 boxes, Cable 2.5mm² ×100 m, Back boxes ×30 pcs",
    deliveries: [
      { id: "d1", number: 1, source: "supplier", supplier: "Build Supplies Ltd", status: "ordered", expected_date: addDays(t, 2), items: "Plasterboard 12.5mm" },
      { id: "d2", number: 2, source: "stores", supplier: null, status: "delivered", expected_date: null, items: "Drywall screws 3.5x25" },
      { id: "d3", number: 3, source: "supplier", supplier: "Electro Ltd", status: "waiting", expected_date: null, items: "Cable 2.5mm² twin & earth, Back boxes 35mm" },
    ],
  },
  {
    ...list[1],
    deliveries: [{ id: "d9", number: 1, source: "stores", supplier: null, status: "waiting", expected_date: null, items: "Cement" }],
  },
  list[2],
];

const P2 = { id: "p2", name: "OG5698 - Central Bank", color: "#16a34a" };
const P3 = { id: "p3", name: "OG5376 - Solair Apartments", color: "#f59e0b" };
// ?all=1: across all projects (grouped by project).
const spread = (l: MaterialListItem[]) => [
  ...l,
  ...l.map((r, i) => ({ ...r, id: `${r.id}-b`, number: r.number + 10, project: i % 2 ? P2 : P3, urgent: false })),
];

/** Development-only preview of material requests (no database). */
export default function MaterialsPreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <Suspense>
      <Preview />
    </Suspense>
  );
}

function Preview() {
  const params = useSearchParams();
  const all = params.get("all") === "1";
  const tech = params.get("tech") === "1"; // see it as a technician on the project
  const split = params.get("split") === "1";
  return (
    <OutboxProvider userId="preview">
      <DevMain shell={params.get("shell") === "1"} className="mx-auto max-w-3xl px-4 py-6 md:px-8">
        <h1 className="mb-4 text-2xl font-bold">Materials</h1>
        <MaterialsView
          meId="u2"
          projectId={all ? undefined : "p1"}
          initial={all ? spread(split ? splitList : list) : split ? splitList : list}
          editable={[{ id: "p1", name: P.name }]}
          manageable={tech ? [] : ["p1"]}
          detailLoader={async () => ({ ok: true as const, data: split ? splitDetail : detail })}
          projectName={P.name}
          products={[
            {
              id: "pr1",
              name: "Plasterboard 12.5mm",
              unit: "sheets",
              category: "Drylining",
              code: null,
              active: true,
            },
            {
              id: "pr2",
              name: "Plasterboard 15mm",
              unit: "sheets",
              category: "Drylining",
              code: null,
              active: true,
            },
            {
              id: "pr3",
              name: "Drywall screws 3.5x25",
              unit: "boxes",
              category: "Fixings",
              code: "DS25",
              active: true,
            },
            {
              id: "pr4",
              name: "Twin & earth cable 2.5mm",
              unit: "rolls",
              category: "Electrical",
              code: "TE25",
              active: true,
            },
            {
              id: "pr5",
              name: "Cement",
              unit: "bags",
              category: "Building",
              code: null,
              active: true,
            },
          ]}
          reportLoader={async () => ({
            ok: true as const,
            data: [
              {
                product_id: "pr1",
                name: "Plasterboard 12.5mm",
                unit: "sheets",
                category: "Drylining",
                code: null,
                in_catalogue: true,
                delivered: 240,
                requested: 260,
                requests: [1, 3],
                first_delivered: addDays(t, -20),
                last_delivered: addDays(t, -2),
              },
              {
                product_id: "pr3",
                name: "Drywall screws 3.5x25",
                unit: "boxes",
                category: "Fixings",
                code: "DS25",
                in_catalogue: true,
                delivered: 12,
                requested: 12,
                requests: [1],
                first_delivered: addDays(t, -20),
                last_delivered: addDays(t, -20),
              },
              {
                product_id: null,
                name: "Corner bead 3m",
                unit: "lengths",
                category: null,
                code: null,
                in_catalogue: false,
                delivered: 30,
                requested: 30,
                requests: [2],
                first_delivered: addDays(t, -9),
                last_delivered: addDays(t, -9),
              },
            ],
          })}
        />
      </DevMain>
    </OutboxProvider>
  );
}
