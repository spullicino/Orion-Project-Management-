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

// ------------------------------------------------------------------ 25B: approval, sending, files, settings
const note = (max: number) => z.string().trim().max(max).optional();
const email = z.string().trim().toLowerCase().email("Enter the client's email address").max(254);

export const requestApprovalSchema = z.object({ revision_id: uuid, version: z.number().int().min(1), note: note(1000) });
export const decideApprovalSchema = z
  .object({ approval_id: uuid, decision: z.enum(["approved", "rejected", "changes_requested"]), note: note(1000) })
  .refine((v) => v.decision === "approved" || (v.note ?? "").length >= 3, { message: "Say why", path: ["note"] });
export const backToDraftSchema = z.object({ revision_id: uuid, note: note(1000) });

export const sendQuoteSchema = z
  .object({
    revision_id: uuid,
    channel: z.enum(["email", "whatsapp", "link", "download"]),
    name: z.string().trim().max(160).optional(),
    email: z.union([z.literal(""), email]).optional(),
    message: z.string().trim().max(4000).optional(),
    follow_up: optDate.optional(),
  })
  .refine((v) => v.channel !== "email" || !!v.email, { message: "Enter the client's email address", path: ["email"] });
export const shareQuoteSchema = z
  .object({
    revision_id: uuid,
    channel: z.enum(["email", "whatsapp", "link", "download"]),
    name: z.string().trim().max(160).optional(),
    email: z.union([z.literal(""), email]).optional(),
    message: z.string().trim().max(4000).optional(),
  })
  .refine((v) => v.channel !== "email" || !!v.email, { message: "Enter the client's email address", path: ["email"] });
export const revokeLinkSchema = z.object({ revision_id: uuid });
export const reminderSchema = z.object({ quote_id: uuid, channel: z.enum(["phone", "email", "whatsapp", "meeting", "other"]), note: note(1000) });

export const attachmentTicketSchema = z.object({
  revision_id: uuid,
  name: z.string().trim().min(1, "Choose a file").max(200),
  size: z.number().int().min(1).max(25 * 1024 * 1024, "A file can be at most 25 MB"),
});
export const attachmentAddSchema = z.object({
  revision_id: uuid,
  path: z.string().min(1).max(500),
  name: z.string().trim().min(1).max(200),
  kind: z.enum(["drawing", "spec", "datasheet", "other"]).default("other"),
  size: z.number().int().min(0).max(25 * 1024 * 1024).nullable().optional(),
  visible: z.boolean().default(true),
});
export const attachmentUpdateSchema = z.object({ id: uuid, visible: z.boolean(), kind: z.enum(["drawing", "spec", "datasheet", "other"]).optional() });
export const attachmentRemoveSchema = z.object({ id: uuid });

const opt = (max: number) => z.union([z.literal("").transform(() => null), z.null(), z.string().trim().max(max)]).optional();
export const companySettingsSchema = z.object({
  registered_name: opt(200),
  trading_name: opt(200),
  company_number: opt(40),
  vat_number: opt(40),
  address: opt(500),
  phone: opt(40),
  email: z.union([z.literal("").transform(() => null), z.null(), z.string().trim().email("Check the email address").max(254)]).optional(),
  website: opt(200),
  bank_name: opt(120),
  bank_account_name: opt(200),
  bank_iban: z.union([z.literal("").transform(() => null), z.null(), z.string().trim().toUpperCase().regex(/^[A-Z]{2}\d{2}[A-Z0-9 ]{8,36}$/, "Check the IBAN")]).optional(),
  bank_bic: z.union([z.literal("").transform(() => null), z.null(), z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8}([A-Z0-9]{3})?$/, "Check the BIC (8 or 11 letters and numbers)")]).optional(),
  default_validity_days: z.number().int().min(1, "At least 1 day").max(365, "At most 365 days"),
  default_payment_terms: opt(4000),
  pdf_footer: opt(1000),
  confirm_details: z.boolean().default(false),
  vat_signed_off: z.boolean().default(false),
  vat_signoff_note: opt(500),
  sending_enabled: z.boolean().default(false),
});
export const logoTicketSchema = z.object({ name: z.string().trim().min(1).max(200), size: z.number().int().min(1).max(2 * 1024 * 1024, "The logo can be at most 2 MB"), type: z.enum(["image/png", "image/jpeg"], { message: "Use a PNG or JPEG logo" }) });

export const termsSchema = z.object({
  id: optUuid.optional(),
  kind: z.enum(["intro", "scope", "terms", "exclusions", "assumptions", "payment_terms"]),
  title: z.string().trim().min(1, "Give it a title").max(120),
  body: z.string().trim().min(1, "Write the text").max(8000),
  archived: z.boolean().default(false),
});

// 25C: the client answers on their link (no sign-in; the token is checked by the database).
const quoteToken = z.string().regex(/^[0-9a-f]{48}$/, "This link isn't available");
export const answerStartSchema = z
  .object({
    token: quoteToken,
    kind: z.enum(["accepted", "declined", "changes_requested"]),
    options: z.array(z.number().int().min(0).max(49)).max(50).default([]),
    name: z.string().trim().min(2, "Type your full name").max(120),
    email: z.number().int().min(0).max(49, "Choose where to send the code"),
    message: z.string().trim().max(2000, "At most 2,000 characters").optional().default(""),
  })
  .refine((v) => v.kind !== "changes_requested" || v.message.length >= 3, { message: "Say what you'd like changed", path: ["message"] });
export const answerConfirmSchema = z.object({
  token: quoteToken,
  codeId: z.string().uuid(),
  code: z.string().trim().regex(/^\d{6}$/, "Type the 6-digit code from the email"),
});

// 25D: confirm win & convert, milestones, variations, material drafts.
const shortText = (max: number) => z.union([z.literal("").transform(() => null), z.null(), z.string().trim().max(max)]).optional();
export const winConvertSchema = z
  .object({
    quote_id: uuid,
    reason: z.enum(["price", "relationship", "quality", "speed", "technical", "other"], { message: "Choose why we won" }),
    note: shortText(1000),
    site: z.object({ name: z.string().trim().min(1, "Give the site a name").max(160), address: shortText(300) }).nullable().default(null),
    project: z
      .object({ name: z.string().trim().min(1, "Give the project a name").max(160), code: shortText(40), start_date: optDate.optional() })
      .nullable()
      .default(null),
    link_project: optUuid.optional().default(null),
    ticket: z.object({ subject: z.string().trim().min(1, "Give the ticket a subject").max(300) }).nullable().default(null),
    maintenance: z
      .object({ title: z.string().trim().min(1, "Give the plan a title").max(200), every_months: z.number().int().min(1).max(120).nullable(), next_due: optDate.optional() })
      .nullable()
      .default(null),
    materials: z.array(uuid).max(100, "A request can have up to 100 items").default([]),
  })
  .refine((v) => !(v.project && v.link_project), { message: "Make a new project or link one, not both", path: ["project"] })
  .refine((v) => v.materials.length === 0 || !!v.project || !!v.link_project, { message: "Make or link a project for the materials", path: ["materials"] });
export const milestoneSetSchema = z
  .object({ id: uuid, status: z.enum(["pending", "ready", "invoiced"]), invoice_ref: shortText(60), note: shortText(500) })
  .refine((v) => v.status !== "invoiced" || !!v.invoice_ref, { message: "Add the invoice number from the accounts system", path: ["invoice_ref"] });
export const variationSchema = z.object({ quote_id: uuid, title: shortText(200) });
export const draftCloseSchema = z.object({ id: uuid, request_id: optUuid.optional().default(null) });
