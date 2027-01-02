import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { IMPORT_LIMIT, parseImport } from "@/lib/tenders";
import type { Json } from "@/types/database";

export const dynamic = "force-dynamic";

const MAX_BYTES = 2_000_000;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * The tender feed (write-only). POST the list (JSON, or CSV with Content-Type: text/csv) with
 * "Authorization: Bearer ortk_…" — a token an administrator made on Tenders → Import. It can only add and
 * update tenders (new / updated / cancelled, never twice) and read nothing back. The token is checked by the
 * database (only its SHA-256 is stored; revoked tokens and tokens of people no longer administrators fail).
 */
export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(ortk_[A-Za-z0-9_-]{20,80})$/.exec(auth);
  if (!m) return json({ error: "Send Authorization: Bearer <token>" }, 401);
  const length = Number(req.headers.get("content-length") ?? "0");
  if (length > MAX_BYTES) return json({ error: "Too large — at most 2 MB" }, 413);
  const text = await req.text();
  if (text.length > MAX_BYTES) return json({ error: "Too large — at most 2 MB" }, 413);
  const parsed = parseImport(text);
  if (parsed.problem) return json({ error: parsed.problem }, 400);
  if (parsed.rows.length > IMPORT_LIMIT) return json({ error: `At most ${IMPORT_LIMIT} tenders at a time` }, 400);
  const hash = createHash("sha256").update(m[1]).digest("hex");
  // The database checks the token itself (this key only lets the server call that one function).
  const { data, error } = await createAdminClient().rpc("tender_import_token", { p_hash: hash, p_rows: parsed.rows as unknown as Json });
  if (error) return /Token not valid/.test(error.message) ? json({ error: "Token not valid" }, 401) : json({ error: "Import failed" }, 500);
  return json({ ok: true, ...(data as Record<string, unknown>), ignored_columns: parsed.ignored });
}
