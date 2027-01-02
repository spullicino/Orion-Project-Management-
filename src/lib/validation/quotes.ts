import { z } from "zod";
import { LINE_KINDS, MILESTONE_TRIGGERS, OPTION_KINDS, PRICE_DISPLAYS } from "@/lib/quotes";

const uuid = z.string().uuid();
const optUuid = z.union([z.literal("").transform(() => null), z.null(), uuid]);
const optDate = z.union([z.literal("").transform(() => null), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date")]);
const text = (max: number) => z.union([z.null(), z.string().max(max)]).optional();
const amount = (max: number) => z.union([z.null(), z.number().min(0).max(max)]);
const vat = z.union([z.literal("").transform(() => null), z.null(), z.string().regex(/^[A-Z0-9]{1,8}$/)]);

export const createQuoteSchema = z.object({
  opportunity_id: uuid,
  title: z.string().trim().max(200).optional(),
  tender_id: optUuid.optional(),
  ticket_id: optUuid.optional(),
});

export const createQuoteForClientSchema = z.object({
  customer_id: uuid,
  title: z.string().trim().min(1, "Write what the quote is for").max(200),
  site_id: optUuid.optional(),
  contact_id: optUuid.optional(),
  category_id: z.union([z.literal("").transform(() => null), z.null(), z.string().regex(/^[a-z0-9_]{2,40}$/)]).optional(),
  ticket_id: optUuid.optional(),
});

const lineSchema = z.object({
  id: uuid,
  section_id: uuid,
  position: z.number().int().min(0).max(100000),
  kind: z.enum(LINE_KINDS),
  product_id: z.union([z.null(), uuid]),
  description: z.string().max(2000),
  qty: amount(1e9),
  unit: z.union([z.null(), z.string().max(20)]),
  vat_code: vat,
  show_in_pdf: z.boolean(),
  unit_sell: amount(1e11).optional(),
  discount_pct: z.union([z.null(), z.number().min(0).max(100)]).optional(),
  unit_cost: amount(1e11).optional(),
  supplier: z.union([z.null(), z.string().max(160)]).optional(),
});

/** One save of the builder (see quote_save in 0080). */
export const saveQuoteSchema = z.object({
  revision_id: uuid,
  version: z.number().int().min(1),
  doc: z
    .object({
      quote: z
        .object({
          title: z.string().trim().min(1, "Give the quote a title").max(200).optional(),
          owner_id: optUuid.optional(),
          site_id: optUuid.optional(),
          contact_id: optUuid.optional(),
        })
        .optional(),
      revision: z
        .object({
          valid_until: optDate.optional(),
          price_display: z.enum(PRICE_DISPLAYS).optional(),
          intro: text(4000),
          scope: text(8000),
          terms: text(12000),
          exclusions: text(8000),
          assumptions: text(8000),
          payment_terms: text(4000),
          deposit_pct: z.union([z.null(), z.number().min(0).max(100)]).optional(),
          default_vat_code: z.string().regex(/^[A-Z0-9]{1,8}$/).optional(),
        })
        .optional(),
      options: z
        .array(z.object({ id: uuid, label: z.string().trim().min(1, "Name every option").max(120), kind: z.enum(OPTION_KINDS), position: z.number().int() }))
        .min(1)
        .max(20)
        .refine((o) => o.filter((x) => x.kind === "base").length === 1, "A quote has exactly one Base option")
        .optional(),
      sections: z
        .array(z.object({ id: uuid, option_id: uuid, title: z.string().trim().min(1).max(200), description: z.union([z.null(), z.string().max(4000)]), position: z.number().int() }))
        .max(100, "At most 100 sections")
        .optional(),
      lines: z.array(lineSchema).max(1000, "At most 1,000 lines").optional(),
      milestones: z
        .array(
          z.object({
            id: uuid,
            position: z.number().int(),
            label: z.string().trim().min(1, "Name every payment milestone").max(160),
            pct: z.number().gt(0, "A milestone is more than 0%").max(100),
            trigger: z.enum(MILESTONE_TRIGGERS),
            due_date: optDate,
          }),
        )
        .max(20)
        .refine((m) => m.reduce((t, x) => t + x.pct, 0) <= 100.0001, "The payment milestones add up to more than 100%")
        .refine((m) => m.every((x) => x.trigger !== "on_date" || x.due_date), "Choose the date for each dated milestone")
        .optional(),
    })
    .strict(),
});

export const newRevisionSchema = z.object({ quote_id: uuid, note: z.string().trim().max(500).optional() });
export const quoteStatusSchema = z.object({ quote_id: uuid, status: z.enum(["draft", "withdrawn"]), note: z.string().trim().max(1000).optional() });
