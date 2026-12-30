"use server";

import type { Result } from "@/app/(app)/projects/actions";
import { getCurrentProfile } from "@/lib/auth/session";
import { loadBadgeCounts, type BadgeCounts } from "@/lib/data/badges";
import { createClient } from "@/lib/supabase/server";

/**
 * The menu's badge counts again (the computer sidebar asks when it opens, when
 * you come back to the window and as you move between pages), so they don't
 * stay as they were when the app was first opened. Same queries and
 * permissions as the layout; takes no input.
 */
export async function refreshBadges(): Promise<Result<BadgeCounts>> {
  const me = await getCurrentProfile();
  if (!me || me.status !== "active") return { ok: false, error: "SIGNED_OUT" };
  return { ok: true, data: await loadBadgeCounts(await createClient(), me) };
}
