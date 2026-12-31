"use client";

import { AlertTriangle, CalendarClock, CalendarPlus, ChevronLeft, ChevronRight, ListTodo, Loader2, Palmtree, Ticket, Wrench, X } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetClose, SheetContent } from "@/components/ui/sheet";
import { ticketRef } from "@/lib/aftersales";
import {
  BOARD_COOKIE,
  BOARD_TYPES,
  BOARD_VIEWS,
  SLOT_LABEL,
  agendaDays,
  boardItems,
  boardRange,
  byPerson,
  clashing,
  filterItems,
  gapLabel,
  needsSlot,
  onBoardSlots,
  periodLabel,
  rememberedQuery,
  slotKind,
  sortColumns,
  type BoardItem,
  type BoardKind,
  type BoardView,
  type SlotKind,
  type TaskLite,
  type TicketNeed,
} from "@/lib/dispatch";
import { addDays, type MaintKind } from "@/lib/maintenance";
import { bookingTimes, shiftDate, viewRange } from "@/lib/schedule";
import { cn } from "@/lib/utils";
import type { AsPerson, BookTarget, Booking, LeaveMark } from "@/types/aftersales";
import { BookingDetails, bookingTitle } from "./booking-card";
import { BookingDialog } from "./booking-dialog";

/** A maintenance plan falling due on a day (or with no date yet: day = ""). */
export type MaintDue = { key: string; plan_id: string; ticket_id: string | null; day: string; title: string; kind: MaintKind; customer: string; site: string | null; assigned_to: string | null; project_id?: string | null };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmt = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

function rangeLabel(view: BoardView, date: string, today: string) {
  if (view === "next") return `${fmt(today, { weekday: "short", day: "numeric", month: "short" })} – ${fmt(addDays(today, 1), { weekday: "short", day: "numeric", month: "short" })}`;
  if (view === "day") return fmt(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  if (view === "month") return `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
  const { from, to } = viewRange("week", date);
  return `${fmt(from, { day: "numeric", month: "short" })} – ${fmt(to, { day: "numeric", month: "short", year: "numeric" })}`;
}

const KIND: Record<BoardKind, { icon: typeof Wrench; tone: string; label: string }> = {
  visit: { icon: CalendarClock, tone: "text-primary", label: "Visit" },
  maintenance: { icon: Wrench, tone: "text-amber-600", label: "Maintenance due" },
  task: { icon: ListTodo, tone: "text-emerald-600", label: "Task due" },
  leave: { icon: Palmtree, tone: "text-violet-600", label: "Off" },
};

/**
 * The Schedule — a dispatch board. Booked visits, maintenance falling due, dated tasks and who is off,
 * merged in time order: Today & tomorrow (phones' first view), Day (a column per technician on computers),
 * Week (seven columns on computers; days with something on, on phones) and Month. What still needs a slot
 * sits beside it, and clashes are flagged. Opening anything shows it over the board.
 */
export function ScheduleView({
  view: chosen,
  date,
  today,
  who,
  meId,
  canWork,
  aftersales = true,
  notice = null,
  bookings,
  leave,
  due,
  undated,
  people,
  targets,
  focus,
  openBook = false,
  bookPlan = null,
  returnTo = null,
  project = "",
  type = "",
  tasks = [],
  tickets = [],
  projects = [],
  siteProjects = {},
}: {
  /** null: by screen — Today & tomorrow on phones, the Week on computers. */
  view: BoardView | null;
  date: string;
  today: string;
  who: string;
  meId: string;
  canWork: boolean;
  /** Has Aftersales: sees booked visits and maintenance. Everyone sees their tasks and who is off. */
  aftersales?: boolean;
  notice?: string | null;
  bookings: Booking[];
  leave: LeaveMark[];
  due: MaintDue[];
  undated: MaintDue[];
  people: AsPerson[];
  targets: BookTarget[];
  focus: string | null;
  /** Opened from a link (+ Create → Visit: /schedule?book=1): start on "Add visit". */
  openBook?: boolean;
  /** With openBook: the maintenance plan to book for (Maintenance → Book visit: ?plan=<id>). */
  bookPlan?: string | null;
  /** Opened from Maintenance → Book visit: Cancel goes back there. */
  returnTo?: string | null;
  project?: string;
  type?: BoardKind | "";
  tasks?: TaskLite[];
  /** Open tickets with no visit booked. */
  tickets?: TicketNeed[];
  projects?: { id: string; name: string }[];
  /** Site → its project (visits to a project's site show under that project). */
  siteProjects?: Record<string, string>;
}) {
  const router = useRouter();
  const [openId, setOpen] = useState<string | null>(focus);
  const open = bookings.find((b) => b.id === openId) ?? null;
  const [sheet, setSheet] = useState<BoardItem | null>(null);
  const [book, setBook] = useState<{ target?: BookTarget; date: string } | null>(
    // The day in the link (Maintenance: the plan's due date), never one already past.
    openBook && canWork ? { date: date > today ? date : today, target: bookPlan ? targets.find((t) => t.plan_id === bookPlan) : undefined } : null,
  );
  // Drop ?book=1 from the address so going back or refreshing doesn't open it again.
  useEffect(() => {
    if (!openBook) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("book");
    url.searchParams.delete("plan");
    url.searchParams.delete("back");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [openBook]);
  // Remember the view and filters on this device (the date isn't kept: it opens on today).
  useEffect(() => {
    document.cookie = `${BOARD_COOKIE}=${rememberedQuery({ view: chosen, who, project, type })}; path=/; max-age=31536000; samesite=lax`;
  }, [chosen, who, project, type]);

  // Moving between days, views and filters: the board stays (dimmed, "Loading…") until the new one is ready.
  const [pending, startTransition] = useTransition();
  const go = (u: string) => startTransition(() => router.push(u));
  const nav = (u: string) => ({
    href: u,
    onClick: (e: React.MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; // new tab: let the browser
      e.preventDefault();
      go(u);
    },
  });
  const view: BoardView = chosen ?? "week"; // what the arrows move by when by screen (computers show the week)
  const href = (p: { view?: BoardView | null; date?: string; who?: string; project?: string; type?: string }) => {
    const v = p.view === undefined ? chosen : p.view;
    const q = new URLSearchParams();
    if (v) q.set("view", v);
    q.set("date", p.date ?? date);
    q.set("who", p.who ?? who);
    const pr = p.project ?? project;
    const ty = p.type ?? type;
    if (pr) q.set("project", pr);
    if (ty) q.set("type", ty);
    return `/schedule?${q}`;
  };
  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? leave.find((l) => l.user_id === id)?.name ?? null;
  const nameOf = (id: string) => name(id) ?? "Someone";

  // A plan counts as booked when it (or its job) has a visit booked in what's loaded.
  const booked = (d: MaintDue) => bookings.some((b) => b.status !== "cancelled" && (b.plan_id === d.plan_id || (d.ticket_id && b.ticket_id === d.ticket_id)));
  const all = useMemo(
    () =>
      boardItems(
        { bookings, leave, tasks, due: due.map((d) => ({ ...d, booked: booked(d), projectId: d.project_id ?? null })) },
        nameOf,
        (siteId) => (siteId ? (siteProjects[siteId] ?? null) : null),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookings, leave, tasks, due, people, siteProjects],
  );
  const shown = useMemo(() => filterItems(all, { who, project, type }, meId), [all, who, project, type, meId]);
  const person = who === "me" ? meId : who === "all" ? null : who;

  // Needs a slot (by project and type — and for one person, only what's theirs).
  const tray = useMemo(() => {
    const n = needsSlot(filterItems(all, { who: "all", project, type }, meId), type && type !== "visit" ? [] : project ? [] : tickets, bookings);
    return { tickets: person ? n.tickets.filter((t) => t.assigned_to === person) : n.tickets };
  }, [all, project, type, meId, tickets, bookings, person]);
  const clashes = clashing(shown);
  /** Picked out from the rail: matching cards stand out, the rest fade. */
  const [spot, setSpot] = useState<SlotKind | null>(null);
  const [showClashes, setShowClashes] = useState(false);
  const clashOpen = showClashes || clashes.length <= 1;
  const clashPeople = [...new Set(clashes.flatMap((c) => c.people))].map(nameOf);

  const targetFor = (d: MaintDue): BookTarget =>
    targets.find((t) => t.key === d.key) ?? { key: d.key, ticket_id: d.ticket_id, plan_id: d.plan_id, label: d.title, sub: [d.customer, d.site].filter(Boolean).join(" · "), customer_email: null, assigned_to: d.assigned_to, kind: "maintenance" };
  const bookItem = (i: BoardItem) => {
    const d = due.find((x) => x.key === i.planKey);
    if (d) setBook({ target: targetFor(d), date: i.day && i.day > today ? i.day : today });
  };
  const openItem = (i: BoardItem) => (i.bookingId ? setOpen(i.bookingId) : setSheet(i));

  const card = (i: BoardItem, compact = false) => (
    <ItemCard key={i.key} item={i} compact={compact} names={nameOf} focus={!!focus && i.bookingId === focus} spot={spot ? (slotKind(i) === spot ? "match" : "dim") : undefined} onOpen={() => openItem(i)} />
  );

  const agenda = (from: string, to: string) => (
    <ol className="grid gap-3" data-board-agenda>
      {agendaDays(shown, from, to, [today, addDays(today, 1)]).map((row) =>
        "gap" in row ? (
          <li key={`gap-${row.gap.from}`} className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground" data-board-gap>
            {row.gap.from === today && row.gap.to === addDays(today, 1) ? "Nothing on today or tomorrow" : `Nothing on ${row.gap.from === today ? "today" : row.gap.from === addDays(today, 1) ? "tomorrow" : gapLabel(row.gap.from, row.gap.to)}`}
          </li>
        ) : (
          <li key={row.day} className="grid gap-2" data-board-day={row.day}>
            <h3 className={cn("flex items-center gap-2 text-sm font-semibold", row.day === today ? "text-primary" : row.day < today && "text-muted-foreground")}>
              {row.day === today ? "Today" : row.day === addDays(today, 1) ? "Tomorrow" : fmt(row.day, { weekday: "long" })}
              <span className="font-normal text-muted-foreground">{fmt(row.day, { day: "numeric", month: "short" })}</span>
              {row.items.length > 0 && <span className="ml-auto text-xs font-normal text-muted-foreground">{row.items.length}</span>}
            </h3>
            {row.items.length ? (
              <ul className="grid gap-2">{row.items.map((i) => <li key={i.key}>{card(i)}</li>)}</ul>
            ) : (
              <p className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground" data-board-empty-day>
                Nothing on.
              </p>
            )}
          </li>
        ),
      )}
    </ol>
  );

  const weekGrid = (
    // Computers: seven columns, Monday to Sunday — scrolls sideways if the screen is narrow.
    <div className="overflow-x-auto" data-board-week>
      <div className="grid min-w-[44rem] grid-cols-7 gap-1.5">
        {Array.from({ length: 7 }, (_, i) => addDays(viewRange("week", date).from, i)).map((d) => {
          const list = shown.filter((i) => i.day === d);
          const ordered = agendaDays(list, d, d)[0];
          return (
            <section key={d} aria-label={fmt(d, { weekday: "long", day: "numeric", month: "long" })} className={cn("grid min-h-40 min-w-0 content-start gap-1.5 rounded-xl border bg-card p-1.5", d === today && "border-primary/60 bg-primary/5", d < today && "bg-muted/30")}>
              <Link {...nav(href({ view: "day", date: d }))} className={cn("flex h-9 items-center gap-1 rounded-md px-1 text-sm font-semibold hover:bg-accent", d === today ? "text-primary" : d < today && "text-muted-foreground")}>
                {fmt(d, { weekday: "short", day: "numeric" })}
                {d === today && <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">Today</span>}
                {list.length > 0 && <span className="ml-auto text-xs font-normal text-muted-foreground">{list.length}</span>}
              </Link>
              {"items" in ordered ? ordered.items.map((i) => card(i, true)) : <span className="px-1 text-xs text-muted-foreground">—</span>}
            </section>
          );
        })}
      </div>
    </div>
  );

  const team = aftersales ? people.filter((p) => p.level).map((p) => p.id) : [];
  const dayBoard = (
    // Computers, everyone's day: a column per technician (busiest first), "Not given to anyone" first.
    <div className="overflow-x-auto" data-board-people>
      <div className="flex gap-2">
        {sortColumns(byPerson(shown.filter((i) => i.day === date), team), nameOf).map((c) => (
          <section key={c.person ?? "nobody"} aria-label={c.person ? nameOf(c.person) : "Not given to anyone"} className={cn("grid w-60 shrink-0 content-start gap-1.5 rounded-xl border bg-card p-1.5", !c.person && "border-amber-500/60 bg-amber-500/5")} data-board-person={c.person ?? ""}>
            <h3 className="flex h-9 items-center gap-1 px-1 text-sm font-semibold">
              <span className="truncate">{c.person ? nameOf(c.person) : "Not given to anyone"}</span>
              <span className="ml-auto text-xs font-normal text-muted-foreground">{c.items.length || "Free"}</span>
            </h3>
            {c.items.map((i) => card(i, true))}
          </section>
        ))}
      </div>
    </div>
  );

  const board = (() => {
    if (chosen === null)
      return (
        <>
          <div className="md:hidden">{agenda(today, addDays(today, 1))}</div>
          <div className="hidden md:block">{weekGrid}</div>
        </>
      );
    if (view === "next") return agenda(today, addDays(today, 1));
    if (view === "week")
      return (
        <>
          <div className="md:hidden">{agenda(viewRange("week", date).from, viewRange("week", date).to)}</div>
          <div className="hidden md:block">{weekGrid}</div>
        </>
      );
    if (view === "day")
      return who === "all" && aftersales ? (
        <>
          <div className="md:hidden">{agenda(date, date)}</div>
          <div className="hidden md:block">{dayBoard}</div>
        </>
      ) : (
        agenda(date, date)
      );
    const keys = new Set(shown.map((i) => i.key));
    return (
      <MonthGrid
        date={date}
        today={today}
        bookings={bookings.filter((b) => keys.has(`b:${b.id}`))}
        due={due.filter((d) => keys.has(`m:${d.key}:${d.day}`))}
        leave={leave.filter((l) => keys.has(`l:${l.user_id}:${l.day}:${l.part}`))}
        tasks={shown.filter((i) => i.kind === "task")}
        dayLink={(d) => nav(href({ view: "day", date: d }))}
      />
    );
  })();

  const { from, to } = boardRange(view, date, today);
  const showRail = aftersales || who !== "me";
  // By screen: phones count Today & tomorrow, computers the week (what each one shows).
  const periods: { v: BoardView; cls: string }[] = chosen === null ? [{ v: "next", cls: "md:hidden" }, { v: "week", cls: "hidden md:grid" }] : [{ v: view, cls: "" }];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Schedule</h1>
          <p className="text-sm text-muted-foreground">{aftersales ? "Visits, maintenance due, tasks with a date and who is off — in time order." : "Your tasks with a date and who is off."}</p>
        </div>
        {canWork && (
          <div className="grid justify-items-end gap-1">
            <Button onClick={() => setBook({ date: view === "day" ? date : today })} disabled={!targets.length} aria-describedby={targets.length ? undefined : "add-visit-hint"} data-primary-action>
              <CalendarPlus aria-hidden /> Add visit
            </Button>
            {!targets.length && (
              <p id="add-visit-hint" className="max-w-56 text-right text-xs text-muted-foreground">
                Nothing open to book a visit for — open a ticket first.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-2 lg:flex lg:flex-wrap lg:items-center lg:justify-between">
        <div className="flex items-center gap-2 overflow-x-auto">
          <div className="inline-flex shrink-0 rounded-lg border p-0.5" role="group" aria-label="View">
            {BOARD_VIEWS.map((v) => {
              // By screen: phones are on Today & tomorrow, computers on the Week.
              const on = chosen === v.value;
              const auto = chosen === null && (v.value === "next" ? "max-md:bg-primary max-md:text-primary-foreground" : v.value === "week" ? "md:bg-primary md:text-primary-foreground" : "");
              return (
                <Link
                  key={v.value}
                  {...nav(href({ view: v.value }))}
                  aria-current={on ? "page" : undefined}
                  data-board-view={v.value}
                  className={cn("flex h-11 items-center whitespace-nowrap rounded-md px-2.5 text-sm font-medium sm:px-3 md:h-10", on ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground", auto)}
                >
                  {v.label}
                </Link>
              );
            })}
          </div>
        </div>
        <div className={cn("flex items-center gap-1", (view === "next" || chosen === null) && "max-md:hidden", view === "next" && "hidden")}>
          <Button variant="outline" size="icon" className="lg:w-auto lg:px-3" asChild>
            <Link {...nav(href({ date: shiftDate(view === "next" ? "day" : view, date, -1) }))} aria-label="Earlier" title="Earlier">
              <ChevronLeft aria-hidden />
              <span className="hidden lg:inline">Earlier</span>
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link {...nav(href({ date: today }))}>Today</Link>
          </Button>
          <Button variant="outline" size="icon" className="lg:w-auto lg:px-3" asChild>
            <Link {...nav(href({ date: shiftDate(view === "next" ? "day" : view, date, 1) }))} aria-label="Later" title="Later">
              <span className="hidden lg:inline">Later</span>
              <ChevronRight aria-hidden />
            </Link>
          </Button>
          <h2 className="ml-2 min-w-0 flex-1 text-base font-semibold">{rangeLabel(view, date, today)}</h2>
        </div>
      </div>

      {/* Filters — kept in the address and remembered on this device, the same in every view. */}
      <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap" data-board-filters>
        <NativeSelect aria-label="Whose schedule" value={who} onChange={(e) => go(href({ who: e.target.value }))} className="md:w-48">
          <option value="me">My schedule</option>
          <option value="all">Everyone</option>
          {people
            .filter((p) => p.id !== meId)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </NativeSelect>
        <NativeSelect aria-label="Type" value={type} onChange={(e) => go(href({ type: e.target.value }))} className="md:w-48">
          <option value="">Everything</option>
          {BOARD_TYPES.filter((t) => aftersales || t.value === "task" || t.value === "leave").map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </NativeSelect>
        {projects.length > 0 && (
          <NativeSelect aria-label="Project" value={project} onChange={(e) => go(href({ project: e.target.value }))} className="col-span-2 md:w-56">
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        )}
        {(project || type) && (
          <Button variant="ghost" asChild className="col-span-2 md:col-auto">
            <Link {...nav(href({ project: "", type: "" }))}>Clear filters</Link>
          </Button>
        )}
      </div>

      {notice && <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{notice}</p>}

      {clashes.length > 0 && (
        <div role="status" className="grid gap-1.5 rounded-xl border border-destructive/40 bg-destructive/5 p-3" data-board-clashes>
          <div className="flex flex-wrap items-center gap-x-2">
            <p className="flex min-w-0 flex-1 items-center gap-2 text-sm text-destructive">
              <AlertTriangle className="size-4 shrink-0" aria-hidden />
              <span className="font-semibold">{clashes.length === 1 ? "1 visit clashes" : `${clashes.length} visits clash`}</span>
              <span className="truncate">· {clashPeople.join(", ")}</span>
            </p>
            {clashes.length > 1 && (
              <Button variant="ghost" size="sm" className="h-11 text-destructive hover:bg-destructive/10" aria-expanded={clashOpen} onClick={() => setShowClashes((o) => !o)}>
                {clashOpen ? "Hide" : "Show"}
              </Button>
            )}
          </div>
          {clashOpen && <ul className="grid gap-1">
            {clashes.map((c) => (
              <li key={c.key}>
                <button type="button" onClick={() => openItem(c)} className="flex min-h-11 w-full flex-wrap items-center gap-x-2 rounded-lg px-2 text-left text-sm hover:bg-destructive/10">
                  <span className="font-medium">
                    {fmt(c.day, { weekday: "short", day: "numeric", month: "short" })} {c.start}–{c.end} · {c.title}
                  </span>
                  <span className="text-destructive">{c.clashes.join(" · ")}</span>
                </button>
              </li>
            ))}
          </ul>}
        </div>
      )}

      <div className={cn("grid gap-4", showRail && "lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start")}>
        <div className="relative min-w-0">
          {pending && (
            <p role="status" className="sticky top-16 z-10 mx-auto mb-2 flex w-fit items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-sm font-medium shadow-sm" data-board-pending>
              <Loader2 className="size-4 animate-spin" aria-hidden /> Loading…
            </p>
          )}
          {/* Nothing in the whole period: say what, why, and what next (the empty days stay below, to book into). */}
          {!pending && !shown.some((i) => i.day >= from && i.day <= to) &&
            (project || type ? (
              <EmptyState
                kind="filtered"
                size="sm"
                className="mb-3"
                icon={CalendarClock}
                title={`Nothing on with these filters — ${periodLabel(view, date, today)}`}
                description="Other projects or types may have visits, tasks or leave in this period."
                action={{ label: "Clear filters", icon: X, onClick: () => go(href({ project: "", type: "" })) }}
              />
            ) : (
              <EmptyState
                size="sm"
                className="mb-3"
                icon={CalendarClock}
                title={`Nothing on — ${periodLabel(view, date, today)}`}
                description={who === "me" ? "Your visits, tasks with a date and leave show here." : "Visits, maintenance due, tasks with a date and who is off show here."}
                action={canWork && targets.length ? { label: "Add visit", icon: CalendarPlus, onClick: () => setBook({ date: view === "day" ? date : today }) } : undefined}
                secondaryAction={who === "me" && aftersales ? { label: "See everyone", onClick: () => go(href({ who: "all" })) } : undefined}
              />
            ))}
          <div className={cn("transition-opacity", pending && "pointer-events-none opacity-50")} aria-busy={pending} data-board>
            {board}
          </div>
        </div>

        {showRail && (
          <aside className="grid content-start gap-4 rounded-xl border bg-card p-3 lg:sticky lg:top-20" aria-label="Needs a slot" data-board-tray>
            <h2 className="text-base font-semibold">Needs a slot</h2>
            {/* What's on the board already: counted from the board (same filters, same period), never listed twice. */}
            {periods.map(({ v, cls }) => {
              const r = boardRange(v, date, today);
              const counts = onBoardSlots(shown, r.from, r.to);
              const kinds = (Object.keys(counts) as SlotKind[]).filter((k) => counts[k] > 0);
              return (
                <section key={v} className={cn("grid gap-1.5", cls)} data-tray-onboard={v}>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">On the board · {periodLabel(v, date, today)}</h3>
                  {kinds.length ? (
                    <>
                      <ul className="grid gap-1.5">
                        {kinds.map((k) => (
                          <li key={k}>
                            <button
                              type="button"
                              aria-pressed={spot === k}
                              disabled={v === "month"}
                              onClick={() => setSpot((s) => (s === k ? null : k))}
                              className={cn("flex min-h-11 w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-sm hover:bg-accent disabled:hover:bg-transparent", spot === k && "border-amber-500 bg-amber-500/10")}
                              data-tray-count={k}
                            >
                              <span className="w-8 shrink-0 text-right text-base font-semibold tabular-nums">{counts[k]}</span>
                              <span className="min-w-0 flex-1">{SLOT_LABEL[k][counts[k] === 1 ? 0 : 1]}</span>
                              {v !== "month" && <span className="shrink-0 text-xs font-medium text-primary">{spot === k ? "Showing" : "Show"}</span>}
                            </button>
                          </li>
                        ))}
                      </ul>
                      {v !== "month" && <p className="text-xs text-muted-foreground">Select one to pick them out on the board.</p>}
                    </>
                  ) : (
                    <p className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground" data-tray-empty>
                      Nothing waiting for someone{v === "next" ? " today or tomorrow" : v === "day" ? " that day" : v === "month" ? " this month" : " this week"}.
                    </p>
                  )}
                </section>
              );
            })}
            {/* Not on the board: open tickets with no visit at all (whatever the period). */}
            {aftersales && canWork && (
              <section className="grid gap-1.5" data-tray-tickets>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Not on the board · open tickets with no visit{tray.tickets.length > 0 && ` (${tray.tickets.length})`}
                </h3>
                {tray.tickets.length ? (
                  <TraySection items={tray.tickets} more={{ href: "/aftersales", label: "All tickets" }}>
                    {(t) => {
                      const target = targets.find((x) => x.ticket_id === t.id && x.kind === "ticket");
                      return (
                        <TrayRow
                          key={t.id}
                          icon={Ticket}
                          title={`${ticketRef(t.number)} · ${t.subject}`}
                          sub={[t.customer, t.assigned_to ? nameOf(t.assigned_to) : "Not given to anyone"].filter(Boolean).join(" · ")}
                          href={`/aftersales/tickets/${t.number}`}
                          action={target ? { label: "Book", onClick: () => setBook({ target, date: today }) } : undefined}
                        />
                      );
                    }}
                  </TraySection>
                ) : (
                  <p className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground" data-tray-empty>
                    {project || (type && type !== "visit") ? "Tickets aren't shown with this filter." : person ? "None of their open tickets is waiting for a visit." : "Every open ticket has a visit."}
                  </p>
                )}
              </section>
            )}
          </aside>
        )}
      </div>

      {(() => {
        const mine = person ? undated.filter((d) => d.assigned_to === person) : undated;
        if (!mine.length || (type && type !== "maintenance") || project) return null;
        return (
          <details className="rounded-xl border bg-card p-3">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Maintenance with the date to confirm ({mine.length})</summary>
            <ul className="mt-2 grid gap-2">
              {mine.map((d) => (
                <li key={d.key} className="flex items-start gap-3 rounded-lg border border-dashed px-3 py-2.5">
                  <Wrench className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                  <Link href={`/aftersales/maintenance/${d.plan_id}`} className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-medium">{d.title}</span>
                    <span className="block break-words text-xs text-muted-foreground">{[d.customer, d.site, name(d.assigned_to) ?? "Not given to anyone"].filter(Boolean).join(" · ")}</span>
                  </Link>
                  {booked(d) ? (
                    <span className="shrink-0 rounded-full bg-success/15 px-2 py-1 text-xs font-medium text-success">Booked</span>
                  ) : (
                    canWork && (
                      <Button size="sm" variant="outline" className="shrink-0" onClick={() => setBook({ target: targetFor(d), date: today })}>
                        Book
                      </Button>
                    )
                  )}
                </li>
              ))}
            </ul>
          </details>
        );
      })()}

      <p className="sr-only" aria-live="polite">
        {shown.filter((i) => i.day >= from && i.day <= to).length} on the schedule
      </p>

      {book && (
        <BookingDialog
          target={book.target}
          targets={book.target ? undefined : targets}
          people={people}
          defaultDate={book.date}
          defaultPeople={book.target?.assigned_to ? [book.target.assigned_to] : person ? [person] : []}
          onClose={(saved) => {
            setBook(null);
            if (saved !== true && returnTo) router.push(returnTo);
          }}
        />
      )}
      {open && <BookingDetails booking={open} people={people} canWork={canWork} onClose={() => setOpen(null)} />}
      {sheet && <ItemSheet item={sheet} names={nameOf} today={today} canBook={canWork && sheet.kind === "maintenance" && !sheet.booked} onBook={() => { bookItem(sheet); setSheet(null); }} onClose={() => setSheet(null)} />}
    </div>
  );
}

/** One thing on the board: time (or "All day"), what, where, who — and why it clashes. */
function ItemCard({ item: i, compact, names, focus, spot, onOpen }: { item: BoardItem; compact: boolean; names: (id: string) => string; focus: boolean; /** Picked out from the rail. */ spot?: "match" | "dim"; onOpen: () => void }) {
  const k = KIND[i.kind];
  const Icon = k.icon;
  const clash = i.clashes.length > 0;
  const when = i.start ? `${i.start}–${i.end}` : i.kind === "leave" ? "Off" : "Due";
  const who = i.people.length ? i.people.map(names).join(", ") : "Nobody yet";
  return (
    <button
      type="button"
      onClick={onOpen}
      // The whole thing on hover, however narrow the column.
      title={[compact ? when : null, i.title, i.sub, i.kind === "leave" ? null : who].filter(Boolean).join("\n")}
      data-spot={spot}
      data-board-item={i.kind}
      data-clash={clash ? "" : undefined}
      className={cn(
        "flex w-full min-w-0 items-start gap-2 rounded-lg border bg-card text-left hover:bg-accent",
        compact ? "min-h-11 px-2 py-1.5" : "min-h-14 px-3 py-2.5",
        i.kind === "maintenance" && "border-dashed",
        i.kind === "leave" && "border-violet-500/30 bg-violet-500/10",
        i.done && "opacity-60",
        clash && "border-destructive ring-1 ring-destructive",
        focus && "ring-2 ring-primary",
        spot === "match" && "border-amber-500 ring-2 ring-amber-500",
        spot === "dim" && "opacity-35",
      )}
    >
      {!compact && <span className="w-[4.5rem] shrink-0 pt-0.5 text-sm font-semibold tabular-nums">{when}</span>}
      <span className="min-w-0 flex-1">
        {compact && (
          // Week and Day columns: the time on its own line, then up to three lines of title (words kept whole).
          <span className="flex items-center gap-1 text-xs font-semibold tabular-nums text-muted-foreground">
            <Icon className={cn("size-3.5 shrink-0", k.tone)} aria-label={k.label} />
            {i.start ? `${i.start}–${i.end}` : i.kind === "leave" ? "Off" : "Due"}
          </span>
        )}
        <span className="flex items-start gap-1.5">
          {!compact && <Icon className={cn("mt-0.5 size-4 shrink-0", k.tone)} aria-label={k.label} />}
          <span className={cn("break-words font-medium", compact ? "line-clamp-3 text-xs leading-snug" : "line-clamp-2 text-sm")}>{i.title}</span>
        </span>
        {compact && i.sub && <span className="line-clamp-1 break-words text-xs text-muted-foreground">{i.sub}</span>}
        {!compact && i.sub && <span className="block break-words text-sm text-muted-foreground">{i.sub}</span>}
        {i.kind !== "leave" && (
          <span className="block truncate text-xs text-muted-foreground">
            {i.people.length ? i.people.map(names).join(", ") : <span className="text-amber-700 dark:text-amber-400">Nobody yet</span>}
            {i.kind === "maintenance" && (i.booked ? " · Booked" : " · Not booked")}
          </span>
        )}
        {clash && (
          <span className="mt-0.5 flex items-start gap-1 text-xs font-medium text-destructive">
            <AlertTriangle className="mt-px size-3 shrink-0" aria-hidden /> {compact ? "Clash" : i.clashes.join(" · ")}
          </span>
        )}
      </span>
    </button>
  );
}

function TraySection<T>({ title, items, children, more }: { title?: string; items: T[]; children: (x: T) => React.ReactNode; more?: { href: string; label: string } }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const list = all ? items : items.slice(0, 6);
  return (
    <section className="grid gap-1.5">
      {title && (
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {title} ({items.length})
        </h3>
      )}
      <ul className="grid gap-1.5">{list.map((x, n) => <li key={n}>{children(x)}</li>)}</ul>
      {items.length > list.length && (
        <Button variant="ghost" size="sm" className="h-11 justify-start" onClick={() => setAll(true)}>
          Show {items.length - list.length} more
        </Button>
      )}
      {all && more && (
        <Link href={more.href} className="flex h-11 items-center px-2 text-sm text-primary">
          {more.label}
        </Link>
      )}
    </section>
  );
}

function TrayRow({ icon: Icon, title, sub, onOpen, href, action }: { icon: typeof Wrench; title: string; sub: string; onOpen?: () => void; href?: string; action?: { label: string; onClick: () => void } }) {
  const body = (
    <>
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 block break-words text-sm font-medium">{title}</span>
        <span className="block break-words text-xs text-muted-foreground">{sub}</span>
      </span>
    </>
  );
  const cls = "flex min-h-11 min-w-0 flex-1 items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent";
  return (
    <div className="flex items-center gap-1 rounded-lg border">
      {href ? (
        <Link href={href} className={cls}>
          {body}
        </Link>
      ) : (
        <button type="button" onClick={onOpen} className={cls}>
          {body}
        </button>
      )}
      {action && (
        <Button size="sm" variant="outline" className="mr-1 shrink-0" onClick={action.onClick} data-tray-book>
          {action.label}
        </Button>
      )}
    </div>
  );
}

/** A task, maintenance or day off, opened over the board (the board stays as it was). */
function ItemSheet({ item: i, names, today, canBook, onBook, onClose }: { item: BoardItem; names: (id: string) => string; today: string; canBook: boolean; onBook: () => void; onClose: () => void }) {
  const k = KIND[i.kind];
  const Icon = k.icon;
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      {/* Phones: as tall as it needs (not the whole screen). Its own Close, plain to see, top and bottom. */}
      <SheetContent title={i.title} description={k.label} hideClose className="max-md:h-auto max-md:max-h-[92dvh]" data-board-sheet>
        <div className="grid gap-4 overflow-y-auto p-5 pt-4">
          <div className="flex items-start gap-2">
            <Icon className={cn("mt-1 size-5 shrink-0", k.tone)} aria-hidden />
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">{k.label}</p>
              <h2 className="break-words text-lg font-semibold">{i.title}</h2>
            </div>
            <SheetClose asChild>
              <Button variant="outline" size="icon" className="ml-auto size-11 shrink-0" aria-label="Close" data-sheet-close>
                <X className="size-5" aria-hidden />
              </Button>
            </SheetClose>
          </div>
          <dl className="grid gap-2 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">When</dt>
              <dd>
                {fmt(i.day, { weekday: "long", day: "numeric", month: "long" })}
                {i.day < today && i.kind !== "leave" && <span className="ml-1 font-medium text-destructive">(overdue)</span>}
              </dd>
            </div>
            {i.sub && (
              <div>
                <dt className="text-xs text-muted-foreground">{i.kind === "task" ? "Project" : "Client and site"}</dt>
                <dd className="break-words">{i.sub}</dd>
              </div>
            )}
            {i.kind !== "leave" && (
              <div>
                <dt className="text-xs text-muted-foreground">Who</dt>
                <dd>{i.people.length ? i.people.map(names).join(", ") : "Nobody yet"}</dd>
              </div>
            )}
            {i.kind === "maintenance" && (
              <div>
                <dt className="text-xs text-muted-foreground">Visit</dt>
                <dd>{i.booked ? "Booked" : "Not booked yet"}</dd>
              </div>
            )}
          </dl>
          <div className="grid gap-2 sm:flex">
            {canBook && (
              <Button onClick={onBook} className="h-11">
                <CalendarPlus aria-hidden /> Book visit
              </Button>
            )}
            {i.href && (
              <Button variant="outline" asChild className="h-11">
                <Link href={i.href}>{i.kind === "task" ? "Open task" : "Open plan"}</Link>
              </Button>
            )}
            <SheetClose asChild>
              <Button variant="ghost" className="h-11 sm:ml-auto">
                Close
              </Button>
            </SheetClose>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function MonthGrid({ date, today, bookings, due, leave, tasks, dayLink }: { date: string; today: string; bookings: Booking[]; due: MaintDue[]; leave: LeaveMark[]; tasks: BoardItem[]; dayLink: (d: string) => { href: string; onClick: (e: React.MouseEvent) => void } }) {
  const { from } = viewRange("month", date);
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  const month = date.slice(0, 7);
  return (
    <div className="grid grid-cols-7 overflow-hidden rounded-xl border text-xs">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
        <div key={d} className="border-b bg-muted/50 p-1 text-center font-semibold text-muted-foreground">
          {d}
        </div>
      ))}
      {days.map((d) => {
        const list = bookings.filter((b) => bookingTimes(b).day === d).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
        const plans = due.filter((x) => x.day === d);
        const offs = leave.filter((l) => l.day === d);
        const dueTasks = tasks.filter((t) => t.day === d);
        return (
          <Link
            key={d}
            {...dayLink(d)}
            aria-label={[`${fmt(d, { weekday: "long", day: "numeric", month: "long" })}: ${list.length} booked`, plans.length && `${plans.length} maintenance due`, dueTasks.length && `${dueTasks.length} task${dueTasks.length > 1 ? "s" : ""} due`, offs.length && `${offs.length} off`].filter(Boolean).join(", ")}
            className={cn("min-h-16 border-b border-r p-1 hover:bg-accent md:min-h-24", !d.startsWith(month) && "bg-muted/30 text-muted-foreground", d === today && "bg-primary/5")}
          >
            <div className={cn("mb-0.5 text-right", d === today && "font-bold text-primary")}>{Number(d.slice(8))}</div>
            {/* Phones: a symbol and a number for each kind (never colour alone). Wider screens: times and names. */}
            <div className="flex flex-wrap gap-x-1 text-xs font-semibold leading-tight md:hidden" aria-hidden>
              {list.length > 0 && <span className="text-primary">●{list.length}</span>}
              {plans.length > 0 && <span className="text-amber-700 dark:text-amber-400">🔧{plans.length}</span>}
              {dueTasks.length > 0 && <span className="text-emerald-700 dark:text-emerald-400">✓{dueTasks.length}</span>}
              {offs.length > 0 && <span className="text-violet-700 dark:text-violet-300">Off{offs.length > 1 ? ` ${offs.length}` : ""}</span>}
            </div>
            <div className="hidden gap-0.5 md:grid">
              {list.slice(0, 3).map((b) => (
                <span key={b.id} className={cn("truncate rounded px-1 py-0.5", b.plan ? "bg-amber-500/20" : "bg-primary/10")} title={bookingTitle(b)}>
                  {bookingTimes(b).start} {b.customer?.name ?? bookingTitle(b)}
                </span>
              ))}
              {list.length > 3 && <span className="text-muted-foreground">+{list.length - 3} more</span>}
              {plans.length > 0 && <span className="truncate text-amber-700 dark:text-amber-400">🔧 {plans.length} due</span>}
              {dueTasks.length > 0 && <span className="truncate text-emerald-700 dark:text-emerald-400">✓ {dueTasks.length} task{dueTasks.length > 1 ? "s" : ""} due</span>}
              {offs.length > 0 && <span className="truncate text-violet-700 dark:text-violet-300">🌴 {offs.length} off</span>}
            </div>
          </Link>
        );
      })}
    </div>
  );
}
