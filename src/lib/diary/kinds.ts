import type { DailyUpdate, DiaryKind } from "@/types/diary";

/** Does this update belong under the Diary's "Show" filter? */
export function matchesKind(u: Pick<DailyUpdate, "photos" | "issues" | "materials">, kind: DiaryKind | null | undefined) {
  if (!kind) return true;
  if (kind === "photos") return u.photos.length > 0;
  if (kind === "materials") return (u.materials?.length ?? 0) > 0;
  return !!u.issues?.trim();
}

