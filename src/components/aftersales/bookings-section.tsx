"use client";

import { CalendarClock, CalendarPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { AsPerson, BookTarget, Booking } from "@/types/aftersales";
import { BookingDetails, BookingRow } from "./booking-card";
import { BookingDialog } from "./booking-dialog";

/** Opens "Schedule visit" on the page's Visits section (the ticket header's button). */
export const SCHEDULE_VISIT_EVENT = "orion:schedule-visit";

/**
 * Booked visits on a ticket or maintenance plan, with "Book a visit". On a ticket (`primary`) it's the
 * first thing to do: a solid "Schedule visit", also opened from the header (SCHEDULE_VISIT_EVENT).
 */
export function BookingsSection({
  target,
  bookings,
  people,
  canWork,
  today,
  primary = false,
  embedded = false,
  inHeader = false,
}: {
  target: BookTarget;
  bookings: Booking[];
  people: AsPerson[];
  canWork: boolean;
  today: string;
  primary?: boolean;
  /** Inside a Visits card: no border of its own. */
  embedded?: boolean;
  /** The ticket header has Schedule visit on computers: this one is then for phones only (one button per screen). */
  inHeader?: boolean;
}) {
  const [booking, setBooking] = useState(false);
  useEffect(() => {
    if (!primary || !canWork) return;
    const open = () => setBooking(true);
    window.addEventListener(SCHEDULE_VISIT_EVENT, open);
    return () => window.removeEventListener(SCHEDULE_VISIT_EVENT, open);
  }, [primary, canWork]);
  const [openId, setOpen] = useState<string | null>(null);
  const open = bookings.find((b) => b.id === openId) ?? null;
  if (!canWork && !bookings.length) return null;
  return (
    <section className={cn("grid gap-2", !embedded && "rounded-xl border bg-card p-3")} aria-label="Booked visits">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <CalendarClock className="size-4 text-primary" aria-hidden /> {primary ? "Booked" : "Booked visits"} ({bookings.length})
        </h2>
        {canWork && (
          <Button variant={primary ? "default" : "outline"} className={cn(primary && "h-11", inHeader && "md:hidden")} size={primary ? undefined : "sm"} onClick={() => setBooking(true)} data-schedule-visit>
            <CalendarPlus aria-hidden /> {primary ? "Schedule visit" : "Book a visit"}
          </Button>
        )}
      </div>
      {bookings.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Agreed a time with the customer? Book it, so it shows on the <Link href="/schedule" className="text-primary underline-offset-2 hover:underline">Schedule</Link> and the technician is reminded the day before.
        </p>
      ) : (
        <div className="grid gap-2">
          {bookings.map((b) => (
            <BookingRow key={b.id} booking={b} people={people} onOpen={() => setOpen(b.id)} showDay />
          ))}
        </div>
      )}
      {booking && <BookingDialog target={target} people={people} defaultDate={today} onClose={() => setBooking(false)} />}
      {open && <BookingDetails booking={open} people={people} canWork={canWork} onClose={() => setOpen(null)} />}
    </section>
  );
}
