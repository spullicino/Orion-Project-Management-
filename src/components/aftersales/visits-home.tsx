"use client";

import { CalendarDays, CalendarPlus, CheckCircle2, CircleDot, Monitor, Car } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ticketRef } from "@/lib/aftersales";
import { TICKET_MEANS, VISIT_MEANS, visitBuckets } from "@/lib/aftersales-model";
import { cn } from "@/lib/utils";

const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(iso));
import type { AsPerson, Booking } from "@/types/aftersales";
import { BookingDetails, BookingRow } from "./booking-card";

export type RecentVisitRow = {
  id: string;
  number: number;
  status: "open" | "signed";
  mode: "onsite" | "remote";
  created_at: string;
  signed_at: string | null;
  people: string[];
  ticket: { number: number; subject: string };
  customer: string | null;
  site: string | null;
};

/** Aftersales → Visits: booked (today, coming up, not started) and done in the last two weeks. */
export function VisitsHome({
  today,
  bookings,
  needsUpdate,
  recent,
  people,
  meId,
  canWork,
}: {
  today: string;
  bookings: Booking[];
  needsUpdate: boolean;
  recent: RecentVisitRow[];
  people: AsPerson[];
  meId: string;
  canWork: boolean;
}) {
  const [mine, setMine] = useState(false);
  const [openId, setOpen] = useState<string | null>(null);
  const meName = people.find((p) => p.id === meId)?.name;
  const shown = mine ? bookings.filter((b) => b.people.includes(meId)) : bookings;
  const b = visitBuckets(shown, today);
  const done = mine ? recent.filter((v) => meName && v.people.includes(meName)) : recent;
  const open = bookings.find((x) => x.id === openId) ?? null;

  const list = (rows: Booking[], showDay: boolean) => (
    <ul className="grid gap-2 @[56rem]:grid-cols-2">
      {rows.map((x) => (
        <li key={x.id}>
          <BookingRow booking={x} people={people} showDay={showDay} onOpen={() => setOpen(x.id)} />
        </li>
      ))}
    </ul>
  );
  const section = (id: string, title: string, rows: Booking[], empty: string, showDay = true, note?: string) => (
    <section aria-labelledby={id} className="grid gap-2" data-visits-section={id}>
      <h2 id={id} className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {title} <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{rows.length}</span>
      </h2>
      {note && rows.length > 0 && <p className="text-sm text-muted-foreground">{note}</p>}
      {rows.length ? list(rows, showDay) : <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">{empty}</p>}
    </section>
  );

  return (
    <div className="@container grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Visits</h1>
          <p className="mt-1 max-w-2xl text-muted-foreground">
            {VISIT_MEANS} {TICKET_MEANS}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/schedule">
              <CalendarDays aria-hidden /> Calendar
            </Link>
          </Button>
          {canWork && !needsUpdate && (
            <Button asChild>
              <Link href="/schedule?book=1" data-visits-book>
                <CalendarPlus aria-hidden /> Book a visit
              </Link>
            </Button>
          )}
        </div>
      </div>

      {needsUpdate && <p className="rounded-xl border border-dashed p-3 text-sm">Booked visits need database update 0066 — an administrator runs it once in Supabase → SQL Editor.</p>}

      <div className="flex w-full max-w-xs rounded-lg border p-0.5" role="group" aria-label="Whose visits">
        {[false, true].map((m) => (
          <button
            key={String(m)}
            type="button"
            aria-pressed={mine === m}
            onClick={() => setMine(m)}
            className={cn("flex h-10 flex-1 items-center justify-center rounded-md text-sm font-medium", mine === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent")}
          >
            {m ? "Mine" : "Everyone"}
          </button>
        ))}
      </div>

      {section("v-today", "Today", b.today, "No visits booked today.", false)}
      {section("v-upcoming", "Coming up · next 30 days", b.upcoming, "Nothing booked yet. Book a visit from a ticket, a maintenance plan, or here.")}
      {b.missed.length > 0 && section("v-missed", "Booked but not started", b.missed, "", true, "These were booked for an earlier day and no visit was started. Open one to start it late, change the time or cancel it.")}

      <section aria-labelledby="v-done" className="grid gap-2" data-visits-section="v-done">
        <h2 id="v-done" className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Done · last 14 days <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{done.length}</span>
        </h2>
        {done.length ? (
          <ul className="grid divide-y overflow-hidden rounded-xl border bg-card">
            {done.map((v) => (
              <li key={v.id}>
                <Link href={`/aftersales/tickets/${v.ticket.number}/visits/${v.id}`} className="flex min-h-11 items-start gap-3 p-3 hover:bg-accent/50">
                  {v.mode === "remote" ? <Monitor className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> : <Car className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />}
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium">
                      Visit {v.number} · {ticketRef(v.ticket.number)} {v.ticket.subject}
                    </span>
                    <span className="block break-words text-sm text-muted-foreground">
                      {[when(v.created_at), v.customer, v.mode === "remote" ? "Remote" : v.site, v.people.join(", ") || null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {v.status === "signed" ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-xs font-semibold text-success">
                      <CheckCircle2 className="size-3" aria-hidden /> Signed off
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:text-amber-300">
                      <CircleDot className="size-3" aria-hidden /> Not signed off
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">No visits recorded in the last 14 days.</p>
        )}
      </section>

      {open && <BookingDetails booking={open} people={people} canWork={canWork} onClose={() => setOpen(null)} />}
    </div>
  );
}
