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
