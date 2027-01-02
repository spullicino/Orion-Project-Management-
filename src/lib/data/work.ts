import "server-only";
import { followUpSeverity } from "@/lib/crm";
import { expiryState, needsChasing, reasonText } from "@/lib/quote-send";
import { addDays, isOpenTask, todayISO } from "@/lib/board";
import { can, hasRole } from "@/lib/auth/roles";
import { OPEN_SHIFT_LIMIT_H } from "@/lib/attendance";
import { loadLookups } from "@/lib/data/aftersales";
import { getDailyStatus } from "@/lib/data/diary";
import { loadMaintList } from "@/lib/data/maintenance";
import { loadBookings } from "@/lib/data/schedule";
import { planGroup } from "@/lib/maintenance";
import type { ModuleLevel } from "@/lib/modules";
import { MATERIAL_STATUS, TICKET_STATUS } from "@/lib/status";
import type { createClient } from "@/lib/supabase/server";
import { isOverdue, notPosted } from "@/lib/today";
import { fullName } from "@/lib/utils";
import { clarificationDue, tenderAttention, type Tender } from "@/lib/tenders";
import { dailyUpdateDueAt, inScope, mergeVisits, overdueTicketSeverity, type AttentionItem, type InboxAction, type WorkItem, type WorkScope } from "@/lib/work";
import type { GeneralTask } from "@/types/general-tasks";
import type { MaterialListItem } from "@/types/materials";
import type { MyTask } from "@/types/board";
import type { Profile } from "@/types/database";

type Db = Awaited<ReturnType<typeof createClient>>;
export type WorkAccess = { aftersales: ModuleLevel | null; attendance: ModuleLevel | null; /** CRM (database update 0076): follow-ups. */ crm?: ModuleLevel | null };
type Me = Pick<Profile, "id" | "role">;

const OPEN_TICKETS = ["new", "assigned", "in_progress", "waiting"] as const;
/** Overdue tasks of one project go under one heading on Needs attention (when there are 2+). */
const taskGroup = (projectId: string, name: string) => ({ key: `project:${projectId}`, label: name, href: `/projects/${projectId}/board` });
const OPEN_MATERIALS = ["requested", "ordered", "partly_delivered"] as const;
type Name = { first_name: string | null; last_name: string | null; email?: string | null };
const nameOf = (p: Name | null | undefined) => (p ? fullName({ first_name: p.first_name, last_name: p.last_name, email: p.email ?? null }) : null);

/**
 * One source of rows. A source that fails is reported (the page says what is missing; a badge counted
 * from it is unknown, never 0) instead of silently giving fewer rows.
 */
type Part<T> = { name: string; rows: T[]; ok: boolean };
async function part<T>(name: string, run: () => PromiseLike<T[]>): Promise<Part<T>> {
  try {
    return { name, rows: await run(), ok: true };
  } catch {
    return { name, rows: [], ok: false };
  }
}
const need = <T,>(r: { data: T | null; error: unknown }) => {
  if (r.error || r.data == null) throw r.error ?? new Error("empty");
  return r.data;
};
/** A table from a database update that isn't in yet (e.g. 0077 before it's applied): nothing to show, not a failure. */
const notYet = (e: unknown) => /does not exist|schema cache|Could not find the (table|function)/i.test(String((e as { message?: string } | null)?.message ?? e));
const collect = <T,>(parts: Part<T>[]) => ({ rows: parts.flatMap((p) => p.rows), failed: parts.filter((p) => !p.ok).map((p) => p.name) });

// ---------------------------------------------------------------------------
// The client answered a quote on their link (database update 0082) and someone has to act. Cleared when the
// opportunity is won or lost (accepted, declined), or a new revision is started (changes, declined).
// ---------------------------------------------------------------------------
type QuoteAnswerTodo = { id: string; number: number; title: string; owner_id: string | null; kind: "accepted" | "declined" | "changes_requested"; at: string; rev: string };
export async function quoteAnswersToAct(supabase: Db, ownerId: string | null): Promise<QuoteAnswerTodo[]> {
  let q = supabase
    .from("quotes")
    .select("id, number, title, owner_id, client_response, client_response_at, current_revision_id, sent_revision_id, opportunity_id")
    .eq("status", "sent")
    .not("client_response", "is", null)
    .limit(200);
  if (ownerId) q = q.eq("owner_id", ownerId);
  const r = await q;
  if (r.error) return notYet(r.error) || /client_response/.test(r.error.message) ? [] : need(r);
  type Row = { id: string; number: number; title: string; owner_id: string | null; client_response: QuoteAnswerTodo["kind"]; client_response_at: string; current_revision_id: string | null; sent_revision_id: string | null; opportunity_id: string };
  const rows = (r.data ?? []) as unknown as Row[];
  if (!rows.length) return [];
  const [opps, revs] = await Promise.all([
    supabase.from("crm_opportunities").select("id, stage").in("id", [...new Set(rows.map((x) => x.opportunity_id))]),
    supabase.from("quote_revisions").select("id, rev").in("id", rows.map((x) => x.sent_revision_id).filter((x): x is string => !!x)),
  ]);
  const stage = new Map(((opps.data ?? []) as { id: string; stage: string }[]).map((o) => [o.id, o.stage]));
  const rev = new Map(((revs.data ?? []) as { id: string; rev: string }[]).map((x) => [x.id, x.rev]));
  return rows
    .filter((x) => {
      const closed = ["won", "lost"].includes(stage.get(x.opportunity_id) ?? "");
      const revising = x.current_revision_id !== x.sent_revision_id;
      return x.client_response === "accepted" ? !closed : !closed && !revising;
    })
    .map((x) => ({ id: x.id, number: x.number, title: x.title, owner_id: x.owner_id, kind: x.client_response, at: x.client_response_at, rev: rev.get(x.sent_revision_id ?? "") ?? "" }));
}
/** Quotes the client accepted or declined (0082; none before it) — nobody chases those. */
export async function finallyAnswered(supabase: Db): Promise<Set<string>> {
  const r = await supabase.from("quotes").select("id").in("client_response", ["accepted", "declined"]).limit(1000);
  return new Set(r.error ? [] : ((r.data ?? []) as { id: string }[]).map((x) => x.id));
}
export const answerTitle = (a: QuoteAnswerTodo) =>
  a.kind === "accepted"
    ? `QUO-${a.number} rev ${a.rev} accepted by the client — mark it won and convert`
    : a.kind === "declined"
      ? `QUO-${a.number} rev ${a.rev} declined by the client — ask why, revise or mark it lost`
      : `The client asked for changes to QUO-${a.number} rev ${a.rev} — make a new revision`;

// ---------------------------------------------------------------------------
// Approvals waiting for me (My Work and Inbox share them)
// ---------------------------------------------------------------------------
type Approval = { key: string; kind: "people" | "leave" | "fix" | "order" | "discount" | "tender" | "tender-signoff" | "quote"; title: string; detail: string | null; since: string; day: string | null; href: string };

async function loadApprovals(supabase: Db, me: Me, access: WorkAccess): Promise<Part<Approval>[]> {
  const parts: Promise<Part<Approval>>[] = [];
  if (can.manageUsers(me.role))
    parts.push(
      part("people waiting for approval", async () =>
        need(await supabase.from("profiles").select("id, first_name, last_name, email, created_at").eq("status", "pending").order("created_at").limit(100)).map((p) => ({
          key: `people:${p.id}`,
          kind: "people" as const,
          title: `New user to approve: ${nameOf(p)}`,
          detail: null,
          since: p.created_at,
          day: null,
          href: "/admin#pending",
        })),
      ),
    );
  if (access.attendance === "manager") {
    parts.push(
      part("leave requests", async () => {
        const rows = need(await supabase.from("ta_leave_requests").select("id, user_id, start_date, end_date, created_at").eq("status", "pending").neq("user_id", me.id).order("start_date").limit(100));
        const names = await profileNames(supabase, rows.map((r) => r.user_id));
        return rows.map((r) => ({
          key: `leave:${r.id}`,
          kind: "leave" as const,
          title: `Leave request: ${names.get(r.user_id) ?? "someone"}`,
          detail: r.start_date === r.end_date ? dayLabel(r.start_date) : `${dayLabel(r.start_date)} – ${dayLabel(r.end_date)}`,
          since: r.created_at,
          day: r.start_date,
          href: "/attendance/leave#to-approve",
        }));
      }),
      part("punch corrections", async () => {
        const rows = need(await supabase.from("ta_punch_requests").select("id, user_id, kind, at, created_at").eq("status", "pending").neq("user_id", me.id).order("created_at").limit(100));
        const names = await profileNames(supabase, rows.map((r) => r.user_id));
        return rows.map((r) => ({
          key: `fix:${r.id}`,
          kind: "fix" as const,
          title: `Punch correction: ${names.get(r.user_id) ?? "someone"}`,
          detail: `Punch ${r.kind} at ${timeLabel(r.at)}`,
          since: r.created_at,
          day: null,
          href: "/attendance/days#corrections",
        }));
      }),
    );
  }
  if (hasRole(me.role, "manager"))
    parts.push(
      part("material requests to order", async () =>
        need(
          await supabase
            .from("material_requests")
            .select("id, number, created_at, needed_by, urgent, projects(name)")
            .eq("status", "requested")
            .order("created_at")
            .limit(100),
        ).map((r) => ({
          key: `order:${r.id}`,
          kind: "order" as const,
          title: `Material request #${r.number}${r.urgent ? " (urgent)" : ""}`,
          detail: (r.projects as unknown as { name: string } | null)?.name ?? null,
          since: r.created_at,
          day: r.needed_by,
          href: `/materials?request=${r.id}`,
        })),
      ),
    );
  // Discounts waiting for my approval (database update 0077; the database decides whose they are).
  if (access.crm && access.crm !== "viewer")
    parts.push(
      part("discounts to approve", async () => {
        const r = await supabase.rpc("crm_discount_requests");
        if (r.error) return notYet(r.error) ? [] : need(r);
        const ids = (r.data ?? []) as string[];
        if (!ids.length) return [];
        const rows = need(await supabase.from("crm_opportunities").select("id, number, title, updated_at").in("id", ids.slice(0, 100)));
        return rows.map((o) => ({
          key: `discount:${o.id}`,
          kind: "discount" as const,
          title: `Discount to approve: OPP-${o.number}`,
          detail: o.title,
          since: o.updated_at,
          day: null,
          href: `/crm/opportunities/${o.id}`,
        }));
      }),
    );
  // Tenders waiting for my Accept / Reject (database update 0078): I'm the owner or backup and may decide.
  parts.push(
    part("tenders to decide", async () => {
      const r = await supabase.rpc("tender_decisions_waiting");
      if (r.error) return notYet(r.error) ? [] : need(r);
      const ids = ((r.data ?? []) as unknown as string[]).map(String);
      if (!ids.length) return [];
      const rows = need(await supabase.from("tenders").select("id, number, reference, title, created_at, submission_deadline").in("id", ids.slice(0, 100)));
      return rows.map((t) => ({
        key: `tender:${t.id}`,
        kind: "tender" as const,
        title: `Accept or reject: TND-${t.number} · ${t.reference}`,
        detail: t.title,
        since: t.created_at,
        day: t.submission_deadline ? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date(t.submission_deadline)) : null,
        href: `/tenders/${t.id}`,
      }));
    }),
  );
  // Quotes waiting for my approval (database update 0081): I may approve and see prices, and I neither asked
  // nor edited it. The reasons are rule names, never amounts.
  if (access.crm)
    parts.push(
      part("quotes to approve", async () => {
        const r = await supabase.rpc("quote_approvals_waiting");
        if (r.error) return notYet(r.error) ? [] : need(r);
        const ids = ((r.data ?? []) as unknown as string[]).map(String);
        if (!ids.length) return [];
        const a = await supabase.from("quote_approvals").select("id, quote_id, revision_id, reasons, requested_at").in("id", ids.slice(0, 100));
        const rows = need(a) as { id: string; quote_id: string; revision_id: string; reasons: string[]; requested_at: string }[];
        const [qs, rs] = await Promise.all([
          supabase.from("quotes").select("id, number, title").in("id", rows.map((x) => x.quote_id)),
          supabase.from("quote_revisions").select("id, rev").in("id", rows.map((x) => x.revision_id)),
        ]);
        const qm = new Map(((qs.data ?? []) as { id: string; number: number; title: string }[]).map((q) => [q.id, q]));
        const rm = new Map(((rs.data ?? []) as { id: string; rev: string }[]).map((x) => [x.id, x.rev]));
        return rows.map((x) => ({
          key: `quote-approval:${x.id}`,
          kind: "quote" as const,
          title: `Approve QUO-${qm.get(x.quote_id)?.number ?? "?"} rev ${rm.get(x.revision_id) ?? "?"}`,
          detail: [qm.get(x.quote_id)?.title, x.reasons.length ? `because ${reasonText(x.reasons)}` : null].filter(Boolean).join(" — "),
          since: x.requested_at,
          day: null,
          href: `/crm/quotes/${x.quote_id}`,
        }));
      }),
    );
  // Bids ready for my sign-off (database update 0079): I'm the approver, every required checklist item is ticked.
  parts.push(
    part("bids to sign off", async () => {
      const r = await supabase
        .from("tenders")
        .select("id, number, reference, title, updated_at, submission_deadline, tender_checklist_items(required, done_at), tender_submissions(signed_off_at)")
        .eq("status", "accepted")
        .eq("approver_id", me.id)
        .limit(100);
      if (r.error) return notYet(r.error) ? [] : need(r);
      return need(r)
        .filter((t) => {
          const items = (t.tender_checklist_items as unknown as { required: boolean; done_at: string | null }[]) ?? [];
          const sub = t.tender_submissions as unknown as { signed_off_at: string | null } | { signed_off_at: string | null }[] | null;
          const signed = Array.isArray(sub) ? sub.some((x) => x.signed_off_at) : !!sub?.signed_off_at;
          return items.length > 0 && items.every((i) => !i.required || i.done_at) && !signed;
        })
        .map((t) => ({
          key: `tender-signoff:${t.id}`,
          kind: "tender-signoff" as const,
          title: `Sign off the bid: TND-${t.number} · ${t.reference}`,
          detail: t.title,
          since: t.updated_at,
          day: t.submission_deadline ? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date(t.submission_deadline)) : null,
          href: `/tenders/${t.id}#submission`,
        }));
    }),
  );
  return Promise.all(parts);
}

async function profileNames(supabase: Db, ids: string[]) {
  const uniq = [...new Set(ids)];
  if (!uniq.length) return new Map<string, string>();
  const { data } = await supabase.from("profiles").select("id, first_name, last_name, email").in("id", uniq);
  return new Map((data ?? []).map((p) => [p.id, nameOf(p) ?? "someone"]));
}
const dayLabel = (iso: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
const timeLabel = (iso: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Malta" }).format(new Date(iso));

// ---------------------------------------------------------------------------
// My Work
// ---------------------------------------------------------------------------
type TaskRow = { id: string; title: string; due_date: string | null; project_id: string; projects: { name: string; color: string } | null; task_assignees: { user_id: string }[]; status_labels: { name: string; is_done: boolean } | null };

/**
 * Every open thing owned by / assigned to people in the scope: project and general tasks, tickets,
 * visits, maintenance, material requests, approvals, my to-dos and today's Daily Update.
 * `lite` (the menu badge): only what can be overdue, without names.
 */
export async function loadMyWork(supabase: Db, me: Me, access: WorkAccess, nowMs: number, scope: WorkScope, opts: { lite?: boolean } = {}) {
  const today = todayISO(new Date(nowMs));
  const mine = scope === "mine";
  // "All I can see" includes work nobody has yet (unassigned tickets and tasks, visits with nobody booked).
  const all = scope === "all";
  const manager = hasRole(me.role, "manager");
  const lite = !!opts.lite;
  const lookups = access.aftersales && !lite ? loadLookups(supabase).catch(() => null) : Promise.resolve(null);

  const parts: Promise<Part<WorkItem>>[] = [];

  // Project tasks
  parts.push(
    part("project tasks", async () => {
      if (mine) {
        const r = await supabase.rpc("get_my_tasks");
        return (need(r) as unknown as MyTask[])
          .filter(isOpenTask)
          .map((t) => taskItem({ id: t.id, title: t.title, due: t.due_date, projectId: t.project_id, project: t.project, status: t.status?.name ?? null, owners: [me.id] }, today));
      }
      const rows = need(
        await supabase
          .from("tasks")
          .select("id, title, due_date, project_id, projects!inner(name, color, is_template, status), task_assignees(user_id), status_labels(name, is_done)")
          .is("completed_at", null)
          .eq("projects.is_template", false)
          .in("projects.status", ["active", "on_hold"])
          .order("due_date", { ascending: true, nullsFirst: false })
          .limit(500),
      ) as unknown as TaskRow[];
      return rows
        .filter((t) => (all || t.task_assignees.length) && !t.status_labels?.is_done)
        .map((t) => taskItem({ id: t.id, title: t.title, due: t.due_date, projectId: t.project_id, project: t.projects, status: t.status_labels?.name ?? null, owners: t.task_assignees.map((a) => a.user_id) }, today));
    }),
  );

  // General tasks
  parts.push(
    part("general tasks", async () => {
      const r = await supabase.rpc("get_general_tasks", { p_all: !mine && manager });
      return (need(r) as unknown as GeneralTask[])
        .filter((t) => !t.completed_at && (all || t.assignees.length))
        .map((t) => ({
          key: `general:${t.id}`,
          type: "general" as const,
          title: t.title,
          context: t.client?.name ?? null,
          due: t.due_date,
          overdue: !!t.due_date && t.due_date < today,
          status: t.status.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()),
          owner: t.assignees.some((a) => a.id === me.id) ? me.id : (t.assignees[0]?.id ?? null),
          owners: t.assignees.map((a) => a.id),
          ownerName: t.assignees.map((a) => nameOf(a as unknown as Name)).filter(Boolean).join(", ") || null,
          action: { label: "Open", href: `/my-tasks?general=${t.id}` },
        }));
    }),
  );

  // CRM follow-ups (database update 0076): mine, or every open one for My crew / All.
  if (access.crm)
    parts.push(
      part("follow-ups", async () => {
        let q = supabase
          .from("crm_activities")
          .select("id, subject, due_at, assigned_to, customer_id, as_customers(name)")
          .eq("kind", "follow_up")
          .is("done_at", null)
          .order("due_at")
          .limit(500);
        if (mine) q = q.eq("assigned_to", me.id);
        const rows = need(await q);
        return rows.map((f) => ({
          key: `follow_up:${f.id}`,
          type: "follow_up" as const,
          title: f.subject,
          context: (f.as_customers as unknown as { name: string } | null)?.name ?? null,
          due: f.due_at,
          timed: true,
          overdue: !!f.due_at && Date.parse(f.due_at) < nowMs,
          status: "To do",
          owner: f.assigned_to,
          ownerName: null,
          action: { label: "Open client", href: `/clients/${f.customer_id}#a-${f.id}` },
        }));
      }),
    );

  // Opportunities with a next action (database update 0077): mine, or every visible open one for My crew / All.
  if (access.crm)
    parts.push(
      part("opportunities", async () => {
        let q = supabase
          .from("crm_opportunities")
          .select("id, number, title, next_action, next_action_at, expected_close, owner_id, stage, prospect_name, as_customers(name)")
          .in("stage", ["lead", "enquiry", "survey", "quote", "negotiation"])
          .not("next_action", "is", null)
          .order("next_action_at", { nullsFirst: false })
          .limit(500);
        if (mine) q = q.eq("owner_id", me.id);
        const r = await q;
        if (r.error && notYet(r.error)) return [];
        return need(r).map((o) => ({
          key: `opportunity:${o.id}`,
          type: "opportunity" as const,
          title: `${o.next_action} · OPP-${o.number}`,
          context: (o.as_customers as unknown as { name: string } | null)?.name ?? o.prospect_name ?? o.title,
          due: o.next_action_at,
          timed: !!o.next_action_at,
          overdue: !!o.next_action_at && Date.parse(o.next_action_at) < nowMs,
          status: "To do",
          owner: o.owner_id,
          ownerName: null,
          action: { label: "Open", href: `/crm/opportunities/${o.id}` },
        }));
      }),
    );

  // Quotes (database update 0081): sent ones to chase (expiring or expired, quiet for 3 days after a reminder),
  // approved ones not sent yet, and ones an approver sent back. Mine, or every visible one for My crew / All.
  if (access.crm)
    parts.push(
      part("quotes", async () => {
        let q = supabase.from("quotes").select("id, number, title, owner_id, status, current_revision_id, sent_revision_id, last_reminded_at, last_sent_at").in("status", ["draft", "sent"]).limit(300);
        if (mine) q = q.eq("owner_id", me.id);
        const r = await q;
        if (r.error) return notYet(r.error) ? [] : need(r);
        const rows = need(r) as { id: string; number: number; title: string; owner_id: string | null; status: string; current_revision_id: string | null; sent_revision_id: string | null; last_reminded_at: string | null; last_sent_at: string | null }[];
        if (!rows.length) return [];
        const revIds = [...new Set(rows.flatMap((x) => [x.current_revision_id, x.sent_revision_id]).filter((x): x is string => !!x))];
        const [revs, appr, answered] = await Promise.all([
          supabase.from("quote_revisions").select("id, rev, status, valid_until").in("id", revIds),
          supabase.from("quote_approvals").select("revision_id, status, decided_at").in("revision_id", revIds).in("status", ["rejected", "changes_requested", "approved"]).order("decided_at", { ascending: false }),
          finallyAnswered(supabase),
        ]);
        const rm = new Map(((revs.data ?? []) as { id: string; rev: string; status: string; valid_until: string | null }[]).map((x) => [x.id, x]));
        const lastDecision = new Map<string, { status: string; decided_at: string }>();
        for (const a of (appr.data ?? []) as { revision_id: string; status: string; decided_at: string }[]) if (!lastDecision.has(a.revision_id)) lastDecision.set(a.revision_id, a);
        const out: WorkItem[] = [];
        for (const x of rows) {
          const ref = `QUO-${x.number}`;
          const cur = x.current_revision_id ? rm.get(x.current_revision_id) : undefined;
          const sent = x.sent_revision_id ? rm.get(x.sent_revision_id) : undefined;
          const base = { context: x.title, owner: x.owner_id, ownerName: null, action: { label: "Open", href: `/crm/quotes/${x.id}` } };
          if (cur?.status === "approved") {
            const d = lastDecision.get(cur.id);
            out.push({ ...base, key: `quote-send:${x.id}`, type: "quote", title: `Send ${ref} rev ${cur.rev} — it's approved`, due: d?.decided_at ?? null, timed: !!d, overdue: false, status: "Approved", action: { label: "Send", href: `/crm/quotes/${x.id}` } });
          } else if (cur?.status === "draft") {
            const d = lastDecision.get(cur.id);
            if (d && d.status !== "approved")
              out.push({ ...base, key: `quote-changes:${x.id}`, type: "quote", title: `${d.status === "rejected" ? "Rejected" : "Changes asked for"}: ${ref} rev ${cur.rev}`, due: d.decided_at, timed: true, overdue: false, status: "To do" });
          }
          if (x.status === "sent" && sent && !answered.has(x.id) && needsChasing({ status: x.status, valid_until: sent.valid_until, last_reminded_at: x.last_reminded_at }, nowMs)) {
            const exp = expiryState(sent.valid_until, nowMs);
            out.push({
              ...base,
              key: `quote-chase:${x.id}`,
              type: "quote",
              title: exp === "expired" ? `${ref} rev ${sent.rev} has expired — remind the client or revise it` : `${ref} rev ${sent.rev} expires soon — remind the client`,
              due: sent.valid_until,
              overdue: exp === "expired",
              status: exp === "expired" ? "Expired" : "Sent",
              action: { label: "Remind", href: `/crm/quotes/${x.id}` },
            });
          }
        }
        return out;
      }),
    );

  // The client answered on their link (0082): mine, or every visible one for My crew / All.
  if (access.crm)
    parts.push(
      part("client answers", async () =>
        (await quoteAnswersToAct(supabase, mine ? me.id : null)).map((a) => ({
          key: `quote-answer:${a.id}`,
          type: "quote" as const,
          title: answerTitle(a),
          context: a.title,
          owner: a.owner_id,
          ownerName: null,
          due: a.at,
          timed: true,
          overdue: false,
          status: a.kind === "accepted" ? "Accepted" : a.kind === "declined" ? "Declined" : "Changes requested",
          action: { label: "Open", href: `/crm/quotes/${a.id}` },
        })),
      ),
    );

  // Tender bid tasks (database update 0078): mine, or every visible open one for My crew / All.
  parts.push(
    part("tender tasks", async () => {
      let q = supabase
        .from("tender_tasks")
        .select("id, title, due_at, assignee_id, tender_id, tenders!inner(number, reference, status, cancelled_at)")
        .is("done_at", null)
        .in("tenders.status", ["accepted", "submitted"])
        .order("due_at", { nullsFirst: false })
        .limit(500);
      if (mine) q = q.eq("assignee_id", me.id);
      else q = q.not("assignee_id", "is", null);
      const r = await q;
      if (r.error && notYet(r.error)) return [];
      return need(r).map((k) => {
        const t = k.tenders as unknown as { number: number; reference: string; cancelled_at: string | null };
        return {
          key: `tender-task:${k.id}`,
          type: "tender" as const,
          title: `${k.title} · TND-${t.number}`,
          context: `${t.reference}${t.cancelled_at ? " (cancelled)" : ""}`,
          due: k.due_at,
          timed: !!k.due_at,
          overdue: !!k.due_at && Date.parse(k.due_at) < nowMs,
          status: "To do",
          owner: k.assignee_id,
          ownerName: null,
          action: { label: "Open", href: `/tenders/${k.tender_id}` },
        };
      });
    }),
  );
  // Tender clarifications (database update 0079): the ones I own that aren't answered yet.
  parts.push(
    part("tender clarifications", async () => {
      let q = supabase
        .from("tender_clarifications")
        .select("id, number, question, status, deadline, owner_id, tender_id, tenders!inner(number, reference, status)")
        .in("status", ["draft", "asked"])
        .in("tenders.status", ["accepted", "new", "watch"])
        .order("deadline", { nullsFirst: false })
        .limit(300);
      if (mine) q = q.eq("owner_id", me.id);
      else q = q.not("owner_id", "is", null);
      const r = await q;
      if (r.error && notYet(r.error)) return [];
      return need(r).map((c) => {
        const t = c.tenders as unknown as { number: number; reference: string };
        return {
          key: `tender-clar:${c.id}`,
          type: "tender" as const,
          title: `${c.status === "draft" ? "Ask" : "Chase the answer to"} Q${c.number} · TND-${t.number}`,
          context: `${t.reference} · ${c.question.slice(0, 80)}`,
          due: c.status === "draft" ? c.deadline : null,
          timed: c.status === "draft" && !!c.deadline,
          overdue: c.status === "draft" && !!c.deadline && Date.parse(c.deadline) < nowMs,
          status: c.status === "draft" ? "To ask" : "Asked",
          owner: c.owner_id,
          ownerName: null,
          action: { label: "Open", href: `/tenders/${c.tender_id}#clarifications` },
        };
      });
    }),
  );

  if (access.aftersales) {
    // Tickets (Mine: mine; My crew: assigned ones; All: every open ticket, unassigned too)
    parts.push(
      part("tickets", async () => {
        let q = supabase
          .from("as_tickets")
          .select("id, number, subject, status, assigned_to, customer_id, site_id, first_response_at, first_response_due, resolve_due, paused_since")
          .in("status", [...OPEN_TICKETS])
          .order("updated_at", { ascending: false })
          .limit(500);
        if (mine) q = q.eq("assigned_to", me.id);
        else if (!all) q = q.not("assigned_to", "is", null);
        const rows = need(await q);
        const l = await lookups;
        return rows.map((t) => {
          const c = l?.customers.find((x) => x.id === t.customer_id);
          const s = l?.sites.find((x) => x.id === t.site_id);
          const started = t.status === "in_progress" || t.status === "waiting";
          return {
            key: `ticket:${t.id}`,
            type: "ticket" as const,
            title: `#${t.number} ${t.subject}`,
            context: [c?.name, s?.name].filter(Boolean).join(" · ") || null,
            // A paused ticket ("waiting for customer") has no running clock.
            due: t.paused_since ? null : !t.first_response_at && t.first_response_due ? t.first_response_due : t.resolve_due,
            timed: true,
            overdue: isOverdue(t, nowMs),
            status: TICKET_STATUS[t.status as keyof typeof TICKET_STATUS]?.label ?? t.status,
            owner: t.assigned_to,
            ownerName: null,
            action: { label: started ? "Update" : "Start", href: `/aftersales/tickets/${t.number}` },
          };
        });
      }),
    );
    // Maintenance plans in someone's charge (the Maintenance list's own date groups)
    parts.push(
      part("maintenance", async () => {
        const plans = await loadMaintList(supabase);
        if (!plans) throw new Error("maintenance");
        return plans
          .filter((p) => p.status === "active" && (all || p.assigned_to) && (!mine || p.assigned_to === me.id))
          .map((p) => {
            const g = planGroup(p, today);
            return {
              key: `plan:${p.id}`,
              type: "maintenance" as const,
              title: p.title,
              context: [p.customer.name, p.site?.name].filter(Boolean).join(" · "),
              due: g === "undated" ? null : p.due,
              overdue: g === "overdue",
              status: g === "undated" ? "Date to confirm" : p.open_ticket ? "Job open" : "Planned",
              owner: p.assigned_to,
              ownerName: p.assigned_name,
              action: { label: p.open_ticket ? "Open job" : "Open plan", href: p.open_ticket ? `/aftersales/tickets/${p.open_ticket.number}` : `/aftersales/maintenance/${p.id}` },
            };
          });
      }),
    );
    // Visits booked today and in the next 7 days (never "overdue": the ticket / plan carries that)
    if (!lite)
      parts.push(
        part("visits", async () => {
          const l = await lookups;
          if (!l) throw new Error("lookups");
          const rows = await loadBookings(supabase, today, addDays(today, 7), l);
          if (!rows) throw new Error("bookings");
          return rows
            .filter((b) => b.status !== "done" && b.status !== "cancelled" && (all || b.people.length) && (!mine || b.people.includes(me.id)) && Date.parse(b.ends_at) > nowMs - 12 * 3600000)
            .map((b) => ({
              key: `visit:${b.id}`,
              type: "visit" as const,
              title: b.ticket ? `#${b.ticket.number} ${b.ticket.subject}` : (b.plan?.title ?? "Visit"),
              context: [b.customer?.name, b.site?.name].filter(Boolean).join(" · ") || null,
              due: b.starts_at,
              timed: true,
              overdue: false,
              status: b.mode === "remote" ? "Remote" : "On site",
              owner: b.people.includes(me.id) ? me.id : (b.people[0] ?? null),
              owners: b.people,
              // The ticket / plan it's for: shown on that row instead of twice.
              about: b.ticket_id ? `ticket:${b.ticket_id}` : b.plan_id ? `plan:${b.plan_id}` : undefined,
              ownerName: null,
              action: { label: "Open visit", href: b.ticket ? `/aftersales/tickets/${b.ticket.number}` : b.plan ? `/aftersales/maintenance/${b.plan.id}` : `/schedule?view=day&date=${todayISO(new Date(b.starts_at))}` },
            }));
        }),
      );
  }

  // Material requests (owned by whoever asked for them; ordering is in Inbox / Needs attention)
  parts.push(
    part("material requests", async () => {
      const r = await supabase.rpc("get_material_requests", { p_project: null, p_open_only: true });
      return (need(r) as unknown as MaterialListItem[])
        .filter((m) => (OPEN_MATERIALS as readonly string[]).includes(m.status) && m.requested_by?.id && (!mine || m.requested_by.id === me.id))
        .map((m) => ({
          key: `material:${m.id}`,
          type: "material" as const,
          title: `#${m.number} ${m.summary || "Material request"}`,
          context: m.project.name,
          color: m.project.color,
          due: m.needed_by,
          overdue: m.late,
          status: MATERIAL_STATUS[m.status].label,
          owner: m.requested_by!.id!,
          ownerName: nameOf(m.requested_by),
          action: { label: "Track", href: `/materials?request=${m.id}` },
        }));
    }),
  );

  // Approvals waiting for me (the person who decides owns them)
  const approvals = loadApprovals(supabase, me, access).then((ps) =>
    ps
      .filter((p) => p.name !== "material requests to order")
      .map((p) => ({
        ...p,
        rows: p.rows.map(
          (a): WorkItem => ({
            key: a.key,
            type: "approval",
            title: a.title,
            context: a.detail,
            // Waiting now: due today, or by the first day of the leave if that has passed.
            due: a.day && a.day < today ? a.day : today,
            overdue: !!a.day && a.day < today,
            status: "Waiting for you",
            owner: me.id,
            ownerName: null,
            action: { label: a.kind === "people" ? "Approve" : "Decide", href: a.href },
          }),
        ),
      })),
  );

  // My own: to-dos (private) and today's Daily Update
  const own: Promise<Part<WorkItem>>[] = [
    part("to-dos", async () =>
      need(await supabase.from("personal_todos").select("id, title, due_date").eq("user_id", me.id).is("done_at", null).order("due_date").limit(100)).map((t) => ({
        key: `todo:${t.id}`,
        type: "todo" as const,
        title: t.title,
        context: "Personal",
        due: t.due_date,
        overdue: !!t.due_date && t.due_date < today,
        status: "To do",
        owner: me.id,
        ownerName: null,
        action: { label: "Open", href: "/personal" },
      })),
    ),
  ];
  if (can.postDailyUpdate(me.role) && !lite)
    own.push(
      part<WorkItem>("daily update", async () => {
        const rows = need(await supabase.from("daily_updates").select("id").eq("author_id", me.id).eq("work_date", today).limit(1));
        return rows.length
          ? []
          : [{ key: "daily:today", type: "daily" as const, title: "Post today's Daily Update", context: null, due: today, overdue: false, status: "Not posted yet", owner: me.id, ownerName: null, action: { label: "Post update", href: "/daily-update" } }];
      }),
    );

  const [main, approvalParts, ownParts] = await Promise.all([Promise.all(parts), approvals, Promise.all(own)]);
  const { rows, failed } = collect([...main, ...approvalParts, ...ownParts]);

  // Names for the Owner column (and the crew).
  const crew = scope === "crew" ? await loadCrew(supabase, me, access) : new Set<string>();
  const scoped = mergeVisits(inScope(rows, scope, me.id, crew));
  if (!lite) {
    const names = await profileNames(supabase, scoped.flatMap((i) => i.owners ?? (i.owner ? [i.owner] : [])));
    for (const i of scoped) if (!i.ownerName) i.ownerName = (i.owners ?? (i.owner ? [i.owner] : [])).map((id) => (id === me.id ? "You" : names.get(id))).filter(Boolean).join(", ") || null;
    for (const i of scoped) if (!i.owner && !i.owners?.length) i.ownerName = "Nobody yet";
    for (const i of scoped) if (i.owner === me.id && (!i.owners || i.owners.length === 1)) i.ownerName = "You";
  }
  return { today, items: scoped, failed };
}

function taskItem(t: { id: string; title: string; due: string | null; projectId: string; project: { name: string; color: string } | null; status: string | null; owners: string[] }, today: string): WorkItem {
  return {
    key: `task:${t.id}`,
    type: "task",
    title: t.title,
    context: t.project?.name ?? null,
    color: t.project?.color ?? null,
    due: t.due,
    overdue: !!t.due && t.due < today,
    status: t.status ?? "No status",
    owner: t.owners[0] ?? null,
    owners: t.owners,
    ownerName: null,
    action: { label: "Update", href: `/projects/${t.projectId}/board?task=${t.id}` },
  };
}

/**
 * My crew (managers): the people on the projects I'm a member of, and the members of the modules I
 * manage (Aftersales / Time & Attendance). There are no trades or teams in the app, so this is it.
 */
export async function loadCrew(supabase: Db, me: Me, access: WorkAccess): Promise<Set<string>> {
  const out = new Set<string>();
  const { data: mine } = await supabase.from("project_members").select("project_id").eq("user_id", me.id).limit(500);
  const ids = (mine ?? []).map((m) => m.project_id);
  const [members, as, ta] = await Promise.all([
    ids.length ? supabase.from("project_members").select("user_id").in("project_id", ids).limit(2000) : Promise.resolve({ data: [] as { user_id: string }[] }),
    access.aftersales === "manager" ? supabase.rpc("module_members", { p_module: "aftersales" }) : Promise.resolve({ data: [] }),
    access.attendance === "manager" ? supabase.rpc("module_members", { p_module: "attendance" }) : Promise.resolve({ data: [] }),
  ]);
  for (const m of members.data ?? []) out.add(m.user_id);
  for (const m of [...((as.data ?? []) as { user_id: string }[]), ...((ta.data ?? []) as { user_id: string }[])]) out.add(m.user_id);
  out.delete(me.id);
  return out;
}

// ---------------------------------------------------------------------------
// Inbox: Action required (live records — cleared when done, not when read)
// ---------------------------------------------------------------------------
export async function loadInboxActions(supabase: Db, me: Me, access: WorkAccess) {
  const parts: Part<InboxAction>[] = (await loadApprovals(supabase, me, access)).map((p) => ({
    ...p,
    rows: p.rows.map((a) => ({
      key: a.key,
      type:
        a.kind === "people"
          ? ("people" as const)
          : a.kind === "order"
            ? ("materials" as const)
            : a.kind === "tender" || a.kind === "tender-signoff"
              ? ("tenders" as const)
              : a.kind === "quote"
                ? ("quotes" as const)
                : ("attendance" as const),
      title: a.title,
      detail: a.detail,
      since: a.since,
      href: a.href,
      action:
        a.kind === "people"
          ? "Approve or decline"
          : a.kind === "order"
            ? "Order or reject"
            : a.kind === "tender"
              ? "Accept, reject or watch"
              : a.kind === "tender-signoff"
                ? "Sign off"
                : a.kind === "quote"
                  ? "Approve, ask for changes or reject"
                  : "Approve or decline",
      clears:
        a.kind === "order"
          ? "Clears when it's ordered or rejected"
          : a.kind === "tender"
            ? "Clears when it's accepted or rejected"
            : a.kind === "tender-signoff"
              ? "Clears when you sign it off"
              : "Clears when it's decided",
    })),
  }));
  // My quotes the client answered (0082): someone has to act on them. Never an amount.
  if (access.crm)
    parts.push(
      await part("client answers", async () =>
        (await quoteAnswersToAct(supabase, me.id)).map((a) => ({
          key: `quote-answer:${a.id}`,
          type: "quotes" as const,
          title: answerTitle(a),
          detail: a.title,
          since: a.at,
          href: `/crm/quotes/${a.id}`,
          action: a.kind === "accepted" ? "Confirm, mark won and convert" : a.kind === "declined" ? "Follow up" : "Make a new revision",
          clears: a.kind === "accepted" ? "Clears when the opportunity is won or lost" : "Clears when you start a new revision or close the opportunity",
        })),
      ),
    );
  if (access.aftersales)
    parts.push(
      await part("tickets assigned to you", async () =>
        need(await supabase.from("as_tickets").select("id, number, subject, created_at, updated_at").eq("assigned_to", me.id).eq("status", "assigned").order("updated_at").limit(100)).map((t) => ({
          key: `ticket:${t.id}`,
          type: "tickets" as const,
          title: `#${t.number} ${t.subject}`,
          detail: "Assigned to you — not started",
          since: t.updated_at,
          href: `/aftersales/tickets/${t.number}`,
          action: "Start",
          clears: "Clears when you start it",
        })),
      ),
    );
  const { rows, failed } = collect(parts);
  return { items: rows.sort((a, b) => (a.since ?? "").localeCompare(b.since ?? "")), failed };
}

// ---------------------------------------------------------------------------
// Needs attention (role-filtered exceptions)
// ---------------------------------------------------------------------------
export async function loadNeedsAttention(supabase: Db, me: Me, access: WorkAccess, nowMs: number) {
  const today = todayISO(new Date(nowMs));
  const manager = hasRole(me.role, "manager");
  const parts: Promise<Part<AttentionItem>>[] = [];

  if (access.aftersales) {
    const everyone = manager || access.aftersales === "manager";
    parts.push(
      part("tickets", async () => {
        let q = supabase
          .from("as_tickets")
          .select("id, number, subject, status, priority, assigned_to, customer_id, created_at, first_response_at, first_response_due, resolve_due, paused_since")
          .in("status", [...OPEN_TICKETS])
          .order("created_at")
          .limit(500);
        // Technicians: theirs, and the ones nobody has taken yet.
        if (!everyone) q = q.or(`assigned_to.eq.${me.id},assigned_to.is.null`);
        const rows = need(await q);
        const customers = await customerNames(supabase, rows.map((t) => t.customer_id));
        const out: AttentionItem[] = [];
        for (const t of rows) {
          const base = { title: `#${t.number} ${t.subject}`, context: customers.get(t.customer_id ?? "") ?? null, href: `/aftersales/tickets/${t.number}`, owner: t.assigned_to };
          if (isOverdue(t, nowMs)) {
            const since = !t.first_response_at && t.first_response_due && Date.parse(t.first_response_due) < nowMs ? t.first_response_due : t.resolve_due;
            out.push({ ...base, key: `overdue-ticket:${t.id}`, kind: "overdue-ticket", since, severity: overdueTicketSeverity(t.priority, since, nowMs), action: "Open ticket" });
          }
          else if (!t.assigned_to) out.push({ ...base, key: `unassigned:${t.id}`, kind: "unassigned", since: t.created_at, action: "Assign" });
          else if (t.status === "waiting") out.push({ ...base, key: `waiting:${t.id}`, kind: "waiting-client", since: t.paused_since ?? t.created_at, action: "Chase customer" });
          // An overdue ticket nobody has is overdue (worse) — still say it has nobody.
          if (isOverdue(t, nowMs) && !t.assigned_to) out[out.length - 1].context = [base.context, "nobody assigned"].filter(Boolean).join(" · ");
        }
        return out;
      }),
    );
  }

  // Overdue project tasks (managers: every project they can see; others: their own)
  parts.push(
    part("tasks", async () => {
      if (!manager) {
        const r = await supabase.rpc("get_my_tasks");
        return (need(r) as unknown as MyTask[])
          .filter((t) => !t.completed_at && !t.status?.is_done && t.due_date && t.due_date < today)
          .map((t) => ({ key: `overdue-task:${t.id}`, kind: "overdue-task" as const, title: t.title, context: t.project.name, since: t.due_date, href: `/projects/${t.project_id}/board?task=${t.id}`, action: "Update", owner: me.id, group: taskGroup(t.project_id, t.project.name) }));
      }
      const rows = need(
        await supabase
          .from("tasks")
          .select("id, title, due_date, project_id, projects!inner(name, is_template, status), task_assignees(user_id), status_labels(is_done)")
          .is("completed_at", null)
          .lt("due_date", today)
          .eq("projects.is_template", false)
          .in("projects.status", ["active", "on_hold"])
          .order("due_date")
          .limit(500),
      ) as unknown as (Omit<TaskRow, "status_labels" | "projects"> & { projects: { name: string }; status_labels: { is_done: boolean } | null })[];
      return rows.filter((t) => !t.status_labels?.is_done).map((t) => ({
        key: `overdue-task:${t.id}`,
        kind: "overdue-task" as const,
        title: t.title,
        context: [t.projects.name, t.task_assignees.length ? null : "nobody assigned"].filter(Boolean).join(" · "),
        since: t.due_date,
        href: `/projects/${t.project_id}/board?task=${t.id}`,
        action: "Update",
        owner: t.task_assignees[0]?.user_id ?? null,
        group: taskGroup(t.project_id, t.projects.name),
      }));
    }),
  );

  // Materials: overdue (waiting for parts) and, for managers, waiting to be ordered
  parts.push(
    part("material requests", async () => {
      const r = await supabase.rpc("get_material_requests", { p_project: null, p_open_only: true });
      const rows = (need(r) as unknown as MaterialListItem[]).filter((m) => (OPEN_MATERIALS as readonly string[]).includes(m.status) && (manager || m.requested_by?.id === me.id));
      const out: AttentionItem[] = [];
      for (const m of rows) {
        const base = { title: `#${m.number} ${m.summary || "Material request"}`, context: m.project.name, href: `/materials?request=${m.id}`, owner: m.requested_by?.id ?? null };
        if (m.late) out.push({ ...base, key: `parts:${m.id}`, kind: "waiting-parts", since: m.needed_by, action: m.status === "requested" && manager ? "Order" : "Chase" });
        else if (manager && m.status === "requested") out.push({ ...base, key: `order:${m.id}`, kind: "to-order", since: m.created_at, action: "Order", severity: m.urgent ? "high" : undefined });
      }
      return out;
    }),
  );

  // Missing punches: shifts left open past the limit (attendance managers: everyone; others: mine)
  if (access.attendance) {
    const everyone = access.attendance === "manager" || access.attendance === "viewer";
    parts.push(
      part("punches", async () => {
        const last = need(await supabase.rpc("ta_last_punches")) as unknown as { user_id: string; kind: "in" | "out"; at: string }[];
        const open = last.filter((p) => p.kind === "in" && nowMs - Date.parse(p.at) >= OPEN_SHIFT_LIMIT_H * 3600000 && (everyone || p.user_id === me.id));
        const names = await profileNames(supabase, open.map((p) => p.user_id));
        return open.map((p) => ({
          key: `punch:${p.user_id}`,
          kind: "missing-punch" as const,
          title: p.user_id === me.id ? "You didn't punch out" : `${names.get(p.user_id) ?? "Someone"} didn't punch out`,
          context: `Punched in ${timeLabel(p.at)}`,
          since: p.at,
          href: p.user_id === me.id ? "/attendance" : "/attendance/team#forgot",
          action: p.user_id === me.id ? "Fix my punch" : "Check",
          owner: p.user_id,
        }));
      }),
    );
  }

  // CRM follow-ups past their time (database update 0076): managers see everyone's, others their own.
  if (access.crm)
    parts.push(
      part<AttentionItem>("follow-ups", async () => {
        let q = supabase
          .from("crm_activities")
          .select("id, subject, due_at, assigned_to, customer_id, as_customers(name)")
          .eq("kind", "follow_up")
          .is("done_at", null)
          .lt("due_at", new Date(nowMs).toISOString())
          .order("due_at")
          .limit(200);
        if (!manager && access.crm !== "manager") q = q.eq("assigned_to", me.id);
        const rows = need(await q);
        return rows.map((f) => ({
          key: `follow_up:${f.id}`,
          kind: "overdue-follow-up" as const,
          title: f.subject,
          context: (f.as_customers as unknown as { name: string } | null)?.name ?? null,
          since: f.due_at,
          href: `/clients/${f.customer_id}#a-${f.id}`,
          action: "Open client",
          owner: f.assigned_to,
          severity: followUpSeverity(f.due_at as string, nowMs),
        }));
      }),
    );

  // Opportunities whose next action is late or whose close date has passed (database update 0077).
  if (access.crm)
    parts.push(
      part<AttentionItem>("opportunities", async () => {
        let q = supabase
          .from("crm_opportunities")
          .select("id, number, title, next_action, next_action_at, expected_close, owner_id, prospect_name, as_customers(name)")
          .in("stage", ["lead", "enquiry", "survey", "quote", "negotiation"])
          .or(`next_action_at.lt.${new Date(nowMs).toISOString()},expected_close.lt.${today}`)
          .order("next_action_at", { nullsFirst: false })
          .limit(200);
        if (!manager && access.crm !== "manager") q = q.eq("owner_id", me.id);
        const r = await q;
        if (r.error && notYet(r.error)) return [];
        return need(r).map((o) => {
          const late = !!o.next_action_at && Date.parse(o.next_action_at) < nowMs;
          const since = late ? (o.next_action_at as string) : `${o.expected_close}T00:00:00+01:00`;
          return {
            key: `opportunity:${o.id}`,
            kind: "stale-opportunity" as const,
            title: late ? `${o.next_action} · OPP-${o.number}` : `Close date passed · OPP-${o.number} ${o.title}`,
            context: (o.as_customers as unknown as { name: string } | null)?.name ?? o.prospect_name ?? null,
            since,
            href: `/crm/opportunities/${o.id}`,
            action: "Open",
            owner: o.owner_id,
            severity: followUpSeverity(since, nowMs),
          };
        });
      }),
    );

  // Tenders (database update 0078; only those this person may see): due within 3 days with tasks open,
  // still undecided a week before the deadline, or cancelled by the authority while we decide / bid.
  parts.push(
    part<AttentionItem>("tenders", async () => {
      const soon = new Date(nowMs + 7 * 86_400_000).toISOString();
      const r = await supabase
        .from("tenders")
        .select("id, number, reference, title, status, submission_deadline, cancelled_at, owner_id, tender_tasks(done_at)")
        .in("status", ["new", "watch", "accepted", "submitted"])
        .or(`cancelled_at.not.is.null,and(submission_deadline.gt.${new Date(nowMs).toISOString()},submission_deadline.lt.${soon})`)
        .limit(200);
      if (r.error && notYet(r.error)) return [];
      const out: AttentionItem[] = [];
      for (const t of need(r)) {
        const open = ((t.tender_tasks as unknown as { done_at: string | null }[]) ?? []).filter((k) => !k.done_at).length;
        const kind = tenderAttention(t as unknown as Pick<Tender, "status" | "submission_deadline" | "cancelled_at">, open, nowMs);
        if (!kind) continue;
        out.push({
          key: `tender:${t.id}`,
          kind: kind === "cancelled" ? ("tender-cancelled" as const) : ("tender-deadline" as const),
          title: kind === "cancelled" ? `Cancelled: TND-${t.number} · ${t.reference}` : kind === "decide" ? `Accept or reject: TND-${t.number} · ${t.reference}` : `Due soon, ${open} ${open === 1 ? "task" : "tasks"} open: TND-${t.number}`,
          context: t.title,
          since: kind === "cancelled" ? (t.cancelled_at as string) : (t.submission_deadline as string),
          href: `/tenders/${t.id}`,
          action: "Open",
          owner: t.owner_id,
          severity: kind === "decide" ? "medium" : "high",
        });
      }
      return out;
    }),
  );

  // Tender clarifications not asked yet, with the ask-by date passed or within two days (database update 0079).
  parts.push(
    part<AttentionItem>("tender clarifications", async () => {
      const r = await supabase
        .from("tender_clarifications")
        .select("id, number, status, deadline, owner_id, tender_id, tenders!inner(number, reference, title, status)")
        .eq("status", "draft")
        .in("tenders.status", ["accepted", "new", "watch"])
        .lt("deadline", new Date(nowMs + 2 * 86_400_000).toISOString())
        .limit(200);
      if (r.error && notYet(r.error)) return [];
      const out: AttentionItem[] = [];
      for (const c of need(r)) {
        const due = clarificationDue(c as { status: "draft"; deadline: string | null }, nowMs);
        if (!due) continue;
        const t = c.tenders as unknown as { number: number; reference: string; title: string };
        out.push({
          key: `tender-clar:${c.id}`,
          kind: "tender-deadline" as const,
          title: `${due === "late" ? "Ask-by date passed" : "Ask soon"}: Q${c.number} on TND-${t.number}`,
          context: `${t.reference} · ${t.title}`,
          since: c.deadline as string,
          href: `/tenders/${c.tender_id}#clarifications`,
          action: "Open",
          owner: c.owner_id,
          severity: due === "late" ? "high" : "medium",
        });
      }
      return out;
    }),
  );

  // Daily Updates not posted today (managers: their team; others: their own)
  if (can.postDailyUpdate(me.role) || manager)
    parts.push(
      part<AttentionItem>("daily updates", async () => {
        // Not missing until 16:00 Malta time on a working day; the age counts from then.
        const dueAt = dailyUpdateDueAt(today, nowMs);
        if (!dueAt) return [];
        if (manager) {
          const status = await getDailyStatus(today);
          if (!status) throw new Error("daily status");
          return notPosted(status).map((p) => ({
            key: `update:${p.user_id}`,
            kind: "missing-update" as const,
            title: `${nameOf(p) ?? "Someone"} hasn't posted today`,
            context: p.projects.join(", "),
            since: dueAt,
            href: "/daily-update/team",
            action: "See team updates",
            owner: p.user_id,
          }));
        }
        const rows = need(await supabase.from("daily_updates").select("id").eq("author_id", me.id).eq("work_date", today).limit(1));
        return rows.length ? [] : [{ key: "update:me", kind: "missing-update" as const, title: "You haven't posted today's Daily Update", context: null, since: dueAt, href: "/daily-update", action: "Post update", owner: me.id }];
      }),
    );

  const { rows, failed } = collect(await Promise.all(parts));
  return { today, items: rows, failed };
}

async function customerNames(supabase: Db, ids: (string | null)[]) {
  const uniq = [...new Set(ids.filter(Boolean) as string[])];
  if (!uniq.length) return new Map<string, string>();
  const { data } = await supabase.from("as_customers").select("id, name").in("id", uniq);
  return new Map((data ?? []).map((c) => [c.id, c.name]));
}

export type MyWork = Awaited<ReturnType<typeof loadMyWork>>;
export type NeedsAttention = Awaited<ReturnType<typeof loadNeedsAttention>>;
export type InboxActions = Awaited<ReturnType<typeof loadInboxActions>>;
