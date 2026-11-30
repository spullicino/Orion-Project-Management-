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
