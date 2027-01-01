import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { punch } from "@/app/(app)/attendance/actions";
import { removeMaterial, saveMaterial, saveWorkDone, visitAction } from "@/app/(app)/aftersales/visit-actions";
import { createDailyFileUploads, createDailyUpdate, createPhotoUploads, registerDailyFiles, registerPhotos } from "@/app/(app)/daily-update/actions";
import { createMaterialPhotoUploads, createMaterialRequest, registerMaterialPhotos } from "@/app/(app)/materials/actions";
import { getCurrentProfile } from "@/lib/auth/session";
import { SYNC_OPS, type SyncOp } from "@/lib/offline/sync-ops";

export const dynamic = "force-dynamic";

/**
 * The Sync Centre's way in (Prompt 20). Things saved on a phone without signal are sent here with a
 * plain request (with its own timeout) instead of as a Next server action: server actions wait in
 * the page's navigation queue, and after a spell offline that queue can stay blocked until the app
 * is reloaded — so nothing would send. Each operation is the very same server function the screens
 * use, so the checks are identical: signed in and active, the person's role/module, Zod validation,
 * then the database's own row rules (RLS). Only this fixed list can be called.
 */
const OPS: Record<SyncOp, (a: unknown) => Promise<{ ok: boolean; error?: string; data?: unknown }>> = {
  punch: (a: unknown) => punch(a),
  visitAction: (a: unknown) => visitAction(a),
  saveWorkDone: (a: unknown) => {
    const v = z.object({ visitId: z.string(), text: z.string() }).safeParse(a);
    return v.success ? saveWorkDone(v.data.visitId, v.data.text) : Promise.resolve({ ok: false as const, error: "Invalid change" });
  },
  saveMaterial: (a: unknown) => saveMaterial(a),
  removeMaterial: (a: unknown) => (typeof a === "string" ? removeMaterial(a) : Promise.resolve({ ok: false as const, error: "Invalid material" })),
  createDailyUpdate: (a: unknown) => createDailyUpdate(a),
  createPhotoUploads: (a: unknown) => createPhotoUploads(a),
  registerPhotos: (a: unknown) => registerPhotos(a),
  createDailyFileUploads: (a: unknown) => createDailyFileUploads(a),
  registerDailyFiles: (a: unknown) => registerDailyFiles(a),
  createMaterialRequest: (a: unknown) => createMaterialRequest(a),
  createMaterialPhotoUploads: (a: unknown) => createMaterialPhotoUploads(a),
  registerMaterialPhotos: (a: unknown) => registerMaterialPhotos(a),
};

const bodySchema = z.object({ op: z.enum(SYNC_OPS), arg: z.unknown() });
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

export async function POST(request: NextRequest) {
  // Same-site only (what server actions check too): a page elsewhere can't send on someone's behalf.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return json({ ok: false, error: "Not allowed" }, 403);
  const me = await getCurrentProfile();
  if (!me) return json({ ok: false, error: "SIGNED_OUT" });
  if (me.status !== "active") return json({ ok: false, error: "Your account isn't active." });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ ok: false, error: "Invalid request" }, 400);
  return json(await OPS[parsed.data.op](parsed.data.arg));
}
