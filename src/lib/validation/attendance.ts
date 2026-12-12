import { z } from "zod";

const uuid = z.string().uuid();
const coord = (max: number) => z.number().finite().min(-max).max(max);

export const punchSchema = z.object({
  kind: z.enum(["in", "out"]),
  lat: coord(90).nullable().default(null),
  lng: coord(180).nullable().default(null),
  accuracy: z.number().finite().min(0).max(100000).nullable().default(null),
  project_id: uuid.nullable().default(null),
  note: z.string().trim().max(500).nullable().default(null),
  /** When it was tapped (sent later after no signal). */
  client_time: z.string().datetime().nullable().default(null),
  client_ref: uuid,
});
export type PunchInput = z.input<typeof punchSchema>;

const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose the date and time");
const reason = z.string().trim().min(3, "Write why (e.g. forgot to punch out)").max(300);

export const addPunchSchema = z.object({ user_id: uuid, kind: z.enum(["in", "out"]), local: localTime, reason });
export const editPunchSchema = z.object({ id: uuid, kind: z.enum(["in", "out"]), local: localTime, reason });

export const locationSchema = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(1, "Give it a name").max(120),
  lat: coord(90),
  lng: coord(180),
  radius_m: z.number().int().min(20, "At least 20 m").max(5000, "At most 5 km"),
  project_id: uuid.nullable().default(null),
  active: z.boolean().default(true),
});

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));

export const employeeSchema = z.object({
  user_id: z.string().uuid(),
  employee_no: optional(30),
  position: optional(80),
  start_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .or(z.literal("").transform(() => null))
    .transform((v) => v ?? null),
  daily_hours: z.number().gt(0, "Daily hours must be more than 0").max(16),
  work_days: z.array(z.number().int().min(1).max(7)).min(1, "Choose the working days").max(7),
  ot_multiplier: z.number().min(1, "OT multiplier is at least 1").max(4),
  annual_leave_hours: z.number().min(0).max(1000),
  /** Only administrators and HR send these. */
  id_card_no: optional(30),
  hourly_cost: z.number().min(0).max(1000).nullable().optional(),
});

export const leaveTypeSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Give it a name").max(60),
  paid: z.boolean(),
  deducts_annual: z.boolean(),
  needs_certificate: z.boolean(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  active: z.boolean(),
});

export const otSettingsSchema = z.object({
  ot_after_daily_hours: z.number().gt(0).max(16),
  ot_saturday: z.boolean(),
  ot_sunday: z.boolean(),
  ot_public_holidays: z.boolean(),
});

export const projectBudgetSchema = z.object({ project_id: z.string().uuid(), budget_hours: z.number().min(0).max(10_000_000).nullable() });

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the dates");
export const leaveRequestSchema = z
  .object({
    user_id: z.string().uuid().nullable().default(null),
    type_id: z.string().uuid("Choose the type of leave"),
    from: isoDate,
    to: isoDate,
    unit: z.enum(["day", "half_am", "half_pm", "hours"]),
    hours: z.number().gt(0).max(24).nullable().default(null),
    note: z.string().trim().max(1000).nullable().default(null),
    /** Managers adding leave for someone: approve it straight away (database update 0058). */
    approve: z.boolean().default(false),
  })
  .refine((v) => v.to >= v.from, { message: "The end date is before the start date", path: ["to"] })
  .refine((v) => v.unit === "day" || v.from === v.to, { message: "A half day or hours is for one date", path: ["to"] })
  .refine((v) => v.unit !== "hours" || v.hours, { message: "Enter the hours", path: ["hours"] });

export const leaveDecisionSchema = z.object({
  request_id: z.string().uuid(),
  approve: z.array(isoDate).max(400),
  note: z.string().trim().max(1000).nullable().default(null),
});

export const leaveAdjustmentSchema = z.object({
  user_id: z.string().uuid(),
  year: z.number().int().min(2000).max(2100),
  hours: z.number().min(-1000).max(1000).refine((n) => n !== 0, "Enter the hours to add or take off"),
  reason: z.string().trim().min(3, "Write the reason").max(300),
});

export const leaveCancelDaysSchema = z.object({
  request_id: z.string().uuid(),
  days: z.array(isoDate).min(1, "Choose the days to cancel").max(400),
  reason: z.string().trim().max(300).nullable().default(null),
});

export const leaveChangeSchema = z
  .object({
    request_id: z.string().uuid(),
    type_id: z.string().uuid("Choose the type of leave"),
    from: isoDate,
    to: isoDate,
    unit: z.enum(["day", "half_am", "half_pm", "hours"]),
    hours: z.number().gt(0).max(24).nullable().default(null),
    reason: z.string().trim().max(300).nullable().default(null),
  })
  .refine((v) => v.to >= v.from, { message: "The end date is before the start date", path: ["to"] })
  .refine((v) => v.unit === "day" || v.from === v.to, { message: "A half day or hours is for one date", path: ["to"] })
  .refine((v) => v.unit !== "hours" || v.hours, { message: "Enter the hours", path: ["hours"] });

/** Opening balances: several people at once, one reason. */
export const leaveBulkAdjustSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  reason: z.string().trim().min(3, "Write the reason").max(300),
  rows: z
    .array(z.object({ user_id: z.string().uuid(), hours: z.number().min(-1000).max(1000).refine((n) => n !== 0) }))
    .min(1, "Enter the hours for at least one person")
    .max(500),
});

export const certificateSchema = z.object({
  request_id: z.string().uuid(),
  file_name: z.string().trim().min(1).max(255),
  mime_type: z.enum(["application/pdf", "image/jpeg", "image/png", "image/heic", "image/webp"], { message: "Use a PDF or a photo" }),
  size: z.number().int().positive().max(10 * 1024 * 1024, "Max 10 MB"),
});

const hhmm = z.string().regex(/^\d{2}:\d{2}$/, "Use hh:mm");
export const dayLineSchema = z.object({
  kind: z.enum(["project", "ticket", "other"]),
  project_id: z.string().uuid().nullable().default(null),
  ticket_id: z.string().uuid().nullable().default(null),
  label: z.string().trim().max(200).nullable().default(null),
  start: hhmm,
  end: hhmm,
  break_min: z.number().int().min(0).max(600).default(0),
});
export const approveDaySchema = z.object({
  user_id: z.string().uuid(),
  day: isoDate,
  status: z.enum(["working", "absent", "holiday"]),
  lines: z.array(dayLineSchema).max(30),
  note: z.string().trim().max(1000).nullable().default(null),
  reason: z.string().trim().max(300).nullable().default(null),
});
export const punchFixSchema = z.object({
  kind: z.enum(["in", "out"]),
  local: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose the date and time"),
  reason: z.string().trim().min(3, "Write what happened").max(300),
});
