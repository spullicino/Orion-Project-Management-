import { NextResponse, type NextRequest } from "next/server";
import { getSessionState } from "@/lib/auth/session";
import { signedQuoteFile } from "@/lib/quotes-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * Download a quote attachment (staff). The bucket has no read rule: the database function checks this
 * person can see the quote and logs the download; only then is a one-minute link signed here.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const state = await getSessionState();
  if (!state.userId || !state.profile || state.profile.status !== "active") return new NextResponse("Sign in first", { status: 401, headers: NO_STORE });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404, headers: NO_STORE });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_attachment_download", { p_file: id });
  const file = data?.[0];
  if (error || !file) return new NextResponse("Not found", { status: 404, headers: NO_STORE });
  const url = await signedQuoteFile(createAdminClient(), file.storage_path, file.file_name);
  if (!url) return new NextResponse("The file couldn't be opened", { status: 502, headers: NO_STORE });
  return NextResponse.redirect(url, { status: 302, headers: NO_STORE });
}
