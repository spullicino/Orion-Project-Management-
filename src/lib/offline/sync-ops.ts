/** What the phone may ask /api/sync to do (Prompt 20). Shared by the route and the phone. */
export const SYNC_OPS = [
  "punch",
  "visitAction",
  "saveWorkDone",
  "saveMaterial",
  "removeMaterial",
  "createDailyUpdate",
  "createPhotoUploads",
  "registerPhotos",
  "createDailyFileUploads",
  "registerDailyFiles",
  "createMaterialRequest",
  "createMaterialPhotoUploads",
  "registerMaterialPhotos",
] as const;
export type SyncOp = (typeof SYNC_OPS)[number];
