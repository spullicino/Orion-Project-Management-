"use server";

import { headers } from "next/headers";
import { answerCodeEmail, type AnswerKind } from "@/lib/quote-answer";
import { sendCustomerEmail } from "@/lib/mail/send";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { answerConfirmSchema, answerStartSchema } from "@/lib/validation/quotes";

/**
 * The client answers their quote (Prompt 25C). There is no sign-in on a quote link, so instead of
 * requireActiveProfile() each action checks, in order: the input (Zod, including the 48-character token), a per-IP
 * rate limit, and then the database functions quote_response_start / quote_response_confirm, which check the
 * token, that the quote can still be answered and the code. Those two are granted to the service role only —
 * start returns the code so it can be emailed — which is why the admin client is used, for these calls alone.
 */

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const friendly = (message: string) =>
  /permission denied|JWT|fetch failed|ECONNREFUSED/i.test(message) ? "Something went wrong — please try again in a minute" : message.replace(/^.*?ERROR:\s*/, "");

async function evidence() {
  const h = await headers();
  return { ip: (await clientIp()).slice(0, 64), ua: (h.get("user-agent") ?? "").slice(0, 300) };
}

export async function requestAnswerCode(input: unknown): Promise<Result<{ codeId: string; masked: string }>> {
  const v = answerStartSchema.safeParse(input);
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Check the form" };
  const { ip, ua } = await evidence();
  if (!(await rateLimit("quoteAnswer", ip))) return { ok: false, error: "Too many tries from here — please wait a while and try again" };
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("quote_response_start", {
    p_token: v.data.token,
    p_kind: v.data.kind,
    p_options: v.data.options,
    p_name: v.data.name,
    p_email_index: v.data.email,
    p_message: v.data.message || null,
    p_ip: ip,
    p_user_agent: ua,
  });
  if (error || !data) return { ok: false, error: friendly(error?.message ?? "This link isn't available") };
  const s = data as unknown as { code_id: string; code: string; email: string; masked: string; ref: string; rev: string; title: string };
  const mail = answerCodeEmail({ ref: s.ref, rev: s.rev, title: s.title, code: s.code, kind: v.data.kind as AnswerKind });
  let sent = false;
  try {
    sent = await sendCustomerEmail(admin, { to: s.email, ...mail }, "Orion Group");
  } catch (e) {
    console.error("quote answer code email failed", (e as Error).message);
  }
  if (!sent) {
    // Not the client's fault: the code doesn't count against them.
    await admin.rpc("quote_response_void", { p_code: s.code_id });
    return { ok: false, error: "We couldn't send the code just now — please try again later, or reply to the email the quotation came with" };
  }
  return { ok: true, data: { codeId: s.code_id, masked: s.masked } };
}

export type AnswerDone = { kind: AnswerKind; ref: string; name: string; email: string; options: string[]; sell_excl: number | null; vat_total: number | null; sell_incl: number | null; at: string };

export async function confirmAnswer(input: unknown): Promise<Result<AnswerDone> & { again?: boolean }> {
  const v = answerConfirmSchema.safeParse(input);
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Type the 6-digit code from the email" };
  const { ip, ua } = await evidence();
  if (!(await rateLimit("quoteAnswerCode", ip))) return { ok: false, error: "Too many tries from here — please wait a while and try again" };
  const { data, error } = await createAdminClient().rpc("quote_response_confirm", {
    p_token: v.data.token,
    p_code_id: v.data.codeId,
    p_code: v.data.code,
    p_ip: ip,
    p_user_agent: ua,
  });
  if (error || !data) return { ok: false, error: friendly(error?.message ?? "Something went wrong — please try again") };
  const r = data as unknown as { ok: boolean; reason?: string; again?: boolean } & AnswerDone;
  if (!r.ok) return { ok: false, error: r.reason ?? "That code isn't right", again: !!r.again };
  // No revalidatePath: the page shows the result, then reloads when the client closes it.
  return { ok: true, data: { kind: r.kind, ref: r.ref, name: r.name, email: r.email, options: r.options, sell_excl: r.sell_excl, vat_total: r.vat_total, sell_incl: r.sell_incl, at: r.at } };
}
