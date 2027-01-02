import { z } from "zod";
import { IMPORT_FIELDS, IMPORT_LIMIT, PEOPLE_ROLES, REJECT_KEYS, SOURCES } from "@/lib/tenders";
import { money } from "@/lib/validation/opportunities";

const uuid = z.string().uuid();
const values = <T extends string>(list: readonly { value: T }[]) => list.map((o) => o.value) as [T, ...T[]];
const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();
const optUuid = z.union([z.literal("").transform(() => null), z.null(), uuid]).optional();
const optDate = z.union([z.literal("").transform(() => null), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date")]).optional();
/** A Malta date and time from a date-time field ("2027-03-10T12:00"); empty = none. */
const optWhen = z.union([z.literal("").transform(() => null), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a date and time")]).optional();
const httpUrl = z
  .union([z.literal("").transform(() => null), z.null(), z.string().trim().max(1000).regex(/^https?:\/\/\S+$/i, "Links start with http:// or https://")])
  .optional();

/** Quick add, and changing a tender's details (not its status: Accept / Reject / Watch do that). */
export const tenderSchema = z.object({
  id: uuid.optional(),
  source: z.enum(values(SOURCES)).default("epps"),
  reference: z.string().trim().min(1, "Write the tender's reference").max(120),
  title: z.string().trim().min(1, "Write what the tender is for").max(300),
  authority: opt(200),
  category_id: z.union([z.literal("").transform(() => null), z.null(), z.string().regex(/^[a-z0-9_]{2,40}$/)]).optional(),
  published_estimate: money.optional(),
  published_on: optDate,
  clarification_deadline: optWhen,
  submission_deadline: optWhen,
  url: httpUrl,
  fit_score: z
    .union([z.literal("").transform(() => null), z.null(), z.coerce.number().int("A whole number, 0 to 100").min(0).max(100)])
    .optional(),
  fit_reason: opt(1000),
  customer_id: optUuid,
  project_id: optUuid,
});
export type TenderInput = z.input<typeof tenderSchema>;

/** One row of an import: the same field names the database reads. */
const importRow = z.object(Object.fromEntries(IMPORT_FIELDS.map((f) => [f, z.string().max(f === "documents" ? 5000 : 2000).optional()])) as Record<(typeof IMPORT_FIELDS)[number], z.ZodOptional<z.ZodString>>);
export const importSchema = z.object({
  rows: z.array(importRow).min(1, "No tenders found").max(IMPORT_LIMIT, `At most ${IMPORT_LIMIT} tenders at a time`),
  source: z.enum(values(SOURCES)).default("epps"),
  via: z.enum(["paste", "upload"]).default("paste"),
  file_name: opt(255),
});

export const rejectSchema = z.object({
  id: uuid,
  reason: z.enum(REJECT_KEYS, { message: "Choose why it's rejected" }),
  note: opt(1000),
});

export const statusSchema = z.object({
  id: uuid,
  status: z.enum(["new", "submitted", "won", "lost"]),
  reason: opt(40),
  note: opt(1000),
});

export const personSchema = z.object({ tender_id: uuid, user_id: uuid, role: z.enum(values(PEOPLE_ROLES)).default("member") });

export const routingSchema = z.object({ id: uuid, owner_id: optUuid, backup_id: optUuid, approver_id: optUuid, team_id: optUuid });

export const contactSchema = z.object({
  tender_id: uuid,
  name: z.string().trim().min(1, "Write their name").max(160),
  organisation: opt(160),
  role: opt(120),
  email: z.union([z.literal("").transform(() => null), z.null(), z.string().trim().max(254).email("Check the email address")]).optional(),
  phone: opt(40),
  note: opt(1000),
});

export const noteSchema = z.object({ tender_id: uuid, body: z.string().trim().min(1, "Write the note").max(4000) });

export const taskSchema = z.object({
  id: uuid.optional(),
  tender_id: uuid,
  title: z.string().trim().min(1, "Write the task").max(200),
  due_at: optWhen,
  assignee_id: optUuid,
});

export const tenderPricingSchema = z.object({ tender_id: uuid, bid_price: money, cost: money, note: opt(1000) });

export const fileSchema = z.object({
  tender_id: uuid,
  storage_path: z.string().max(400).regex(/^[0-9a-f-]{36}\/[\w.\- ]{1,200}$/i),
  file_name: z.string().trim().min(1).max(255),
  mime_type: opt(200),
  size_bytes: z.number().int().min(0).max(52_428_800, "Files up to 50 MB"),
});

export const tokenSchema = z.object({ name: z.string().trim().min(1, "Name the feed").max(80), source: z.enum(values(SOURCES)).default("epps") });
