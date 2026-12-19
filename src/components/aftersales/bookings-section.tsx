"use client";

import { CalendarClock, CalendarPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { AsPerson, BookTarget, Booking } from "@/types/aftersales";
import { BookingDetails, BookingRow } from "./booking-card";
import { BookingDialog } from "./booking-dialog";

/** Booked visits on a ticket or maintenance plan, with "Book a visit". */
export function BookingsSection({
  target,
  bookings,
  people,
  canWork,
  today,
}: {
  target: BookTarget;
  bookings: Booking[];
  people: AsPerson[];
  canWork: boolean;
  today: string;
}) {
  const [booking, setBooking] = useState(false);
  const [openId, setOpen] = useState<string | null>(null);
  const open = bookings.find((b) => b.id === openId) ?? null;
  if (!canWork && !bookings.length) return null;
  return (
    <section className="grid gap-2 rounded-xl border bg-card p-3" aria-label="Booked visits">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <CalendarClock className="size-4 text-primary" aria-hidden /> Booked visits ({bookings.length})
        </h2>
        {canWork && (
          <Button size="sm" variant="outline" onClick={() => setBooking(true)}>
            <CalendarPlus aria-hidden /> Book a visit
          </Button>
        )}
      </div>
      {bookings.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Agreed a time with the customer? Book it, so it shows on the <Link href="/aftersales/schedule" className="text-primary underline-offset-2 hover:underline">Schedule</Link> and the technician is reminded the day before.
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
