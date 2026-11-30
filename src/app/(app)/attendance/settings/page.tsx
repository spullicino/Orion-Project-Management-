import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AttendanceSettings } from "@/components/attendance/attendance-settings";
import { DatabaseUpdateNotice } from "@/components/database-update-notice";
import { PageHeader } from "@/components/layout/page-header";
import { loadLeaveTypes, loadTaSettings } from "@/lib/data/attendance";
import { requireModule } from "@/lib/modules";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Time & Attendance settings" };

/** Administrators and HR: overtime rules and leave types. */
export default async function AttendanceSettingsPage() {
  const { profile, level } = await requireModule("attendance", "viewer");
  if (profile.role !== "admin" && level !== "viewer") redirect("/attendance");
  const supabase = await createClient();
  let settings, types;
  try {
    [settings, types] = await Promise.all([loadTaSettings(supabase), loadLeaveTypes(supabase)]);
  } catch {
    return <DatabaseUpdateNotice isAdmin={profile.role === "admin"} />;
  }
  return (
    <>
      <PageHeader title="Settings" description="Overtime rules and leave types for Time & Attendance." />
      <AttendanceSettings settings={settings} leaveTypes={types} />
    </>
  );
}
