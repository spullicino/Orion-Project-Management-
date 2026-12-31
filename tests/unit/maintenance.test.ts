import { describe, expect, it } from "vitest";
import { addMonths, dueGroup, dueLabel, monthGrid, nextDate, occurrences, repeatLabel } from "@/lib/maintenance";
import { daysLate, maintReportCsv, summarise } from "@/lib/maintenance-report";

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
    expect(dueLabel("2026-12-08", today)).toBe("Overdue by 3 days");
    expect(dueLabel("2026-12-11", today)).toBe("Due today");
    expect(dueLabel("2027-06-11", today)).toBe("Due in 6 months");
  });

  it("plans with no date yet go under Date to confirm and stay off the calendar", () => {
    expect(dueGroup(null, "2026-12-11")).toBe("undated");
    expect(dueLabel(null, "2026-12-11")).toBe("Date to confirm");
    expect(occurrences({ next_due: null, every_unit: "months", every_count: 6 }, "2026-12-01", "2027-12-31")).toEqual([]);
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

describe("maintenance report", () => {
  const done = (id: string, done_on: string, due_was: string | null, by: string | null) => ({
    id, plan_id: id, title: `Plan ${id}`, kind: "visit" as const, customer: "Harbour, Hotel", site: null, done_on, due_was, done_by: by, done_by_id: null, ticket_number: 12, equipment_count: 0, notes: 'Said "ok"',
  });
  const data = {
    done: [done("a", "2026-12-03", "2026-12-05", "Joe"), done("b", "2026-12-10", "2026-12-01", "Joe"), done("c", "2026-12-12", null, null)],
    open: [{ plan_id: "d", title: "Plan d", kind: "renewal" as const, customer: "X", site: null, due: "2026-12-20", assigned: "Anna", assigned_id: null }],
  };
  it("counts on time and late, per person", () => {
    expect(daysLate(data.done[1])).toBe(9);
    const s = summarise(data);
    expect(s).toMatchObject({ done: 3, onTime: 2, late: 1, open: 1 });
    expect(s.people).toEqual([
      { name: "Joe", done: 2, late: 1, open: 0 },
      { name: "Anna", done: 0, late: 0, open: 1 },
      { name: "Not given to anyone", done: 1, late: 0, open: 0 },
    ]);
  });
  it("makes a CSV that Excel reads", () => {
    const csv = maintReportCsv(data).split("\r\n");
    expect(csv[1]).toBe('2026-12-03,Plan a,Maintenance visit,"Harbour, Hotel",,2026-12-05,0,Joe,OGT-12,,"Said ""ok"""');
    expect(csv).toHaveLength(7);
  });
});
