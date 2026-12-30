import "server-only";
import { hasRole } from "@/lib/auth/roles";
import { myLastPunch } from "@/lib/data/attendance";
import { getModuleLevel } from "@/lib/modules";
import type { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

type Db = Awaited<ReturnType<typeof createClient>>;

/** The menu's badge counts (sidebar on computers; tabs and More on phones). */
export type BadgeCounts = { unread: number; notifications: number; newRequests: number; ticketCount: number; punchedIn: boolean };

/** The badge shows "99+" above 99, so it never needs more rows than this. */
const BADGE_ROWS = 100;

/**
 * Unread notifications, counted the way the Notifications page sees them: the
 * rows themselves (same table, same "read own" permission, read_at empty).
 * The old count asked only for a total in a response header (a HEAD request);
 * when that header doesn't come back, the total is empty with no error and the
 * badge said "no unread notifications" while the page listed unread ones. The
 * rows are used whenever the header is missing or smaller.
 */
export async function unreadNotificationCount(supabase: Db): Promise<{ count: number; error: string | null }> {
  const { data, count, error } = await supabase.from("notifications").select("id", { count: "exact" }).is("read_at", null).order("created_at", { ascending: false }).limit(BADGE_ROWS);
  if (error) return { count: 0, error: error.message };
  return { count: Math.max(count ?? 0, data?.length ?? 0), error: null };
}

/**
 * One place for every badge count, used by the app layout and by the
 * sidebar's own refresh. A count that can't be loaded shows no badge (as
 * before) but is now logged, so a broken source is visible in the server logs
 * instead of looking like "nothing new".
 */
export async function loadBadgeCounts(supabase: Db, profile: Pick<Profile, "id" | "role" | "status">): Promise<BadgeCounts> {
  const failed = (what: string, error: { message: string } | null, count?: number | null) => {
    if (error) console.error(`[badges] ${what} count failed for ${profile.id}: ${error.message}`);
    // A total that comes back empty without an error is the HEAD-header problem above.
    else if (count === null) console.error(`[badges] ${what} count came back empty for ${profile.id}`);
  };
  const [unread, notifications, newRequests, ticketCount, punchedIn] = await Promise.all([
    // Badges work once the related database updates have been run; until then they show nothing.
    supabase.rpc("get_unread_total").then((r) => (failed("unread messages", r.error), r.error ? 0 : Number(r.data ?? 0))),
    unreadNotificationCount(supabase).then((r) => (failed("notifications", r.error === null ? null : { message: r.error }), r.count)),
    // Managers' Overview badge: material requests nobody has ordered yet.
    hasRole(profile.role, "manager")
      ? supabase
          .from("material_requests")
          .select("id", { count: "exact", head: true })
          .eq("status", "requested")
          .then((r) => (failed("new material requests", r.error, r.count), r.error ? 0 : (r.count ?? 0)))
      : Promise.resolve(0),
    // Aftersales badge: open tickets assigned to me, plus open ones nobody has taken.
    // (getModuleLevel is cached per request, so this is the same check the layout makes.)
    getModuleLevel(profile, "aftersales").then((level) =>
      level
        ? supabase
            .from("as_tickets")
            .select("id", { count: "exact", head: true })
            .in("status", ["new", "assigned", "in_progress", "waiting"])
            .or(`assigned_to.eq.${profile.id},assigned_to.is.null`)
            .then((r) => (failed("tickets", r.error, r.count), r.error ? 0 : (r.count ?? 0)))
        : 0,
    ),
    // Time & Attendance: a green dot while I'm punched in.
    getModuleLevel(profile, "attendance").then((level) => (level ? myLastPunch(supabase, profile.id).then((p) => p?.kind === "in") : false)),
  ]);
  return { unread, notifications, newRequests, ticketCount, punchedIn };
}
