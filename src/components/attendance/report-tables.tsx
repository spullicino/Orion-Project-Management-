import { hm } from "@/lib/attendance";
import { euro, type EmployeeRow, type ProjectRow } from "@/lib/costing";
import { cn } from "@/lib/utils";

const th = "p-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground";
const td = "p-2 whitespace-nowrap tabular-nums";

/** Hours (and cost) per project in the period, and approved hours to date against the budget. */
export function ProjectTable({ rows, toDate, showCost }: { rows: ProjectRow[]; toDate: Record<string, number>; showCost: boolean }) {
  if (!rows.length) return <p className="rounded-xl border border-dashed p-6 text-center text-muted-foreground">No hours in this period.</p>;
  const total = rows.reduce((a, r) => ({ n: a.n + r.normalMin, o: a.o + r.otMin, c: a.c + (r.cost ?? 0) }), { n: 0, o: 0, c: 0 });
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="border-b">
          <tr>
            <th className={th}>Project / job</th>
            <th className={cn(th, "text-right")}>Normal</th>
            <th className={cn(th, "text-right")}>Overtime</th>
            <th className={cn(th, "text-right")}>Total</th>
            {showCost && <th className={cn(th, "text-right")}>Cost</th>}
            <th className={th}>Budget (approved to date)</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => {
            const used = r.id && toDate[r.id] != null ? toDate[r.id] / 60 : null;
            const pct = r.budgetHours && used != null ? Math.round((used / r.budgetHours) * 100) : null;
            return (
              <tr key={r.key}>
                <td className="p-2 font-medium">{r.name}</td>
                <td className={cn(td, "text-right")}>{hm(r.normalMin)}</td>
                <td className={cn(td, "text-right")}>{r.otMin ? hm(r.otMin) : "–"}</td>
                <td className={cn(td, "text-right font-semibold")}>{hm(r.normalMin + r.otMin)}</td>
                {showCost && <td className={cn(td, "text-right")}>{r.cost != null ? euro(r.cost) : "–"}</td>}
                <td className="p-2">
                  {r.budgetHours ? (
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <span className={cn("block h-full", (pct ?? 0) > 100 ? "bg-destructive" : (pct ?? 0) > 85 ? "bg-warning" : "bg-success")} style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
                      </span>
                      <span className={cn("text-xs tabular-nums", (pct ?? 0) > 100 && "font-semibold text-destructive")}>
                        {Math.round(used ?? 0)} / {r.budgetHours} h{pct != null ? ` · ${pct}%` : ""}
                      </span>
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">{r.kind === "project" ? "No budget set" : "–"}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t font-semibold">
          <tr>
            <td className="p-2">Total</td>
            <td className={cn(td, "text-right")}>{hm(total.n)}</td>
            <td className={cn(td, "text-right")}>{hm(total.o)}</td>
            <td className={cn(td, "text-right")}>{hm(total.n + total.o)}</td>
            {showCost && <td className={cn(td, "text-right")}>{euro(total.c)}</td>}
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Per person: days, normal and overtime hours, leave by type, absences, missing punch days. */
export function EmployeeTable({ rows, leaveTypes, showCost }: { rows: EmployeeRow[]; leaveTypes: string[]; showCost: boolean }) {
  const usedTypes = leaveTypes.filter((t) => rows.some((r) => r.leave[t]));
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="border-b">
          <tr>
            <th className={th}>Employee</th>
            <th className={cn(th, "text-right")}>Days</th>
            <th className={cn(th, "text-right")}>Normal</th>
            <th className={cn(th, "text-right")}>Overtime</th>
            {showCost && <th className={cn(th, "text-right")}>Cost</th>}
            {usedTypes.map((t) => (
              <th key={t} className={cn(th, "text-right")}>
                {t}
              </th>
            ))}
            <th className={cn(th, "text-right")}>Absent</th>
            <th className={cn(th, "text-right")}>Missing punches</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="p-2 font-medium">
                {r.name}
                {r.unapprovedDays > 0 && <span className="block text-xs font-normal text-muted-foreground">{r.unapprovedDays} day(s) not approved yet</span>}
              </td>
              <td className={cn(td, "text-right")}>{r.daysWorked}</td>
              <td className={cn(td, "text-right")}>{hm(r.normalMin)}</td>
              <td className={cn(td, "text-right")}>{r.otMin ? hm(r.otMin) : "–"}</td>
              {showCost && <td className={cn(td, "text-right")}>{r.cost != null ? euro(r.cost) : "–"}</td>}
              {usedTypes.map((t) => (
                <td key={t} className={cn(td, "text-right")}>
                  {r.leave[t] ? `${r.leave[t]} h` : "–"}
                </td>
              ))}
              <td className={cn(td, "text-right")}>{r.absentDays || "–"}</td>
              <td className={cn(td, "text-right", r.missingDays.length && "font-semibold text-destructive")}>{r.missingDays.length || "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
