import "server-only";
import { endOfMaltaDay } from "@/lib/tenders";
import { tenderRef } from "@/lib/tenders";
import { oppRef, OPEN_STAGES } from "@/lib/opportunities";
import type { ModuleLevel } from "@/lib/modules";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

/** One tile of the CRM next actions (Today and My Work). `top` is the most urgent thing in it. */
export type HubTile = {
  key: "tenders" | "follow_ups" | "opportunities" | "no_owner";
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
  if (noOwner && !noOwner.error && (noOwner.count ?? 0) > 0) {
    const c = noOwner.data?.[0];
    tiles.push({ key: "no_owner", label: "Clients with no owner", count: noOwner.count ?? 0, href: "/clients?filter=no_owner", top: c ? { title: c.name, detail: "Set an owner", href: `/clients/${c.id}`, due: null } : null });
  }
  return tiles;
}
