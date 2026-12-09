import { maxBytesFor } from "@/lib/validation/projects";

/**
 * Gets a file ready to upload: phone photos are made smaller (still clear) so they
 * upload quickly on site. Throws a friendly message when it's too large.
 */
export async function prepareUpload(file: File): Promise<{ blob: Blob; name: string; type: string }> {
  let blob: Blob = file;
  let name = file.name;
  let type = file.type || "application/octet-stream";
  if (file.type.startsWith("image/") && !/heic|heif|gif/.test(file.type)) {
    try {
      const { default: imageCompression } = await import("browser-image-compression");
      blob = await imageCompression(file, { maxWidthOrHeight: 2200, initialQuality: 0.85, maxSizeMB: 1.8, useWebWorker: true, fileType: "image/jpeg" });
      name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
      type = "image/jpeg";
    } catch {
      /* send as it is */
    }
  }
  if (blob.size > maxBytesFor(type)) throw new Error(type.startsWith("video/") ? `${file.name} is longer than allowed (max 200 MB) — try a shorter clip.` : `${file.name} is larger than 25 MB.`);
  return { blob, name, type };
}
