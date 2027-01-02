import { NextResponse, type NextRequest } from "next/server";
import { getSessionState } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * Download a tender file. The bucket has no read rule at all: the database function checks this person may
 * download it (tender.download on that tender — tender-only people only for a tender they're on) and writes
 * the download to the audit log; only then is a one-minute link signed here.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const state = await getSessionState();
  if (!state.userId || !state.profile || state.profile.status !== "active") return new NextResponse("Sign in first", { status: 401, headers: NO_STORE });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404, headers: NO_STORE });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("tender_file_download", { p_file: id });
  const file = data?.[0];
  if (error || !file) {
    const denied = !!error && /can't download/i.test(error.message);
    return new NextResponse(denied ? "You can't download this tender's files" : "Not found", { status: denied ? 403 : 404, headers: NO_STORE });
  }
  // Checked and audited above: now (and only now) the private file is signed, for one minute.
  let url: string | null = null;
  try {
    const signed = await createAdminClient().storage.from("tenders").createSignedUrl(file.storage_path, 60, { download: file.file_name });
    url = signed.data?.signedUrl ?? null;
  } catch {
    url = null;
  }
  if (!url) return new NextResponse("The file couldn't be opened", { status: 502, headers: NO_STORE });
  return NextResponse.redirect(url, { status: 302, headers: NO_STORE });
}
