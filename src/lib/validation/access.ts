import { z } from "zod";
import { PERMISSION_KEYS, SCOPE_KEYS } from "@/lib/access/model";

const uuid = z.string().uuid();
const endDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable()
  .or(z.literal("").transform(() => null));
// Euro excluding VAT. Empty = no limit (checked first: an empty box must never become €0).
const valueLimit = z.union([z.literal("").transform(() => null), z.null(), z.coerce.number().min(0, "A limit can't be below €0").max(999_999_999_999)]);

/** Who, what, where, how much, until when, why: one form for giving access and for asking for it. */
const accessShape = {
  userId: uuid.nullable(),
  teamId: uuid.nullable(),
  permissions: z.array(z.enum(PERMISSION_KEYS)).min(1, "Tick at least one permission").max(PERMISSION_KEYS.length),
  scopeType: z.enum(SCOPE_KEYS),
  scopeId: z.string().trim().min(1, "Choose where it applies").max(200),
  maxValue: valueLimit,
  endDate,
  reason: z.string().trim().min(3, "Write why (a few words)").max(500),
};
const oneSubject = (v: { userId: string | null; teamId: string | null }) => (v.userId === null) !== (v.teamId === null);

export const grantSchema = z.object(accessShape).refine(oneSubject, { message: "Choose a person or a team" });
export const requestSchema = z.object({ id: uuid, ...accessShape }).refine(oneSubject, { message: "Choose a person or a team" });

export const revokeSchema = z.object({ grantId: uuid, reason: z.string().trim().min(3, "Write why (a few words)").max(500) });
export const extendSchema = z.object({ grantId: uuid, endDate: endDate });
export const decideSchema = z.object({
  requestId: uuid,
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
  endDate: endDate.optional(),
  maxValue: valueLimit.optional(),
});
export const teamSchema = z.object({ name: z.string().trim().min(1, "Give the team a name").max(80), description: z.string().trim().max(500).optional() });
export const teamMemberSchema = z.object({ teamId: uuid, userId: uuid, endDate: endDate.optional() });
export const accountKindSchema = z.object({ userId: uuid, kind: z.enum(["staff", "tender_only", "external"]) });

export type GrantInput = z.infer<typeof grantSchema>;
