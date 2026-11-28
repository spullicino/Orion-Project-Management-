import { AttendanceTabs } from "@/components/attendance/attendance-tabs";
import { requireModule } from "@/lib/modules";

/** Time & Attendance: only for people an administrator gave access to (Admin → Modules). */
export default async function AttendanceLayout({ children }: { children: React.ReactNode }) {
  const { level } = await requireModule("attendance");
  return (
    <>
      {level !== "agent" && <AttendanceTabs manager={level === "manager"} />}
      {children}
    </>
  );
}
