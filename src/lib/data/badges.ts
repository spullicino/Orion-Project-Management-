import "server-only";
import { hasRole } from "@/lib/auth/roles";
import { getModuleLevel } from "@/lib/modules";
import { loadInboxActions, loadMyWork } from "@/lib/data/work";
import { overdueCount } from "@/lib/work";
import { qualityByClient } from "@/lib/crm";
import { loadDataQuality } from "@/lib/data/crm";
import { endOfMaltaDay } from "@/lib/tenders";

import type { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

type Db = Awaited<ReturnType<typeof createClient>>;

/**
 * The menu's badge counts (sidebar on computers; tabs and More on phones).
 * `null` = not known this time (the query failed, came back empty, or the
 * database didn't see the person as signed in). Only a number is proof: the
 * menu keeps what it already shows rather than replace it with an unknown.
 */
export type BadgeCounts = {
  unread: number | null;
  notifications: number | null;
  newRequests: number | null;
  ticketCount: number | null;
  punchedIn: boolean | null;
  /** Inbox: Action required rows (the same loader as the page). */
  inboxActions: number | null;
  /** My Work: my overdue rows (the same loader and rules as the page's Overdue group). */
  workOverdue: number | null;
  /** CRM → Tenders: tenders waiting for my decision (the same list as the Tender Inbox's banner). */
  tendersToDecide: number | null;
  /** CRM → Follow-ups: mine, overdue or due today (Malta). */
  followUpsDue: number | null;
  /** CRM setup → Data quality (CRM managers): clients with something to fix — clients, not issues. */
  dataQuality: number | null;
};

/** Where the counts were asked for (in the logs). */
export type BadgeWhere = "layout" | "refresh" | "notifications-refresh";

/** The badge shows "99+" above 99, so it never needs more rows than this. */
const BADGE_ROWS = 100;

type Failure = { message: string; code?: string; status?: number };
const describe = (e: Failure) => [e.status && `status ${e.status}`, e.code && `code ${e.code}`, e.message || "(no message)"].filter(Boolean).join(", ");

/** `[badges] notifications failed (refresh, user …): status 401, code PGRST301, JWT expired` */
export function logBadge(what: string, where: BadgeWhere, userId: string, problem: string) {
  console.error(`[badges] ${what} ${problem} (${where}, user ${userId})`);
}

/**
 * Rows, not a bare total: a count-only (HEAD) request gets its total from a
 * response header and, without it, says "nothing" with no error. The rows are
 * what the pages show, so a badge counted from them agrees with the page.
 * Up to 100 rows — enough for "99+".
 */
async function countRows(q: PromiseLike<{ data: unknown[] | null; count: number | null; error: Failure | null; status?: number }>): Promise<{ count: number | null; problem: string | null }> {
  const r = await q;
  if (r.error) return { count: null, problem: `failed: ${describe({ ...r.error, status: r.status })}` };
  if (!Array.isArray(r.data)) return { count: null, problem: `came back empty (status ${r.status ?? "?"})` };
  return { count: Math.max(r.count ?? 0, r.data.length), problem: null };
}

/**
 * Unread notifications, counted the way the Notifications page sees them:
 * same table, same "read own" permission, read_at empty.
 */
export async function unreadNotificationCount(supabase: Db): Promise<{ count: number | null; error: string | null }> {
  const r = await countRows(supabase.from("notifications").select("id", { count: "exact" }).is("read_at", null).order("created_at", { ascending: false }).limit(BADGE_ROWS));
  return { count: r.count, error: r.problem };
}

/**
 * Does the database see this person? Asked of the database itself (their own
 * profile row, which only a signed-in person can read), not of the sign-in
 * service: if a query goes out without the sign-in, every table answers like
 * a visitor — no rows and no error — and every badge would read 0.
 */
export async function signedInAs(supabase: Db, userId: string): Promise<string | null> {
  const { data, error, status } = await supabase.from("profiles").select("id").eq("id", userId).limit(1);
  if (error) return `identity check failed: ${describe({ ...error, status })}`;
  if (!Array.isArray(data)) return `identity check came back empty (status ${status ?? "?"})`;
  return data.length ? null : "the database doesn't see you as signed in (answers as a visitor)";
}

/**
 * One place for every badge count: the app layout, the sidebar's refresh and
 * the notifications refresh. Nothing is guessed: a count that can't be proven
 * is `null` and logged with where it ran and why.
 */
export async function loadBadgeCounts(supabase: Db, profile: Pick<Profile, "id" | "role" | "status">, where: BadgeWhere = "layout"): Promise<BadgeCounts> {
  const unknown: BadgeCounts = { unread: null, notifications: null, newRequests: null, ticketCount: null, punchedIn: null, inboxActions: null, workOverdue: null, tendersToDecide: null, followUpsDue: null, dataQuality: null };
  const note = <T,>(what: string, r: { count: T | null; problem: string | null }) => {
    if (r.problem) logBadge(what, where, profile.id, r.problem);
    return r.count;
  };
  const levels = Promise.all([getModuleLevel(profile, "aftersales"), getModuleLevel(profile, "attendance"), getModuleLevel(profile, "crm")]).then(([aftersales, attendance, crm]) => ({ aftersales, attendance, crm }));
  // A queue that couldn't read every source is unknown (null), never a smaller number.
  const queue = <T,>(what: string, run: () => Promise<{ failed: string[] } & T>, count: (r: T) => number) =>
    run().then(
      (r) => note(what, r.failed.length ? { count: null, problem: `couldn't read ${r.failed.join(", ")}` } : { count: count(r), problem: null }),
      (e: unknown) => note(what, { count: null, problem: `failed: ${e instanceof Error ? e.message : String(e)}` }),
    );
  const crmLevel = getModuleLevel(profile, "crm");
  const [session, unread, notifications, newRequests, ticketCount, punchedIn, inboxActions, workOverdue, tendersToDecide, followUpsDue, dataQuality] = await Promise.all([
    signedInAs(supabase, profile.id),
    // Badges work once the related database updates have been run; until then they show nothing.
    supabase.rpc("get_unread_total").then((r) =>
      note("unread messages", r.error ? { count: null, problem: `failed: ${describe({ ...r.error, status: r.status })}` } : r.data == null ? { count: null, problem: "came back empty" } : { count: Number(r.data), problem: null }),
    ),
    unreadNotificationCount(supabase).then((r) => note("notifications", { count: r.count, problem: r.error })),
    // Managers' Material requests badge: requests nobody has ordered yet.
    hasRole(profile.role, "manager")
      ? countRows(supabase.from("material_requests").select("id", { count: "exact" }).eq("status", "requested").limit(BADGE_ROWS)).then((r) => note("new material requests", r))
      : Promise.resolve(0),
    // Aftersales badge: open tickets assigned to me, plus open ones nobody has taken.
    getModuleLevel(profile, "aftersales").then((level) =>
      level
        ? countRows(
            supabase
              .from("as_tickets")
              .select("id", { count: "exact" })
              .in("status", ["new", "assigned", "in_progress", "waiting"])
              .or(`assigned_to.eq.${profile.id},assigned_to.is.null`)
              .limit(BADGE_ROWS),
          ).then((r) => note("tickets", r))
        : 0,
    ),
    // Time & Attendance: a green dot while I'm punched in (my latest punch is an "in").
    getModuleLevel(profile, "attendance").then((level) =>
      level
        ? supabase
            .from("ta_punches")
            .select("kind")
            .eq("user_id", profile.id)
            .order("at", { ascending: false })
            .order("seq", { ascending: false })
            .limit(1)
            // A list, not a single row: "no punches" is [] and an empty answer is unknown.
            .then((r) =>
              note(
                "punched in",
                r.error ? { count: null, problem: `failed: ${describe({ ...r.error, status: r.status })}` } : Array.isArray(r.data) ? { count: r.data[0]?.kind === "in", problem: null } : { count: null, problem: "came back empty" },
              ),
            )
        : false,
    ),
    queue("inbox actions", async () => loadInboxActions(supabase, profile, await levels), (r) => r.items.length),
    queue("my work overdue", async () => loadMyWork(supabase, profile, await levels, Date.now(), "mine", { lite: true }), (r) => overdueCount(r.items, r.today)),
    // CRM (24E). Tenders: the database's own "waiting for your decision" list (0 before database update 0078).
    crmLevel.then((level) =>
      level
        ? supabase.rpc("tender_decisions_waiting").then((r) =>
            r.error && /tender_decisions_waiting|schema cache|does not exist/i.test(r.error.message)
              ? 0
              : note("tenders to decide", r.error ? { count: null, problem: `failed: ${describe({ ...r.error, status: r.status })}` } : Array.isArray(r.data) ? { count: r.data.length, problem: null } : { count: null, problem: "came back empty" }),
          )
        : 0,
    ),
    crmLevel.then((level) =>
      level
        ? countRows(supabase.from("crm_activities").select("id", { count: "exact" }).eq("kind", "follow_up").is("done_at", null).eq("assigned_to", profile.id).lt("due_at", endOfMaltaDay(Date.now())).limit(BADGE_ROWS)).then((r) => note("follow-ups due", r))
        : 0,
    ),
    crmLevel.then((level) =>
      level === "manager"
        ? loadDataQuality(supabase).then((r) => note("data quality", r.ok ? { count: qualityByClient(r.items).clients.length, problem: null } : { count: null, problem: "the queue couldn't be read" }))
        : 0,
    ),
  ]);
  // Counts made without the database seeing the person prove nothing: all unknown.
  if (session) {
    logBadge("all counts", where, profile.id, session);
    return unknown;
  }
  return { unread, notifications, newRequests, ticketCount, punchedIn, inboxActions, workOverdue, tendersToDecide, followUpsDue, dataQuality };
}
