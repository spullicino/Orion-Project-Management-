import { NextResponse, type NextRequest } from "next/server";
import { anonQuotes } from "@/lib/quote-link";
import { isQuoteToken } from "@/lib/quote-send";
import { signedQuoteFile } from "@/lib/quotes-server";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

/** The client's PDF: exactly the one that was sent. The database checks the link is live and logs it. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isQuoteToken(token)) return new NextResponse("This link isn't available", { status: 404, headers: NO_STORE });
  if (!(await rateLimit("quoteLink", await clientIp()))) return new NextResponse("Too many requests — try again in a few minutes", { status: 429, headers: NO_STORE });
  const { data } = await anonQuotes().rpc("quote_link_file", { p_token: token, p_file: null });
  const file = data?.[0];
  if (!file) return new NextResponse("This link isn't available", { status: 404, headers: NO_STORE });
  // The database said this link may have this file: only now is it signed, for one minute.
  const url = await signedQuoteFile(createAdminClient(), file.storage_path, file.file_name);
  if (!url) return new NextResponse("The file couldn't be opened", { status: 502, headers: NO_STORE });
  return NextResponse.redirect(url, { status: 302, headers: NO_STORE });
}
