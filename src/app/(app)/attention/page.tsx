import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { AttentionList } from "@/components/work/attention-list";
import { FilterChips, PartialNotice } from "@/components/work/queue-parts";
import { SyncAttention } from "@/components/work/sync-attention";
import { hasRole } from "@/lib/auth/roles";
import { requireActiveProfile } from "@/lib/auth/session";
import { loadNeedsAttention } from "@/lib/data/work";
import { getModuleLevel } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";
import { attentionCounts, attentionKind, pickKind, sortAttention, ATTENTION_KINDS, ATTENTION_RULES } from "@/lib/work";

export const metadata: Metadata = { title: "Needs attention" };
const now = () => Date.now();

/** Needs attention: what is blocked or slipping, worst and oldest first, for what this person looks after. */
export default async function NeedsAttentionPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const [sp, profile, supabase] = await Promise.all([searchParams, requireActiveProfile(), createClient()]);
  const [aftersales, attendance, crm] = await Promise.all([getModuleLevel(profile, "aftersales"), getModuleLevel(profile, "attendance"), getModuleLevel(profile, "crm")]);
  const nowMs = now();
  const data = await loadNeedsAttention(supabase, profile, { aftersales, attendance, crm }, nowMs);
  const kind = pickKind(sp.kind);
  const counts = attentionCounts(data.items);
  const shown = sortAttention(kind ? data.items.filter((i) => i.kind === kind) : data.items);
  const manager = hasRole(profile.role, "manager");
  return (
    <>
      <PageHeader title="Needs attention" description={manager ? "What is blocked or slipping across the work you look after — worst first, then oldest." : "What of yours is blocked or slipping, plus tickets nobody has taken yet — worst first, then oldest. (Managers see their whole team's.)"} />
      <p className="-mt-2 mb-4 text-sm text-muted-foreground" data-badge-policy>
        No red number on the menu for this list — it&apos;s for reviewing problems. Your own overdue work is counted on <b>My Work</b>, and decisions waiting for you on <b>Inbox</b>.
      </p>
      <details className="mb-4 rounded-xl border bg-card px-4 text-sm" data-attention-rules>
        <summary className="flex min-h-11 cursor-pointer items-center font-medium">When does something show here?</summary>
        <ul className="grid gap-1 pb-3 text-muted-foreground">
          {ATTENTION_KINDS.map((k) => (
            <li key={k.key}>
              <span className="font-medium text-foreground">{k.label}</span> — {ATTENTION_RULES[k.key]}.
            </li>
          ))}
        </ul>
      </details>
      <SyncAttention />
      <FilterChips
        label="Kind of problem"
        current={kind ?? ""}
        items={[{ key: "", label: "All", href: "/attention", count: data.items.length }, ...counts.map((c) => ({ key: c.key, label: c.label, href: `/attention?kind=${c.key}`, count: c.count }))]}
      />
      {kind && (
        <h2 className="mb-2 text-base font-semibold" data-filter={kind}>
          {attentionKind(kind).label} ({shown.length})
        </h2>
      )}
      <PartialNotice failed={data.failed} />
      <AttentionList items={shown} nowMs={nowMs} />
    </>
  );
}
