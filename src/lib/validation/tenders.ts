import { z } from "zod";
import { CLARIFICATION_STATUS_KEYS, IMPORT_FIELDS, IMPORT_LIMIT, OUTCOME_REASONS, PEOPLE_ROLES, REJECT_KEYS, SOURCES, VISIBILITIES } from "@/lib/tenders";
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
  /** 0079: internal (default) or shared with partners; left out before it. */
  visibility: z.enum(["internal", "shared"]).optional(),
});

export const tokenSchema = z.object({ name: z.string().trim().min(1, "Name the feed").max(80), source: z.enum(values(SOURCES)).default("epps") });

// ---------------------------------------------------------------- 24D (database update 0079)
const visibility = z.enum(values(VISIBILITIES)).default("internal");

export const messageSchema = z.object({
  tender_id: uuid,
  body: z.string().trim().min(1, "Write the message").max(4000),
  visibility,
  mentions: z.array(uuid).max(20).default([]),
});

/** An attachment to one's own message: <tender>/m/<message>/<file>. */
export const messageFileSchema = z.object({
  tender_id: uuid,
  message_id: uuid,
  storage_path: z.string().max(400).regex(/^[0-9a-f-]{36}\/m\/[0-9a-f-]{36}\/[\w.\- ]{1,200}$/i),
  file_name: z.string().trim().min(1).max(255),
  mime_type: opt(200),
  size_bytes: z.number().int().min(0).max(52_428_800, "Files up to 50 MB"),
});

export const clarificationSchema = z
  .object({
    id: uuid.optional(),
    tender_id: uuid,
    question: z.string().trim().min(1, "Write the question").max(4000),
    answer: opt(8000),
    deadline: optWhen,
    owner_id: optUuid,
    status: z.enum(CLARIFICATION_STATUS_KEYS).default("draft"),
    visibility,
  })
  .refine((c) => c.status !== "answered" || !!c.answer, { message: "Write the answer first", path: ["answer"] });

export const checklistItemSchema = z.object({
  tender_id: uuid,
  title: z.string().trim().min(1, "Write the item").max(200),
  kind: z.enum(["document", "step"]).default("document"),
  required: z.boolean().default(true),
});

export const templateSchema = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(1, "Name the checklist").max(120),
  category_id: z.union([z.literal("").transform(() => null), z.null(), z.string().regex(/^[a-z0-9_]{2,40}$/)]).optional(),
  items: z
    .array(
      z.object({
        title: z.string().trim().min(1, "Every item needs a name").max(200),
        kind: z.enum(["document", "step"]).default("document"),
        required: z.boolean().default(true),
        hint: opt(500),
      }),
    )
    .min(1, "Add at least one item")
    .max(60),
});

export const submitSchema = z.object({
  tender_id: uuid,
  reference: z.string().trim().min(1, "Type the submission receipt reference from e-PPS").max(120),
  at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose the date and time it was submitted"),
  note: opt(1000),
  file_id: optUuid,
});

export const outcomeSchema = z
  .object({
    tender_id: uuid,
    outcome: z.enum(["won", "lost", "no_bid"]),
    reason: z.string().min(1, "Choose why"),
    note: opt(1000),
    competitor: opt(200),
    winning_price: money.optional(),
    lessons: opt(4000),
  })
  .refine((o) => OUTCOME_REASONS[o.outcome].some((r) => r.value === o.reason), { message: "Choose why", path: ["reason"] });

export const tenderConvertSchema = z
  .object({
    tender_id: uuid,
    site: z.object({ name: z.string().trim().max(160), address: opt(300) }).nullable().optional(),
    project: z.object({ name: z.string().trim().max(200), code: opt(40), start_date: optDate }).nullable().optional(),
    ticket: z.object({ subject: z.string().trim().max(200) }).nullable().optional(),
    maintenance: z
      .object({
        title: opt(200),
        every_unit: z.union([z.literal("").transform(() => null), z.null(), z.enum(["weeks", "months", "years"])]).optional(),
        every_count: z.union([z.literal("").transform(() => null), z.null(), z.coerce.number().int().min(1).max(120)]).optional(),
        next_due: optDate,
      })
      .refine((m) => !m.every_unit === !m.every_count, { message: "Say how often, or leave both empty for once", path: ["every_count"] })
      .nullable()
      .optional(),
  });

export const exportQuerySchema = z.object({
  format: z.enum(["csv", "pdf"]),
  id: uuid.optional(),
});
