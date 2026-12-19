import { describe, expect, it } from "vitest";
import { bookingClashes, bookingTimes, durationLabel, leaveLabel, shiftDate, viewRange, weekStart } from "@/lib/schedule";
import { bookingSchema } from "@/lib/validation/aftersales";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

describe("Schedule helpers", () => {
  it("weeks start on Monday; ranges cover the day, the week or the whole month grid", () => {
    expect(weekStart("2026-12-23")).toBe("2026-12-21");
    expect(weekStart("2026-12-27")).toBe("2026-12-21");
    expect(viewRange("day", "2026-12-23")).toEqual({ from: "2026-12-23", to: "2026-12-23" });
    expect(viewRange("week", "2026-12-23")).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(viewRange("month", "2026-12-23")).toEqual({ from: "2026-11-30", to: "2027-01-10" });
  });

  it("moves by a day, a week or a month (across the year end)", () => {
    expect(shiftDate("day", "2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDate("week", "2026-12-23", -1)).toBe("2026-12-16");
    expect(shiftDate("month", "2026-12-23", 1)).toBe("2027-01-01");
    expect(shiftDate("month", "2026-01-15", -1)).toBe("2025-12-01");
  });

  it("shows times on the Malta clock, summer and winter", () => {
    expect(bookingTimes({ starts_at: "2026-12-22T08:00:00Z", ends_at: "2026-12-22T10:30:00Z" })).toEqual({ day: "2026-12-22", start: "09:00", end: "11:30", minutes: 150 });
    expect(bookingTimes({ starts_at: "2026-07-01T07:00:00Z", ends_at: "2026-07-01T08:00:00Z" }).start).toBe("09:00");
    expect(durationLabel(90)).toBe("1 h 30 min");
    expect(durationLabel(45)).toBe("45 min");
    expect(leaveLabel({ part: "pm", hours: 4 })).toBe("Afternoon off");
    expect(leaveLabel({ part: "hours", hours: 2.5 })).toBe("Off 2.5 h");
  });

  it("warns when a technician is already booked at that time or on leave (morning leave doesn't clash with an afternoon visit)", () => {
    const names = (id: string) => (id === A ? "Neriku" : "Mario");
    const others = [{ id: "x", starts_at: "2026-12-22T09:00:00Z", ends_at: "2026-12-22T11:00:00Z", people: [A], status: "booked" as const }];
    const leave = [{ user_id: B, day: "2026-12-22", part: "am" as const, hours: 4 }];
    const at = (s: string, e: string) => ({ id: "new", starts_at: s, ends_at: e, people: [A, B] });
    expect(bookingClashes(at("2026-12-22T08:00:00Z", "2026-12-22T09:30:00Z"), others, leave, names)).toEqual([
      "Neriku is already booked 10:00–12:00",
      "Mario: morning off that day",
    ]);
    expect(bookingClashes(at("2026-12-22T12:00:00Z", "2026-12-22T13:00:00Z"), others, leave, names)).toEqual([]);
    // Back to back is fine, and a booking never clashes with itself.
    expect(bookingClashes({ ...at("2026-12-22T11:00:00Z", "2026-12-22T12:00:00Z"), people: [A] }, others, [], names)).toEqual([]);
    expect(bookingClashes({ id: "x", starts_at: "2026-12-22T09:00:00Z", ends_at: "2026-12-22T11:00:00Z", people: [A] }, others, [], names)).toEqual([]);
  });

  it("the booking form needs a ticket or plan, a real time and a sensible length", () => {
    const base = { id: A, ticket_id: B, plan_id: null, date: "2026-12-22", time: "09:00", minutes: 60 };
    expect(bookingSchema.safeParse(base).success).toBe(true);
    expect(bookingSchema.safeParse({ ...base, ticket_id: null }).error?.issues[0].message).toBe("Choose a ticket or maintenance plan");
    expect(bookingSchema.safeParse({ ...base, time: "25:00" }).success).toBe(false);
    expect(bookingSchema.safeParse({ ...base, minutes: 800 }).success).toBe(false);
    expect(bookingSchema.parse(base)).toMatchObject({ people: [], mode: "onsite", email: false, note: "" });
  });
});
