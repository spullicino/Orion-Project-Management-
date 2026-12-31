"use client";

import { CalendarPlus, ChevronLeft, ChevronRight, Palmtree, Wrench } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { addDays, type MaintKind } from "@/lib/maintenance";
import { SCHEDULE_VIEWS, bookingTimes, bookingsOn, leaveLabel, shiftDate, viewRange, type ScheduleView as View } from "@/lib/schedule";
import { cn } from "@/lib/utils";
import type { AsPerson, BookTarget, Booking, LeaveMark } from "@/types/aftersales";
import { BookingDetails, BookingRow, bookingTitle } from "./booking-card";
import { BookingDialog } from "./booking-dialog";

/** A maintenance plan falling due on a day (or with no date yet: day = ""). */
export type MaintDue = { key: string; plan_id: string; ticket_id: string | null; day: string; title: string; kind: MaintKind; customer: string; site: string | null; assigned_to: string | null };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmt = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

function rangeLabel(view: View, date: string) {
  if (view === "day") return fmt(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  if (view === "month") return `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
  const { from, to } = viewRange("week", date);
  return `${fmt(from, { day: "numeric", month: "short" })} – ${fmt(to, { day: "numeric", month: "short", year: "numeric" })}`;
}

/**
 * Aftersales → Schedule: booked visits, maintenance falling due and approved leave,
 * by day, week or month, for everyone or one person.
 */
export function ScheduleView({
  view,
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
}: {
  view: View;
  date: string;
  today: string;
  who: string;
  meId: string;
  canWork: boolean;
  /** Has Aftersales: sees booked visits and maintenance. Everyone else sees who is off. */
  aftersales?: boolean;
  notice?: string | null;
  bookings: Booking[];
  leave: LeaveMark[];
  due: MaintDue[];
  undated: MaintDue[];
  people: AsPerson[];
  targets: BookTarget[];
  focus: string | null;
  /** Opened from a link (+ Create → Visit: /schedule?book=1): start on "Book a visit". */
  openBook?: boolean;
  /** With openBook: the maintenance plan to book for (Maintenance → Book visit: ?plan=<id>). */
  bookPlan?: string | null;
  /** Opened from Maintenance → Book visit: Cancel goes back there. */
  returnTo?: string | null;
}) {
  const router = useRouter();
  const [openId, setOpen] = useState<string | null>(focus);
  const open = bookings.find((b) => b.id === openId) ?? null;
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
  const person = who === "me" ? meId : who === "all" ? null : who;
  const href = (p: { view?: View; date?: string; who?: string }) => {
    const q = new URLSearchParams({ view: p.view ?? view, date: p.date ?? date, who: p.who ?? who });
    return `/schedule?${q}`;
  };
  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? leave.find((l) => l.user_id === id)?.name ?? null;

  // What this person (or everyone) sees.
  const mine = useMemo(() => (person ? bookings.filter((b) => b.people.includes(person)) : bookings), [bookings, person]);
  const myDue = useMemo(() => (person ? due.filter((d) => d.assigned_to === person) : due), [due, person]);
  const myLeave = useMemo(() => (person ? leave.filter((l) => l.user_id === person) : leave), [leave, person]);
  const myUndated = person ? undated.filter((d) => d.assigned_to === person) : undated;
  // A plan counts as booked when it (or its job) has a visit booked in what's loaded.
  const booked = (d: MaintDue) => bookings.some((b) => b.status !== "cancelled" && (b.plan_id === d.plan_id || (d.ticket_id && b.ticket_id === d.ticket_id)));
  const targetFor = (d: MaintDue): BookTarget =>
    targets.find((t) => t.key === d.key) ?? { key: d.key, ticket_id: d.ticket_id, plan_id: d.plan_id, label: d.title, sub: [d.customer, d.site].filter(Boolean).join(" · "), customer_email: null, assigned_to: d.assigned_to, kind: "maintenance" };

  const dayBlock = (day: string, compact = false) => {
    const list = bookingsOn(mine, day);
    const offs = myLeave.filter((l) => l.day === day);
    const plans = myDue.filter((d) => d.day === day);
    const empty = !list.length && !offs.length && !plans.length;
    return (
      <div className="grid gap-2">
        {offs.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {offs.map((l) => (
              <span key={l.user_id + l.part} className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2.5 py-1 text-xs font-medium text-violet-900 dark:text-violet-300">
                <Palmtree className="size-3.5" aria-hidden /> {name(l.user_id) ?? "Someone"} · {leaveLabel(l)}
              </span>
            ))}
          </div>
        )}
        {list.map((b) => (
          <BookingRow key={b.id} booking={b} people={people} onOpen={() => setOpen(b.id)} highlight={b.id === focus} />
        ))}
        {plans.map((d) => (
          <div key={d.key + d.day} className="flex items-start gap-3 rounded-lg border border-dashed px-3 py-2.5">
            <Wrench className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
            <Link href={`/aftersales/maintenance/${d.plan_id}`} className="min-w-0 flex-1">
              <span className="block break-words text-sm font-medium">Maintenance due: {d.title}</span>
              <span className="block break-words text-xs text-muted-foreground">{[d.customer, d.site, name(d.assigned_to) ?? "Not given to anyone"].filter(Boolean).join(" · ")}</span>
            </Link>
            {booked(d) ? (
              <span className="shrink-0 rounded-full bg-success/15 px-2 py-1 text-xs font-medium text-success">Booked</span>
            ) : (
              canWork && (
                <Button size="sm" variant="outline" className="shrink-0" onClick={() => setBook({ target: targetFor(d), date: day < today ? today : day })}>
                  Book
                </Button>
              )
            )}
          </div>
        ))}
        {empty && !compact && <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">{aftersales ? "Nothing booked." : "Nobody is off."}</p>}
        {empty && compact && <p className="px-1 text-sm text-muted-foreground">{aftersales ? "Nothing booked" : "Nobody off"}</p>}
      </div>
    );
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Schedule</h1>
          <p className="text-sm text-muted-foreground">{aftersales ? "Booked visits, maintenance due and who is off." : "Who is off — approved leave."}</p>
        </div>
        {canWork && (
          <Button onClick={() => setBook({ date: view === "day" ? date : today })}>
            <CalendarPlus aria-hidden /> Book a visit
          </Button>
        )}
      </div>

      <div className="grid gap-2 md:flex md:flex-wrap md:items-center md:justify-between">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="View">
            {SCHEDULE_VIEWS.map((v) => (
              <Link
                key={v.value}
                href={href({ view: v.value })}
                aria-current={v.value === view ? "page" : undefined}
                className={cn("flex h-10 items-center rounded-md px-3 text-sm font-medium", v.value === view ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {v.label}
              </Link>
            ))}
          </div>
          <NativeSelect aria-label="Whose schedule" value={who} onChange={(e) => router.push(href({ who: e.target.value }))} className="min-w-0 flex-1 md:w-48 md:flex-none">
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
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" asChild>
            <Link href={href({ date: shiftDate(view, date, -1) })} aria-label="Earlier">
              <ChevronLeft aria-hidden />
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href={href({ date: today })}>Today</Link>
          </Button>
          <Button variant="outline" size="icon" asChild>
            <Link href={href({ date: shiftDate(view, date, 1) })} aria-label="Later">
              <ChevronRight aria-hidden />
            </Link>
          </Button>
          <h2 className="ml-2 min-w-0 flex-1 text-base font-semibold">{rangeLabel(view, date)}</h2>
        </div>
      </div>

      {notice && <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{notice}</p>}

      {view === "day" && dayBlock(date)}

      {view === "week" && (
        // Phones: one day under the other. Computers: 2, 3 or 4 day columns (each at least ~350px, so the
        // visit cards stay readable) — Mon–Thu then Fri–Sun on wide screens. A 7-day dispatch board is a later step.
        <div className="@container">
        <div className="grid gap-4 @[40rem]:grid-cols-2 @[40rem]:gap-3 @[64rem]:grid-cols-3 @[88rem]:grid-cols-4">
          {Array.from({ length: 7 }, (_, i) => addDays(viewRange("week", date).from, i)).map((d) => (
            <section key={d} aria-label={fmt(d, { weekday: "long", day: "numeric", month: "long" })} className={cn("grid min-w-0 content-start gap-2 @[40rem]:rounded-xl @[40rem]:border @[40rem]:bg-card @[40rem]:p-2.5", d === today && "@[40rem]:border-primary/50")}>
              <Link href={href({ view: "day", date: d })} className={cn("flex h-8 items-center gap-2 text-sm font-semibold", d === today ? "text-primary" : d < today ? "text-muted-foreground" : "")}>
                {fmt(d, { weekday: "long", day: "numeric", month: "short" })}
                {d === today && <span className="rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">Today</span>}
              </Link>
              {dayBlock(d, true)}
            </section>
          ))}
        </div>
        </div>
      )}

      {view === "month" && <MonthGrid date={date} today={today} bookings={mine} due={myDue} leave={myLeave} dayHref={(d) => href({ view: "day", date: d })} />}

      {myUndated.length > 0 && (
        <details className="rounded-xl border bg-card p-3">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Maintenance with the date to confirm ({myUndated.length})</summary>
          <ul className="mt-2 grid gap-2">
            {myUndated.map((d) => (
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
      )}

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
    </div>
  );
}

function MonthGrid({ date, today, bookings, due, leave, dayHref }: { date: string; today: string; bookings: Booking[]; due: MaintDue[]; leave: LeaveMark[]; dayHref: (d: string) => string }) {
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
        const list = bookingsOn(bookings, d);
        const plans = due.filter((x) => x.day === d);
        const offs = leave.filter((l) => l.day === d);
        return (
          <Link
            key={d}
            href={dayHref(d)}
            aria-label={`${fmt(d, { weekday: "long", day: "numeric", month: "long" })}: ${list.length} booked`}
            className={cn("min-h-16 border-b border-r p-1 hover:bg-accent md:min-h-24", !d.startsWith(month) && "bg-muted/30 text-muted-foreground", d === today && "bg-primary/5")}
          >
            <div className={cn("mb-0.5 text-right", d === today && "font-bold text-primary")}>{Number(d.slice(8))}</div>
            {/* Phones: dots. Wider screens: times and names. */}
            <div className="flex flex-wrap gap-0.5 md:hidden">
              {list.slice(0, 6).map((b) => (
                <span key={b.id} className={cn("size-2 rounded-full", b.plan ? "bg-amber-500" : "bg-primary")} />
              ))}
              {plans.slice(0, 3).map((p) => (
                <span key={p.key} className="size-2 rounded-full border border-amber-600" />
              ))}
              {offs.length > 0 && <span className="size-2 rounded-full bg-violet-500" />}
            </div>
            <div className="hidden gap-0.5 md:grid">
              {list.slice(0, 3).map((b) => (
                <span key={b.id} className={cn("truncate rounded px-1 py-0.5", b.plan ? "bg-amber-500/20" : "bg-primary/10")} title={bookingTitle(b)}>
                  {bookingTimes(b).start} {b.customer?.name ?? bookingTitle(b)}
                </span>
              ))}
              {list.length > 3 && <span className="text-muted-foreground">+{list.length - 3} more</span>}
              {plans.length > 0 && <span className="truncate text-amber-700 dark:text-amber-400">🔧 {plans.length} due</span>}
              {offs.length > 0 && <span className="truncate text-violet-700 dark:text-violet-300">🌴 {offs.length} off</span>}
            </div>
          </Link>
        );
      })}
    </div>
  );
}
