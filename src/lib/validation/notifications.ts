import { z } from "zod";
import { PREF_KEYS, TYPE_KEYS } from "@/lib/notify-model";

/** Every switchable notification type (the groups in Profile → Notifications). */
export const NOTIFICATION_TYPES = TYPE_KEYS;

/**
 * Someone's notification settings. `types` only lists what they changed (missing = on, pops up):
 * "<type>": false (off) or "push:<type>": false (bell only). Any other key is refused — before Prompt 14
 * only 13 types were allowed, so changing a ticket, visit or leave switch failed ("Invalid settings").
 */
export const prefsSchema = z.object({
  push_enabled: z.boolean(),
  email_digest: z.boolean(),
  types: z.record(z.string(), z.boolean()).refine((t) => Object.keys(t).every((k) => PREF_KEYS.has(k)), "Unknown notification type"),
  quiet_hours_from: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  quiet_hours_to: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
});
