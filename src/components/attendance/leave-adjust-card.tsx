"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { adjustLeave } from "@/app/(app)/attendance/actions";
import { BalanceCard } from "@/components/attendance/leave-view";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { LeaveBalance } from "@/lib/leave";

/** The person's leave balance; administrators and HR add or take off hours with a reason. */
export function LeaveAdjustCard({
  userId,
  balance,
  adjustments,
  canAdjust,
}: {
  userId: string;
  balance: LeaveBalance;
  adjustments: { id: string; year: number; hours: number; reason: string; created_at: string }[];
  canAdjust: boolean;
}) {
  const router = useRouter();
  const [sign, setSign] = useState<"-" | "+">("-");
  const [hours, setHours] = useState("");
  const [year, setYear] = useState(balance.year);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid gap-4">
      <BalanceCard balance={balance} title="Annual leave" />
      {canAdjust && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Adjust the balance</CardTitle>
            <CardDescription>
              E.g. when you start using the app: <b>take off</b> the leave already taken this year. Or <b>add</b> hours carried over. Kept in the audit log.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const n = Number(hours.replace(",", "."));
                if (!Number.isFinite(n) || n <= 0) return void toast.error("Enter the hours");
                setBusy(true);
                const res = await adjustLeave({ user_id: userId, year, hours: sign === "-" ? -n : n, reason });
                setBusy(false);
                if (!res.ok) return void toast.error(res.error);
                toast.success("Balance adjusted");
                setHours("");
                setReason("");
                router.refresh();
              }}
            >
              <div className="grid grid-cols-[auto_1fr_auto] items-end gap-2">
                <FormField id="adj-sign" label="Change">
                  <NativeSelect value={sign} onChange={(e) => setSign(e.target.value as "-" | "+")}>
                    <option value="-">Take off</option>
                    <option value="+">Add</option>
                  </NativeSelect>
                </FormField>
                <FormField id="adj-hours" label="Hours">
                  <Input value={hours} onChange={(e) => setHours(e.target.value)} inputMode="decimal" placeholder="e.g. 40" />
                </FormField>
                <FormField id="adj-year" label="Year">
                  <NativeSelect value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
                    {[balance.year - 1, balance.year, balance.year + 1].map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
              </div>
              <FormField id="adj-reason" label="Reason">
                <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Leave taken Jan–Nov before using the app" required />
              </FormField>
              <Button type="submit" disabled={busy} className="justify-self-start">
                {busy && <Loader2 className="animate-spin" aria-hidden />} Save
              </Button>
            </form>
            {adjustments.length > 0 && (
              <ul className="mt-4 grid gap-1 border-t pt-3 text-sm">
                {adjustments.map((a) => (
                  <li key={a.id} className="flex gap-2">
                    <span className="w-16 shrink-0 font-medium tabular-nums">
                      {a.hours > 0 ? "+" : ""}
                      {a.hours} h
                    </span>
                    <span className="min-w-0 flex-1 text-muted-foreground">
                      {a.year} · {a.reason}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
