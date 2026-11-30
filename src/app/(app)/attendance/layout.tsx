import { AttendanceTabs } from "@/components/attendance/attendance-tabs";
import { requireModule } from "@/lib/modules";

/** Time & Attendance: only for people an administrator gave access to (Admin → Modules). */
export default async function AttendanceLayout({ children }: { children: React.ReactNode }) {
  const { profile, level } = await requireModule("attendance");
  return (
    <>
      <AttendanceTabs employee={level === "agent"} manager={level === "manager"} hr={profile.role === "admin" || level === "viewer"} />
      {children}
    </>
  );
}
