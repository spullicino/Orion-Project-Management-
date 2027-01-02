import { NextResponse, type NextRequest } from "next/server";
import { getSessionState } from "@/lib/auth/session";
import { maltaToday, type CustomerDoc } from "@/lib/quote-send";
import { renderQuotePdf, signedQuoteFile } from "@/lib/quotes-server";
import { getSiteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow" };

/**
 * A quote's customer PDF for staff. The database checks this person may have it (prices, and edit / export /
 * send rights) and logs it. A sent revision gives exactly the stored PDF that was sent; any other revision a
 * DRAFT preview made now from the customer version (never costs).
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ rev: string }> }) {
  const { rev } = await params;
  const state = await getSessionState();
  if (!state.userId || !state.profile || state.profile.status !== "active") return new NextResponse("Sign in first", { status: 401, headers: NO_STORE });
  if (!/^[0-9a-f-]{36}$/i.test(rev)) return new NextResponse("Not found", { status: 404, headers: NO_STORE });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_pdf_doc", { p_revision: rev });
  if (error || !data) {
    const denied = !!error && /can't make/i.test(error.message);
    return new NextResponse(denied ? "You can't download this quote's PDF" : "Not found", { status: denied ? 403 : 404, headers: NO_STORE });
  }
  const d = data as { sent: boolean; doc: CustomerDoc; pdf_path?: string; file_name: string };
  // Checked and logged above: only now is the private bucket used.
  const admin = createAdminClient();
  if (d.sent && d.pdf_path) {
    const url = await signedQuoteFile(admin, d.pdf_path, d.file_name);
    if (!url) return new NextResponse("The PDF couldn't be opened", { status: 502, headers: NO_STORE });
    return NextResponse.redirect(url, { status: 302, headers: NO_STORE });
  }
  const pdf = await renderQuotePdf(admin, d.doc, { draft: true, issued: maltaToday(Date.now()), site: await getSiteUrl() });
  return new NextResponse(Buffer.from(pdf.bytes), {
    headers: { ...NO_STORE, "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${d.file_name.replace(/[^\w.-]/g, "_")}"` },
  });
}
