import { describe, expect, it, vi } from "vitest";
import { dayRows, hm, isShortMapsLink, isoToMaltaLocal, maltaLocalToISO, pairShifts, parseCoords, parseMapsLocation, placeLabel, projectPlaceLabel, weekStart, type Punch } from "@/lib/attendance";
import { resolveShortMapsLink } from "@/lib/maps-link";

vi.mock("server-only", () => ({}));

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

describe("Google Maps links", () => {
  it("reads the place from the kinds of link Google Maps gives", () => {
    expect(parseMapsLocation("35.8989, 14.5146")).toEqual({ lat: 35.8989, lng: 14.5146 });
    // A place: the pin (!3d/!4d) wins over the map's centre (@).
    expect(parseMapsLocation("https://www.google.com/maps/place/Orion+Group/@35.8901,14.4802,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d35.8899!4d14.4811!16s")).toEqual({ lat: 35.8899, lng: 14.4811 });
    expect(parseMapsLocation("https://www.google.com/maps/@35.9097,14.4256,18z")).toEqual({ lat: 35.9097, lng: 14.4256 });
    expect(parseMapsLocation("https://www.google.com/maps/search/35.909700,+14.425600?entry=tts")).toEqual({ lat: 35.9097, lng: 14.4256 });
    expect(parseMapsLocation("https://maps.google.com/?q=35.8989,14.5146")).toEqual({ lat: 35.8989, lng: 14.5146 });
    expect(parseMapsLocation("https://www.google.com/maps/search/?api=1&query=35.8989%2C14.5146")).toEqual({ lat: 35.8989, lng: 14.5146 });
    expect(parseMapsLocation("https://consent.google.com/m?continue=https://www.google.com/maps/place/X/data%3D!3d35.1!4d14.2&gl=MT")).toEqual({ lat: 35.1, lng: 14.2 });
    expect(parseMapsLocation("https://www.google.com/maps/place/Valletta")).toBeNull();
    expect(parseMapsLocation("Valletta")).toBeNull();
    // Degrees, minutes, seconds — as Google Maps sometimes shows a pin.
    expect(parseMapsLocation(`35°53'56.0"N 14°30'52.6"E`)).toEqual({ lat: 35.898889, lng: 14.514611 });
    expect(parseMapsLocation(`33°51'35.9"S 151°12'40.0"E`)).toEqual({ lat: -33.859972, lng: 151.211111 });
    expect(parseMapsLocation("https://www.google.com/maps/place/35%C2%B053'56.0%22N+14%C2%B030'52.6%22E/@35.8989,14.5146,17z")).toEqual({ lat: 35.8989, lng: 14.5146 });
  });

  it("recognises short share links", () => {
    expect(isShortMapsLink("https://maps.app.goo.gl/AbC123xyz")).toBe(true);
    expect(isShortMapsLink("https://goo.gl/maps/AbC123")).toBe(true);
    expect(isShortMapsLink("https://example.com/maps")).toBe(false);
  });

  it("opens a short link by following Google's redirects — and nothing that isn't Google", async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      if (url.startsWith("https://maps.app.goo.gl/")) return new Response(null, { status: 302, headers: { location: "https://www.google.com/maps/place/Site/data=!3d35.91!4d14.43" } });
      return new Response("", { status: 404 });
    }) as unknown as typeof fetch;
    expect(await resolveShortMapsLink("https://maps.app.goo.gl/AbC123", fake)).toEqual({ lat: 35.91, lng: 14.43 });
    expect(calls).toEqual(["https://maps.app.goo.gl/AbC123"]);

    const evil = (async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } })) as unknown as typeof fetch;
    expect(await resolveShortMapsLink("https://maps.app.goo.gl/x", evil)).toBeNull();

    // No position in the address: never guess from the page (it can be centred on the server's country).
    const page = (async (url: string) =>
      url.includes("goo.gl")
        ? new Response(null, { status: 301, headers: { location: "https://www.google.com/maps/place/Site?ftid=0x1" } })
        : new Response('<html>…"https://maps.google.com/maps/@38.897700,-77.036500,17z"…</html>', { status: 200 })) as unknown as typeof fetch;
    expect(await resolveShortMapsLink("https://maps.app.goo.gl/y", page)).toBeNull();
    expect(await resolveShortMapsLink("https://example.com/maps", page)).toBeNull();
  });
});

describe("the chosen project's site", () => {
  it("says whether the punch was at the project's site", () => {
    expect(projectPlaceLabel({ project_place: "at_project", project_location_name: "Mosta site", project_distance_m: 20 })).toBe("At the project site · Mosta site");
    expect(projectPlaceLabel({ project_place: "away_from_project", project_location_name: "Mosta site", project_distance_m: 3240 })).toBe("Not at the project site · 3.2 km from Mosta site");
    expect(projectPlaceLabel({ project_place: "no_project_location", project_location_name: null, project_distance_m: null })).toBe("The project has no site location set");
    expect(projectPlaceLabel({ project_place: null, project_location_name: null, project_distance_m: null })).toBeNull();
  });
  it("counts days with punches away from the chosen project's site", () => {
    const [r] = dayRows(pairShifts([p("a", "in", "2026-11-27T06:00:00Z", { project_id: "x", project_place: "away_from_project" }), p("a", "out", "2026-11-27T14:00:00Z", { project_id: "x", project_place: "at_project" })], Date.parse("2026-11-28T00:00:00Z")));
    expect(r.flags.offProject).toBe(1);
  });
});

describe("leave", () => {
  it("skips non-working days and public holidays, like the database", async () => {
    const { leaveDays, hoursPerDay, hoursAndDays, datesLabel, canCancelOwn } = await import("@/lib/leave");
    expect(leaveDays("2026-12-07", "2026-12-13", [1, 2, 3, 4, 5], new Set(["2026-12-08"]))).toEqual(["2026-12-07", "2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(leaveDays("2026-12-12", "2026-12-13", [1, 2, 3, 4, 5], new Set())).toEqual([]);
    expect(leaveDays("2026-12-12", "2026-12-13", [6], new Set())).toEqual(["2026-12-12"]);
    expect(hoursPerDay("half_am", 8)).toBe(4);
    expect(hoursPerDay("hours", 8, 2.5)).toBe(2.5);
    expect(hoursAndDays(36, 8)).toBe("36 h (4.5 days)");
    expect(datesLabel("2026-12-07", "2026-12-09")).toBe("7 Dec – 9 Dec 2026");
    expect(canCancelOwn({ status: "approved", start_date: "2026-12-07" }, "2026-12-01")).toBe(true);
    expect(canCancelOwn({ status: "approved", start_date: "2026-12-07" }, "2026-12-07")).toBe(false);
  });
});

describe("daily hours from punches", () => {
  it("one line per run of the same project, gaps as the break", async () => {
    const { draftLines, lineMinutes, punchesComplete } = await import("@/lib/day-plan");
    const now = Date.parse("2026-11-28T20:00:00Z");
    const punches = [
      p("a", "in", "2026-11-27T05:30:00Z", { project_id: "P1" }), p("a", "out", "2026-11-27T10:00:00Z", { project_id: "P1" }),
      p("a", "in", "2026-11-27T10:30:00Z", { project_id: "P1" }), p("a", "out", "2026-11-27T12:00:00Z", { project_id: "P1" }),
      p("a", "in", "2026-11-27T12:15:00Z"), p("a", "out", "2026-11-27T15:00:00Z"),
    ];
    const lines = draftLines(punches, "2026-11-27", now);
    expect(lines).toEqual([
      { kind: "project", project_id: "P1", ticket_id: null, label: null, start: "06:30", end: "13:00", break_min: 30 },
      { kind: "other", project_id: null, ticket_id: null, label: "Office / general work", start: "13:15", end: "16:00", break_min: 0 },
    ]);
    expect(lineMinutes(lines[0])).toBe(360);
    expect(lineMinutes({ start: "22:00", end: "02:00", break_min: 0 })).toBe(240);
    expect(punchesComplete(punches, "2026-11-27", now)).toBe(true);
    expect(punchesComplete([p("a", "in", "2026-11-27T05:30:00Z")], "2026-11-27", now)).toBe(false);
  });
});

describe("overtime and costing", () => {
  const rules = { ot_after_daily_hours: 8, ot_saturday: true, ot_sunday: true, ot_public_holidays: true };
  it("normal hours fill up first; weekends and public holidays are all overtime", async () => {
    const { splitOvertime } = await import("@/lib/costing");
    expect(splitOvertime([300, 300], "2026-11-27", rules, new Set())).toEqual([{ normal: 300, ot: 0 }, { normal: 180, ot: 120 }]);
    expect(splitOvertime([240], "2026-11-28", rules, new Set())).toEqual([{ normal: 0, ot: 240 }]); // Saturday
    expect(splitOvertime([240], "2026-12-08", rules, new Set(["2026-12-08"]))).toEqual([{ normal: 0, ot: 240 }]);
    expect(splitOvertime([240], "2026-11-28", { ...rules, ot_saturday: false }, new Set())).toEqual([{ normal: 240, ot: 0 }]);
  });

  it("costs projects from approved days and punches, and finds missing punch days", async () => {
    const { computeCosting } = await import("@/lib/costing");
    const out = computeCosting({
      from: "2026-11-23", to: "2026-11-30", today: "2026-11-28", nowMs: Date.parse("2026-11-28T12:00:00Z"),
      people: [{ id: "a", name: "Joseph" }],
      schedules: { a: { daily_hours: 8, work_days: [1, 2, 3, 4, 5], ot_multiplier: 1.5 } },
      rates: { a: 10 },
      rules,
      holidays: new Set(),
      // Mon 23: approved, 10 h on P1. Tue 24: punched 07:00–16:00 (no project), not approved. Thu 26: on leave. Wed 25 & Fri 27: nothing.
      days: [{ user_id: "a", day: "2026-11-23", status: "working", note: null, approved_by: "m", approved_at: "x", lines: [{ kind: "project", project_id: "P1", ticket_id: null, label: null, start: "07:00", end: "17:00", break_min: 0, minutes: 600 }] }],
      punches: [p("a", "in", "2026-11-24T06:00:00Z"), p("a", "out", "2026-11-24T15:00:00Z")],
      leave: [{ user_id: "a", day: "2026-11-26", hours: 8, type_id: "AL" }],
      leaveTypes: { AL: { name: "Annual leave", paid: true } },
      projects: { P1: { name: "Valletta", budget_hours: 500 } },
      tickets: {},
    });
    const [e] = out.employees;
    expect(e).toMatchObject({ daysWorked: 2, normalMin: 960, otMin: 180, leave: { "Annual leave": 8 }, missingDays: ["2026-11-25", "2026-11-27"], unapprovedDays: 1 });
    expect(e.cost).toBeCloseTo(160 + 3 * 15, 5); // 16 h × €10 + 3 h OT × €15
    expect(out.projects.map((r) => [r.name, r.normalMin, r.otMin, Math.round(r.cost!)])).toEqual([
      ["Valletta", 480, 120, 110],
      ["Other jobs (office, call-outs…)", 480, 60, 95],
    ]);
  });
});
