import { z } from "zod";

const uuid = z.string().uuid();
const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .or(z.literal(""))
  .transform((v) => v || null)
  .nullable()
  .optional();
const email = z
  .string()
  .trim()
  .max(254)
  .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Check the email address")
  .transform((v) => v.toLowerCase() || null)
  .nullable()
  .optional();

export const statusEnum = z.enum(["new", "assigned", "in_progress", "waiting", "resolved", "closed"]);
export const priorityEnum = z.enum(["low", "normal", "high", "urgent"]);

export const customerSchema = z.object({
  name: z.string().trim().min(1, "Write the customer's name").max(160),
  kind: z.enum(["company", "person"]),
  phone: opt(40),
  address: opt(300),
  notes: opt(4000),
});
export type CustomerInput = z.input<typeof customerSchema>;

export const contactSchema = z
  .object({ customer_id: uuid, name: z.string().trim().max(160), email, phone: opt(40) })
  .refine((v) => v.name || v.email || v.phone, { message: "Add a name, email or phone", path: ["name"] });
export type ContactInput = z.input<typeof contactSchema>;

export const siteSchema = z.object({
  customer_id: uuid,
  name: z.string().trim().min(1, "Name the site, e.g. Solair Apartments – Block B").max(160),
  address: opt(300),
  handover_date: date,
  warranty_end: date,
  project_id: uuid.nullable().optional(),
  notes: opt(4000),
});
export type SiteInput = z.input<typeof siteSchema>;

/** Flat sold: an existing customer, or a new owner (database update 0070). */
export const siteSoldSchema = z
  .object({
    site: uuid,
    customer: uuid.nullable(),
    name: z.string().trim().max(160),
    kind: z.enum(["company", "person"]),
    email,
    phone: opt(40),
    on: date,
  })
  .refine((v) => v.customer || v.name, { message: "Write the new owner's name", path: ["name"] });

export const newTicketSchema = z.object({
  /** Chosen by the form, so a retry never opens a second ticket (Prompt 21). */
  id: uuid.optional(),
  subject: z.string().trim().min(1, "Write a short subject").max(300),
  priority: priorityEnum,
  category_id: uuid.nullable(),
  customer_id: uuid.nullable(),
  contact_id: uuid.nullable(),
  site_id: uuid.nullable(),
  assigned_to: uuid.nullable(),
  /** What the customer reported (saved as their first message). */
  report: z.string().trim().max(20000).optional(),
});
export type NewTicketInput = z.input<typeof newTicketSchema>;

export const ticketPatchSchema = z
  .object({
    subject: z.string().trim().min(1).max(300),
    status: statusEnum,
    priority: priorityEnum,
    category_id: uuid.nullable(),
    customer_id: uuid.nullable(),
    contact_id: uuid.nullable(),
    site_id: uuid.nullable(),
    assigned_to: uuid.nullable(),
  })
  .partial();
export type TicketPatch = z.input<typeof ticketPatchSchema>;

/**
 * Changing several tickets from the list (and Undo): assignee, priority, and the statuses that send the
 * customer nothing. Resolve / close stay on the ticket itself (the closing email). At most 100 at once.
 */
export const quickTicketPatchSchema = z
  .object({
    status: z.enum(["new", "assigned", "in_progress", "waiting"]),
    priority: priorityEnum,
    assigned_to: uuid.nullable(),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, "Nothing to change");
export const ticketChangesSchema = z.array(z.object({ id: uuid, patch: quickTicketPatchSchema })).min(1, "Tick a ticket first").max(100, "At most 100 tickets at once");
export type TicketChange = z.input<typeof ticketChangesSchema>[number];

export const messageSchema = z.object({
  ticket_id: uuid,
  kind: z.enum(["reply", "note", "customer"]),
  body: z.string().trim().min(1, "Write something first").max(20000),
  /** For "customer": who said it (e.g. on the phone). */
  from_name: opt(160),
  /** Optional: change the status at the same time (e.g. reply and set Waiting for customer). */
  status: statusEnum.optional(),
  /** With status "resolved": email the customer that the ticket is closed (default yes). */
  tell_customer: z.boolean().optional(),
  /** The reply is emailed next (sendTicketReplyEmail): the closing email waits for it (sendClosingEmail). */
  email_after: z.boolean().optional(),
  /** The closing email as edited in the reply box (else the template from Settings). */
  closing_text: z.string().max(8000, "The closing email is too long").optional(),
});
export type MessageInput = z.input<typeof messageSchema>;

export const ticketFileSchema = z.object({
  ticket_id: uuid,
  id: uuid,
  message_id: uuid.nullable().optional(),
  /** Job visits (database update 0048): which visit, and before/after photo. */
  visit_id: uuid.nullable().optional(),
  file_role: z.enum(["photo_before", "photo_after", "photo"]).nullable().optional(),
  file_name: z.string().trim().min(1).max(200),
  mime_type: z.string().max(120),
  size: z
    .number()
    .int()
    .positive()
    .max(25 * 1024 * 1024, "Files must be under 25 MB"),
});
export type TicketFileInput = z.input<typeof ticketFileSchema>;

export const visitMaterialSchema = z.object({
  id: uuid,
  visit_id: uuid,
  description: z.string().trim().min(1, "Write the material").max(300),
  quantity: z.number().positive("Quantity must be more than 0").max(99999),
  unit: z.string().trim().max(20).nullable().default(null),
});
export const visitActionSchema = z.object({
  visit_id: uuid,
  action: z.enum(["travel", "start", "pause", "resume", "finish"]),
  at: z.string().datetime().nullable().default(null),
  lat: z.number().min(-90).max(90).nullable().default(null),
  lng: z.number().min(-180).max(180).nullable().default(null),
  client_ref: uuid,
});
export const REMOTE_METHODS = ["phone", "remote_desktop", "email", "other"] as const;
export const remoteDetailsSchema = z.object({
  visit_id: uuid,
  remote_method: z.enum(REMOTE_METHODS).nullable(),
  remote_ref: z.string().trim().max(120, "Keep the reference under 120 characters").nullable().default(null),
});
export const addRemoteTimeSchema = z
  .object({
    visit_id: uuid,
    start: z.string().datetime({ offset: true }),
    end: z.string().datetime({ offset: true }),
    client_ref: uuid,
  })
  .refine((v) => Date.parse(v.end) > Date.parse(v.start), { message: "The end must be after the start" });
export const finishRemoteSchema = z.object({
  visit_id: uuid,
  confirmed_by: z.string().trim().max(120).nullable().default(null),
  email: z.boolean().default(true),
});
export const signVisitSchema = z
  .object({
    visit_id: uuid,
    customer_name: z.string().trim().max(120).nullable().default(null),
    customer_signature: z.string().max(400_000).nullable().default(null), // PNG data URL
    absent_reason: z.string().trim().max(300).nullable().default(null),
    technician_signature: z.string().min(50, "The technician needs to sign").max(400_000),
    lat: z.number().min(-90).max(90).nullable().default(null),
    lng: z.number().min(-180).max(180).nullable().default(null),
  })
  .refine((v) => v.absent_reason || (v.customer_name && v.customer_signature), { message: "The customer needs to write their name and sign — or say why they couldn't" });

// ---------------------------------------------------------------------------
// Maintenance (database update 0056)
// ---------------------------------------------------------------------------
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");

export const maintPlanSchema = z
  .object({
    customer_id: uuid,
    site_id: uuid.nullable().default(null),
    project_id: uuid.nullable().default(null),
    kind: z.enum(["visit", "equipment", "renewal"]),
    title: z.string().trim().min(1, "Give the plan a name, e.g. Six-monthly AC service").max(200),
    notes: opt(4000),
    every_unit: z.enum(["weeks", "months", "years"]).nullable(),
    every_count: z.number().int().min(1).max(120).nullable(),
    /** Empty = "Date to confirm" until the client confirms (database update 0062). */
    next_due: z.preprocess((v) => (v === "" ? null : v), isoDay.nullable()),
    remind_days: z.number().int().min(0).max(365),
    assigned_to: uuid.nullable().default(null),
    supplier: opt(160),
    reference: opt(160),
    notice_days: z.number().int().min(0).max(365).nullable().default(null),
    /** Database update 0057: make the job by itself on the first reminder day. */
    auto_job: z.boolean().optional(),
  })
  .transform((v) => (v.every_unit && v.every_count ? v : { ...v, every_unit: null, every_count: null }));
export type MaintPlanInput = z.input<typeof maintPlanSchema>;

export const maintEquipmentSchema = z.object({
  plan_id: uuid,
  location: opt(160),
  kind: z.string().trim().min(1, "Say what it is, e.g. CO2 extinguisher").max(120),
  size: opt(60),
  serial: opt(80),
  manufactured: date,
  last_service: date,
  next_test: date,
  status: z.enum(["active", "replaced", "removed"]).default("active"),
  notes: opt(1000),
});
export type MaintEquipmentInput = z.input<typeof maintEquipmentSchema>;

export const maintDoneSchema = z.object({
  plan_id: uuid,
  done_on: isoDay,
  notes: z.string().trim().max(4000).nullable().default(null),
  /** Units serviced; null = all units in use. */
  equipment: z.array(uuid).max(500).nullable().default(null),
});

/** Book a visit, or move / change one (Schedule — database update 0066). */
export const bookingSchema = z
  .object({
    id: z.string().uuid(),
    ticket_id: z.string().uuid().nullable(),
    plan_id: z.string().uuid().nullable(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time"),
    minutes: z.number().int().min(15, "At least 15 minutes").max(720, "At most 12 hours"),
    people: z.array(z.string().uuid()).max(10, "At most 10 people").default([]),
    mode: z.enum(["onsite", "remote"]).default("onsite"),
    note: z.string().trim().max(1000, "Note is too long").default(""),
    email: z.boolean().default(false),
    /**
     * Moved on the Schedule (drag, Move / Assign, Undo): the visit as the board saw it. Nothing changes if
     * someone else changed it since, a removed visit is never made again, and a repeat of the same move
     * (double drop, retry) does nothing.
     */
    expect: z
      .object({ starts_at: z.string().datetime({ offset: true }), ends_at: z.string().datetime({ offset: true }), people: z.array(z.string().uuid()).max(10) })
      .optional(),
    /** Check for clashes (double-booked, on leave) BEFORE saving, and save nothing if there are any. */
    ask: z.boolean().default(false),
  })
  .refine((b) => b.ticket_id || b.plan_id, { message: "Choose a ticket or maintenance plan", path: ["ticket_id"] });
export type BookingInput = z.input<typeof bookingSchema>;
