"use client";

import { FormSheetSkeleton } from "@/components/forms/form-sheet";
import {
  Camera,
  ChevronDown,
  MessageSquare,
  Package,
  Paperclip,
  Plus,
  Store,
  SearchX,
  Truck,
  X,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { noMatch } from "@/lib/empty-copy";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { loadMaterialRequests } from "@/app/(app)/materials/actions";
import { QuoteMaterialDrafts } from "@/components/materials/quote-material-drafts";
import type { MaterialDraft } from "@/lib/quote-contract";
import { Button } from "@/components/ui/button";
import { shortDate, todayISO } from "@/lib/board";
import { ActiveFilters, ExportButton, FilterBar, FilterSelect, sortChip, SortSelect, useUrlState, ViewTabs, type FilterChip } from "@/components/lists/list-controls";
import { inMaterialView, MATERIAL_SORTS, MATERIAL_VIEWS, pick, pickMaterialView, sortMaterials, type MaterialView } from "@/lib/list-views";
import { chatTime } from "@/lib/chat";
import { cn, fullName } from "@/lib/utils";
import { groupByProject } from "@/lib/materials/group";
import {
  DELIVERY_STATUS,
  MATERIAL_STATUS,
  OPEN_STATUSES,
  sourceLabel,
  type MaterialListItem,
  type Product,
} from "@/types/materials";
import { Switch } from "@/components/ui/switch";
import { MaterialDetail, StatusPill, UrgentBadge } from "./material-detail";
import { TONE } from "@/lib/status";
import { MaterialReport } from "./material-report";
import {
  MaterialForm,
  rememberProducts,
  type MaterialFormStart,
} from "./material-form";

type Project = { id: string; name: string };

const GROUP_KEY = "orion-materials-group-by-project";
/** Phones: one card under the other. Computers: 2 columns, 3 on very wide screens (by the room the list has). */
const WIDE_CARDS = "grid gap-2 @[56rem]:grid-cols-2 @[56rem]:gap-3 @[90rem]:grid-cols-3";
export type MaterialsShow = MaterialView;
/** ?show= (Today's links: new / late / mine …; the saved views). */
export const pickShow = pickMaterialView;

const toPick = (r: MaterialListItem) =>
  (r.deliveries ?? []).filter(
    (d) => d.source === "stores" && d.status === "waiting",
  );

/**
 * Material requests: for one project (its Materials tab) or across all your projects.
 * `editable` = projects where you can request materials; `manageable` = where you handle them.
 */
export function MaterialsView({
  meId,
  projectId,
  initial,
  editable,
  manageable,
  detailLoader,
  products = [],
  projectName,
  reportLoader,
  drafts = [],
}: {
  /** Material lines from won quotes waiting to be requested (0083). */
  drafts?: MaterialDraft[];
  projectName?: string;
  /** Development preview only. */
  reportLoader?: Parameters<typeof MaterialReport>[0]["loader"];
  /** Active products for the request form's picker. */
  products?: Product[];
  /** Development preview only. */
  detailLoader?: Parameters<typeof MaterialDetail>[0]["loader"];
  meId: string;
  projectId?: string;
  initial: MaterialListItem[];
  editable: Project[];
  manageable: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const openId = params.get("request");
  const [list, setList] = useState(initial);
  const [tab, setTab] = useState<"requests" | "delivered">("requests");
  // Saved views, project, sort: in the address (shareable; Today's numbers open ?show=new / late …).
  const [, setUrl] = useUrlState();
  const filter = pickShow(params.get("show"));
  const projectFilter = params.get("project") ?? "";
  const urgentOnly = params.get("urgent") === "1";
  const sort = pick(MATERIAL_SORTS, params.get("sort"), "needed");
  const today = todayISO();
  const [form, setForm] = useState<{
    start: MaterialFormStart;
    projectId?: string;
    key: number;
  } | null>(null);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- fresh server data replaces the list
  useEffect(() => setList(initial), [initial]);
  // Keep a copy of the product list on this phone, for requests made without signal.
  useEffect(() => {
    if (products.length) rememberProducts(products);
  }, [products]);

  // Home's "Request materials" shortcut opens the form straight away (/materials?new=1).
  const wantsNew = params.get("new") === "1";
  useEffect(() => {
    if (!wantsNew) return;
    const canAsk = projectId
      ? editable.some((p) => p.id === projectId)
      : editable.length > 0;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opened from a link
    if (canAsk) setForm({ start: { mode: "new" }, projectId, key: Date.now() });
    const next = new URLSearchParams(params.toString());
    next.delete("new");
    router.replace(next.toString() ? `${pathname}?${next}` : pathname, {
      scroll: false,
    });
  }, [wantsNew]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the link is opened

  const reload = useCallback(async () => {
    const res = await loadMaterialRequests(projectId ?? null);
    if (res.ok) setList(res.data ?? []);
  }, [projectId]);

  const openRequest = (id: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (id) next.set("request", id);
    else next.delete("request");
    router.replace(next.toString() ? `${pathname}?${next}` : pathname, {
      scroll: false,
    });
  };

  const narrowed = useMemo(() => list.filter((r) => (!projectFilter || r.project.id === projectFilter) && (!urgentOnly || r.urgent)), [list, projectFilter, urgentOnly]);
  const shown = useMemo(() => sortMaterials(narrowed.filter((r) => inMaterialView(r, filter, meId, today)), sort), [narrowed, filter, meId, today, sort]);
  const viewTabs = [...MATERIAL_VIEWS, ...(manageable.length > 0 ? [{ key: "pick" as const, label: "To pick (our stores)" }] : [])].map((v) => ({ key: v.key, label: v.label, count: narrowed.filter((r) => inMaterialView(r, v.key, meId, today)).length, total: list.filter((r) => inMaterialView(r, v.key, meId, today)).length }));
  const projectsInList = useMemo(
    () =>
      [...new Map(list.map((r) => [r.project.id, r.project])).values()].sort(
        (a, b) => a.name.localeCompare(b.name),
      ),
    [list],
  );
  const chips: FilterChip[] = [
    ...(projectFilter ? [{ key: "project", label: `Project: ${projectsInList.find((p) => p.id === projectFilter)?.name ?? "…"}`, onRemove: () => setUrl({ project: null }) }] : []),
    ...(urgentOnly ? [{ key: "urgent", label: "Urgent only", onRemove: () => setUrl({ urgent: null }) }] : []),
    ...sortChip(MATERIAL_SORTS, sort, "needed", () => setUrl({ sort: null })),
  ];
  const canRequest = projectId
    ? editable.some((p) => p.id === projectId)
    : editable.length > 0;
  // All projects: grouped under a header per project (switchable; this phone remembers it).
  const [groupOn, setGroupOn] = useState(true);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read this phone's saved choice once
      if (localStorage.getItem(GROUP_KEY) === "0") setGroupOn(false);
    } catch {}
  }, []);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  // Grouped by project (projects with urgent / overdue requests first), each group in the chosen sort.
  const grouped = !projectId && groupOn && !projectFilter;
  const groups = useMemo(() => groupByProject(shown), [shown]);

  const card = (r: MaterialListItem, showProject: boolean) => (
    <button
      type="button"
      onClick={() => openRequest(r.id)}
      className="grid h-full w-full content-start gap-1.5 rounded-xl border bg-card p-4 text-left hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">#{r.number}</span>
        <StatusPill status={r.status} />
        {r.urgent && <UrgentBadge />}
        {r.late && (
          <span className="text-sm font-medium text-destructive">Overdue</span>
        )}
        {showProject && (
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <span
              className="size-2.5 rounded-full"
              style={{ background: r.project.color }}
              aria-hidden
            />{" "}
            {r.project.name}
          </span>
        )}
      </span>
      <span className="line-clamp-2 text-sm">{r.summary}</span>
      {(r.deliveries?.length ?? 0) > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {(filter === "pick" ? toPick(r) : r.deliveries!).map((d) => (
            <span
              key={d.id}
              title={d.items ?? undefined}
              className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs"
            >
              {d.source === "stores" ? (
                <Store className="size-3.5 shrink-0" aria-hidden />
              ) : (
                <Truck className="size-3.5 shrink-0" aria-hidden />
              )}
              <span className="truncate font-medium">{sourceLabel(d)}</span>
              <span className="shrink-0 text-muted-foreground">
                · {DELIVERY_STATUS[d.status].label}
                {d.expected_date &&
                  !["delivered", "cancelled"].includes(d.status) &&
                  ` ${shortDate(d.expected_date)}`}
              </span>
            </span>
          ))}
        </span>
      )}
      {filter === "pick" &&
        toPick(r).map((d) => (
          <span key={d.id} className="text-sm">
            <span className="text-muted-foreground">To pick: </span>
            {d.items}
          </span>
        ))}
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          {r.requested_by ? fullName(r.requested_by) : "Someone"} ·{" "}
          {chatTime(r.created_at)}
        </span>
        {r.needed_by && (
          <span className={r.late ? "font-semibold text-destructive" : ""}>
            Needed by {shortDate(r.needed_by)}
          </span>
        )}
        {r.expected_date && OPEN_STATUSES.includes(r.status) && (
          <span>Expected {shortDate(r.expected_date)}</span>
        )}
        {r.photo_count > 0 && (
          <span className="inline-flex items-center gap-1">
            <Camera className="size-3.5" aria-hidden /> {r.photo_count}
          </span>
        )}
        {(r.doc_count ?? 0) > 0 && (
        <span className="inline-flex items-center gap-1" title="Delivery documents">
          <Paperclip className="size-3.5" aria-hidden /> {r.doc_count}
        </span>
      )}
      {r.comment_count > 0 && (
          <span className="inline-flex items-center gap-1">
            <MessageSquare className="size-3.5" aria-hidden /> {r.comment_count}
          </span>
        )}
      </span>
    </button>
  );

  return (
    <div className="@container grid gap-4">
      {projectId && editable.some((p) => p.id === projectId) && drafts.length > 0 && (
        <QuoteMaterialDrafts
          drafts={drafts}
          onReview={(d) =>
            setForm({
              projectId,
              key: Date.now(),
              start: {
                mode: "new",
                quoteDraftId: d.id,
                delivery_note: `From ${d.quote} (won quote)`,
                items: d.items.map((it) => ({ name: it.name, quantity: String(it.quantity), unit: it.unit, note: "", product_id: it.product_id ?? null, suggested_source: "", suggested_supplier: "" })),
              },
            })
          }
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {projectId && (
          <div
            role="tablist"
            aria-label="Materials"
            className="inline-flex rounded-lg border bg-card p-0.5"
          >
            {(
              [
                { k: "requests", label: "Requests" },
                { k: "delivered", label: "Materials report" },
              ] as const
            ).map(({ k, label }) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cn(
                  "h-11 rounded-md px-4 text-sm font-medium",
                  tab === k
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {canRequest && (
          <Button
            className="ml-auto"
            onClick={() =>
              setForm({ start: { mode: "new" }, projectId, key: Date.now() })
            }
          >
            <Plus aria-hidden /> New request
          </Button>
        )}
      </div>

      {tab === "requests" ? (
        <>
          <ViewTabs label="Which requests" filtered={!!projectFilter || urgentOnly} tabs={viewTabs} current={filter} onPick={(k) => setUrl({ show: k === "open" ? null : k })} />
          <FilterBar activeCount={chips.length}>
            <SortSelect value={sort} options={MATERIAL_SORTS} onChange={(k) => setUrl({ sort: k === "needed" ? null : k })} />
            {!projectId && projectsInList.length > 1 && (
              <FilterSelect label="Project" all="All projects" value={projectFilter} onChange={(v) => setUrl({ project: v || null })} options={projectsInList.map((p) => ({ value: p.id, label: p.name }))} />
            )}
            <label className="flex h-11 items-center gap-2 text-sm">
              <Switch checked={urgentOnly} onCheckedChange={(v) => setUrl({ urgent: v ? "1" : null })} />
              Urgent only
            </label>
            {!projectId && projectsInList.length > 1 && !projectFilter && (
              <label className="flex h-11 items-center gap-2 text-sm">
                <Switch
                  checked={groupOn}
                  onCheckedChange={(v) => {
                    setGroupOn(v);
                    try {
                      localStorage.setItem(GROUP_KEY, v ? "1" : "0");
                    } catch {}
                  }}
                />
                Group by project{sort !== "needed" && <span className="text-muted-foreground">(sorted inside each)</span>}
              </label>
            )}
          </FilterBar>
          <ActiveFilters
            count={shown.length}
            noun={shown.length === 1 ? "request" : "requests"}
            chips={chips}
            onClearAll={() => setUrl({ project: null, urgent: null, sort: null })}
            extra={
              shown.length > 0 && (
                <ExportButton
                  filename={`material-requests-${filter}.csv`}
                  label={`Export ${shown.length}`}
                  rows={() => [["Request", "Project", "Status", "Urgent", "Needed by", "Expected", "Requested by", "Requested on", "Summary"], ...shown.map((r) => [`#${r.number}`, r.project.name, MATERIAL_STATUS[r.status].label, r.urgent ? "Yes" : "", r.needed_by, r.expected_date, r.requested_by ? fullName(r.requested_by) : "", r.created_at.slice(0, 10), r.summary])]}
                />
              )
            }
          />

          {shown.length === 0 ? (
            // What's empty, why, and what next — from real counts (Prompt 15B): "match these filters" only when
            // this tab has requests without them; "See all requests" only when it would show some, and it
            // clears the filters too, so it always lands on a list with rows.
            (() => {
              const tabLabel = viewTabs.find((v) => v.key === filter)?.label ?? "this list";
              const inTab = list.filter((r) => inMaterialView(r, filter, meId, today)).length;
              const filterLabels = chips.filter((c) => c.key !== "sort").map((c) => c.label);
              const seeAll = list.length > 0 && (filter !== "all" || filterLabels.length > 0) ? { label: `See all requests (${list.length})`, onClick: () => setUrl({ show: "all", project: null, urgent: null }) } : undefined;
              if (filterLabels.length && inTab > 0) {
                const nm = noMatch({ noun: "requests", filters: filterLabels, total: inTab, list: tabLabel });
                return <EmptyState kind="filtered" icon={SearchX} title={nm.title} description={nm.description} action={{ label: "Clear filters", icon: X, onClick: () => setUrl({ project: null, urgent: null }) }} secondaryAction={filter !== "all" ? seeAll : undefined} />;
              }
              return (
                <EmptyState
                  icon={Package}
                  title={filter === "pick" ? "Nothing waiting to be picked from our stores" : list.length ? `No requests in “${tabLabel}”` : "No material requests yet"}
                  description={
                    filter === "pick"
                      ? "Requests to be supplied from our own stores show here once they're approved."
                      : list.length
                        ? `${list.length === 1 ? "1 request is" : `${list.length} requests are`} in other lists${filterLabels.length ? " — this list is empty even without your filters" : ""}.`
                        : canRequest
                          ? "Ask the office for anything you need delivered to site; you'll see it here, with its status, until it's delivered."
                          : "Requests for your projects show here. You can request materials on projects you work on."
                  }
                  action={canRequest ? { label: "Request material", icon: Plus, onClick: () => setForm({ start: { mode: "new" }, projectId, key: Date.now() }) } : undefined}
                  secondaryAction={seeAll}
                />
              );
            })()
          ) : grouped ? (
            <div className="grid gap-4">
              {groups.map((g) => {
                const closed = folded.has(g.project.id);
                return (
                  <section
                    key={g.project.id}
                    aria-labelledby={`mat-${g.project.id}`}
                    className="grid gap-2"
                  >
                    <h2 id={`mat-${g.project.id}`}>
                      <button
                        type="button"
                        aria-expanded={!closed}
                        onClick={() =>
                          setFolded((f) => {
                            const next = new Set(f);
                            if (next.has(g.project.id))
                              next.delete(g.project.id);
                            else next.add(g.project.id);
                            return next;
                          })
                        }
                        className="flex min-h-11 w-full items-center gap-2 rounded-lg px-1 text-left hover:bg-accent/40"
                      >
                        <ChevronDown
                          className={cn(
                            "size-4 shrink-0 text-muted-foreground transition-transform",
                            closed && "-rotate-90",
                          )}
                          aria-hidden
                        />
                        <span
                          className="size-3 shrink-0 rounded-full"
                          style={{ background: g.project.color }}
                          aria-hidden
                        />
                        <span className="line-clamp-2 min-w-0 flex-1 break-words font-semibold">
                          {g.project.name}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium">
                          <span className="rounded-full bg-muted px-2 py-0.5">
                            {g.items.length}
                          </span>
                          {g.urgent > 0 && (
                            <span className={cn("rounded-full px-2 py-0.5", TONE.alert)}>
                              {g.urgent} urgent
                            </span>
                          )}
                          {g.late > 0 && (
                            <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-destructive">
                              {g.late} {g.late === 1 ? "request" : "requests"} overdue
                            </span>
                          )}
                        </span>
                      </button>
                    </h2>
                    {!closed && (
                      <ul className={WIDE_CARDS}>
                        {g.items.map((r) => (
                          <li key={r.id}>{card(r, false)}</li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          ) : (
            <ul className={WIDE_CARDS}>
              {shown.map((r) => (
                <li key={r.id}>{card(r, !projectId)}</li>
              ))}
            </ul>
          )}
        </>
      ) : projectId ? (
        <MaterialReport
          projectId={projectId}
          projectName={projectName ?? ""}
          loader={reportLoader}
        />
      ) : null}

      <MaterialDetail
        requestId={openId}
        onClose={() => openRequest(null)}
        loader={detailLoader}
        me={{
          id: meId,
          canManage: (p) => manageable.includes(p),
          canEdit: (p) => editable.some((x) => x.id === p),
        }}
        onChanged={() => void reload()}
        onEdit={(start, p) => setForm({ start, projectId: p, key: Date.now() })}
        onReorder={(start, p) => {
          openRequest(null);
          setForm({ start, projectId: p, key: Date.now() });
        }}
      />
      {/* Opened from a link (/materials?new=1): show the form's frame straight away while the page wakes up. */}
      {!form && wantsNew && editable.length > 0 && <FormSheetSkeleton title="New material request" />}
      {form && (
        <MaterialForm
          key={form.key}
          open
          onClose={() => setForm(null)}
          projects={editable}
          products={products}
          projectId={form.projectId}
          start={form.start}
          onSaved={() => {
            setTimeout(() => void reload(), 1500); // give the outbox a moment to send it
            if (form.start.quoteDraftId) setTimeout(() => router.refresh(), 2500); // the draft banner goes once it's used
            if (form.start.mode === "edit") void reload();
          }}
        />
      )}
    </div>
  );
}
