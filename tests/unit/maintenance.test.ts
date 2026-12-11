import { describe, expect, it } from "vitest";
import { addMonths, dueGroup, dueLabel, monthGrid, nextDate, occurrences, repeatLabel } from "@/lib/maintenance";

describe("maintenance dates", () => {
  it("repeats like the database (month ends clamp)", () => {
    expect(nextDate("2027-01-31", "months", 1)).toBe("2027-02-28");
    expect(nextDate("2028-02-29", "years", 1)).toBe("2029-02-28");
    expect(nextDate("2026-12-05", "years", 1)).toBe("2027-12-05");
    expect(nextDate("2026-12-28", "weeks", 2)).toBe("2027-01-11");
    expect(nextDate("2026-12-05", null, null)).toBeNull();
    expect(addMonths("2026-11-15", 6)).toBe("2027-05-15");
  });

  it("groups by due date", () => {
    const today = "2026-12-11";
    expect(dueGroup("2026-12-10", today)).toBe("overdue");
    expect(dueGroup("2026-12-31", today)).toBe("month");
    expect(dueGroup("2027-01-05", today, 30)).toBe("month"); // within its reminder days
    expect(dueGroup("2027-01-05", today, 7)).toBe("soon");
    expect(dueGroup("2027-06-01", today)).toBe("later");
    expect(dueLabel("2026-12-08", today)).toBe("3 days overdue");
    expect(dueLabel("2026-12-11", today)).toBe("Due today");
    expect(dueLabel("2027-06-11", today)).toBe("Due in 6 months");
  });

  it("labels and calendar dates", () => {
    expect(repeatLabel("months", 6)).toBe("Every 6 months");
    expect(repeatLabel("years", 1)).toBe("Every year");
    expect(repeatLabel(null, null)).toBe("Once");
    expect(occurrences({ next_due: "2026-12-01", every_unit: "weeks", every_count: 1 }, "2026-12-07", "2026-12-31")).toEqual(["2026-12-08", "2026-12-15", "2026-12-22", "2026-12-29"]);
    expect(occurrences({ next_due: "2027-03-01", every_unit: null, every_count: null }, "2027-03-01", "2027-03-31")).toEqual(["2027-03-01"]);
    const g = monthGrid(2026, 12);
    expect(g[0]).toBe("2026-11-30"); // Monday before 1 Dec 2026 (a Tuesday)
    expect(g).toHaveLength(42);
  });
});
