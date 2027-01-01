import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth/session";
import { listTemplates } from "@/lib/data/templates";
import { TEMPLATE_KINDS } from "@/lib/templates/model";

export const dynamic = "force-dynamic";

/**
 * Templates for a "Use template" picker (Prompt 21). A plain request rather than a server action, so a
 * picker opened on weak signal fails cleanly (the phone then uses the copy it saved last time) instead of
 * waiting in the page's action queue. Only what the person can see: the database's row rules decide.
 */
export async function GET(req: NextRequest) {
  const kind = z.enum(TEMPLATE_KINDS).safeParse(req.nextUrl.searchParams.get("kind"));
  const headers = { "cache-control": "no-store" };
  if (!kind.success) return NextResponse.json({ ok: false, error: "Unknown kind" }, { status: 400, headers });
  const me = await getCurrentProfile();
  if (!me) return NextResponse.json({ ok: false, error: "SIGNED_OUT" }, { status: 401, headers });
  if (me.status !== "active") return NextResponse.json({ ok: false, error: "Your account isn't active." }, { status: 403, headers });
  return NextResponse.json({ ok: true, data: await listTemplates({ kind: kind.data }) }, { headers });
}
