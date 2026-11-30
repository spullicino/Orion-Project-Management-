"use client";

import type { SheetData } from "write-excel-file/browser";
import type { ReportData } from "@/components/attendance/report-actions";

const h = (min: number) => Math.round((min / 60) * 100) / 100;

/** Monthly report: project costing, employee summary, missing punch days, and every day. */
export async function downloadMonthlyReport(d: ReportData) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const bold = (value: string) => ({ value, fontWeight: "bold" as const });
  const date = (s: string) => ({ value: new Date(`${s}T12:00:00Z`), format: "dd/mm/yyyy" });
  const money = (n: number | null) => (n == null ? null : { value: Math.round(n * 100) / 100, format: "€#,##0.00" });

  const projects: SheetData = [
    ["Project / job", "Normal hours", "Overtime hours", "Total hours", ...(d.showCost ? ["Cost (€)"] : []), "Budget hours", "Approved hours to date", "Budget used %"].map(bold),
    ...d.projects.map((r) => {
      const used = r.id && d.toDate[r.id] != null ? d.toDate[r.id] / 60 : null;
      return [
        { value: r.name },
        { value: h(r.normalMin) },
        { value: h(r.otMin) },
        { value: h(r.normalMin + r.otMin) },
        ...(d.showCost ? [money(r.cost)] : []),
        r.budgetHours != null ? { value: r.budgetHours } : null,
        used != null ? { value: Math.round(used * 100) / 100 } : null,
        r.budgetHours && used != null ? { value: Math.round((used / r.budgetHours) * 100) } : null,
      ];
    }),
  ];
  const employees: SheetData = [
    ["Employee", "Days worked", "Normal hours", "Overtime hours", ...(d.showCost ? ["Cost (€)"] : []), ...d.leaveTypes.map((t) => `${t} (h)`), "Absent days", "Missing punch days", "Days not approved yet"].map(bold),
    ...d.employees.map((r) => [
      { value: r.name },
      { value: r.daysWorked },
      { value: h(r.normalMin) },
      { value: h(r.otMin) },
      ...(d.showCost ? [money(r.cost)] : []),
      ...d.leaveTypes.map((t) => (r.leave[t] ? { value: r.leave[t] } : null)),
      { value: r.absentDays },
      { value: r.missingDays.length },
      { value: r.unapprovedDays },
    ]),
  ];
  const missing: SheetData = [["Employee", "Date"].map(bold), ...d.employees.flatMap((r) => r.missingDays.map((day) => [{ value: r.name }, date(day)]))];
  const days: SheetData = [
    ["Date", "Employee", "Status", "Approved", "Normal hours", "Overtime hours", ...(d.showCost ? ["Cost (€)"] : [])].map(bold),
    ...d.days
      .filter((x) => x.status !== "none")
      .map((x) => [
        date(x.day),
        { value: d.names[x.user_id] ?? "" },
        { value: x.status === "working" ? "Working" : x.status === "absent" ? "Absent" : "Public holiday" },
        { value: x.approved ? "Yes" : "No" },
        { value: h(x.normalMin) },
        { value: h(x.otMin) },
        ...(d.showCost ? [money(x.cost)] : []),
      ]),
  ];
  await writeXlsxFile([
    { data: projects, sheet: "Projects", stickyRowsCount: 1, columns: [{ width: 40 }, ...Array(7).fill({ width: 14 })] },
    { data: employees, sheet: "Employees", stickyRowsCount: 1, columns: [{ width: 26 }, ...Array(6 + d.leaveTypes.length).fill({ width: 14 })] },
    { data: missing, sheet: "Missing punches", stickyRowsCount: 1, columns: [{ width: 26 }, { width: 12 }] },
    { data: days, sheet: "Days", stickyRowsCount: 1, columns: [{ width: 12 }, { width: 26 }, { width: 14 }, { width: 10 }, { width: 14 }, { width: 14 }, { width: 12 }] },
  ]).toFile(`attendance-report-${d.month}.xlsx`);
}
