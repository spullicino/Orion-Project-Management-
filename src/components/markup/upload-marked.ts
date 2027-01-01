"use client";

import { createPhotoUploads, registerPhotos } from "@/app/(app)/daily-update/actions";
import { createMaterialPhotoUploads, registerMaterialPhotos } from "@/app/(app)/materials/actions";
import { processPhoto } from "@/lib/images/compress";
import { uploadWithProgress } from "@/lib/offline/upload";

type Actions = {
  create: (input: unknown) => Promise<{ ok: boolean; error?: string; data?: { id: string; fullUrl: string; thumbUrl: string }[] }>;
  register: (input: unknown) => Promise<{ ok: boolean; error?: string }>;
};

/**
 * Adds a marked copy (Prompt 17) to a photo that's already saved: made smaller like any photo, uploaded with
 * a new id, and recorded on the same daily update / material request with `marked` (the original is left as
 * it is). The database rules decide who may add it, as for any photo. Resolves with an error message, or null.
 */
async function addMarked(key: "update_id" | "request_id", recordId: string, file: File, a: Actions): Promise<string | null> {
  const p = await processPhoto(file);
  URL.revokeObjectURL(p.previewUrl);
  try {
    const t = await a.create({ [key]: recordId, photos: [{ id: p.id, size: p.full.size, thumb_size: p.thumb.size, marked: true }] });
    if (!t.ok || !t.data?.[0]) return t.error ?? "Couldn't add the marked copy.";
    await uploadWithProgress(t.data[0].thumbUrl, p.thumb, () => {});
    await uploadWithProgress(t.data[0].fullUrl, p.full, () => {});
    const r = await a.register({ [key]: recordId, photos: [{ id: p.id, width: p.width, height: p.height, size: p.full.size, marked: true }] });
    return r.ok ? null : (r.error ?? "Couldn't add the marked copy.");
  } catch {
    return "The marked copy didn't finish uploading — check your signal and try again.";
  }
}

export const addMarkedDailyPhoto = (updateId: string, file: File) => addMarked("update_id", updateId, file, { create: createPhotoUploads, register: registerPhotos });
export const addMarkedMaterialPhoto = (requestId: string, file: File) =>
  addMarked("request_id", requestId, file, { create: createMaterialPhotoUploads, register: registerMaterialPhotos });
