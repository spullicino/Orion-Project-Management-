"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { saveProjectBudget } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

/** Project Settings: budget hours, compared with the hours worked (Time & Attendance reports). */
export function ProjectBudgetCard({ projectId, budgetHours }: { projectId: string; budgetHours: number | null }) {
  const router = useRouter();
  const [v, setV] = useState(budgetHours != null ? String(budgetHours) : "");
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Budget hours</CardTitle>
        <CardDescription>The labour hours planned for this project. Time &amp; Attendance reports compare it with the hours actually worked.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const n = v.trim() === "" ? null : Number(v.replace(",", "."));
            if (n !== null && (!Number.isFinite(n) || n < 0)) return void toast.error("Enter the hours as a number.");
            setBusy(true);
            const res = await saveProjectBudget({ project_id: projectId, budget_hours: n });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Budget hours saved");
            router.refresh();
          }}
        >
          <FormField id="budget-hours" label="Hours">
            <Input value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" placeholder="e.g. 500" className="w-40" />
          </FormField>
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 className="animate-spin" aria-hidden />} Save
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
