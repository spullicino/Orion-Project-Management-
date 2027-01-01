"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Result } from "@/app/(app)/projects/actions";
import { hasRole } from "@/lib/auth/roles";
import { getCurrentProfile } from "@/lib/auth/session";
import { sendBookingEmail } from "@/lib/mail/outbound";
import { addDays } from "@/lib/maintenance";
import { getModuleLevel } from "@/lib/modules";
import { bookingClashes } from "@/lib/schedule";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";
import { bookingSchema } from "@/lib/validation/aftersales";
import { maltaToUtc } from "@/lib/visits";

const fail = (error: string): Result<never> => ({ ok: false, error });
const uuid = z.string().uuid();
const friendly = (m: string) =>
  /as_booking|as_schedule|does not exist|schema cache/.test(m) && /does not exist|schema cache|Could not find/.test(m)
    ? "Run database update 0066 first (Schedule)."
    : /row-level security|permission denied/.test(m)
      ? "Only technicians, managers and administrators with Aftersales book visits."
      : m;

/** Aftersales + Technician, Manager or Administrator. */
async function worker() {
  const me = await getCurrentProfile();
  if (!me || me.status !== "active" || !hasRole(me.role, "technician")) return null;
  return (await getModuleLevel(me, "aftersales")) ? me : null;
}
const NOT_ALLOWED = "Only technicians, managers and administrators with Aftersales book visits.";

async function refresh(ticketId: string | null, planId: string | null) {
  revalidatePath("/schedule");
  const supabase = await createClient();
  if (ticketId) {
    const { data } = await supabase.from("as_tickets").select("number").eq("id", ticketId).maybeSingle();
    if (data) revalidatePath(`/aftersales/tickets/${data.number}`);
  }
  if (planId) revalidatePath(`/aftersales/maintenance/${planId}`);
}

export type SaveBookingResult = {
  warnings: string[];
  emailedTo?: string;
  emailError?: string;
  /** ask: the clashes found — nothing was saved (confirm, then save again without ask). */
  held?: string[];
  /** expect: it was already like this (a repeated move) — nothing changed. */
  already?: boolean;
};

type Db = Awaited<ReturnType<typeof createClient>>;
const sameTime = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime();
const samePeople = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Someone already booked then, or on leave (warnings the Book dialog shows; a move asks first). */
async function clashesFor(supabase: Db, id: string, date: string, starts_at: string, ends_at: string, people: string[]) {
  if (!people.length) return [];
  const [{ data: others }, { data: leave }, { data: names }] = await Promise.all([
    supabase
      .from("as_bookings")
      .select("id, starts_at, ends_at, status, people:as_booking_people(user_id)")
      .eq("status", "booked")
      .lt("starts_at", ends_at)
      .gt("ends_at", starts_at)
      .neq("id", id),
    supabase.rpc("as_schedule_leave", { p_from: addDays(date, -1), p_to: addDays(date, 1) }),
    supabase.from("profiles").select("id, first_name, last_name, email").in("id", people),
  ]);
  const list = ((others ?? []) as unknown as { id: string; starts_at: string; ends_at: string; status: "booked"; people: { user_id: string }[] }[]).map((o) => ({
    ...o,
    people: o.people.map((p) => p.user_id),
  }));
  const name = (uid: string) => {
    const p = names?.find((n) => n.id === uid);
    return p ? fullName(p) : "Someone";
  };
  return bookingClashes({ id, starts_at, ends_at, people }, list, (leave ?? []).map((l) => ({ ...l, hours: Number(l.hours) })), name);
}

/** Book a visit, or change one (time, people, type, note). Optionally emails the customer the time. */
export async function saveBooking(raw: unknown): Promise<Result<SaveBookingResult>> {
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  const parsed = bookingSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the booking");
  const v = parsed.data;
  const start = maltaToUtc(v.date, v.time);
  if (!start) return fail("Choose a date and time");
  const starts_at = start.toISOString();
  const ends_at = new Date(start.getTime() + v.minutes * 60000).toISOString();
  const people = [...new Set(v.people)];
  const supabase = await createClient();

  const { data: existing, error: readError } = await supabase
    .from("as_bookings")
    .select("id, starts_at, ends_at, status, ticket_id, plan_id, people:as_booking_people(user_id)")
    .eq("id", v.id)
    .maybeSingle();
  if (readError) return fail(friendly(readError.message));
  if (v.expect) {
    // A move on the Schedule: only what the board saw is changed.
    if (!existing) return fail("This visit was removed — nothing was moved.");
    if (existing.status !== "booked") return fail("This visit has already started or was cancelled.");
    const now = ((existing.people ?? []) as unknown as { user_id: string }[]).map((p) => p.user_id);
    if (sameTime(existing.starts_at, starts_at) && sameTime(existing.ends_at, ends_at) && samePeople(now, people)) return { ok: true, data: { warnings: [], already: true } };
    if (!sameTime(existing.starts_at, v.expect.starts_at) || !sameTime(existing.ends_at, v.expect.ends_at) || !samePeople(now, v.expect.people))
      return fail("Someone changed this visit since the board loaded, so nothing was moved. Check its new time and try again.");
  }
  if (v.ask) {
    const held = await clashesFor(supabase, v.id, v.date, starts_at, ends_at, people);
    if (held.length) return { ok: true, data: { warnings: [], held } };
  }
  let moved = false;
  if (existing) {
    if (existing.status !== "booked") return fail("This visit has already started or was cancelled.");
    moved = new Date(existing.starts_at).getTime() !== start.getTime();
    const { error } = await supabase.from("as_bookings").update({ starts_at, ends_at, mode: v.mode, note: v.note || null }).eq("id", v.id);
    if (error) return fail(friendly(error.message));
    const { data: now } = await supabase.from("as_booking_people").select("user_id").eq("booking_id", v.id);
    const had = (now ?? []).map((p) => p.user_id);
    const gone = had.filter((u) => !people.includes(u));
    if (gone.length) {
      const { error: e } = await supabase.from("as_booking_people").delete().eq("booking_id", v.id).in("user_id", gone);
      if (e) return fail(friendly(e.message));
    }
    const added = people.filter((u) => !had.includes(u));
    if (added.length) {
      const { error: e } = await supabase.from("as_booking_people").insert(added.map((user_id) => ({ booking_id: v.id, user_id })));
      if (e) return fail(friendly(e.message));
    }
  } else {
    const { error } = await supabase
      .from("as_bookings")
      .insert({ id: v.id, ticket_id: v.ticket_id, plan_id: v.plan_id, starts_at, ends_at, mode: v.mode, note: v.note || null, created_by: me.id });
    if (error) return fail(friendly(error.message));
    if (people.length) {
      const { error: e } = await supabase.from("as_booking_people").insert(people.map((user_id) => ({ booking_id: v.id, user_id })));
      if (e) return fail(friendly(e.message));
    }
  }

  // Warnings, not blocks: someone already booked then, or on leave.
  const warnings = await clashesFor(supabase, v.id, v.date, starts_at, ends_at, people);

  const result: SaveBookingResult = { warnings };
  if (v.email && (!existing || moved)) {
    const sent = await sendBookingEmail(createAdminClient(), v.id, existing ? "moved" : "booked", me.id);
    if (sent.ok) result.emailedTo = sent.to;
    else result.emailError = sent.error;
  }
  await refresh(existing?.ticket_id ?? v.ticket_id, existing?.plan_id ?? v.plan_id);
  return { ok: true, data: result };
}

/** Cancel a booked visit — the technicians on it are told. */
export async function cancelBooking(id: string): Promise<Result> {
  if (!(await worker())) return fail(NOT_ALLOWED);
  if (!uuid.safeParse(id).success) return fail("Invalid booking");
  const supabase = await createClient();
  const { data, error } = await supabase.from("as_bookings").update({ status: "cancelled" }).eq("id", id).eq("status", "booked").select("ticket_id, plan_id");
  if (error) return fail(friendly(error.message));
  if (!data?.length) return fail("This visit has already started or was cancelled.");
  await refresh(data[0].ticket_id, data[0].plan_id);
  return { ok: true };
}

/** Start the booked visit: opens (or makes) the job visit — for maintenance, the job too. */
export async function startBooking(id: string): Promise<Result<{ ticketNumber: number; visitId: string }>> {
  if (!(await worker())) return fail(NOT_ALLOWED);
  if (!uuid.safeParse(id).success) return fail("Invalid booking");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("as_booking_start", { p_booking: id });
  const row = data?.[0];
  if (error || !row) return fail(friendly(error?.message ?? "Couldn't start the visit"));
  await refresh(null, null);
  revalidatePath(`/aftersales/tickets/${row.ticket_number}`, "layout");
  revalidatePath("/", "layout"); // ticket badge (a maintenance job may have been made)
  return { ok: true, data: { ticketNumber: row.ticket_number, visitId: row.visit_id } };
}

/** Email the customer the booked time again (e.g. after adding their email address). */
export async function emailBooking(id: string): Promise<Result<{ to: string }>> {
  const me = await worker();
  if (!me) return fail(NOT_ALLOWED);
  if (!uuid.safeParse(id).success) return fail("Invalid booking");
  const supabase = await createClient();
  const { data: b } = await supabase.from("as_bookings").select("id, status, ticket_id, plan_id").eq("id", id).maybeSingle();
  if (!b || b.status !== "booked") return fail("This visit has already started or was cancelled.");
  const sent = await sendBookingEmail(createAdminClient(), id, "booked", me.id);
  await refresh(b.ticket_id, b.plan_id);
  return sent.ok ? { ok: true, data: { to: sent.to } } : fail(sent.error);
}
