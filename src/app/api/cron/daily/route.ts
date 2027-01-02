import { NextResponse, type NextRequest } from "next/server";
import { todayISO } from "@/lib/board";
import { sendDigests } from "@/lib/notify/email";
import { sendPendingPush } from "@/lib/notify/push";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Runs once a day (Vercel Cron, see vercel.json): due/overdue reminders,
 * phone pushes, the email summary and housekeeping.
 * Protected by CRON_SECRET (Vercel sends it automatically as a Bearer token).
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const site = (process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin).replace(/\/$/, "");
  const report: Record<string, unknown> = {};
  try {
    const admin = createAdminClient();
    const { data: due, error } = await admin.rpc("create_due_notifications");
    if (error) throw error;
    report.reminders = due;
    // General tasks (database update 0026; before it this simply errors and is skipped).
    const { data: general } = await admin.rpc("create_general_task_due_notifications");
    report.generalReminders = general ?? 0;
    // Maintenance plans: reminders and jobs made by themselves (database update 0057; before it this just errors).
    const { data: maint } = await admin.rpc("queue_maint_reminders");
    report.maintenance = maint ?? 0;
    // Booked visits: a reminder the day before (database update 0066; before it this just errors).
    const { data: bookings } = await admin.rpc("queue_booking_reminders");
    report.bookingReminders = bookings ?? 0;
    // The morning after a visit, still open: "is it done?" (database update 0068; before it this just errors).
    const { data: followups } = await admin.rpc("queue_visit_followups");
    report.visitFollowups = followups ?? 0;
    // Access rights (database update 0075; before it this just errors): "ends in 7 days" reminders, and
    // note access that has ended (it already stopped working at its end time — this tells people).
    const { data: access } = await admin.rpc("access_expiry_run");
    report.access = access ?? null;
    // Tender deadlines (database update 0078; before it this just errors): submission in 3 days, clarifications
    // in 2, a decision still needed a week out, and tender tasks due tomorrow — once a day each.
    const { data: tenders } = await admin.rpc("tender_deadline_run");
    report.tenders = tenders ?? null;
    report.push = await sendPendingPush();
    report.email = await sendDigests(site, todayISO());
    await admin.rpc("cleanup_old_data");
    // Recycle bin (30 days) and audit log (2 years) — database update 0028; before it this just errors.
    await admin.rpc("cleanup_audit");
    return NextResponse.json({ ok: true, ...report });
  } catch (e) {
    console.error("daily job failed", e);
    return NextResponse.json({ ok: false, error: (e as Error).message, ...report }, { status: 500 });
  }
}
