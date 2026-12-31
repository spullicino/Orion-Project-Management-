import "server-only";
import { dbError } from "@/lib/data/db-errors";
import { matchesKind } from "@/lib/diary/kinds";
import { resolveAvatarUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { thumbPath, type DailyStatus, type DailyUpdate, type DiaryFile, type LinkedMaterial, type DiaryPhoto, type FeedQuery, type GalleryPhoto, type ProjectFile } from "@/types/diary";

type Supa = Awaited<ReturnType<typeof createClient>>;
const SIGN_SECONDS = 60 * 60 * 2;

/** Adds short-lived URLs for each photo's thumbnail and full-size image (one request for all of them). */
export async function signPhotos<T extends DiaryPhoto>(supabase: Supa, photos: T[], opts: { full?: boolean } = { full: true }): Promise<T[]> {
  if (!photos.length) return photos;
  const paths = photos.flatMap((p) => (opts.full ? [p.storage_path, thumbPath(p.storage_path)] : [thumbPath(p.storage_path)]));
  const { data } = await supabase.storage.from("project-files").createSignedUrls(paths, SIGN_SECONDS);
  const urls = new Map((data ?? []).filter((d) => d.path && d.signedUrl).map((d) => [d.path!, d.signedUrl]));
  return photos.map((p) => ({
    ...p,
    thumb_url: urls.get(thumbPath(p.storage_path)) ?? null,
    full_url: opts.full ? (urls.get(p.storage_path) ?? null) : null,
  }));
}

/** One page of the feed as the database returns it. */
async function feedPage(supabase: Supa, q: FeedQuery, before: FeedQuery["before"], limit: number) {
  const { data, error } = await supabase.rpc("get_daily_feed", {
    p_project: q.project ?? null,
    p_from: q.from ?? null,
    p_to: q.to ?? null,
    p_author: q.author ?? null,
    p_before_date: before?.date ?? null,
    p_before_created: before?.created ?? null,
    p_limit: limit,
  });
  if (error) throw dbError("Could not load daily updates", error);
  return (data ?? []) as unknown as DailyUpdate[];
}

/** Material requests made from these updates (migration 0073). Before it's run: none (never guessed). */
export async function materialsFor(supabase: Supa, ids: string[]): Promise<Map<string, LinkedMaterial[]>> {
  const out = new Map<string, LinkedMaterial[]>();
  if (!ids.length) return out;
  const { data, error } = await supabase
    .from("material_requests")
    .select("id, number, status, needed_by, daily_update_id, material_request_items(name, quantity, unit, position)")
    .in("daily_update_id", ids)
    .order("number");
  if (error) return out; // e.g. the column isn't there yet
  for (const r of (data ?? []) as unknown as (LinkedMaterial & { daily_update_id: string; material_request_items: { name: string; quantity: number; unit: string; position: number }[] })[]) {
    const items = [...(r.material_request_items ?? [])].sort((a, b) => a.position - b.position).map(({ name, quantity, unit }) => ({ name, quantity: Number(quantity), unit }));
    const list = out.get(r.daily_update_id) ?? [];
    list.push({ id: r.id, number: r.number, status: r.status, needed_by: r.needed_by, items });
    out.set(r.daily_update_id, list);
  }
  return out;
}

/** How far back a "Show" filter looks for one page of matches (pages of 50 updates). */
const KIND_SCAN_PAGES = 10;

export async function getDailyFeed(q: FeedQuery, opts: { fullPhotos?: boolean; /** skip photo links and avatars (spreadsheet exports) */ textOnly?: boolean } = {}): Promise<DailyUpdate[]> {
  const supabase = await createClient();
  const limit = q.limit ?? 20;
  let raw: DailyUpdate[];
  let materials: Map<string, LinkedMaterial[]>;
  if (!q.kind) {
    raw = await feedPage(supabase, q, q.before, limit);
    materials = await materialsFor(supabase, raw.map((u) => u.id));
  } else {
    // The filter isn't in the database function: read further back, page by page, until one page of matches.
    raw = [];
    materials = new Map();
    let before = q.before;
    for (let i = 0; i < KIND_SCAN_PAGES && raw.length < limit; i++) {
      const page = await feedPage(supabase, q, before, 50);
      const m = await materialsFor(supabase, page.map((u) => u.id));
      m.forEach((v, k) => materials.set(k, v));
      raw.push(...page.filter((u) => matchesKind({ ...u, materials: m.get(u.id) }, q.kind)));
      if (page.length < 50) break;
      const last = page[page.length - 1];
      before = { date: last.work_date, created: last.created_at };
    }
    raw = raw.slice(0, limit);
  }
  const files = await filesFor(supabase, raw.map((u) => u.id));
  const updates = raw.map((u) => ({ ...u, files: files.get(u.id) ?? [], materials: materials.get(u.id) ?? [] }));
  if (opts.textOnly) return updates;
  const allPhotos = await signPhotos(supabase, updates.flatMap((u) => u.photos), { full: opts.fullPhotos ?? true });
  const byId = new Map(allPhotos.map((p) => [p.id, p]));
  const avatars = await resolveAvatarUrls(supabase, updates.map((u) => u.author.avatar_url));
  return updates.map((u, i) => ({ ...u, author_avatar_src: avatars[i], photos: u.photos.map((p) => byId.get(p.id) ?? p) }));
}

const FILE_COLUMNS = "id, daily_update_id, file_name, mime_type, size_bytes, uploaded_by, created_at";

/** Files on these updates, by update (none before database update 0065). */
async function filesFor(supabase: Supa, ids: string[]): Promise<Map<string, DiaryFile[]>> {
  const byUpdate = new Map<string, DiaryFile[]>();
  if (!ids.length) return byUpdate;
  const { data, error } = await supabase.from("daily_update_files").select(FILE_COLUMNS).in("daily_update_id", ids).order("created_at");
  if (error) return byUpdate;
  for (const f of (data ?? []) as DiaryFile[]) byUpdate.set(f.daily_update_id, [...(byUpdate.get(f.daily_update_id) ?? []), f]);
  return byUpdate;
}

/** A project's daily update files, newest first (the project's Files tab). */
export async function getProjectFiles(q: { project: string; before?: string | null; limit?: number }): Promise<{ files: ProjectFile[]; ready: boolean }> {
  const supabase = await createClient();
  let query = supabase
    .from("daily_update_files")
    .select(`${FILE_COLUMNS}, update:daily_updates!inner(work_date), uploader:profiles!daily_update_files_uploaded_by_fkey(first_name, last_name, email)`)
    .eq("project_id", q.project)
    .order("created_at", { ascending: false })
    .limit(q.limit ?? 100);
  if (q.before) query = query.lt("created_at", q.before);
  const { data, error } = await query;
  if (error) {
    if (/daily_update_files|schema cache|does not exist/i.test(error.message)) return { files: [], ready: false };
    throw dbError("Could not load files", error);
  }
  type Row = DiaryFile & { update: { work_date: string } | null; uploader: ProjectFile["uploader"] };
  return {
    ready: true,
    files: ((data ?? []) as unknown as Row[]).map(({ update, ...f }) => ({ ...f, work_date: update?.work_date ?? f.created_at.slice(0, 10) })),
  };
}

export async function getProjectPhotos(q: { project: string; from?: string | null; to?: string | null; before?: string | null; limit?: number }): Promise<GalleryPhoto[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_project_photos", {
    p_project: q.project,
    p_from: q.from ?? null,
    p_to: q.to ?? null,
    p_before_created: q.before ?? null,
    p_limit: q.limit ?? 60,
  });
  if (error) throw dbError("Could not load photos", error);
  return signPhotos(supabase, (data ?? []) as unknown as GalleryPhoto[]);
}

export async function getDailyStatus(date: string): Promise<DailyStatus | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_daily_status", { p_date: date });
  if (error) throw dbError("Could not load the daily overview", error);
  if (!data) return null;
  const status = data as unknown as DailyStatus;
  const people = status.flatMap((s) => s.people);
  const urls = await resolveAvatarUrls(supabase, people.map((p) => p.avatar_url));
  let i = 0;
  return status.map((s) => ({ ...s, people: s.people.map((p) => ({ ...p, avatar_src: urls[i++] })) }));
}

export async function getPostableProjects(): Promise<{ id: string; name: string; color: string }[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_postable_projects");
  if (error) throw dbError("Could not load your projects", error);
  return (data ?? []) as unknown as { id: string; name: string; color: string }[];
}
