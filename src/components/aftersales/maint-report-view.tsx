"use client";

import { Download, Printer } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { MAINT_KIND } from "@/lib/maintenance";
import { daysLate, maintReportCsv, summarise, type MaintReportData } from "@/lib/maintenance-report";
import { formatDate } from "@/lib/utils";

const monthLabel = (ym: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${ym}-01T12:00:00Z`));

function Tile({ label, value, hint, tone }: { label: string; value: number | string; hint?: string; tone?: string }) {
  return (
    <div className="grid gap-0.5 rounded-xl border bg-card p-3">
      <span className={`text-2xl font-bold tabular-nums ${tone ?? ""}`}>{value}</span>
      <span className="text-sm font-medium">{label}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

export function MaintReportView({ data, month, months, isPast }: { data: MaintReportData; month: string; months: string[]; isPast: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const s = summarise(data);

  function downloadCsv() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + maintReportCsv(data)], { type: "text/csv;charset=utf-8" }));
    a.download = `maintenance-report-${month}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <Link href="/aftersales/maintenance" className="text-sm text-muted-foreground hover:text-foreground print:hidden">
            ← Maintenance
          </Link>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Maintenance report</h1>
          <p className="mt-1 text-muted-foreground">{monthLabel(month)} — what was done, and what is still open.</p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <NativeSelect value={month} onChange={(e) => router.push(`${pathname}?month=${e.target.value}`)} aria-label="Month" className="w-44">
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </NativeSelect>
          <Button variant="outline" onClick={downloadCsv}>
            <Download aria-hidden /> Excel (CSV)
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer aria-hidden /> Print / PDF
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Tile label="Done" value={s.done} hint={s.byKind.filter((k) => k.done).map((k) => `${k.done} ${MAINT_KIND[k.kind].short.toLowerCase()}`).join(" · ") || undefined} />
        <Tile label="On time" value={s.done ? `${Math.round((s.onTime / s.done) * 100)}%` : "—"} hint={`${s.onTime} on time`} />
        <Tile label="Done late" value={s.late} tone={s.late ? "text-amber-700 dark:text-amber-300" : undefined} />
        <Tile label={isPast ? "Still open from this month" : "Due by month end, not done"} value={s.open} tone={s.open ? "text-destructive" : undefined} hint="as of today" />
      </div>

      {(data.undated ?? 0) > 0 && (
        <Link href="/aftersales/maintenance" className="flex min-h-11 items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-medium text-amber-900 hover:bg-amber-500/20 dark:text-amber-200 print:border-0 print:bg-transparent">
          <span aria-hidden>📅</span>
          {data.undated} plan{data.undated === 1 ? "" : "s"} waiting for a date from the client (not counted above)
        </Link>
      )}

      {s.people.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">By person</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[20rem] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-2 font-medium">Name</th>
                  <th className="px-2 py-2 text-right font-medium">Done</th>
                  <th className="px-2 py-2 text-right font-medium">Late</th>
                  <th className="py-2 pl-2 text-right font-medium">Still open</th>
                </tr>
              </thead>
              <tbody>
                {s.people.map((p) => (
                  <tr key={p.name} className="border-b last:border-0">
                    <td className="py-2 pr-2 font-medium">{p.name}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{p.done}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{p.late}</td>
                    <td className="py-2 pl-2 text-right tabular-nums">{p.open}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Done in {monthLabel(month)}</CardTitle>
        </CardHeader>
        <CardContent>
          {data.done.length ? (
            <ul className="grid divide-y">
              {data.done.map((d) => {
                const late = daysLate(d);
                return (
                  <li key={d.id} className="grid gap-0.5 py-2 text-sm">
                    <Link href={`/aftersales/maintenance/${d.plan_id}`} className="font-medium hover:underline">
                      {MAINT_KIND[d.kind].emoji} {d.title}
                    </Link>
                    <span className="text-muted-foreground">
                      {d.customer}
                      {d.site ? ` · ${d.site}` : ""}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatDate(d.done_on)} by {d.done_by ?? "—"}
                      {late > 0 ? <span className="font-semibold text-amber-700 dark:text-amber-300"> · {late} day{late === 1 ? "" : "s"} late</span> : " · on time"}
                      {d.ticket_number ? ` · Job OGT-${d.ticket_number}` : ""}
                      {d.equipment_count ? ` · ${d.equipment_count} item${d.equipment_count === 1 ? "" : "s"}` : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing was marked done this month.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Still open — due by the end of {monthLabel(month)}</CardTitle>
        </CardHeader>
        <CardContent>
          {data.open.length ? (
            <ul className="grid divide-y">
              {data.open.map((o) => (
                <li key={o.plan_id} className="grid gap-0.5 py-2 text-sm">
                  <Link href={`/aftersales/maintenance/${o.plan_id}`} className="font-medium hover:underline">
                    {MAINT_KIND[o.kind].emoji} {o.title}
                  </Link>
                  <span className="text-muted-foreground">
                    {o.customer}
                    {o.site ? ` · ${o.site}` : ""} · due {formatDate(o.due)} · {o.assigned ?? "nobody has it"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing open — all caught up 👍</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
