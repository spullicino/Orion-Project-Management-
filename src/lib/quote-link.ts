import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";
import { getSessionState } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import type { LinkRespond } from "@/lib/quote-answer";
import { isQuoteToken, type CustomerDoc } from "@/lib/quote-send";

/** What a client's link shows (quote_link_open): the customer version as sent — never a cost or margin. */
export type LinkQuote = {
  doc: CustomerDoc;
  sent_at: string;
  valid_until: string | null;
  expired: boolean;
  replaced_by: string | null;
  files: { id: string; name: string; kind: string; size: number | null }[];
  /** 0082: can the client answer here, where the code can go (masked) and what they answered. Missing before 0082. */
  respond?: LinkRespond;
  withdrawn?: undefined;
};
/** 0082: a withdrawn quote's link says so — no prices. (Before 0082 it was simply unavailable.) */
export type WithdrawnLink = { withdrawn: true; ref: string; rev: string; title: string };

/** An anonymous client (no cookies): the link works only through the two database functions granted to anon. */
export const anonQuotes = () => createSupabaseClient(env.supabaseUrl, env.supabasePublishableKey, { auth: { persistSession: false } });

/** Signed-in staff opening a link don't count as the client viewing it. */
export async function isStaffViewer(): Promise<boolean> {
  try {
    const s = await getSessionState();
    return !!s.userId && s.profile?.status === "active";
  } catch {
    return false;
  }
}

export const openQuoteLink = cache(async (token: string, count: boolean): Promise<LinkQuote | WithdrawnLink | "limited" | null> => {
  if (!isQuoteToken(token) || !env.supabaseUrl) return null;
  if (!(await rateLimit("quoteLink", await clientIp()))) return "limited";
  const { data, error } = await anonQuotes().rpc("quote_link_open", { p_token: token, p_count: count });
  if (error) {
    console.error("quote link lookup failed", error.message);
    return null;
  }
  return (data as LinkQuote | WithdrawnLink | null) ?? null;
});
