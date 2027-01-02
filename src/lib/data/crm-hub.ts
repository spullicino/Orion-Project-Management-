import "server-only";
import { endOfMaltaDay } from "@/lib/tenders";
import { tenderRef } from "@/lib/tenders";
import { oppRef, OPEN_STAGES } from "@/lib/opportunities";
import type { ModuleLevel } from "@/lib/modules";
import { answerTitle, finallyAnswered, quoteAnswersToAct } from "@/lib/data/work";
import { expiryState, needsChasing } from "@/lib/quote-send";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

/** One tile of the CRM next actions (Today and My Work). `top` is the most urgent thing in it. */
export type HubTile = {
  key: "tenders" | "follow_ups" | "opportunities" | "quotes" | "no_owner";
  label: string;
  count: number;
  href: string;
  top: { title: string; detail: string | null; href: string; due: string | null } | null;
};

/**
 * What to do next in CRM, for this person (24E): tenders waiting for my decision (nearest deadline first),
 * my follow-ups overdue or due today, my open opportunities whose next action is due, and — for CRM
 * managers — clients with no owner. Only what the database lets them read; a part that fails is left out.
 */
export async function loadCrmHub(supabase: Db, me: string, level: ModuleLevel | null, nowMs: number): Promise<HubTile[]> {
  if (!level) return [];
  const eod = endOfMaltaDay(nowMs);
  const [waiting, follow, opps, noOwner] = await Promise.all([
    supabase.rpc("tender_decisions_waiting"),
    supabase
      .from("crm_activities")
      .select("id, subject, due_at, customer_id, as_customers(name)", { count: "exact" })
      .eq("kind", "follow_up")
      .is("done_at", null)
      .eq("assigned_to", me)
      .lt("due_at", eod)
      .order("due_at")
      .limit(1),
    supabase
      .from("crm_opportunities")
      .select("id, number, title, next_action, next_action_at", { count: "exact" })
      .eq("owner_id", me)
      .in("stage", OPEN_STAGES)
      .lt("next_action_at", eod)
      .order("next_action_at")
      .limit(1),
    level === "manager"
      ? supabase.from("as_customers").select("id, name", { count: "exact" }).is("owner_id", null).is("merged_into_id", null).neq("status", "archived").order("name").limit(1)
      : Promise.resolve(null),
  ]);
  const tiles: HubTile[] = [];
  const ids = waiting.error ? [] : ((waiting.data ?? []) as unknown as string[]).map(String);
  if (ids.length) {
    const { data } = await supabase.from("tenders").select("id, number, title, clarification_deadline, submission_deadline").in("id", ids.slice(0, 200));
    const next = (t: { clarification_deadline: string | null; submission_deadline: string | null }) =>
      [t.clarification_deadline, t.submission_deadline].filter((d): d is string => !!d && Date.parse(d) > nowMs).sort()[0] ?? t.submission_deadline ?? null;
    const sorted = [...(data ?? [])].sort((a, b) => (next(a) ?? "9999").localeCompare(next(b) ?? "9999"));
    const t = sorted[0];
    tiles.push({ key: "tenders", label: "Tenders to decide", count: ids.length, href: "/tenders?view=decide&mine=1", top: t ? { title: `${tenderRef(t.number)} · ${t.title}`, detail: null, href: `/tenders/${t.id}`, due: next(t) } : null });
  }
  if (!follow.error && (follow.count ?? 0) > 0) {
    const f = follow.data?.[0];
    tiles.push({
      key: "follow_ups",
      label: "Follow-ups overdue or today",
      count: follow.count ?? 0,
      href: "/crm/follow-ups?scope=mine",
      top: f ? { title: f.subject, detail: (f.as_customers as unknown as { name: string } | null)?.name ?? null, href: `/clients/${f.customer_id}#timeline`, due: f.due_at } : null,
    });
  }
  if (!opps.error && (opps.count ?? 0) > 0) {
    const o = opps.data?.[0];
    tiles.push({ key: "opportunities", label: "Opportunities to chase", count: opps.count ?? 0, href: "/crm?owner=me", top: o ? { title: `${oppRef(o.number)} · ${o.title}`, detail: o.next_action, href: `/crm/opportunities/${o.id}`, due: o.next_action_at } : null });
  }
  const quotes = await quoteTile(supabase, me, nowMs).catch(() => null);
  if (quotes) tiles.push(quotes);
  if (noOwner && !noOwner.error && (noOwner.count ?? 0) > 0) {
    const c = noOwner.data?.[0];
    tiles.push({ key: "no_owner", label: "Clients with no owner", count: noOwner.count ?? 0, href: "/clients?filter=no_owner", top: c ? { title: c.name, detail: "Set an owner", href: `/clients/${c.id}`, due: null } : null });
  }
  return tiles;
}

/**
 * Quotes (database update 0081): approvals waiting for me, and my sent quotes that are expiring or expired
 * (quiet for 3 days after a reminder). null when there's nothing, or before 0081.
 */
async function quoteTile(supabase: Db, me: string, nowMs: number): Promise<HubTile | null> {
  const [waiting, mine, answers, answered] = await Promise.all([
    supabase.rpc("quote_approvals_waiting"),
    supabase.from("quotes").select("id, number, title, status, sent_revision_id, last_reminded_at").eq("owner_id", me).eq("status", "sent").limit(200),
    quoteAnswersToAct(supabase, me).catch(() => []),
    finallyAnswered(supabase),
  ]);
  if (waiting.error && mine.error) return null;
  const approvals = waiting.error ? [] : ((waiting.data ?? []) as unknown as string[]).map(String);
  const sent = ((mine.error ? [] : (mine.data ?? [])) as { id: string; number: number; title: string; status: string; sent_revision_id: string | null; last_reminded_at: string | null }[]).filter((q) => !answered.has(q.id));
  const revIds = sent.map((q) => q.sent_revision_id).filter((x): x is string => !!x);
  const revs = revIds.length ? await supabase.from("quote_revisions").select("id, rev, valid_until").in("id", revIds) : { data: [] };
  const rm = new Map(((revs.data ?? []) as { id: string; rev: string; valid_until: string | null }[]).map((r) => [r.id, r]));
  const chase = sent
    .map((q) => ({ q, r: q.sent_revision_id ? rm.get(q.sent_revision_id) : undefined }))
    .filter((x) => x.r && needsChasing({ status: x.q.status, valid_until: x.r.valid_until, last_reminded_at: x.q.last_reminded_at }, nowMs))
    .sort((a, b) => (a.r!.valid_until ?? "").localeCompare(b.r!.valid_until ?? ""));
  const count = approvals.length + chase.length + answers.length;
  if (!count) return null;
  let top: HubTile["top"] = null;
  if (answers.length) {
    // The client answered (0082): the most useful thing to do next. Never an amount.
    const a = answers[0];
    top = { title: `QUO-${a.number} · ${a.title}`, detail: answerTitle(a).replace(/^QUO-\d+ rev \w+ /, ""), href: `/crm/quotes/${a.id}`, due: null };
  } else if (approvals.length) {
    const res = await supabase.from("quote_approvals").select("quote_id, requested_at, quotes(number, title)").eq("id", approvals[0]).maybeSingle();
    const data = res.data as unknown as { quote_id: string; quotes: { number: number; title: string } | null } | null;
    const q = data?.quotes ?? null;
    if (data) top = { title: `Approve QUO-${q?.number ?? "?"}${q ? ` · ${q.title}` : ""}`, detail: "Waiting for your approval", href: `/crm/quotes/${data.quote_id}`, due: null };
  } else {
    const c = chase[0];
    const until = c.r!.valid_until ? new Date(`${c.r!.valid_until}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/Malta" }) : "";
    const expired = expiryState(c.r!.valid_until, nowMs) === "expired";
    top = { title: `QUO-${c.q.number} · ${c.q.title}`, detail: expired ? `Expired ${until} — remind the client or revise it` : `Valid until ${until} — remind the client`, href: `/crm/quotes/${c.q.id}`, due: null };
  }
  const label = answers.length
    ? approvals.length || chase.length
      ? "Quotes to act on"
      : "Clients answered your quotes"
    : approvals.length && chase.length
      ? "Quotes to approve or chase"
      : approvals.length
        ? "Quotes to approve"
        : "Quotes to chase";
  return { key: "quotes", label, count, href: approvals.length || answers.length ? "/inbox" : "/crm/quotes", top };
}
