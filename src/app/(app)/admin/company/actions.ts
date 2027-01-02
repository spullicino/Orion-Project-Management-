"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session";
import { loadCompanySettings } from "@/lib/data/quotes";
import { createClient } from "@/lib/supabase/server";
import { companySettingsSchema, logoTicketSchema } from "@/lib/validation/quotes";

/**
 * Admin → Company & PDF (database update 0081). Administrators only (the database's rule too). Changing a
 * detail clears "Details confirmed" unless it is confirmed in the same save, and sending stays off until the
 * details are confirmed and the VAT rates signed off (the database enforces both).
 */
type Result = { ok: true; message?: string } | { ok: false; error: string };
const friendly = (msg: string) => {
  if (/does not exist|schema cache|Could not find the (table|function)/i.test(msg)) return "Run database update 0081 first.";
  if (/company_settings_sending/.test(msg)) return "Sending needs the registered name, VAT number and address, confirmed details and the VAT sign-off.";
  if (/row-level security|permission denied/.test(msg)) return "Only administrators can change the company details.";
  return msg.replace(/^.*?ERROR:\s*/, "");
};
const DETAILS = ["registered_name", "trading_name", "company_number", "vat_number", "address", "phone", "email", "website", "bank_name", "bank_account_name", "bank_iban", "bank_bic"] as const;

export async function saveCompanySettings(input: unknown): Promise<Result> {
  await requireRole("admin");
  const p = companySettingsSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Please check the details" };
  const v = p.data;
  const supabase = await createClient();
  const now = await loadCompanySettings(supabase);
  if (!now) return { ok: false, error: "Run database update 0081 first." };
  const changed = DETAILS.some((k) => (v[k] ?? null) !== (now[k] ?? null));
  const stamp = new Date().toISOString();
  const patch: Record<string, unknown> = {
    ...Object.fromEntries(DETAILS.map((k) => [k, v[k] ?? null])),
    default_validity_days: v.default_validity_days,
    default_payment_terms: v.default_payment_terms ?? null,
    pdf_footer: v.pdf_footer ?? null,
    vat_signoff_note: v.vat_signoff_note ?? null,
  };
  // Confirming in this save stamps it afresh; unticking clears it. (A changed detail clears it in the database.)
  if (!v.confirm_details) patch.details_confirmed_at = null;
  else if (!now.details_confirmed_at || changed) patch.details_confirmed_at = stamp;
  if (!v.vat_signed_off) patch.vat_signed_off_at = null;
  else if (!now.vat_signed_off_at) patch.vat_signed_off_at = stamp;
  const ready = v.confirm_details && v.vat_signed_off && !!v.registered_name && !!v.vat_number && !!v.address;
  if (v.sending_enabled && !ready) return { ok: false, error: "Sending needs the registered name, VAT number and address, confirmed details and the VAT sign-off." };
  patch.sending_enabled = v.sending_enabled;
  const { error } = await supabase.from("company_settings").update(patch as never).eq("id", true);
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/admin/company");
  revalidatePath("/crm/quotes", "layout");
  return { ok: true, message: changed && !v.confirm_details && now.details_confirmed_at ? "Saved. The details changed, so they need confirming again before quotes can be sent." : "Saved" };
}

/** A one-time upload link for the logo (PNG or JPEG, up to 2 MB), under quotes/company/. */
export async function logoUploadTicket(input: unknown): Promise<{ ok: true; path: string; token: string } | { ok: false; error: string }> {
  await requireRole("admin");
  const p = logoTicketSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Choose a PNG or JPEG logo" };
  const supabase = await createClient();
  const path = `company/logo-${randomUUID()}.${p.data.type === "image/png" ? "png" : "jpg"}`;
  const { data, error } = await supabase.storage.from("quotes").createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "The logo couldn't be uploaded — only administrators can." };
  return { ok: true, path: data.path, token: data.token };
}

/** Use the uploaded logo (or none: the PDF then prints the company name). Needs the details confirming again. */
export async function setCompanyLogo(path: string | null): Promise<Result> {
  await requireRole("admin");
  if (path !== null && !/^company\/logo-[0-9a-f-]{36}\.(png|jpg)$/.test(path)) return { ok: false, error: "That logo isn't valid" };
  const supabase = await createClient();
  const { error } = await supabase.from("company_settings").update({ logo_path: path } as never).eq("id", true);
  if (error) return { ok: false, error: friendly(error.message) };
  revalidatePath("/admin/company");
  return { ok: true, message: "Logo saved. Confirm the details again before sending." };
}
