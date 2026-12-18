import { describe, expect, it } from "vitest";
import { maltaToUtc, manualRange, minutesOf } from "@/lib/visits";

describe("remote visit time", () => {
  it("turns Malta clock times into UTC in winter and summer", () => {
    expect(maltaToUtc("2026-12-18", "09:30")?.toISOString()).toBe("2026-12-18T08:30:00.000Z");
    expect(maltaToUtc("2026-07-01", "09:30")?.toISOString()).toBe("2026-07-01T07:30:00.000Z");
    expect(maltaToUtc("2026-12-18", "00:15")?.toISOString()).toBe("2026-12-17T23:15:00.000Z");
    expect(maltaToUtc("2026-12-18", "25:00")).toBeNull();
  });

  it("builds a range from a start and an end, or a duration", () => {
    expect(manualRange("2026-12-18", "10:00", "10:25", null)).toEqual({ start: "2026-12-18T09:00:00.000Z", end: "2026-12-18T09:25:00.000Z" });
    expect(manualRange("2026-12-18", "10:00", null, 40)).toEqual({ start: "2026-12-18T09:00:00.000Z", end: "2026-12-18T09:40:00.000Z" });
    // Past midnight.
    expect(manualRange("2026-12-18", "23:30", "00:10", null)?.end).toBe("2026-12-18T23:10:00.000Z");
    expect(manualRange("2026-12-18", "10:00", null, 0)).toBeNull();
    expect(manualRange("bad", "10:00", "11:00", null)).toBeNull();
  });

  it("adds up remote minutes, counting a running timer", () => {
    const logs = [
      { kind: "remote" as const, started_at: "2026-12-18T09:00:00Z", ended_at: "2026-12-18T09:20:00Z" },
      { kind: "pause" as const, started_at: "2026-12-18T09:20:00Z", ended_at: "2026-12-18T09:30:00Z" },
      { kind: "remote" as const, started_at: "2026-12-18T09:30:00Z", ended_at: null },
    ];
    expect(minutesOf(logs, "remote", Date.parse("2026-12-18T09:45:00Z"))).toBe(35);
    expect(minutesOf(logs, "pause", 0)).toBe(10);
  });
});
