import { z } from "zod";
import { LOST_REASONS, SOURCES, STAGE_KEYS, WON_REASONS } from "@/lib/opportunities";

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
const optUuid = z.union([z.literal("").transform(() => null), z.null(), uuid]);
const optDate = z.union([z.literal("").transform(() => null), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date")]);
/** Euro amounts typed with or without "€", commas and spaces; empty = none. */
export const money = z
  .union([z.number(), z.string(), z.null()])
  .transform((v, ctx) => {
    if (v === null || v === "") return null;
    const n = typeof v === "number" ? v : Number(String(v).replace(/[€,\s]/g, ""));
    if (!Number.isFinite(n) || n < 0 || n >= 1e12) {
      ctx.addIssue({ code: "custom", message: "Write an amount in euro, e.g. 12500" });
      return z.NEVER;
    }
    return Math.round(n * 100) / 100;
  });
const when = z.union([z.literal("").transform(() => null), z.null(), z.string().trim().max(40)]);

/** A new or changed opportunity (not its stage: that's moveStageSchema). */
export const opportunitySchema = z
  .object({
    id: uuid.optional(),
    title: z.string().trim().min(1, "Write what the work is").max(200),
    category_id: z.union([z.literal("").transform(() => null), z.null(), z.string().regex(/^[a-z0-9_]{2,40}$/)]),
    source: z.union([z.literal("").transform(() => null), z.null(), z.enum(values(SOURCES))]),
    customer_id: optUuid,
    site_id: optUuid,
    contact_id: optUuid,
    prospect_name: opt(160),
    prospect_contact: opt(160),
    prospect_phone: opt(40),
    prospect_email: z
      .string()
      .trim()
      .max(254)
      .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Check the email address")
      .transform((v) => v.toLowerCase() || null)
      .nullable()
      .optional(),
    owner_id: optUuid,
    team_id: optUuid,
    probability: z.coerce.number().int().min(0).max(100).optional(),
    expected_close: optDate,
    next_action: opt(200),
    next_action_at: when.optional(),
    published_estimate: money.optional(),
    notes: opt(8000),
    /** 24E: a new one can start at a later open stage (Lead by default); stages move on the opportunity after that. */
    stage: z.union([z.literal("").transform(() => undefined), z.enum(["lead", "enquiry", "survey", "quote", "negotiation"])]).optional(),
  })
  .refine((v) => !!v.customer_id || !!v.prospect_name, { message: "Choose the client, or write the prospect's name", path: ["prospect_name"] })
  .refine((v) => !v.site_id || !!v.customer_id, { message: "A site needs its client", path: ["site_id"] })
  .refine((v) => !v.next_action_at || !!v.next_action, { message: "Write what the next action is", path: ["next_action"] });

export const moveStageSchema = z
  .object({
    id: uuid,
    stage: z.enum(STAGE_KEYS),
    reason: z.union([z.literal("").transform(() => null), z.null(), z.string()]).optional(),
    note: opt(1000),
  })
  .superRefine((v, ctx) => {
    if (v.stage === "won" && !(values(WON_REASONS) as string[]).includes(v.reason ?? ""))
      ctx.addIssue({ code: "custom", message: "Choose why it was won", path: ["reason"] });
    if (v.stage === "lost" && !(values(LOST_REASONS) as string[]).includes(v.reason ?? ""))
      ctx.addIssue({ code: "custom", message: "Choose why it was lost", path: ["reason"] });
  });

export const nextActionSchema = z.object({ id: uuid, next_action: opt(200), next_action_at: when.optional() });

export const pricingSchema = z
  .object({
    opportunity_id: uuid,
    value: money,
    cost: money,
    discount_pct: z.coerce.number().min(0, "0 to 100").max(100, "0 to 100"),
    ask_approval: z.boolean().optional(),
  })
  .refine((v) => v.cost === null || v.value !== null, { message: "Enter the value first", path: ["value"] });

export const approvalSchema = z.object({ opportunity_id: uuid, approve: z.boolean(), note: opt(500) });

export const convertSchema = z
  .object({
    id: uuid,
    site: z.object({ name: z.string().trim().min(1, "Name the site").max(160), address: opt(300) }).nullable(),
    project: z.object({ name: z.string().trim().min(1, "Name the project").max(200), code: opt(40), start_date: optDate.optional() }).nullable(),
    ticket: z.object({ subject: z.string().trim().min(1, "Write the ticket's subject").max(300) }).nullable(),
  });
