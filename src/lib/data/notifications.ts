import "server-only";
import type { IndexRow } from "@/lib/notify-model";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;
const INDEX_LIMIT = 3000;

/**
 * One small index of all your notifications (kept 90 days), newest first with a fixed tie-break, so
 * every count, "showing X of Y" and page comes from the same rows whatever the filter (14B).
 */
export async function notificationIndex(supabase: Db) {
  const { data, error } = await supabase
    .from("notifications")
    .select("id, type, link, read_at, created_at, actor_id")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(INDEX_LIMIT);
  return { rows: (data ?? []) as IndexRow[], error: error?.message ?? null };
}
