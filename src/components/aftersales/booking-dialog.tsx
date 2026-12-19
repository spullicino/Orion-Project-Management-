"use client";

import { Car, Check, Loader2, Mail, Monitor, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { saveBooking } from "@/app/(app)/aftersales/schedule-actions";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { DURATIONS, bookingTimes, durationLabel } from "@/lib/schedule";
import { quarterHours } from "@/lib/time-options";
import { cn } from "@/lib/utils";
import type { AsPerson, BookTarget, Booking } from "@/types/aftersales";

const TIMES = quarterHours(6, 22);
const chip = "inline-flex h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-medium";

/**
 * Book a visit (on a ticket or maintenance plan), or move / change a booked one.
 * `target` fixes what it's for (ticket or plan page); otherwise `targets` lets you choose.
 */
export function BookingDialog({
  booking,
  target,
  targets,
  people,
  defaultDate,
  defaultPeople,
  onClose,
}: {
  booking?: Booking;
  target?: BookTarget;
  targets?: BookTarget[];
  people: AsPerson[];
  defaultDate: string;
  defaultPeople?: string[];
  onClose: () => void;
}) {
  const router = useRouter();
  const was = booking ? bookingTimes(booking) : null;
  const [chosen, setChosen] = useState<BookTarget | null>(target ?? null);
  const [q, setQ] = useState("");
  const [date, setDate] = useState(was?.day ?? defaultDate);
  const [time, setTime] = useState(was?.start ?? "09:00");
  const [minutes, setMinutes] = useState(was?.minutes ?? 60);
  const [who, setWho] = useState<string[]>(booking?.people ?? defaultPeople ?? (target?.assigned_to ? [target.assigned_to] : []));
  const [mode, setMode] = useState<"onsite" | "remote">(booking?.mode ?? "onsite");
  const [note, setNote] = useState(booking?.note ?? "");
  const email = booking ? booking.customer_email : chosen?.customer_email ?? null;
  const [sendEmail, setSendEmail] = useState(!!email);
  const [busy, setBusy] = useState(false);

  const moved = !!was && (was.day !== date || was.start !== time);
  const showEmail = !!email && (!booking || moved);
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (targets ?? []).filter((t) => words.every((w) => `${t.label} ${t.sub}`.toLowerCase().includes(w))).slice(0, 40);
  }, [q, targets]);
  const minuteChoices = DURATIONS.some((d) => d.min === minutes) ? DURATIONS : [...DURATIONS, { min: minutes, label: durationLabel(minutes) }].sort((a, b) => a.min - b.min);

  const pick = (t: BookTarget) => {
    setChosen(t);
    setSendEmail(!!t.customer_email);
    if (!who.length && t.assigned_to) setWho([t.assigned_to]);
  };

  async function save() {
    const about = booking ?? chosen;
    if (!about) return void toast.error("Choose a ticket or maintenance plan");
    setBusy(true);
    const res = await saveBooking({
      id: booking?.id ?? crypto.randomUUID(),
      ticket_id: about.ticket_id,
      plan_id: about.plan_id,
      date,
      time,
      minutes,
      people: who,
      mode,
      note,
      email: showEmail && sendEmail,
    });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    const d = res.data!;
    toast.success(booking ? (moved ? "Visit moved" : "Booking saved") : "Visit booked", {
      description: d.emailedTo ? `Customer emailed at ${d.emailedTo}` : undefined,
    });
    if (d.emailError) toast.error(`Customer not emailed: ${d.emailError}`);
    for (const w of d.warnings) toast.warning(w);
    router.refresh();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={booking ? "Change booking" : "Book a visit"} description={booking ? undefined : "Choose when, and who is going. They're told straight away and reminded the day before."}>
        <div className="grid gap-4">
          {booking || chosen ? (
            <div className="flex items-start justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2">
              <span className="min-w-0">
                <span className="block break-words font-medium">{booking ? (booking.ticket ? `OGT-${booking.ticket.number} · ${booking.ticket.subject}` : booking.plan?.title) : chosen!.label}</span>
                <span className="block break-words text-sm text-muted-foreground">
                  {booking ? [booking.customer?.name, booking.site?.name].filter(Boolean).join(" · ") : chosen!.sub}
                </span>
              </span>
              {!booking && !target && (
                <Button variant="ghost" size="sm" onClick={() => setChosen(null)}>
                  Change
                </Button>
              )}
            </div>
          ) : (
            <div className="grid gap-2">
              <Label htmlFor="book-search">Ticket or maintenance plan</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input id="book-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Number, subject, customer…" className="pl-9" autoComplete="off" />
              </div>
              <ul className="grid max-h-60 divide-y overflow-y-auto rounded-lg border">
                {found.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">Nothing found.</li>}
                {found.map((t) => (
                  <li key={t.key}>
                    <button type="button" onClick={() => pick(t)} className="grid min-h-12 w-full gap-0.5 px-3 py-2 text-left hover:bg-accent">
                      <span className="break-words text-sm font-medium">
                        {t.kind === "maintenance" && <span className="mr-1 rounded bg-primary/10 px-1 text-xs text-primary">Maintenance</span>}
                        {t.label}
                      </span>
                      {t.sub && <span className="break-words text-xs text-muted-foreground">{t.sub}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="book-date">Date</Label>
              <DateInput id="book-date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="book-time">Time</Label>
              <NativeSelect id="book-time" value={time} onChange={(e) => setTime(e.target.value)}>
                {!TIMES.includes(time) && <option value={time}>{time}</option>}
                {TIMES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">How long</legend>
            <div className="flex flex-wrap gap-2">
              {minuteChoices.map((d) => (
                <button key={d.min} type="button" aria-pressed={minutes === d.min} onClick={() => setMinutes(d.min)} className={cn(chip, minutes === d.min ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}>
                  {d.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Who is going</legend>
            <div className="flex flex-wrap gap-2">
              {people.map((p) => {
                const on = who.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setWho(on ? who.filter((x) => x !== p.id) : [...who, p.id])}
                    className={cn(chip, on ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent")}
                  >
                    {on && <Check className="size-4" aria-hidden />} {p.name}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Type</legend>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["onsite", "On site", Car],
                  ["remote", "Remote", Monitor],
                ] as const
              ).map(([m, label, Icon]) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={cn(chip, "justify-center rounded-lg", mode === m ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent")}>
                  <Icon className="size-4" aria-hidden /> {label}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-2">
            <Label htmlFor="book-note">Note for the technician (optional)</Label>
            <Textarea id="book-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="e.g. Ask for Mario at reception, bring a ladder" />
          </div>

          {showEmail && (
            <label className="flex min-h-11 items-start gap-3 rounded-lg border px-3 py-2.5 text-sm">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 font-medium">
                  <Mail className="size-4" aria-hidden /> {booking ? "Email the customer the new time" : "Email the customer to confirm"}
                </span>
                <span className="block break-all text-muted-foreground">{email}</span>
              </span>
            </label>
          )}
          {!email && (booking || chosen) && <p className="text-sm text-muted-foreground">No customer email on file, so the customer isn&apos;t emailed.</p>}

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy || (!booking && !chosen)}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} {booking ? "Save" : "Book visit"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
