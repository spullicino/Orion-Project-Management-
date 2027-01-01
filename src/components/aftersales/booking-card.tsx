"use client";

import { Ban, Briefcase, Car, CheckCircle2, Loader2, Mail, MapPin, Monitor, Pencil, Play, Wrench, Move as MoveIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { cancelBooking, emailBooking, startBooking } from "@/app/(app)/aftersales/schedule-actions";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ticketRef } from "@/lib/aftersales";
import { bookingTimes, durationLabel } from "@/lib/schedule";
import { cn } from "@/lib/utils";
import type { AsPerson, Booking } from "@/types/aftersales";
import { BookingDialog } from "./booking-dialog";

const mapsLink = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
const longDay = (day: string) => new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

export const bookingTitle = (b: Booking) => (b.ticket ? `${ticketRef(b.ticket.number)} · ${b.plan?.title ?? b.ticket.subject}` : (b.plan?.title ?? "Visit"));

export function personNames(ids: string[], people: AsPerson[]) {
  return ids.map((id) => people.find((p) => p.id === id)?.name ?? "Someone");
}

/** One booking in a list: time, what, where, who. */
export function BookingRow({ booking: b, people, onOpen, showDay, highlight }: { booking: Booking; people: AsPerson[]; onOpen: () => void; showDay?: boolean; highlight?: boolean }) {
  const t = bookingTimes(b);
  const Icon = b.mode === "remote" ? Monitor : b.plan ? Wrench : Car;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full min-w-0 items-start gap-3 rounded-lg border bg-card px-3 py-2.5 text-left hover:bg-accent",
        b.status === "done" && "opacity-70",
        highlight && "ring-2 ring-primary",
      )}
    >
      <span className="grid w-12 shrink-0 text-sm tabular-nums">
        <span className="font-semibold">{t.start}</span>
        <span className="text-xs text-muted-foreground">{t.end}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start gap-1.5">
          <Icon className={cn("mt-0.5 size-4 shrink-0", b.plan ? "text-amber-600" : "text-primary")} aria-hidden />
          <span className="line-clamp-2 break-words font-medium [overflow-wrap:anywhere]">{bookingTitle(b)}</span>
        </span>
        <span className="block break-words text-sm text-muted-foreground">
          {[showDay ? longDay(t.day) : null, b.customer?.name, b.mode === "remote" ? "Remote" : b.site?.name].filter(Boolean).join(" · ")}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs">
          {b.people.length ? (
            personNames(b.people, people).map((n) => (
              <span key={n} className="rounded-full bg-muted px-2 py-0.5 font-medium">
                {n}
              </span>
            ))
          ) : (
            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-medium text-amber-900 dark:text-amber-300">Nobody yet</span>
          )}
          {b.status === "done" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 font-medium text-success">
              <CheckCircle2 className="size-3" aria-hidden /> Started
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

/** A booking opened: details, Start visit, Change, Cancel. */
export function BookingDetails({ booking: b, people, canWork, onClose, onMove }: { booking: Booking; people: AsPerson[]; canWork: boolean; onClose: () => void; /** Schedule: Move / Assign (person, date, time). */ onMove?: () => void }) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const t = bookingTimes(b);
  const where = b.site ? [b.site.name, b.site.address].filter(Boolean).join(", ") : null;

  if (editing) return <BookingDialog booking={b} people={people} defaultDate={t.day} onClose={() => setEditing(false)} />;

  async function start() {
    if (!navigator.onLine) return void toast.error("Starting a visit needs signal — once it's open, the timer and notes work without it.");
    setBusy("start");
    const res = await startBooking(b.id);
    setBusy(null);
    if (!res.ok) return void toast.error(res.error);
    router.push(`/aftersales/tickets/${res.data!.ticketNumber}/visits/${res.data!.visitId}`);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={bookingTitle(b)} description={`${longDay(t.day)} · ${t.start}–${t.end} (${durationLabel(t.minutes)})`}>
        <div className="grid gap-3 text-sm">
          <dl className="grid gap-2">
            {b.customer && (
              <div>
                <dt className="text-xs text-muted-foreground">Client</dt>
                <dd className="font-medium">{b.customer.name}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-muted-foreground">{b.mode === "remote" ? "Type" : "Where"}</dt>
              <dd className="flex items-start gap-1.5">
                {b.mode === "remote" ? (
                  <>
                    <Monitor className="mt-0.5 size-4 shrink-0" aria-hidden /> Remote support
                  </>
                ) : where ? (
                  <a href={mapsLink(where)} target="_blank" rel="noreferrer" className="inline-flex items-start gap-1.5 text-primary underline-offset-2 hover:underline">
                    <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> <span className="break-words">{where}</span>
                  </a>
                ) : (
                  <>
                    <Car className="mt-0.5 size-4 shrink-0" aria-hidden /> On site
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Who is going</dt>
              <dd>{b.people.length ? personNames(b.people, people).join(", ") : "Nobody yet"}</dd>
            </div>
            {b.note && (
              <div>
                <dt className="text-xs text-muted-foreground">Note</dt>
                <dd className="whitespace-pre-wrap break-words">{b.note}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-muted-foreground">Client email</dt>
              <dd className="break-words">
                {b.emailed_at ? `Sent to ${b.email_to}` : b.email_error ? `Not sent: ${b.email_error}` : b.customer_email ? "Not sent" : "No email address on file"}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-2">
            {canWork && b.status === "booked" && (
              <Button onClick={start} disabled={!!busy}>
                {busy === "start" ? <Loader2 className="animate-spin" aria-hidden /> : <Play aria-hidden />} Start visit
              </Button>
            )}
            {b.status === "done" && b.visit_id && b.ticket && (
              <Button asChild>
                <Link href={`/aftersales/tickets/${b.ticket.number}/visits/${b.visit_id}`}>
                  <CheckCircle2 aria-hidden /> Open visit
                </Link>
              </Button>
            )}
            {b.ticket ? (
              <Button variant="outline" asChild>
                <Link href={`/aftersales/tickets/${b.ticket.number}`}>
                  <Briefcase aria-hidden /> Ticket {ticketRef(b.ticket.number)}
                </Link>
              </Button>
            ) : (
              b.plan && (
                <Button variant="outline" asChild>
                  <Link href={`/aftersales/maintenance/${b.plan.id}`}>
                    <Wrench aria-hidden /> Plan
                  </Link>
                </Button>
              )
            )}
            {canWork && b.status === "booked" && (
              <>
                {onMove && (
                  <Button variant="outline" onClick={onMove} disabled={!!busy} data-move-assign>
                    <MoveIcon aria-hidden /> Move / Assign
                  </Button>
                )}
                <Button variant="outline" onClick={() => setEditing(true)} disabled={!!busy}>
                  <Pencil aria-hidden /> Change / move
                </Button>
                {b.customer_email && !b.emailed_at && (
                  <Button
                    variant="outline"
                    disabled={!!busy}
                    onClick={async () => {
                      setBusy("email");
                      const res = await emailBooking(b.id);
                      setBusy(null);
                      if (!res.ok) return void toast.error(res.error);
                      toast.success(`Customer emailed at ${res.data!.to}`);
                      router.refresh();
                    }}
                  >
                    {busy === "email" ? <Loader2 className="animate-spin" aria-hidden /> : <Mail aria-hidden />} Email customer
                  </Button>
                )}
                <Button
                  variant="ghost"
                  className="text-destructive"
                  disabled={!!busy}
                  onClick={async () => {
                    if (!(await confirm("Cancel this visit?", { body: "The technicians on it are told. The customer isn't emailed.", confirmLabel: "Cancel visit", cancelLabel: "Keep it" }))) return;
                    setBusy("cancel");
                    const res = await cancelBooking(b.id);
                    setBusy(null);
                    if (!res.ok) return void toast.error(res.error);
                    toast.success("Visit cancelled");
                    router.refresh();
                    onClose();
                  }}
                >
                  <Ban aria-hidden /> Cancel visit
                </Button>
              </>
            )}
          </div>
        </div>
        {dialog}
      </DialogContent>
    </Dialog>
  );
}
