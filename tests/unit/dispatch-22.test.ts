import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardItem } from "@/lib/dispatch";
import { bookingState, movedText, pickUpBlock, planDrop, planTimes, previewOf, snapStart, toHHMM, toMin, type MoveContext } from "@/lib/dispatch-move";
import { HELP_TOPICS } from "@/lib/help";
import { WHATS_NEW } from "@/lib/whats-new";
import type { Booking, LeaveMark } from "@/types/aftersales";

const src = (f: string) => readFileSync(f, "utf8");
const TINA = "00000000-0000-4000-8000-000000000003";
const TOM = "00000000-0000-4000-8000-000000000004";
const ADA = "00000000-0000-4000-8000-000000000001";
const OUT = "00000000-0000-4000-8000-000000000009";
const NAMES: Record<string, string> = { [TINA]: "Tina Camilleri", [TOM]: "Tom Debono", [ADA]: "Ada Azzopardi", [OUT]: "Olga Office" };
const names = (id: string) => NAMES[id] ?? "Someone";

// Malta is UTC+1 in January: 10:00 Malta = 09:00Z.
const booking = (id: string, start: string, end: string, people: string[], status: Booking["status"] = "booked"): Booking =>
  ({ id, ticket_id: "t1", plan_id: null, starts_at: start, ends_at: end, mode: "onsite", note: null, status, visit_id: null, created_by: null, people, ticket: null, plan: null, customer: null, site: null, customer_email: "c@example.com", emailed_at: null, email_to: null, email_error: null }) as Booking;
const B1 = booking("b1", "2027-01-01T09:00:00Z", "2027-01-01T11:00:00Z", [TOM]); // 10:00–12:00
const B2 = booking("b2", "2027-01-01T13:00:00Z", "2027-01-01T14:00:00Z", [TINA]); // 14:00–15:00
const DONE = booking("b3", "2027-01-01T07:00:00Z", "2027-01-01T08:00:00Z", [TINA], "done");
const ctx = (over: Partial<MoveContext> = {}): MoveContext => ({ bookings: [B1, B2, DONE], bookable: new Set([TINA, TOM, ADA]), canBook: true, canAssignTasks: true, ...over });
const visit = (b: Booking): BoardItem => ({ key: `b:${b.id}`, kind: "visit", day: "2027-01-01", start: "10:00", end: "12:00", title: "Visit", sub: null, people: b.people, projectId: null, href: null, bookingId: b.id, clashes: [] });
const task = (people: string[] = []): BoardItem => ({ key: "t:task1", kind: "task", day: "2027-01-01", start: null, end: null, title: "Snag walk", sub: null, people, projectId: "p", href: "/x", clashes: [] });
const maint: BoardItem = { key: "m:p:1:2027-01-01", kind: "maintenance", day: "2027-01-01", start: null, end: null, title: "Service", sub: null, people: [TINA], projectId: null, href: "/m", planKey: "p:1", booked: false, clashes: [] };
const leave: BoardItem = { key: "l:x", kind: "leave", day: "2027-01-01", start: null, end: null, title: "Off", sub: null, people: [TINA], projectId: null, href: null, clashes: [] };

describe("Prompt 22 — times", () => {
  it("snaps to 15 minutes inside the bookable day (06:00 – 21:45)", () => {
    expect(toHHMM(snapStart(toMin("13:07")))).toBe("13:00");
    expect(toHHMM(snapStart(toMin("13:08")))).toBe("13:15");
    expect(toHHMM(snapStart(300))).toBe("06:00");
    expect(toHHMM(snapStart(23 * 60))).toBe("21:45");
    expect(planTimes({ date: "2027-01-01", time: "10:00", minutes: 90 })).toEqual({ starts_at: "2027-01-01T09:00:00.000Z", ends_at: "2027-01-01T10:30:00.000Z" });
    expect(planTimes({ date: "2027-07-01", time: "10:00", minutes: 60 }).starts_at).toBe("2027-07-01T08:00:00.000Z"); // summer time
  });
});

describe("Prompt 22 — what can be picked up", () => {
  it("done / cancelled visits, leave and booked maintenance can't — and say why", () => {
    expect(pickUpBlock({ item: visit(B1), from: TOM }, ctx())).toBeNull();
    expect(pickUpBlock({ item: visit(DONE), from: TINA }, ctx())).toMatch(/been done/);
    expect(pickUpBlock({ item: visit(booking("b9", B1.starts_at, B1.ends_at, [], "cancelled")), from: null }, ctx({ bookings: [booking("b9", B1.starts_at, B1.ends_at, [], "cancelled")] }))).toMatch(/cancelled/);
    expect(pickUpBlock({ item: leave, from: TINA }, ctx())).toMatch(/Time & Attendance/);
    expect(pickUpBlock({ item: { ...maint, booked: true }, from: null }, ctx())).toMatch(/move the visit instead/);
  });
  it("no new powers: visits need the booking rights; tasks need a manager and nobody on them", () => {
    expect(pickUpBlock({ item: visit(B1), from: TOM }, ctx({ canBook: false }))).toMatch(/Only technicians, managers and administrators with Aftersales/);
    expect(pickUpBlock({ ticket: { kind: "ticket", key: "t:1", title: "x", assigned_to: null } }, ctx({ canBook: false }))).toMatch(/Aftersales/);
    expect(pickUpBlock({ item: task(), from: null }, ctx({ canAssignTasks: false }))).toBe("Only managers give tasks to people.");
    expect(pickUpBlock({ item: task([TINA]), from: TINA }, ctx())).toMatch(/Only tasks nobody has yet/);
    expect(pickUpBlock({ item: task(), from: null }, ctx())).toBeNull();
  });
});

describe("Prompt 22 — what a drop does", () => {
  it("Day board: to another person and time, length kept, others on the visit stay", () => {
    const two = booking("b4", B1.starts_at, B1.ends_at, [TOM, TINA]);
    const p = planDrop({ item: visit(two), from: TOM }, { day: "2027-01-01", person: ADA, time: "09:00", columns: "person" }, ctx({ bookings: [two] }), names);
    expect(p).toMatchObject({ kind: "booking", date: "2027-01-01", time: "09:00", minutes: 120 });
    expect((p as { people: string[] }).people.sort()).toEqual([ADA, TINA].sort());
    // To "Not given to anyone": taken off.
    expect(planDrop({ item: visit(B1), from: TOM }, { day: "2027-01-01", person: null, time: "10:00", columns: "person" }, ctx(), names)).toMatchObject({ kind: "booking", people: [] });
    // All-day row: time kept.
    expect(planDrop({ item: visit(B1), from: TOM }, { day: "2027-01-01", person: ADA, time: null, columns: "person" }, ctx(), names)).toMatchObject({ time: "10:00", people: [ADA] });
  });
  it("Week board: another day and time, the same people and length", () => {
    expect(planDrop({ item: visit(B1), from: null }, { day: "2027-01-03", person: null, time: "13:00", columns: "day" }, ctx(), names)).toMatchObject({ kind: "booking", date: "2027-01-03", time: "13:00", minutes: 120, people: [TOM] });
    expect(planDrop({ item: visit(B1), from: null }, { day: "2027-01-01", person: null, time: "10:00", columns: "day" }, ctx(), names)).toEqual({ kind: "none" });
  });
  it("someone who can't go on visits is refused, with the reason", () => {
    const p = planDrop({ item: visit(B1), from: TOM }, { day: "2027-01-01", person: OUT, time: "10:00", columns: "person" }, ctx(), names);
    expect(p).toEqual({ kind: "blocked", reason: "Olga Office isn't in the Aftersales team, so can't go on visits." });
  });
  it("tasks: to a person (assign) or a day (due date) — never a time", () => {
    expect(planDrop({ item: task(), from: null }, { day: "2027-01-01", person: TINA, time: "10:00", columns: "person" }, ctx(), names)).toMatchObject({ kind: "task", due: "2027-01-01", assign: TINA });
    expect(planDrop({ item: task(), from: null }, { day: "2027-01-04", person: null, time: null, columns: "day" }, ctx(), names)).toMatchObject({ kind: "task", due: "2027-01-04", assign: null });
    expect(planDrop({ item: task(), from: null }, { day: "2027-01-01", person: null, time: null, columns: "person" }, ctx(), names)).toEqual({ kind: "none" });
  });
  it("maintenance due / tickets: never booked straight away — the Book dialog opens filled in", () => {
    expect(planDrop({ item: maint, from: null }, { day: "2027-01-02", person: ADA, time: "11:00", columns: "person" }, ctx(), names)).toEqual({ kind: "book", date: "2027-01-02", time: "11:00", person: ADA });
    expect(planDrop({ ticket: { kind: "ticket", key: "t:1", title: "x", assigned_to: TOM } }, { day: "2027-01-02", person: null, time: null, columns: "day" }, ctx(), names)).toEqual({ kind: "book", date: "2027-01-02", time: null, person: TOM });
  });
});

describe("Prompt 22 — preview and wording", () => {
  const off: LeaveMark[] = [{ user_id: TOM, day: "2027-01-03", part: "day", hours: 8 }];
  it("who, date, start–end, duration and clash / leave warnings", () => {
    const clash = planDrop({ item: visit(B1), from: TOM }, { day: "2027-01-01", person: TINA, time: "14:00", columns: "person" }, ctx(), names);
    const pv = previewOf(clash, ctx(), [], names)!;
    expect(pv).toMatchObject({ who: "Tina Camilleri", when: "Fri 1 Jan · 14:00–16:00", duration: "2 h" });
    expect(pv.warnings).toEqual(["Tina Camilleri is already booked 14:00–15:00"]);
    const onLeave = planDrop({ item: visit(B1), from: null }, { day: "2027-01-03", person: null, time: "10:00", columns: "day" }, ctx(), names);
    expect(previewOf(onLeave, ctx(), off, names)!.warnings).toEqual(["Tom Debono: day off that day"]);
    const t = previewOf({ kind: "task", item: task(), due: "2027-01-03", assign: TOM }, ctx(), off, names)!;
    expect(t.warnings).toEqual(["Tom Debono: day off that day"]);
    expect(previewOf({ kind: "book", date: "2027-01-02", time: "11:00", person: null }, ctx(), [], names)!.text).toMatch(/opens Book a visit/);
  });
  it("what's said after a move, and what Undo puts back", () => {
    expect(movedText({ kind: "booking", booking: B1, date: "2027-01-02", time: "09:30", minutes: 120, people: [ADA] }, names)).toBe("Visit moved to Sat 2 Jan 09:30 · Ada Azzopardi");
    expect(movedText({ kind: "task", item: task(), due: "2027-01-01", assign: TINA }, names)).toBe("Task given to Tina Camilleri");
    expect(bookingState(B1)).toEqual({ date: "2027-01-01", time: "10:00", minutes: 120, people: [TOM] });
  });
});

// ---------------------------------------------------------------------------------------------------------
// saveBooking: the checked path every drop, Move / Assign and Undo uses.
type Row = Record<string, unknown>;
const db = {
  existing: null as Row | null,
  others: [] as Row[],
  writes: [] as string[],
  worker: true,
};
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/session", () => ({ getCurrentProfile: async () => (db.worker ? { id: ADA, role: "manager", status: "active" } : { id: ADA, role: "basic", status: "active" }) }));
vi.mock("@/lib/modules", () => ({ getModuleLevel: async () => "manager" }));
vi.mock("@/lib/mail/outbound", () => ({ sendBookingEmail: async () => ({ ok: true, to: "c@example.com" }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async () => ({ data: [], error: null }),
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      const chain = () => q;
      Object.assign(q, {
        select: chain,
        eq: chain,
        lt: chain,
        gt: chain,
        neq: chain,
        in: chain,
        maybeSingle: async () => ({ data: table === "as_bookings" ? db.existing : null, error: null }),
        update: () => (db.writes.push(`update ${table}`), q),
        insert: async () => (db.writes.push(`insert ${table}`), { error: null }),
        delete: () => (db.writes.push(`delete ${table}`), q),
        then: (res: (v: unknown) => void) =>
          res({ data: table === "as_bookings" ? db.others : table === "profiles" ? [{ id: TINA, first_name: "Tina", last_name: "Camilleri", email: "t@x" }] : [], error: null }),
      });
      return q;
    },
  }),
}));

describe("Prompt 22 — saveBooking for moves", () => {
  const base = { id: "11111111-1111-4111-8111-111111111111", ticket_id: "22222222-2222-4222-8222-222222222222", plan_id: null, date: "2027-01-01", time: "14:00", minutes: 120, people: [TINA], email: false };
  const expect0 = { starts_at: "2027-01-01T09:00:00.000Z", ends_at: "2027-01-01T11:00:00.000Z", people: [TOM] };
  beforeEach(() => {
    db.existing = { id: base.id, starts_at: "2027-01-01T09:00:00+00:00", ends_at: "2027-01-01T11:00:00+00:00", status: "booked", ticket_id: base.ticket_id, plan_id: null, people: [{ user_id: TOM }] };
    db.others = [];
    db.writes = [];
    db.worker = true;
  });

  it("the server re-checks who may move visits", async () => {
    const { saveBooking } = await import("@/app/(app)/aftersales/schedule-actions");
    db.worker = false;
    expect(await saveBooking({ ...base, expect: expect0 })).toMatchObject({ ok: false, error: expect.stringMatching(/Only technicians, managers and administrators/) });
    expect(db.writes).toEqual([]);
  });
  it("changed by someone else since the board loaded: nothing is written", async () => {
    const { saveBooking } = await import("@/app/(app)/aftersales/schedule-actions");
    db.existing!.starts_at = "2027-01-01T09:30:00+00:00";
    expect(await saveBooking({ ...base, expect: expect0 })).toMatchObject({ ok: false, error: expect.stringMatching(/Someone changed this visit/) });
    expect(db.writes).toEqual([]);
  });
  it("a removed visit is never made again by a move", async () => {
    const { saveBooking } = await import("@/app/(app)/aftersales/schedule-actions");
    db.existing = null;
    expect(await saveBooking({ ...base, expect: expect0 })).toMatchObject({ ok: false, error: expect.stringMatching(/removed/) });
    expect(db.writes).toEqual([]);
  });
  it("a repeated move (double drop, retry) does nothing the second time", async () => {
    const { saveBooking } = await import("@/app/(app)/aftersales/schedule-actions");
    db.existing = { ...db.existing!, starts_at: "2027-01-01T13:00:00+00:00", ends_at: "2027-01-01T15:00:00+00:00", people: [{ user_id: TINA }] };
    expect(await saveBooking({ ...base, expect: expect0 })).toMatchObject({ ok: true, data: { already: true } });
    expect(db.writes).toEqual([]);
  });
  it("ask: a clash is reported and nothing is saved until confirmed", async () => {
    const { saveBooking } = await import("@/app/(app)/aftersales/schedule-actions");
    db.others = [{ id: "x", starts_at: "2027-01-01T13:00:00Z", ends_at: "2027-01-01T14:00:00Z", status: "booked", people: [{ user_id: TINA }] }];
    const r = await saveBooking({ ...base, expect: expect0, ask: true });
    expect(r).toMatchObject({ ok: true, data: { held: ["Tina Camilleri is already booked 14:00–15:00"] } });
    expect(db.writes).toEqual([]);
    const r2 = await saveBooking({ ...base, expect: expect0, ask: false });
    expect(r2.ok).toBe(true);
    expect(db.writes).toContain("update as_bookings");
    expect(r2.ok && r2.data!.warnings).toEqual(["Tina Camilleri is already booked 14:00–15:00"]);
  });
  it("the Book dialog's own save is unchanged (no expect: warns after saving)", async () => {
    const { saveBooking } = await import("@/app/(app)/aftersales/schedule-actions");
    db.existing = null;
    const r = await saveBooking(base);
    expect(r.ok).toBe(true);
    expect(db.writes).toContain("insert as_bookings");
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("Prompt 22 — wiring", () => {
  const view = src("src/components/aftersales/schedule-view.tsx");
  const dispatch = src("src/components/aftersales/dispatch.tsx");
  it("the board uses the drag grid, Move / Assign and the one save path", () => {
    expect(view).toMatch(/<DispatchGrid/);
    expect(view).toMatch(/<MoveAssignDialog/);
    expect(view).toMatch(/useMoves\(/);
    expect(dispatch).toMatch(/await saveBooking\(payload\)/);
    expect(dispatch).toMatch(/email: false,/);
    expect(dispatch).toMatch(/expect: \{ starts_at: b\.starts_at, ends_at: b\.ends_at, people: b\.people \}/);
    expect(dispatch).toMatch(/ask: true/);
    expect(dispatch).toMatch(/setTaskAssignee\(id, plan\.assign, true\)/);
  });
  it("touch never drags (Move / Assign instead); a drop never opens the card", () => {
    expect(dispatch).toMatch(/e\.pointerType !== "mouse"\) return; \/\/ phones and pens: Move \/ Assign/);
    expect(dispatch).toMatch(/A drop never opens the card/);
    expect(src("src/components/aftersales/booking-card.tsx")).toMatch(/data-move-assign/);
  });
  it("only managers drag tasks; the Aftersales team are who can go on visits", () => {
    const page = src("src/app/(app)/schedule/page.tsx");
    expect(page).toMatch(/canAssignTasks=\{hasRole\(profile\.role, "manager"\)\}/);
    expect(page).toMatch(/bookable = lookups\.people\.map/);
  });
  it("Help and What's new", () => {
    expect(WHATS_NEW.some((e) => e.id === "2027-01-01-drag-dispatch")).toBe(true);
    const guide = HELP_TOPICS.find((t) => t.id === "schedule")!.guides.find((g) => g.title === "Drag to move, Move / Assign and Undo")!;
    const text = guide.steps.join(" ");
    for (const w of ["Drag to move", "Needs a slot", "Move / Assign", "Move anyway", "Undo"]) expect(text).toContain(w);
  });
});
