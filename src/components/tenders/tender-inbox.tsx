"use client";

import { Ban, CalendarClock, ClipboardList, Download, FileText, FileUp, Plus, RefreshCw, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { TenderDialog } from "@/components/tenders/tender-dialog";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { StatusBadge } from "@/components/ui/status-badge";
import { euro } from "@/lib/opportunities";
import { TONE } from "@/lib/status";
import {
  applyInboxFilters,
  byDeadline,
  deadlineState,
  isLive,
  isUndecided,
  relativeDays,
  TENDER_STATUS_LABEL,
  TENDER_STATUS_TONE,
  tenderRef,
  when,
  type InboxFilters,
  type Tender,
} from "@/lib/tenders";
import { cn } from "@/lib/utils";

type Category = { id: string; name: string; archived: boolean };

const DEADLINE_TONE: Record<string, string> = {
  past: "text-muted-foreground",
  today: "text-red-700 dark:text-red-300 font-semibold",
  soon: "text-red-700 dark:text-red-300",
  week: "text-amber-700 dark:text-amber-300",
  later: "text-muted-foreground",
  none: "text-muted-foreground",
};

/**
 * The Tender Inbox: tenders this person may see (the database decides), soonest deadline first. Filters:
 * Open · To decide · Bidding · Closed · All, category, "Mine", and search. Never any pricing here.
 */
export function TenderInbox({
  tenders,
  openTasks,
  peopleOn,
  names = {},
  teams = {},
  categories,
  waiting,
  filters,
  me,
  canCreate,
  canExport = false,
  isAdmin = false,
  staff,
  nowMs,
  openNew = false,
}: {
  tenders: Tender[];
  openTasks: Record<string, number>;
  peopleOn: Record<string, string[]>;
  /** 24E: owner and team names (staff only). */
  names?: Record<string, string>;
  teams?: Record<string, string>;
  categories: Category[];
  waiting: string[];
  filters: InboxFilters;
  me: string;
  canCreate: boolean;
  /** 0079: an export grant on at least one tender. */
  canExport?: boolean;
  /** 0079: administrators look after the checklist templates. */
  isAdmin?: boolean;
  staff: boolean;
  nowMs: number;
  /** + Create → Tender (?new=1). */
  openNew?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [adding, setAdding] = useState(openNew);
  const [q, setQ] = useState(filters.q ?? "");
  const catName = useMemo(() => Object.fromEntries(categories.map((c) => [c.id, c.name])), [categories]);
  const shown = useMemo(() => applyInboxFilters(tenders, filters, me, peopleOn).sort(byDeadline), [tenders, filters, me, peopleOn]);
  const waitingSet = useMemo(() => new Set(waiting), [waiting]);
  const counts = useMemo(
    () => ({
      open: tenders.filter((t) => isUndecided(t.status) || isLive(t.status)).length,
      decide: tenders.filter((t) => isUndecided(t.status)).length,
      live: tenders.filter((t) => isLive(t.status)).length,
    }),
    [tenders],
  );

  const go = (over: Partial<Record<keyof InboxFilters, string | null>>) => {
    const p = new URLSearchParams();
    const cur: Record<string, string | undefined> = { view: filters.view, status: filters.status, category: filters.category, q: filters.q, mine: filters.mine ? "1" : undefined };
    for (const [k, v] of Object.entries({ ...cur, ...over })) if (v) p.set(k, v);
    router.push(`${pathname}${p.toString() ? `?${p}` : ""}`);
  };
  const view = filters.view ?? "open";
  const exportQs = (format: "csv" | "pdf") => {
    const p = new URLSearchParams({ format });
    for (const [k, v] of Object.entries({ view: filters.view, status: filters.status, category: filters.category, q: filters.q, mine: filters.mine ? "1" : undefined })) if (v) p.set(k, v);
    return `/api/tenders/export?${p}`;
  };

  return (
    <div className="grid gap-4" data-tender-inbox>
      {waiting.length > 0 && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-waiting>
          {waiting.length === 1 ? "1 tender is waiting for your decision." : `${waiting.length} tenders are waiting for your decision.`}{" "}
          <button type="button" className="min-h-11 font-medium underline underline-offset-2" onClick={() => go({ view: "decide", status: null, mine: "1" })}>
            Show them
          </button>
        </p>
      )}

      <div className="grid gap-3 rounded-xl border bg-card p-3">
        <FilterChips
          label="Show"
          options={[
            { value: "open", label: `Open (${counts.open})` },
            // 24E: while nothing is being bid for, Open and To decide are the same list — one chip, not two.
            ...(counts.decide !== counts.open || view === "decide" ? [{ value: "decide", label: `To decide (${counts.decide})` }] : []),
            { value: "live", label: `Bidding (${counts.live})` },
            { value: "closed", label: "Closed" },
            { value: "all", label: "All" },
          ]}
          value={filters.status ? null : view}
          onChange={(v) => go({ view: v === "open" ? null : v, status: null })}
        />
        <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-center">
          <form
            role="search"
            className="relative"
            onSubmit={(e) => {
              e.preventDefault();
              go({ q: q.trim() || null });
            }}
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Reference, title or authority" className="pl-9" aria-label="Search tenders" enterKeyHint="search" data-tender-search />
          </form>
          {categories.length > 0 && (
            <NativeSelect value={filters.category ?? ""} onChange={(e) => go({ category: e.target.value || null })} aria-label="Category" data-tender-filter-category>
              <option value="">Every category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          )}
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="size-5" checked={!!filters.mine} onChange={(e) => go({ mine: e.target.checked ? "1" : null })} data-tender-mine />
            Only mine
          </label>
        </div>
        {(staff || canCreate || canExport) && (
          <div className="flex flex-wrap gap-2">
            {canCreate && (
              <Button onClick={() => setAdding(true)} data-tender-add>
                <Plus aria-hidden /> Add tender
              </Button>
            )}
            {canCreate && (
              <Button variant="outline" asChild>
                <Link href="/tenders/import" data-tender-import-link>
                  <FileUp aria-hidden /> Import list
                </Link>
              </Button>
            )}
            {canExport && shown.length > 0 && (
              <>
                <Button variant="outline" asChild>
                  <a href={exportQs("csv")} data-tender-export="csv">
                    <Download aria-hidden /> CSV
                  </a>
                </Button>
                <Button variant="outline" asChild>
                  <a href={exportQs("pdf")} data-tender-export="pdf">
                    <FileText aria-hidden /> PDF
                  </a>
                </Button>
              </>
            )}
            {isAdmin && (
              <Button variant="outline" asChild>
                <Link href="/tenders/checklists" data-tender-checklists-link>
                  <ClipboardList aria-hidden /> Checklists
                </Link>
              </Button>
            )}
          </div>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground" data-tender-empty>
          {tenders.length
            ? "Nothing matches these filters."
            : staff
              ? canCreate
                ? "No tenders yet. Import Scott's list from e-PPS, or add one by hand."
                : "No tenders you can see yet. An administrator gives access (Admin → Access rights)."
              : "No tenders for you yet. When Orion adds you to one, it appears here and you'll get a notification."}
        </p>
      ) : (
        <ul className="grid gap-2" data-tender-list>
          {shown.map((t) => {
            const ds = deadlineState(t.submission_deadline, nowMs);
            const tasks = openTasks[t.id] ?? 0;
            const cat = t.category_id ? (catName[t.category_id] ?? t.category_id.replace(/_/g, " ")) : null;
            return (
              <li key={t.id} data-tender={t.id} data-status={t.status} className="grid overflow-hidden rounded-xl border bg-card">
                <Link href={`/tenders/${t.id}`} className="grid gap-1.5 p-3 transition-colors hover:bg-muted/40 md:grid-cols-[1fr_auto] md:gap-4">
                  <div className="grid min-w-0 gap-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span>{tenderRef(t.number)}</span>
                      <span aria-hidden>·</span>
                      <span className="break-all">{t.reference}</span>
                      {cat && (
                        <>
                          <span aria-hidden>·</span>
                          <span>{cat}</span>
                        </>
                      )}
                    </div>
                    <span className="break-words font-medium">{t.title}</span>
                    {t.authority && <span className="break-words text-sm text-muted-foreground">{t.authority}</span>}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge label={TENDER_STATUS_LABEL[t.status]} tone={TONE[TENDER_STATUS_TONE[t.status]]} srPrefix="Status" />
                      {t.cancelled_at && <StatusBadge label="Cancelled by the authority" tone={TONE.alert} icon={Ban} />}
                      {waitingSet.has(t.id) && <StatusBadge label="Your decision" tone={TONE.warning} />}
                      {t.changed_at && Date.parse(t.changed_at) > nowMs - 7 * 86_400_000 && t.update_count > 0 && <StatusBadge label="Updated" tone={TONE.info} icon={RefreshCw} />}
                      {isLive(t.status) && tasks > 0 && <span className="text-xs text-muted-foreground">{tasks === 1 ? "1 task open" : `${tasks} tasks open`}</span>}
                    </div>
                    {staff && (t.owner_id || t.team_id) && (
                      <span className="text-sm text-muted-foreground" data-tender-owner>
                        {t.owner_id ? `Owner ${t.owner_id === me ? "you" : (names[t.owner_id] ?? "—")}` : "No owner"}
                        {t.team_id && teams[t.team_id] ? ` · ${teams[t.team_id]}` : ""}
                      </span>
                    )}
                  </div>
                  <div className="grid content-start gap-0.5 text-sm md:text-right">
                    <span className={cn("inline-flex items-center gap-1 md:justify-end", DEADLINE_TONE[ds])} data-deadline={ds}>
                      <CalendarClock className="size-4 shrink-0" aria-hidden />
                      {t.submission_deadline ? `${when(t.submission_deadline)} · ${relativeDays(t.submission_deadline, nowMs)}` : "No deadline yet"}
                    </span>
                    {t.clarification_deadline && Date.parse(t.clarification_deadline) > nowMs && (
                      <span className="text-muted-foreground" data-tender-clar>
                        Clarifications by {when(t.clarification_deadline)}
                      </span>
                    )}
                    {t.published_estimate != null && <span className="text-muted-foreground">Published estimate {euro(t.published_estimate)}</span>}
                    {t.fit_score != null && (
                      <span className="text-muted-foreground" title={t.fit_reason ?? undefined}>
                        Fit {t.fit_score}/100
                      </span>
                    )}
                  </div>
                </Link>
                {/* 24E: quick decisions for the person who decides (each opens the tender with its preview). */}
                {staff && waitingSet.has(t.id) && isUndecided(t.status) && (
                  <div className="flex flex-wrap gap-2 border-t bg-muted/20 p-2" data-tender-quick>
                    {!t.cancelled_at && (
                      <Button size="sm" asChild>
                        <Link href={`/tenders/${t.id}?decide=accept`}>Accept…</Link>
                      </Button>
                    )}
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/tenders/${t.id}?decide=reject`}>Reject…</Link>
                    </Button>
                    {t.status === "new" && (
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/tenders/${t.id}?decide=watch`}>Watch…</Link>
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {adding && <TenderDialog tender={null} categories={categories} onClose={() => setAdding(false)} />}
    </div>
  );
}
