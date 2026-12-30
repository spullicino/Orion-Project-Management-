import "server-only";
import { hasRole } from "@/lib/auth/roles";
import { myLastPunch } from "@/lib/data/attendance";
import { getModuleLevel } from "@/lib/modules";
import type { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

type Db = Awaited<ReturnType<typeof createClient>>;

/** The menu's badge counts (sidebar on computers; tabs and More on phones). */
export type BadgeCounts = { unread: number; notifications: number; newRequests: number; ticketCount: number; punchedIn: boolean };

/**
 * One place for every badge count, used by the app layout and by the
 * sidebar's own refresh. A count that can't be loaded shows no badge (as
 * before) but is now logged, so a broken source is visible in the server logs
 * instead of looking like "nothing new".
 */
export async function loadBadgeCounts(supabase: Db, profile: Pick<Profile, "id" | "role" | "status">): Promise<BadgeCounts> {
  const failed = (what: string, error: { message: string } | null) => {
    if (error) console.error(`[badges] ${what} count failed for ${profile.id}: ${error.message}`);
  };
  const [unread, notifications, newRequests, ticketCount, punchedIn] = await Promise.all([
    // Badges work once the related database updates have been run; until then they show nothing.
    supabase.rpc("get_unread_total").then((r) => (failed("unread messages", r.error), r.error ? 0 : Number(r.data ?? 0))),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .is("read_at", null)
      .then((r) => (failed("notifications", r.error), r.count ?? 0)),
    // Managers' Overview badge: material requests nobody has ordered yet.
    hasRole(profile.role, "manager")
      ? supabase
          .from("material_requests")
          .select("id", { count: "exact", head: true })
          .eq("status", "requested")
          .then((r) => (failed("new material requests", r.error), r.error ? 0 : (r.count ?? 0)))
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
            .then((r) => (failed("tickets", r.error), r.error ? 0 : (r.count ?? 0)))
        : 0,
    ),
    // Time & Attendance: a green dot while I'm punched in.
    getModuleLevel(profile, "attendance").then((level) => (level ? myLastPunch(supabase, profile.id).then((p) => p?.kind === "in") : false)),
  ]);
  return { unread, notifications, newRequests, ticketCount, punchedIn };
}
