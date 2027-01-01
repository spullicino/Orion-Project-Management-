import { z } from "zod";

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");

export const PHOTO_MAX_BYTES = 8 * 1024 * 1024; // after compression photos are ~300–600 KB
export const MAX_PHOTOS_PER_UPDATE = 20;

const baseUpdate = z.object({
  client_ref: uuid,
  /** null = "Other job (not a project)": then job_name is needed. */
  project_id: uuid.nullable(),
  job_name: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  job_location: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  ticket_id: uuid.nullable().optional(),
  work_date: isoDate,
  work_done: z.string().trim().min(1, "Write what you did today").max(8000),
  hours: z
    .union([z.number(), z.string()])
    .nullable()
    .optional()
    .transform((v) => (v === "" || v === null || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 24), "Hours must be between 0 and 24"),
  issues: z
    .string()
    .trim()
    .max(4000)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
});
export const dailyUpdateSchema = baseUpdate
  .refine((v) => v.project_id || v.job_name, { message: "Choose a project, or write which job it was", path: ["job_name"] })
  // A project update has no job details.
  .transform((v) => (v.project_id ? { ...v, job_name: null, job_location: null, ticket_id: null } : v));

export const dailyUpdateEditSchema = baseUpdate.pick({ work_done: true, hours: true, issues: true });

export const photoTicketSchema = z.object({
  update_id: uuid,
  photos: z
    .array(z.object({ id: uuid, size: z.number().int().positive().max(PHOTO_MAX_BYTES), thumb_size: z.number().int().positive().max(PHOTO_MAX_BYTES) }))
    .min(1)
    .max(MAX_PHOTOS_PER_UPDATE),
});

export const photoRegisterSchema = z.object({
  update_id: uuid,
  photos: z
    .array(
      z.object({
        id: uuid,
        width: z.number().int().positive().max(20000),
        height: z.number().int().positive().max(20000),
        size: z.number().int().positive(),
        /** A marked copy (Prompt 17): saved with the caption "Marked"; the original is its own photo. */
        marked: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(MAX_PHOTOS_PER_UPDATE),
});

/** Files on a daily update (PDFs, drawings, documents) are kept as they are (0065). */
export const DAILY_FILE_MAX_BYTES = 50 * 1024 * 1024;
export const MAX_FILES_PER_UPDATE = 10;
/** What the file picker offers; anything else is still accepted if the phone sends it. */
export const DAILY_FILE_TYPES = "application/pdf,image/*,.pdf,.dwg,.dxf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip";

const dailyFile = z.object({
  id: uuid,
  name: z.string().trim().min(1).max(255),
  type: z.string().max(200).nullable().optional(),
  size: z.number().int().min(0).max(DAILY_FILE_MAX_BYTES, "Files can be up to 50 MB each."),
});
export const dailyFilesSchema = z.object({
  update_id: uuid,
  files: z.array(dailyFile).min(1).max(MAX_FILES_PER_UPDATE),
});

export const reportSchema = z
  .object({ project_id: uuid, from: isoDate, to: isoDate, author: uuid.nullable().optional() })
  .refine((v) => v.to >= v.from, { path: ["to"], message: "The end date must be after the start date" });

/** Export of daily updates (Team daily updates → Export updates). */
export const exportSchema = z
  .object({
    from: isoDate,
    to: isoDate,
    project_id: uuid.nullable().optional(),
    author: uuid.nullable().optional(),
    photos: z.boolean().default(false),
  })
  .refine((v) => v.to >= v.from, { path: ["to"], message: "The end date must be after the start date" });
