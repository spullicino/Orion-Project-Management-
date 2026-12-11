import type { Metadata } from "next";
import { MaintReportView } from "@/components/aftersales/maint-report-view";
import type { MaintReportData } from "@/lib/maintenance-report";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Maintenance report · Aftersales" };
const nowMs = () => Date.now();

export default async function MaintReportPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireModule("aftersales");
  const thisMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta", year: "numeric", month: "2-digit" }).format(new Date(nowMs()));
  const months = Array.from({ length: 13 }, (_, i) => {
    const d = new Date(`${thisMonth}-15T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - i);
    return d.toISOString().slice(0, 7);
  });
  const sp = await searchParams;
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : thisMonth;
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("as_maint_report", { p_from: `${month}-01`, p_to: `${month}-${String(last).padStart(2, "0")}` });
  if (error) {
    return (
      <div className="rounded-xl border border-dashed p-6 text-sm">
        <p className="font-medium">The maintenance report needs database update 0057.</p>
        <p className="mt-1 text-muted-foreground">An administrator runs it once in Supabase → SQL Editor.</p>
      </div>
    );
  }
  return <MaintReportView data={data as MaintReportData} month={month} months={months} isPast={month < thisMonth} />;
}
