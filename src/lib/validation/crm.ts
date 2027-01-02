import { z } from "zod";
import { ACCOUNT_SOURCES, ACCOUNT_STATUSES, ACCOUNT_TYPES, ACTIVITY_KINDS, CHANNELS, CONSENT_SOURCES, CONTACT_ROLES, SITE_CONTACT_ROLES, parseTags } from "@/lib/crm";

const uuid = z.string().uuid();
const values = <T extends string>(list: readonly { value: T }[]) => list.map((o) => o.value) as [T, ...T[]];
/** A picker: empty = none. */
const pick = <T extends string>(list: readonly { value: T }[]) => z.union([z.literal("").transform(() => null), z.null(), z.enum(values(list))]);
const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();
const emailOpt = z
  .string()
  .trim()
  .max(254)
  .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Check the email address")
  .transform((v) => v.toLowerCase() || null)
  .nullable()
  .optional();
const optUuid = z.union([z.literal("").transform(() => null), z.null(), uuid]);

/** A client's account details (CRM users only; the database checks it too). */
export const accountSchema = z
  .object({
    id: uuid,
    account_type: pick(ACCOUNT_TYPES),
    status: z.enum(values(ACCOUNT_STATUSES)),
    owner_id: optUuid,
    tags: z.union([z.array(z.string()), z.string()]).transform((v) => parseTags(Array.isArray(v) ? v.join(",") : v)),
    source: pick(ACCOUNT_SOURCES),
    parent_id: optUuid,
    vat_no: opt(40),
    email: emailOpt,
    website: opt(200),
  })
  .refine((v) => v.parent_id !== v.id, { message: "A client can't be its own parent company", path: ["parent_id"] });

/** Data quality (24E): one field on many clients at once — an owner, or an account type. */
export const bulkAccountSchema = z.discriminatedUnion("field", [
  z.object({ field: z.literal("owner_id"), ids: z.array(uuid).min(1, "Choose at least one client").max(200), value: uuid }),
  z.object({ field: z.literal("account_type"), ids: z.array(uuid).min(1, "Choose at least one client").max(200), value: z.enum(values(ACCOUNT_TYPES)) }),
]);

/** A contact's CRM details (role, title, flags, channel, consent). */
export const contactCrmSchema = z
  .object({
    id: uuid,
    job_title: opt(120),
    role: pick(CONTACT_ROLES),
    mobile: opt(40),
    is_primary: z.boolean(),
    is_billing: z.boolean(),
    preferred_channel: pick(CHANNELS),
    marketing_consent: z.boolean(),
    consent_source: pick(CONSENT_SOURCES),
  })
  .refine((v) => !v.marketing_consent || !!v.consent_source, { message: "Say how they agreed to marketing", path: ["consent_source"] });

/** Malta local "YYYY-MM-DDTHH:MM" (from the form) or an ISO time. */
const when = z.string().trim().min(1, "Choose when").max(40);

export const activitySchema = z
  .object({
    customer_id: uuid,
    kind: z.enum(values(ACTIVITY_KINDS)),
    subject: z.string().trim().min(1, "Write what it was about").max(200),
    body: opt(8000),
    contact_id: optUuid.optional(),
    site_id: optUuid.optional(),
    occurred_at: when.optional(),
    due_at: when.optional(),
    assigned_to: optUuid.optional(),
  })
  .refine((v) => v.kind !== "follow_up" || !!v.due_at, { message: "Choose when it's due", path: ["due_at"] });

export const activityEditSchema = z.object({
  id: uuid,
  subject: z.string().trim().min(1, "Write what it was about").max(200),
  body: opt(8000),
  due_at: when.optional(),
  assigned_to: optUuid.optional(),
});
export const followUpDoneSchema = z.object({ id: uuid, done: z.boolean() });
export const siteContactSchema = z.object({ site_id: uuid, contact_id: uuid, role: z.enum(values(SITE_CONTACT_ROLES)), note: opt(300) });
export const siteContactRemoveSchema = z.object({ site_id: uuid, contact_id: uuid });
export const mergeSchema = z
  .object({ keep: uuid, merge: uuid, reason: z.string().trim().min(3, "Write why they are the same client").max(500) })
  .refine((v) => v.keep !== v.merge, { message: "Choose two different clients", path: ["merge"] });
export const unmergeSchema = z.object({ mergeId: uuid, reason: z.string().trim().min(3, "Write why the merge is being undone").max(500) });
export const notDuplicateSchema = z.object({ a: uuid, b: uuid }).refine((v) => v.a !== v.b, { message: "Choose two different clients" });
export const categorySchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{2,40}$/),
  name: z.string().trim().min(1, "Name the category").max(80),
  owner_id: optUuid,
  team_id: optUuid,
  backup_id: optUuid,
  approver_id: optUuid,
  archived: z.boolean(),
});
