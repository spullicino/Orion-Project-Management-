"use client";

import { Download, Loader2, Printer } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { DayResult, EmployeeRow, ProjectRow } from "@/lib/costing";

export type ReportData = {
  month: string;
  label: string;
  projects: ProjectRow[];
  employees: EmployeeRow[];
  days: DayResult[];
  toDate: Record<string, number>;
  leaveTypes: string[];
  names: Record<string, string>;
  showCost: boolean;
};

/** Excel (four sheets) and Print / Save as PDF for the monthly report. */
export function ReportActions({ data }: { data: ReportData }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const { downloadMonthlyReport } = await import("@/lib/attendance-report-xlsx");
            await downloadMonthlyReport(data);
          } catch {
            toast.error("Couldn't make the Excel file");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />} Excel
      </Button>
      <Button variant="outline" onClick={() => window.print()}>
        <Printer aria-hidden /> Print / Save as PDF
      </Button>
    </div>
  );
}
