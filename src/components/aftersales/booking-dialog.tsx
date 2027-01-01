"use client";

import { CalendarClock, Car, Mail, Monitor, Ticket, UserRound, Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { saveBooking } from "@/app/(app)/aftersales/schedule-actions";
import { Field, MoreOptions, useDirty, useValidation } from "@/components/forms/field";
import { FormSheet, SheetCancel, SheetSubmit } from "@/components/forms/form-sheet";
import { QuickDate } from "@/components/forms/quick-date";
import { MultiSearchPicker, SearchPicker, type PickItem } from "@/components/forms/search-picker";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { DURATIONS, bookingTimes, durationLabel } from "@/lib/schedule";
import { quarterHours } from "@/lib/time-options";
import { pushRecent } from "@/lib/recents";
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
  defaultTime,
  onClose,
}: {
  booking?: Booking;
  target?: BookTarget;
  targets?: BookTarget[];
  people: AsPerson[];
  defaultDate: string;
  defaultPeople?: string[];
  /** Dropped on a time on the Schedule. */
  defaultTime?: string | null;
  /** saved: true once booked or changed (not on Cancel). */
  onClose: (saved?: boolean) => void;
}) {
  const router = useRouter();
  const was = booking ? bookingTimes(booking) : null;
  const [chosen, setChosen] = useState<BookTarget | null>(target ?? null);
  const [date, setDate] = useState(was?.day ?? defaultDate);
  const [time, setTime] = useState(was?.start ?? defaultTime ?? "09:00");
  const [minutes, setMinutes] = useState(was?.minutes ?? 60);
  const [who, setWho] = useState<string[]>(booking?.people ?? defaultPeople ?? (target?.assigned_to ? [target.assigned_to] : []));
  const [mode, setMode] = useState<"onsite" | "remote">(booking?.mode ?? "onsite");
  const [note, setNote] = useState(booking?.note ?? "");
  const email = booking ? booking.customer_email : chosen?.customer_email ?? null;
  const [sendEmail, setSendEmail] = useState(!!email);
  const [busy, setBusy] = useState(false);

  const moved = !!was && (was.day !== date || was.start !== time);
  const showEmail = !!email && (!booking || moved);
  const targetItems: PickItem[] = (targets ?? []).map((t) => ({ id: t.key, label: t.label, sub: [t.kind === "maintenance" ? "Maintenance" : null, t.sub].filter(Boolean).join(" · "), icon: t.kind === "maintenance" ? Wrench : Ticket }));
  const peopleItems: PickItem[] = people.map((p) => ({ id: p.id, label: p.name, person: true }));
  const errors: Record<string, string> = {};
  if (!booking && !chosen) errors.target = "Choose a ticket or maintenance plan";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.date = "Choose a date";
  const v = useValidation(errors);
  const dirty = useDirty({ chosen: chosen?.key ?? null, date, time, minutes, who, mode, note, sendEmail });
  const minuteChoices = DURATIONS.some((d) => d.min === minutes) ? DURATIONS : [...DURATIONS, { min: minutes, label: durationLabel(minutes) }].sort((a, b) => a.min - b.min);

  const pick = (t: BookTarget) => {
    setChosen(t);
    setSendEmail(!!t.customer_email);
    if (!who.length && t.assigned_to) setWho([t.assigned_to]);
  };

  const [formError, setFormError] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const about = booking ?? chosen;
    if (!v.check() || !about) return;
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
    // Nothing chosen is lost: the reason shows above the buttons.
    if (!res.ok) return setFormError(res.error);
    if (who.length) pushRecent("people", who);
    const d = res.data!;
    toast.success(booking ? (moved ? "Visit moved" : "Booking saved") : "Visit booked", {
      description: d.emailedTo ? `Customer emailed at ${d.emailedTo}` : undefined,
    });
    if (d.emailError) toast.error(`Customer not emailed: ${d.emailError}`);
    for (const w of d.warnings) toast.warning(w);
    router.refresh();
    onClose(true);
  }

  const about = booking
    ? { label: booking.ticket ? `OGT-${booking.ticket.number} · ${booking.ticket.subject}` : (booking.plan?.title ?? "Visit"), sub: [booking.customer?.name, booking.site?.name].filter(Boolean).join(" · ") }
    : target
      ? { label: target.label, sub: target.sub }
      : null;
  return (
    <FormSheet
      title={booking ? "Change booking" : "Book a visit"}
      description={booking ? undefined : "Choose when, and who is going. They're told straight away and reminded the day before."}
      onClose={() => onClose()}
      onSubmit={save}
      busy={busy}
      dirty={dirty}
      error={formError}
      footer={
        <>
          <SheetCancel />
          <SheetSubmit busy={busy} disabled={!booking && !target && !chosen} data-create-submit>
            {!busy && <CalendarClock aria-hidden />} {booking ? "Save" : "Book visit"}
          </SheetSubmit>
        </>
      }
    >
      {about ? (
        <div className="rounded-lg bg-muted/60 px-3 py-2" data-book-about>
          <span className="block break-words font-medium">{about.label}</span>
          {about.sub && <span className="block break-words text-sm text-muted-foreground">{about.sub}</span>}
        </div>
      ) : (
        <Field id="book-target" label="Ticket or maintenance plan" required error={v.error("target")} hint={chosen ? undefined : "Choose the ticket or plan first — then Book visit can be pressed."}>
          <SearchPicker
            items={targetItems}
            value={chosen?.key ?? null}
            onChange={(key) => {
              const t = (targets ?? []).find((x) => x.key === key) ?? null;
              if (t) pick(t);
              else setChosen(null);
            }}
            placeholder="Choose a ticket or plan"
            title="What is the visit for?"
            searchPlaceholder="Number, subject, customer…"
            recentKey="book-targets"
            icon={Ticket}
            emptyText="No open tickets or maintenance plans."
          />
        </Field>
      )}

      <Field id="book-date" label="Date" required error={v.error("date")} as="fieldset">
        <QuickDate value={date} onChange={setDate} allowNone={false} label="Date" />
      </Field>
      <Field id="book-time" label="Time" required className="max-w-48">
        <NativeSelect value={time} onChange={(e) => setTime(e.target.value)}>
          {!TIMES.includes(time) && <option value={time}>{time}</option>}
          {TIMES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </NativeSelect>
      </Field>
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

      <Field id="book-who" label="Who is going?" hint={who.length ? undefined : "Optional — you can add people later."}>
        <MultiSearchPicker items={peopleItems} value={who} onChange={setWho} placeholder="Choose people" title="Who is going?" searchPlaceholder="Find a colleague" recentKey="people" icon={UserRound} />
      </Field>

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

      <MoreOptions summary={[mode === "remote" ? "Remote" : "On site", note ? "note" : null].filter(Boolean).join(" · ")}>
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
        <Field id="book-note" label="Note for the technician">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="e.g. Ask for Mario at reception, bring a ladder" />
        </Field>
      </MoreOptions>
    </FormSheet>
  );
}
