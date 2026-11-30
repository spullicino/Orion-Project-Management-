"use client";

import { Download, Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AddPunchDialog, DayRows } from "@/components/attendance/day-rows";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { hm, type DayRow } from "@/lib/attendance";

type Person = { id: string; name: string };

/** Managers: hours per person per day, with corrections and the Excel export. */
export function TimesheetView({
  rows,
  people,
  from,
  to,
  person,
  presets,
  nowLocal,
  canEdit = true,
  projectNames = {},
  approved = [],
}: {
  rows: DayRow[];
  people: Person[];
  from: string;
  to: string;
  person: string;
  presets: { label: string; from: string; to: string }[];
  nowLocal: string;
  /** Managers correct and add punches; HR (view only) doesn't. */
  canEdit?: boolean;
  projectNames?: Record<string, string>;
  approved?: string[];
}) {
  const router = useRouter();
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);
  const [exporting, setExporting] = useState(false);
  const [adding, setAdding] = useState(false);
  const names = Object.fromEntries(people.map((p) => [p.id, p.name]));
  const go = (q: { from?: string; to?: string; person?: string }) => {
    const sp = new URLSearchParams({ from: q.from ?? from, to: q.to ?? to });
    const who = q.person ?? person;
    if (who) sp.set("person", who);
    router.push(`/attendance/timesheets?${sp}`);
  };

  const perPerson = new Map<string, number>();
  for (const r of rows) perPerson.set(r.userId, (perPerson.get(r.userId) ?? 0) + r.workedMin);
  const problems = rows.filter((r) => r.flags.missingIn || r.flags.missingOut).length;

  return (
    <div className="grid gap-4">
      <Card>
        <CardContent className="grid gap-3 p-4">
          <div className="flex flex-wrap gap-2">
            {presets.map((p) => (
              <Button key={p.label} size="sm" variant={p.from === from && p.to === to ? "default" : "outline"} onClick={() => go({ from: p.from, to: p.to })}>
                {p.label}
              </Button>
            ))}
          </div>
          <form
            className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_1.5fr_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (f > t) return void toast.error("“From” must be before “To”.");
              go({ from: f, to: t });
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="ts-from">From</Label>
              <Input id="ts-from" type="date" value={f} onChange={(e) => setF(e.target.value)} required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ts-to">To</Label>
              <Input id="ts-to" type="date" value={t} onChange={(e) => setT(e.target.value)} required />
            </div>
            <div className="col-span-2 grid gap-1.5 sm:col-span-1">
              <Label htmlFor="ts-person">Person</Label>
              <NativeSelect id="ts-person" value={person} onChange={(e) => go({ person: e.target.value, from: f, to: t })}>
                <option value="">Everyone</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button type="submit" variant="outline" className="col-span-2 sm:col-span-1">
              Show
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {rows.length} {rows.length === 1 ? "day" : "days"} · {hm(rows.reduce((n, r) => n + r.workedMin, 0))} in total
          {problems > 0 && <span className="text-destructive"> · {problems} with a missing punch</span>}
        </p>
        <div className="flex gap-2">
          {canEdit && (
            <Button variant="outline" onClick={() => setAdding(true)}>
              <Plus aria-hidden /> Add a punch
            </Button>
          )}
          <Button
            disabled={exporting || !rows.length}
            onClick={async () => {
              setExporting(true);
              try {
                await downloadXlsx(rows, names, `timesheet-${from}-to-${to}.xlsx`, projectNames);
              } catch {
                toast.error("Couldn't make the Excel file");
              } finally {
                setExporting(false);
              }
            }}
          >
            {exporting ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />} Excel
          </Button>
        </div>
      </div>

      {perPerson.size > 1 && (
        <Card>
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <caption className="sr-only">Hours per person</caption>
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="p-3 font-medium">Person</th>
                  <th className="p-3 text-right font-medium">Hours</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {[...perPerson.entries()]
                  .sort((a, b) => (names[a[0]] ?? "").localeCompare(names[b[0]] ?? ""))
                  .map(([id, min]) => (
                    <tr key={id}>
                      <td className="p-3">
                        <button type="button" className="text-left hover:underline" onClick={() => go({ person: id })}>
                          {names[id] ?? "Unknown"}
                        </button>
                      </td>
                      <td className="p-3 text-right tabular-nums">{hm(min)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <DayRows rows={rows} names={names} showPerson={!person} canEdit={canEdit} projectNames={projectNames} approved={approved} />
      {adding && <AddPunchDialog userId={person || null} people={people} defaultLocal={nowLocal} onClose={() => setAdding(false)} />}
    </div>
  );
}

async function downloadXlsx(rows: DayRow[], names: Record<string, string>, file: string, projectNames: Record<string, string>) {
  const { downloadTimesheet } = await import("@/lib/attendance-xlsx");
  await downloadTimesheet(rows, names, file, projectNames);
}
