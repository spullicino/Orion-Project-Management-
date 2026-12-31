export type Person = { first_name: string | null; last_name: string | null; email: string | null; avatar_url?: string | null };

export type DiaryPhoto = {
  id: string;
  storage_path: string;
  width: number | null;
  height: number | null;
  caption: string | null;
  /** Signed URLs, added on the server. */
  thumb_url?: string | null;
  full_url?: string | null;
};

/** A file on a daily update (PDF, drawing, document) — opened via /api/daily-files/<id>. */
export type DiaryFile = {
  id: string;
  daily_update_id: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  uploaded_by: string | null;
  created_at: string;
};

/** The project's Files list. */
export type ProjectFile = DiaryFile & { work_date: string; uploader: Person | null };

export type DailyUpdate = {
  id: string;
  /** null = an other job (not a project): see job_name. */
  project_id: string | null;
  job_name?: string | null;
  job_location?: string | null;
  ticket?: { number: number; ref: string } | null;
  author_id: string;
  work_date: string;
  work_done: string;
  hours: number | null;
  issues: string | null;
  /** Material requests made from this update (Materials needed). Empty until migration 0073 is run. */
  materials?: LinkedMaterial[];
  created_at: string;
  updated_at: string;
  /** For other jobs: { id: null, name: "Other job · …", color: grey }. */
  project: { id: string | null; name: string; color: string };
  author: Person;
  author_avatar_src?: string | null;
  photos: DiaryPhoto[];
  /** Added on the server (empty before database update 0065). */
  files?: DiaryFile[];
};

export type GalleryPhoto = DiaryPhoto & {
  created_at: string;
  work_date: string;
  daily_update_id: string;
  author: Person;
};

export type DailyStatus = {
  /** id null = the "Other jobs (not a project)" line. */
  project: { id: string | null; name: string; color: string };
  update_count: number;
  people: (Person & { user_id: string; posted: boolean; avatar_src?: string | null })[];
}[];

/** Diary "Show" filter: only updates with photos, with a material request made from them, or with issues / delays. */
export const DIARY_KINDS = ["photos", "materials", "issues"] as const;
export type DiaryKind = (typeof DIARY_KINDS)[number];

export type FeedQuery = {
  project?: string | null;
  kind?: DiaryKind | null;
  from?: string | null;
  to?: string | null;
  author?: string | null;
  before?: { date: string; created: string } | null;
  limit?: number;
};

export const thumbPath = (storagePath: string) => storagePath.replace(/\.jpg$/, "_thumb.jpg");

/** A material request made from a daily update. */
export type LinkedMaterial = { id: string; number: number; status: string; needed_by: string | null; items: { name: string; quantity: number; unit: string }[] };
