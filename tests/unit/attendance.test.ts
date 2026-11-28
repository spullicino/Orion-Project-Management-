import { describe, expect, it } from "vitest";
import { dayRows, hm, isoToMaltaLocal, maltaLocalToISO, pairShifts, parseCoords, placeLabel, weekStart, type Punch } from "@/lib/attendance";

const p = (user: string, kind: "in" | "out", at: string, extra: Partial<Punch> = {}): Punch => ({
  id: `${user}-${kind}-${at}`, user_id: user, kind, at, place: "on_site", location_name: "Office", distance_m: 10, accuracy_m: 10, lat: null, lng: null,
  project_id: null, note: null, source: "app", edited_at: null, edit_reason: null, original_at: null, ...extra,
});

describe("Malta time", () => {
  it("converts clock time to an instant across summer and winter time", () => {
    expect(maltaLocalToISO("2026-01-15T08:00")).toBe("2026-01-15T07:00:00.000Z");
    expect(maltaLocalToISO("2026-07-15T08:00")).toBe("2026-07-15T06:00:00.000Z");
    expect(isoToMaltaLocal("2026-07-15T06:00:00.000Z")).toBe("2026-07-15T08:00");
    expect(maltaLocalToISO("nope")).toBeNull();
  });
  it("finds the Monday", () => {
    expect(weekStart("2026-11-28")).toBe("2026-11-23");
    expect(weekStart("2026-11-23")).toBe("2026-11-23");
  });
});

describe("shifts and timesheets", () => {
  const now = Date.parse("2026-11-28T15:00:00Z");
  it("pairs in/out, works out breaks, and flags forgotten punches", () => {
    const punches = [
      p("a", "in", "2026-11-27T06:00:00Z"), p("a", "out", "2026-11-27T10:00:00Z"),
      p("a", "in", "2026-11-27T10:30:00Z", { place: "away", distance_m: 900 }), p("a", "out", "2026-11-27T15:00:00Z"),
      p("b", "in", "2026-11-26T06:00:00Z"), // forgot to punch out
      p("b", "in", "2026-11-27T06:00:00Z"), p("b", "out", "2026-11-27T14:00:00Z", { source: "manager", edited_at: "x" }),
      p("a", "in", "2026-11-28T07:00:00Z"), // still in now
    ];
    const rows = dayRows(pairShifts(punches, now));
    const a27 = rows.find((r) => r.userId === "a" && r.date === "2026-11-27")!;
    expect(a27.workedMin).toBe(4 * 60 + 270);
    expect(a27.breakMin).toBe(30);
    expect(a27.flags.away).toBe(1);
    const b26 = rows.find((r) => r.userId === "b" && r.date === "2026-11-26")!;
    expect(b26.flags.missingOut).toBe(true);
    expect(b26.workedMin).toBe(0);
    expect(rows.find((r) => r.userId === "b" && r.date === "2026-11-27")!.flags.edited).toBe(1);
    const a28 = rows.find((r) => r.userId === "a" && r.date === "2026-11-28")!;
    expect(a28.ongoing).toBe(true);
    expect(a28.workedMin).toBe(8 * 60);
    expect(rows[0].date).toBe("2026-11-28");
  });
  it("a punch-out with no punch-in is flagged", () => {
    const [r] = dayRows(pairShifts([p("c", "out", "2026-11-27T15:00:00Z")], now));
    expect(r.flags.missingIn).toBe(true);
  });
});

describe("labels", () => {
  it("formats hours, places and coordinates", () => {
    expect(hm(485)).toBe("8h 05m");
    expect(placeLabel({ place: "away", distance_m: 1234, location_name: "Office" })).toBe("Away · 1.2 km from Office");
    expect(placeLabel({ place: "on_site", distance_m: 3, location_name: "Office" })).toBe("On site · Office");
    expect(parseCoords("35.8989, 14.5146")).toEqual({ lat: 35.8989, lng: 14.5146 });
    expect(parseCoords("35.8989 14.5146")).toEqual({ lat: 35.8989, lng: 14.5146 });
    expect(parseCoords("hello")).toBeNull();
  });
});
