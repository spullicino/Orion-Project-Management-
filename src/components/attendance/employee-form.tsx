"use client";

import { Loader2, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { saveEmployee } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import type { TaEmployee, TaEmployeePrivate } from "@/lib/data/attendance";
import { cn } from "@/lib/utils";

const DAYS = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [7, "Sun"],
] as const;

const toNum = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));

/** Employment details. Administrators and HR edit; others see them read only. */
export function EmployeeForm({
  userId,
  employee,
  privateDetails,
  canEdit,
  showPrivate,
}: {
  userId: string;
  employee: Omit<TaEmployee, "user_id">;
  privateDetails: Omit<TaEmployeePrivate, "user_id"> | null;
  canEdit: boolean;
  showPrivate: boolean;
}) {
  const router = useRouter();
  const [v, setV] = useState({
    employee_no: employee.employee_no ?? "",
    position: employee.position ?? "",
    start_date: employee.start_date ?? "",
    daily_hours: String(employee.daily_hours),
    work_days: employee.work_days,
    ot_multiplier: String(employee.ot_multiplier),
    annual_leave_hours: String(employee.annual_leave_hours),
    id_card_no: privateDetails?.id_card_no ?? "",
    hourly_cost: privateDetails?.hourly_cost != null ? String(privateDetails.hourly_cost) : "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  const days = Number(toNum(v.annual_leave_hours) ?? 0) / Math.max(1, Number(toNum(v.daily_hours) ?? 8));

  return (
    <form
      className="grid gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const res = await saveEmployee({
          user_id: userId,
          employee_no: v.employee_no,
          position: v.position,
          start_date: v.start_date || null,
          daily_hours: toNum(v.daily_hours) ?? 8,
          work_days: v.work_days,
          ot_multiplier: toNum(v.ot_multiplier) ?? 1.5,
          annual_leave_hours: toNum(v.annual_leave_hours) ?? 0,
          id_card_no: v.id_card_no,
          hourly_cost: toNum(v.hourly_cost),
        });
        setBusy(false);
        if (!res.ok) return void toast.error(res.error);
        toast.success("Employee details saved");
        router.refresh();
      }}
    >
      <fieldset disabled={!canEdit} className="grid gap-5 disabled:opacity-90">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="emp-no" label="Employee number">
            <Input value={v.employee_no} onChange={set("employee_no")} maxLength={30} placeholder="e.g. E001" />
          </FormField>
          <FormField id="emp-position" label="Position">
            <Input value={v.position} onChange={set("position")} maxLength={80} placeholder="e.g. Electrician" />
          </FormField>
          <FormField id="emp-start" label="Start date">
            <Input type="date" value={v.start_date} onChange={set("start_date")} />
          </FormField>
          <FormField id="emp-hours" label="Normal hours per day">
            <Input value={v.daily_hours} onChange={set("daily_hours")} inputMode="decimal" />
          </FormField>
        </div>

        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">Working days</legend>
          <div className="flex flex-wrap gap-2">
            {DAYS.map(([n, label]) => {
              const on = v.work_days.includes(n);
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setV((x) => ({ ...x, work_days: on ? x.work_days.filter((d) => d !== n) : [...x.work_days, n].sort() }))}
                  className={cn("h-11 min-w-14 rounded-lg border px-3 text-sm font-medium", on ? "border-primary bg-primary text-primary-foreground" : "bg-card")}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="emp-leave" label="Annual leave allowance (hours per year)" hint={`= ${Math.round(days * 10) / 10} days of ${toNum(v.daily_hours) ?? 8} hours`}>
            <Input value={v.annual_leave_hours} onChange={set("annual_leave_hours")} inputMode="decimal" />
          </FormField>
          <FormField id="emp-ot" label="Overtime rate (× normal)" hint="e.g. 1.5 = time and a half">
            <Input value={v.ot_multiplier} onChange={set("ot_multiplier")} inputMode="decimal" />
          </FormField>
        </div>

        {showPrivate && (
          <div className="grid gap-4 rounded-xl border border-dashed p-4 sm:grid-cols-2">
            <p className="flex items-center gap-2 text-sm text-muted-foreground sm:col-span-2">
              <Lock className="size-4" aria-hidden /> Only administrators and HR see these.
            </p>
            <FormField id="emp-id" label="ID card number">
              <Input value={v.id_card_no} onChange={set("id_card_no")} maxLength={30} placeholder="e.g. 123456M" autoComplete="off" />
            </FormField>
            <FormField id="emp-cost" label="Hourly cost (€)">
              <Input value={v.hourly_cost} onChange={set("hourly_cost")} inputMode="decimal" placeholder="e.g. 14.50" />
            </FormField>
          </div>
        )}
      </fieldset>
      {canEdit ? (
        <Button type="submit" disabled={busy} className="justify-self-start">
          {busy && <Loader2 className="animate-spin" aria-hidden />} Save details
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">Only administrators and HR can change these.</p>
      )}
    </form>
  );
}
