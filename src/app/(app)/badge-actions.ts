"use server";

import { z } from "zod";
import type { Result } from "@/app/(app)/projects/actions";
import { getCurrentAccount } from "@/lib/auth/session";
import { loadBadgeCounts, logBadge, type BadgeCounts } from "@/lib/data/badges";
import { createClient } from "@/lib/supabase/server";

const count = z.number().int().min(0).max(100_000);
/** What the menu shows now — only used to log a count that drops to 0. */
const shownSchema = z
  .object({ unread: count, notifications: count, newRequests: count, ticketCount: count, punchedIn: z.boolean(), inboxActions: count, workOverdue: count, tendersToDecide: count, followUpsDue: count, dataQuality: count })
  .partial()
  .optional();

/**
 * The menu's badge counts again (the computer sidebar asks when it opens, when
 * you come back to the window and as you move between pages). Same loader and
 * permissions as the layout. A count that can't be proven comes back `null`
 * and the menu keeps what it shows.
 */
export async function refreshBadges(shown?: z.input<typeof shownSchema>): Promise<Result<BadgeCounts>> {
  const me = await getCurrentAccount();
  if (!me || me.status !== "active") return { ok: false, error: "SIGNED_OUT" };
  const before = shownSchema.safeParse(shown);
  const c = await loadBadgeCounts(await createClient(), me, "refresh");
  // Evidence for the logs: the server says 0 where the menu was showing a number.
  if (before.success && before.data) {
    for (const k of ["unread", "notifications", "newRequests", "ticketCount", "inboxActions", "workOverdue", "tendersToDecide", "followUpsDue", "dataQuality"] as const) {
      const was = before.data[k];
      if (was && c[k] === 0) logBadge(k, "refresh", me.id, `dropped from ${was} to a proven 0`);
    }
  }
  return { ok: true, data: c };
}
