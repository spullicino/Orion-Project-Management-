"use server";

import { MARKED_CAPTION } from "@/lib/markup";
import { addDays, todayISO } from "@/lib/board";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Result } from "@/app/(app)/projects/actions";
import { hasRole } from "@/lib/auth/roles";
import { getCurrentProfile, requireActiveProfile, requireRole } from "@/lib/auth/session";
import { getDailyFeed, getDailyStatus, getProjectFiles, getProjectPhotos } from "@/lib/data/diary";
import { rateLimit } from "@/lib/rate-limit";
import { queuePush } from "@/lib/notify/queue";
import { createClient } from "@/lib/supabase/server";
import { dailyFilesSchema, dailyUpdateEditSchema, dailyUpdateSchema, photoRegisterSchema, photoTicketSchema, exportSchema, reportSchema } from "@/lib/validation/diary";
import { DIARY_KINDS, thumbPath, type DailyStatus, type DailyUpdate, type FeedQuery, type GalleryPhoto, type ProjectFile } from "@/types/diary";

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const fail = (error: string): Result<never> => ({ ok: false, error });
const friendly = (m: string) =>
  /row-level security|permission denied/i.test(m)
    ? "You can't post or change updates on this project (or the 24-hour editing window has passed)."
    : m;

function refresh(projectId?: string | null) {
  revalidatePath("/daily-update", "layout");
  if (projectId) revalidatePath(`/projects/${projectId}`, "layout");
}

/** The phone's outbox calls these in the background: never redirect, just say "signed out" so it waits. */
const SIGNED_OUT = "SIGNED_OUT"; // the outbox recognises this text (src/lib/offline/sync.ts)
async function posterOrNull() {
  const me = await getCurrentProfile();
  return me && me.status === "active" ? me : null;
}

/** Project photos: <project>/daily/<update>/…; other jobs (no project): jobs/<author>/<update>/… */
const photoPaths = (projectId: string | null, authorId: string, updateId: string, photoId: string) => {
  const full = projectId ? `${projectId}/daily/${updateId}/${photoId}.jpg` : `jobs/${authorId}/${updateId}/${photoId}.jpg`;
  return { full, thumb: thumbPath(full) };
};

// ---------------------------------------------------------------------------
// Posting (used by the offline outbox, so every step is safe to repeat)
// ---------------------------------------------------------------------------

/** Creates the update, or returns the existing one if this phone already sent it (same client_ref). */
export async function createDailyUpdate(input: unknown): Promise<Result<{ id: string; project_id: string | null }>> {
  const me = await posterOrNull();
  if (!me) return fail(SIGNED_OUT);
  if (!hasRole(me.role, "technician")) return fail("Your role can't post daily updates.");
  const parsed = dailyUpdateSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form");
  const v = parsed.data;
  // Malta's tomorrow (a day of slack); never a date in the future beyond that.
  const tomorrow = addDays(todayISO(), 1);
  if (v.work_date > tomorrow) return fail("The date can't be in the future.");

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("daily_updates")
    .select("id, project_id, author_id")
    .eq("client_ref", v.client_ref)
    .maybeSingle();
  if (existing) {
    if (existing.author_id !== me.id) return fail("This update could not be saved. Please try again.");
    return { ok: true, data: { id: existing.id, project_id: existing.project_id } };
  }

  if (!(await rateLimit("dailyPost", me.id))) return fail("Too many updates in a short time. Please wait a little.");
  const { data, error } = await supabase
    .from("daily_updates")
    .insert({ ...v, author_id: me.id })
    .select("id, project_id")
    .single();
  if (error) return fail(/project_or_job|ticket_id|job_name|schema cache/.test(error.message) ? "Run database update 0039 first." : friendly(error.message));
  refresh(data.project_id);
  queuePush();
  return { ok: true, data };
}

/** Managers: move an "other job" update into a project (its photos and comments come along). */
export async function moveDailyUpdateToProject(updateId: string, projectId: string): Promise<Result> {
  const me = await requireActiveProfile();
  if (!hasRole(me.role, "manager")) return fail("Only managers can move updates into a project.");
  if (!uuid.safeParse(updateId).success || !uuid.safeParse(projectId).success) return fail("Choose a project");
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_daily_update_to_project", { p_update: updateId, p_project: projectId });
  if (error) return fail(/Only managers/.test(error.message) ? "You can only move updates into projects you manage." : error.message);
  refresh(projectId);
  return { ok: true };
}

/** Signed upload URLs (valid 2 hours) for each photo's full-size and thumbnail versions. */
export async function createPhotoUploads(input: unknown): Promise<Result<{ id: string; fullUrl: string; thumbUrl: string }[]>> {
  const me = await posterOrNull();
  if (!me) return fail(SIGNED_OUT);
  const parsed = photoTicketSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid photos");
  const supabase = await createClient();
  const { data: update } = await supabase.from("daily_updates").select("id, project_id, author_id").eq("id", parsed.data.update_id).maybeSingle();
  if (!update) return fail("Update not found");
  if (update.author_id !== me.id && !hasRole(me.role, "manager")) return fail("You can only add photos to your own updates.");
  for (let i = 0; i < parsed.data.photos.length; i++) {
    if (!(await rateLimit("upload", me.id))) return fail("Too many uploads. Please wait a few minutes and it will retry.");
  }

  const tickets: { id: string; fullUrl: string; thumbUrl: string }[] = [];
  for (const p of parsed.data.photos) {
    const paths = photoPaths(update.project_id, update.author_id, update.id, p.id);
    const [full, thumb] = await Promise.all([
      supabase.storage.from("project-files").createSignedUploadUrl(paths.full, { upsert: true }),
      supabase.storage.from("project-files").createSignedUploadUrl(paths.thumb, { upsert: true }),
    ]);
    if (full.error || thumb.error || !full.data || !thumb.data) return fail(update.project_id ? "You can't upload photos to this project." : "Only the person who wrote this update can add photos to it.");
    tickets.push({ id: p.id, fullUrl: full.data.signedUrl, thumbUrl: thumb.data.signedUrl });
  }
  return { ok: true, data: tickets };
}

/** Records uploaded photos against the update (ignores ones already recorded). */
export async function registerPhotos(input: unknown): Promise<Result> {
  const me = await posterOrNull();
  if (!me) return fail(SIGNED_OUT);
  const parsed = photoRegisterSchema.safeParse(input);
  if (!parsed.success) return fail("Invalid photos");
  const supabase = await createClient();
  const { data: update } = await supabase.from("daily_updates").select("id, project_id, author_id").eq("id", parsed.data.update_id).maybeSingle();
  if (!update) return fail("Update not found");
  const rows = parsed.data.photos.map((p) => ({
    id: p.id,
    daily_update_id: update.id,
    project_id: update.project_id,
    storage_path: photoPaths(update.project_id, update.author_id, update.id, p.id).full,
    width: p.width,
    height: p.height,
    size_bytes: p.size,
    uploaded_by: me.id,
    ...(p.marked ? { caption: MARKED_CAPTION } : {}),
  }));
  const { error } = await supabase.from("daily_update_photos").upsert(rows, { onConflict: "storage_path", ignoreDuplicates: true });
  if (error) return fail(friendly(error.message));
  refresh(update.project_id);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Files (PDFs, drawings, documents) — kept as they are, up to 50 MB (0065)
// ---------------------------------------------------------------------------

/** <project>/daily/<update>/files/<id>, or jobs/<author>/<update>/files/<id> for other jobs. */
const filePath = (projectId: string | null, authorId: string, updateId: string, fileId: string) =>
  projectId ? `${projectId}/daily/${updateId}/files/${fileId}` : `jobs/${authorId}/${updateId}/files/${fileId}`;
const need0065 = (m: string) => (/daily_update_files|schema cache|does not exist/i.test(m) ? "Run database update 0065 first (files on daily updates)." : friendly(m));

/** Signed upload links (valid 2 hours), one per file. */
export async function createDailyFileUploads(input: unknown): Promise<Result<{ id: string; url: string }[]>> {
  const me = await posterOrNull();
  if (!me) return fail(SIGNED_OUT);
  const parsed = dailyFilesSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid files");
  const supabase = await createClient();
  const { data: update } = await supabase.from("daily_updates").select("id, project_id, author_id").eq("id", parsed.data.update_id).maybeSingle();
  if (!update) return fail("Update not found");
  if (update.author_id !== me.id && !hasRole(me.role, "manager")) return fail("You can only add files to your own updates.");
  for (let i = 0; i < parsed.data.files.length; i++) {
    if (!(await rateLimit("upload", me.id))) return fail("Too many uploads. Please wait a few minutes and it will retry.");
  }
  const tickets: { id: string; url: string }[] = [];
  for (const f of parsed.data.files) {
    const { data, error } = await supabase.storage.from("project-files").createSignedUploadUrl(filePath(update.project_id, update.author_id, update.id, f.id), { upsert: true });
    if (error || !data) return fail(update.project_id ? "You can't upload files to this project." : "Only the person who wrote this update can add files to it.");
    tickets.push({ id: f.id, url: data.signedUrl });
  }
  return { ok: true, data: tickets };
}

/** Records uploaded files against the update (ignores ones already recorded). */
export async function registerDailyFiles(input: unknown): Promise<Result> {
  const me = await posterOrNull();
  if (!me) return fail(SIGNED_OUT);
  const parsed = dailyFilesSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid files");
  const supabase = await createClient();
  const { data: update } = await supabase.from("daily_updates").select("id, project_id, author_id").eq("id", parsed.data.update_id).maybeSingle();
  if (!update) return fail("Update not found");
  const rows = parsed.data.files.map((f) => ({
    id: f.id,
    daily_update_id: update.id,
    project_id: update.project_id,
    storage_path: filePath(update.project_id, update.author_id, update.id, f.id),
    file_name: f.name,
    mime_type: f.type || null,
    size_bytes: f.size,
    uploaded_by: me.id,
  }));
  const { error } = await supabase.from("daily_update_files").upsert(rows, { onConflict: "storage_path", ignoreDuplicates: true });
  if (error) return fail(need0065(error.message));
  refresh(update.project_id);
  return { ok: true };
}

export async function deleteDailyFile(fileId: string): Promise<Result> {
  await requireActiveProfile();
  if (!uuid.safeParse(fileId).success) return fail("Invalid file");
  const supabase = await createClient();
  const { data, error } = await supabase.from("daily_update_files").delete().eq("id", fileId).select("storage_path, project_id");
  if (error) return fail(need0065(error.message));
  if (!data?.length) return fail("You can only remove files you added, or on updates you can change.");
  await supabase.storage.from("project-files").remove([data[0].storage_path]);
  refresh(data[0].project_id);
  return { ok: true, message: "File removed" };
}

/** The project's Files tab: older files ("Show more"). */
export async function loadProjectFiles(project: string, before: string | null): Promise<Result<ProjectFile[]>> {
  await requireActiveProfile();
  if (!uuid.safeParse(project).success || (before && before.length > 40)) return fail("Invalid request");
  try {
    return { ok: true, data: (await getProjectFiles({ project, before })).files };
  } catch (e) {
    return fail((e as Error).message);
  }
}

// ---------------------------------------------------------------------------
// Editing & deleting (author within 24 hours, or managers — enforced by RLS)
// ---------------------------------------------------------------------------

export async function updateDailyUpdate(id: string, input: unknown): Promise<Result> {
  await requireActiveProfile();
  if (!uuid.safeParse(id).success) return fail("Invalid update");
  const parsed = dailyUpdateEditSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the form");
  const supabase = await createClient();
  const { data, error } = await supabase.from("daily_updates").update(parsed.data).eq("id", id).select("project_id");
  if (error) return fail(friendly(error.message));
  if (!data?.length) return fail(friendly("permission denied"));
  refresh(data[0].project_id);
  return { ok: true, message: "Update saved" };
}

export async function deleteDailyUpdate(id: string): Promise<Result> {
  await requireActiveProfile();
  if (!uuid.safeParse(id).success) return fail("Invalid update");
  const supabase = await createClient();
  const { data: photos } = await supabase.from("daily_update_photos").select("storage_path").eq("daily_update_id", id);
  const { data: files } = await supabase.from("daily_update_files").select("storage_path").eq("daily_update_id", id);
  const { data, error } = await supabase.from("daily_updates").delete().eq("id", id).select("project_id");
  if (error) return fail(friendly(error.message));
  if (!data?.length) return fail(friendly("permission denied"));
  const paths = [...(photos ?? []).flatMap((p) => [p.storage_path, thumbPath(p.storage_path)]), ...(files ?? []).map((f) => f.storage_path)];
  if (paths.length) await supabase.storage.from("project-files").remove(paths);
  refresh(data[0].project_id);
  return { ok: true, message: "Update deleted" };
}

export async function deletePhoto(photoId: string): Promise<Result> {
  await requireActiveProfile();
  if (!uuid.safeParse(photoId).success) return fail("Invalid photo");
  const supabase = await createClient();
  const { data, error } = await supabase.from("daily_update_photos").delete().eq("id", photoId).select("storage_path, project_id");
  if (error) return fail(friendly(error.message));
  if (!data?.length) return fail(friendly("permission denied"));
  await supabase.storage.from("project-files").remove([data[0].storage_path, thumbPath(data[0].storage_path)]);
  refresh(data[0].project_id);
  return { ok: true, message: "Photo removed" };
}

// ---------------------------------------------------------------------------
// Reading (load more / filters / reports)
// ---------------------------------------------------------------------------

const feedQuerySchema = z.object({
  project: uuid.nullable().optional(),
  from: isoDate.nullable().optional(),
  to: isoDate.nullable().optional(),
  author: uuid.nullable().optional(),
  kind: z.enum(DIARY_KINDS).nullable().optional(),
  before: z.object({ date: isoDate, created: z.string().max(40) }).nullable().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export async function loadFeed(q: FeedQuery): Promise<Result<DailyUpdate[]>> {
  await requireActiveProfile();
  const parsed = feedQuerySchema.safeParse(q);
  if (!parsed.success) return fail("Invalid filters");
  try {
    return { ok: true, data: await getDailyFeed(parsed.data) };
  } catch (e) {
    return fail((e as Error).message);
  }
}

export async function loadPhotos(q: { project: string; from?: string | null; to?: string | null; before?: string | null }): Promise<Result<GalleryPhoto[]>> {
  await requireActiveProfile();
  const parsed = z
    .object({ project: uuid, from: isoDate.nullable().optional(), to: isoDate.nullable().optional(), before: z.string().max(40).nullable().optional() })
    .safeParse(q);
  if (!parsed.success) return fail("Invalid filters");
  try {
    return { ok: true, data: await getProjectPhotos(parsed.data) };
  } catch (e) {
    return fail((e as Error).message);
  }
}

export async function loadDailyStatus(date: string): Promise<Result<DailyStatus>> {
  await requireRole("manager");
  if (!isoDate.safeParse(date).success) return fail("Invalid date");
  try {
    return { ok: true, data: (await getDailyStatus(date)) ?? [] };
  } catch (e) {
    return fail((e as Error).message);
  }
}

/** Everything a PDF report needs for one project and date range (managers). */
export async function getReportData(input: unknown): Promise<Result<DailyUpdate[]>> {
  await requireRole("manager");
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the dates");
  const { project_id, from, to, author } = parsed.data;
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 186) return fail("Please choose a period of 6 months or less.");
  try {
    const updates: DailyUpdate[] = [];
    let before: FeedQuery["before"] = null;
    // Up to 500 updates, fetched in pages.
    for (let i = 0; i < 10; i++) {
      const page = await getDailyFeed({ project: project_id, from, to, author: author ?? null, before, limit: 50 });
      updates.push(...page);
      if (page.length < 50) break;
      const last = page[page.length - 1];
      before = { date: last.work_date, created: last.created_at };
    }
    return { ok: true, data: updates };
  } catch (e) {
    return fail((e as Error).message);
  }
}

/**
 * Managers and administrators: every daily update in a period (all their projects,
 * or one), for the Excel / PDF export. Text only unless photos are wanted.
 */
export async function getExportData(input: unknown): Promise<Result<DailyUpdate[]>> {
  await requireRole("manager");
  const parsed = exportSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Please check the dates");
  const { project_id, from, to, author, photos } = parsed.data;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days > 366) return fail("Please choose a period of a year or less.");
  if (photos && days > 186) return fail("With photos, please choose a period of 6 months or less.");
  const maxPages = photos ? 10 : 60; // 500 updates with photos, 3,000 without
  try {
    const updates: DailyUpdate[] = [];
    let before: FeedQuery["before"] = null;
    for (let i = 0; i < maxPages; i++) {
      const page = await getDailyFeed({ project: project_id ?? null, from, to, author: author ?? null, before, limit: 50 }, { textOnly: !photos, fullPhotos: false });
      updates.push(...page);
      if (page.length < 50) break;
      if (i === maxPages - 1) return fail(photos ? "Too many updates with photos — choose a shorter period or turn photos off." : "Too many updates — choose a shorter period.");
      const last = page[page.length - 1];
      before = { date: last.work_date, created: last.created_at };
    }
    return { ok: true, data: updates };
  } catch (e) {
    return fail((e as Error).message);
  }
}
