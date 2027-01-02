import { z } from "zod";

const uuid = z.string().uuid();
const optionalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date")
  .nullable()
  .optional()
  .or(z.literal("").transform(() => null));
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));

export const MAX_MATERIAL_PHOTOS = 10;
export const MATERIAL_PHOTO_MAX_BYTES = 8 * 1024 * 1024;

export const materialItemSchema = z.object({
  name: z.string().trim().min(1, "Write what you need").max(200),
  quantity: z.coerce.number({ message: "Enter a quantity" }).positive("The quantity must be more than 0").max(1_000_000),
  unit: z.string().trim().min(1).max(20).default("pcs"),
  note: optionalText(300),
  /** Chosen from the product list (null = typed by hand). */
  product_id: uuid.nullable().optional(),
  /** The worker's suggestion of where it comes from (database update 0051). */
  suggested_source: z.enum(["supplier", "stores"]).nullable().optional(),
  suggested_supplier: optionalText(200),
});

export const productSchema = z.object({
  name: z.string().trim().min(1, "Give the product a name").max(200),
  unit: z.string().trim().min(1, "Choose a unit").max(20),
  category: optionalText(60),
  code: optionalText(60),
});

/** Pasted from Excel: one product per line. */
export const productImportSchema = z.array(productSchema).min(1, "Nothing to import").max(2000, "Import up to 2,000 products at a time");

export const createMaterialSchema = z.object({
  id: uuid,
  project_id: uuid,
  needed_by: optionalDate,
  urgent: z.boolean().default(false),
  delivery_note: optionalText(1000),
  items: z.array(materialItemSchema).min(1, "Add at least one item").max(100),
  copied_from: uuid.nullable().optional(),
  /** Made from this daily update's "Materials needed" (migration 0073). */
  daily_update_id: uuid.nullable().optional(),
  /** Made from a won quote's material draft (0083). */
  quote_draft_id: uuid.nullable().optional(),
});

export const editMaterialSchema = createMaterialSchema.pick({ needed_by: true, urgent: true, delivery_note: true, items: true });

export const materialStatusSchema = z
  .object({
    status: z.enum(["requested", "ordered", "partly_delivered", "delivered", "rejected", "cancelled"]),
    supplier: optionalText(200),
    po_number: optionalText(100),
    expected_date: optionalDate,
    reject_reason: optionalText(500),
    deliveries: z.array(z.object({ item_id: uuid, delivered_qty: z.coerce.number().min(0).max(1_000_000) })).max(100).optional(),
  })
  .refine((v) => v.status !== "rejected" || !!v.reject_reason, { path: ["reject_reason"], message: "Say why it's rejected" });

export const materialCommentSchema = z.object({ body: z.string().trim().min(1, "Write something first").max(4000) });

export const materialPhotoTicketSchema = z.object({
  request_id: uuid,
  photos: z
    .array(
      z.object({
        id: uuid,
        size: z.number().int().positive().max(MATERIAL_PHOTO_MAX_BYTES),
        thumb_size: z.number().int().positive().max(MATERIAL_PHOTO_MAX_BYTES),
        /** A marked copy (Prompt 17): stored as "<id>-marked.jpg" so it's labelled Marked. */
        marked: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(MAX_MATERIAL_PHOTOS),
});

export const materialPhotoRegisterSchema = z.object({
  request_id: uuid,
  photos: z
    .array(
      z.object({
        id: uuid,
        width: z.number().int().positive().max(20000),
        height: z.number().int().positive().max(20000),
        size: z.number().int().positive(),
        marked: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(MAX_MATERIAL_PHOTOS),
});

const deliveryGroupSchema = z
  .object({
    id: uuid.nullable().optional(),
    source: z.enum(["supplier", "stores"]),
    supplier: optionalText(200),
    items: z.array(uuid).min(1).max(100),
  })
  .refine((g) => g.source === "stores" || !!g.supplier, { path: ["supplier"], message: "Write the supplier's name" });
export const splitMaterialSchema = z.array(deliveryGroupSchema).min(1, "Choose where the items come from").max(20);

export const deliveryUpdateSchema = z.object({
  status: z.enum(["waiting", "ordered", "picked", "cancelled"]),
  po_number: optionalText(100),
  expected_date: optionalDate,
});
