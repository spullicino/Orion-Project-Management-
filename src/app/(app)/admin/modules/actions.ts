"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; error: string };
const input = z.object({ userId: z.string().uuid(), module: z.enum(["aftersales", "attendance", "crm"]), level: z.enum(["agent", "manager", "viewer"]).nullable() });

/** Administrators: give someone access to a module (Agent / Manager) or take it away (null). */
export async function setModuleAccess(raw: unknown): Promise<Result> {
  const me = await requireRole("admin");
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid choice" };
  const { userId, module, level } = parsed.data;
  if (level === "viewer" && module === "aftersales") return { ok: false, error: "View-only is only for Time & Attendance and CRM." };
  const supabase = await createClient();
  const { error } = level
    ? await supabase.from("module_access").upsert({ user_id: userId, module, level, granted_by: me.id }, { onConflict: "user_id,module" })
    : await supabase.from("module_access").delete().eq("user_id", userId).eq("module", module);
  if (error && module === "crm") return { ok: false, error: /module_access_module_check|viewer_attendance_only|does not exist|schema cache/.test(error.message) ? "Run database update 0076 first." : /Tender-only and external/.test(error.message) ? "Tender-only and external people can't have CRM." : error.message };
  if (error) return { ok: false, error: /does not exist|schema cache/.test(error.message) ? module === "attendance" ? (level === "viewer" ? "Run database update 0041 first." : "Run database update 0040 first.") : "Run database update 0033 first." : error.message };
  revalidatePath("/admin/modules");
  revalidatePath("/", "layout");
  return { ok: true };
}
