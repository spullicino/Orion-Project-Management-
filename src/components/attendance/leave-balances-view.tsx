"use client";

import { Loader2, Save } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { adjustLeaveBulk } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { hoursAndDays, type LeaveBalance } from "@/lib/leave";
import { cn } from "@/lib/utils";

type Row = { id: string; name: string; daily_hours: number; balance: LeaveBalance };
const num = (s: string) => Number(s.replace(",", ".").replace(/\s/g, ""));
const round = (n: number) => Math.round(n * 100) / 100;

export function LeaveBalancesView({ year, years, rows }: { year: number; years: number[]; rows: Row[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [reason, setReason] = useState(`Carried over from ${year - 1}`);
  const [inDays, setInDays] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const changes = rows
    .map((r) => {
      const raw = (values[r.id] ?? "").trim();
      const n = raw ? num(raw) : 0;
      const hours = Number.isFinite(n) ? round(inDays ? n * r.daily_hours : n) : NaN;
      return { row: r, raw, hours };
    })
    .filter((c) => c.raw);
  const bad = changes.filter((c) => !Number.isFinite(c.hours) || c.hours === 0 || Math.abs(c.hours) > 1000);

  async function save() {
    if (bad.length) return void toast.error(`Check the number for ${bad[0].row.name}`);
    setBusy(true);
    const res = await adjustLeaveBulk({ year, reason, rows: changes.map((c) => ({ user_id: c.row.id, hours: c.hours })) });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success(`Saved for ${res.data!.count} ${res.data!.count === 1 ? "person" : "people"}`);
    setValues({});
    router.refresh();
  }

  return (
    <div className="grid gap-4">
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
          <FormField id="bal-year" label="Year">
            <NativeSelect value={year} onChange={(e) => router.push(`${pathname}?year=${e.target.value}`)}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="bal-reason" label="Reason (saved with each change)">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </FormField>
          <div className="flex rounded-lg border p-0.5" role="group" aria-label="Enter in">
            {(["hours", "days"] as const).map((u) => (
              <button
                key={u}
                type="button"
                aria-pressed={inDays === (u === "days")}
                onClick={() => setInDays(u === "days")}
                className={cn("h-10 flex-1 rounded-md px-3 text-sm font-medium", inDays === (u === "days") ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent")}
              >
                {u === "hours" ? "Hours" : "Days"}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <div className="hidden grid-cols-[1fr_8rem_9rem_8rem] gap-3 border-b px-4 py-2 text-xs font-medium text-muted-foreground md:grid">
            <span>Name</span>
            <span className="text-right">Left now</span>
            <span className="text-right">Add (− to take off)</span>
            <span className="text-right">Left after</span>
          </div>
          <ul className="divide-y">
            {rows.map((r) => {
              const c = changes.find((x) => x.row.id === r.id);
              const after = c && Number.isFinite(c.hours) ? r.balance.remaining + c.hours : null;
              return (
                <li key={r.id} className="grid grid-cols-[1fr_7rem] items-center gap-x-3 gap-y-1 px-4 py-3 md:grid-cols-[1fr_8rem_9rem_8rem]">
                  <span className="min-w-0">
                    <Link href={`/attendance/employees/${r.id}`} className="block truncate font-medium hover:underline">
                      {r.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground md:hidden">
                      Left: {hoursAndDays(r.balance.remaining, r.daily_hours)}
                      {after != null && <b className="text-foreground"> → {hoursAndDays(after, r.daily_hours)}</b>}
                    </span>
                    <span className="hidden text-xs text-muted-foreground md:block">
                      {r.balance.allowance} h allowance{r.balance.adjustments ? ` · ${r.balance.adjustments > 0 ? "+" : ""}${round(r.balance.adjustments)} h adjusted` : ""}
                    </span>
                  </span>
                  <span className="hidden text-right tabular-nums md:block">{hoursAndDays(r.balance.remaining, r.daily_hours)}</span>
                  <Input
                    value={values[r.id] ?? ""}
                    onChange={(e) => setValues((v) => ({ ...v, [r.id]: e.target.value }))}
                    inputMode="decimal"
                    placeholder={inDays ? "e.g. 3" : "e.g. 24"}
                    aria-label={`Add for ${r.name}`}
                    className={cn("text-right tabular-nums", c && bad.includes(c) && "border-destructive")}
                  />
                  <span className="hidden text-right tabular-nums md:block">{after != null ? hoursAndDays(after, r.daily_hours) : "—"}</span>
                </li>
              );
            })}
            {!rows.length && <li className="p-6 text-center text-sm text-muted-foreground">Nobody has Time &amp; Attendance yet.</li>}
          </ul>
        </CardContent>
      </Card>

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] flex flex-wrap items-center justify-end gap-3 rounded-xl border bg-card/95 p-3 shadow-sm backdrop-blur md:bottom-4">
        <span className="text-sm text-muted-foreground">{changes.length ? `${changes.length} ${changes.length === 1 ? "change" : "changes"} for ${year}` : "Type hours next to a name"}</span>
        <Button onClick={save} disabled={busy || !changes.length || reason.trim().length < 3}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} Save all
        </Button>
      </div>
    </div>
  );
}
