"use client";

import { remote } from "./remote";
import { materialOutbox, outbox, type MaterialOutboxItem, type OutboxItem } from "./outbox";
import { isDue, retryDelay } from "./sync-model";
import { NetworkError, uploadWithProgress } from "./upload";

export type SyncProgress = { ref: string; done: number; total: number; photosDone: number; photosTotal: number };
export type SyncResult = { sent: string[]; sentMaterials: string[]; failed: { ref: string; error: string }[]; offline: boolean; signedOut: boolean };

const PHOTO_BATCH = 5;

// Sent through /api/sync (see remote.ts): the same server functions the screens use, with a real timeout.
type Upload = { id: string; fullUrl: string; thumbUrl: string };
const createDailyUpdate = (a: unknown) => remote<{ id: string; project_id: string | null }>("createDailyUpdate", a, 30_000);
const createPhotoUploads = (a: unknown) => remote<Upload[]>("createPhotoUploads", a);
const registerPhotos = (a: unknown) => remote("registerPhotos", a);
const createDailyFileUploads = (a: unknown) => remote<{ id: string; url: string }[]>("createDailyFileUploads", a);
const registerDailyFiles = (a: unknown) => remote("registerDailyFiles", a);
const createMaterialRequest = (a: unknown) => remote<{ id: string; number: number; project_id: string }>("createMaterialRequest", a, 30_000);
const createMaterialPhotoUploads = (a: unknown) => remote<Upload[]>("createMaterialPhotoUploads", a);
const registerMaterialPhotos = (a: unknown) => remote("registerMaterialPhotos", a);

/** Thrown when the person's sign-in has expired: keep everything and wait until they sign in again. */
export class SignedOutError extends NetworkError {}

/** Returns the action's data, or throws the right kind of error. */
function check<D>(res: { ok: true; data?: D } | { ok: false; error: string }): D {
  if (!res.ok) {
    if (res.error === "SIGNED_OUT") throw new SignedOutError("Please sign in again to send your updates.");
    throw new Error(res.error);
  }
  return res.data as D;
}

/** remote() throws when there is no connection or no answer in time. */
async function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw new NetworkError((e as Error).message || "No connection");
  }
}

async function sendItem(item: OutboxItem, onProgress: (p: SyncProgress) => void, phase: Phase) {
  const pending = item.photos.filter((p) => !p.uploaded);
  const files = item.files ?? [];
  const total = 1 + item.photos.reduce((n, p) => n + p.full.size + p.thumb.size, 0) + files.reduce((n, f) => n + f.blob.size, 0);
  let doneBytes = item.photos.filter((p) => p.uploaded).reduce((n, p) => n + p.full.size + p.thumb.size, 0) + files.filter((f) => f.uploaded).reduce((n, f) => n + f.blob.size, 0);
  let photosDone = item.photos.length - pending.length;
  const report = (extra = 0) =>
    onProgress({ ref: item.client_ref, done: doneBytes + extra, total, photosDone, photosTotal: item.photos.length });
  report();

  // 1. The update itself (safe to repeat: the server recognises client_ref).
  if (phase === "record" && !item.update_id) {
    const res = await call(() =>
      createDailyUpdate({
        client_ref: item.client_ref,
        project_id: item.project_id,
        job_name: item.job_name ?? null,
        job_location: item.job_location ?? null,
        ticket_id: item.ticket_id ?? null,
        work_date: item.work_date,
        work_done: item.work_done,
        hours: item.hours,
        issues: item.issues,
      }),
    );
    item.update_id = check(res).id;
    await outbox.put(item);
  }
  doneBytes += 1;
  report();

  // 1b. Materials needed → material requests linked to the update (each safe to repeat: the id is fixed).
  for (const m of (item.materials ?? []).filter((x) => !x.created)) {
    if (phase !== "record") break;
    if (!item.project_id) break;
    const projectId = item.project_id;
    const made = check(
      await call(() =>
        createMaterialRequest({ id: m.id, project_id: projectId, needed_by: m.needed_by, urgent: false, delivery_note: null, items: m.items, copied_from: null, daily_update_id: item.update_id }),
      ),
    );
    m.number = made.number;
    m.created = true;
    await outbox.put(item);
  }

  if (phase === "record") return;

  // 2. Photos, a few at a time; each one is marked done as soon as it is safely stored.
  for (let i = 0; i < pending.length; i += PHOTO_BATCH) {
    const batch = pending.slice(i, i + PHOTO_BATCH);
    const tickets = await call(() =>
      createPhotoUploads({ update_id: item.update_id, photos: batch.map((p) => ({ id: p.id, size: p.full.size, thumb_size: p.thumb.size, ...(p.marked ? { marked: true } : {}) })) }),
    );
    const urls = check(tickets);
    for (const photo of batch) {
      const t = urls.find((x) => x.id === photo.id)!;
      await uploadWithProgress(t.thumbUrl, photo.thumb, (n) => report(n));
      await uploadWithProgress(t.fullUrl, photo.full, (n) => report(photo.thumb.size + n));
      const reg = await call(() => registerPhotos({ update_id: item.update_id, photos: [{ id: photo.id, width: photo.width, height: photo.height, size: photo.full.size, ...(photo.marked ? { marked: true } : {}) }] }));
      check(reg);
      photo.uploaded = true;
      doneBytes += photo.full.size + photo.thumb.size;
      photosDone += 1;
      await outbox.put(item);
      report();
    }
  }

  // 3. Files (PDFs, drawings…), one at a time — they can be large.
  for (const file of files.filter((f) => !f.uploaded)) {
    const meta = { id: file.id, name: file.name, type: file.type || null, size: file.blob.size };
    const [t] = check(await call(() => createDailyFileUploads({ update_id: item.update_id, files: [meta] })));
    await uploadWithProgress(t.url, file.blob, (n) => report(n), file.type || "application/octet-stream", 10 * 60_000);
    check(await call(() => registerDailyFiles({ update_id: item.update_id, files: [meta] })));
    file.uploaded = true;
    doneBytes += file.blob.size;
    await outbox.put(item);
    report();
  }
}

/** Sends a material request, then its photos. */
async function sendMaterial(item: MaterialOutboxItem, onProgress: (p: SyncProgress) => void, phase: Phase) {
  const pending = item.photos.filter((p) => !p.uploaded);
  const total = 1 + item.photos.reduce((n, p) => n + p.full.size + p.thumb.size, 0);
  let doneBytes = item.photos.filter((p) => p.uploaded).reduce((n, p) => n + p.full.size + p.thumb.size, 0);
  let photosDone = item.photos.length - pending.length;
  const report = (extra = 0) =>
    onProgress({ ref: item.client_ref, done: doneBytes + extra, total, photosDone, photosTotal: item.photos.length });
  report();

  if (phase === "record" && !item.created) {
    const res = await call(() =>
      createMaterialRequest({
        id: item.client_ref,
        project_id: item.project_id,
        needed_by: item.needed_by,
        urgent: item.urgent,
        delivery_note: item.delivery_note,
        items: item.items,
        copied_from: item.copied_from,
        ...(item.quote_draft_id ? { quote_draft_id: item.quote_draft_id } : {}),
      }),
    );
    item.number = check(res).number;
    item.created = true;
    await materialOutbox.put(item);
  }
  doneBytes += 1;
  report();
  if (phase === "record") return;

  for (let i = 0; i < pending.length; i += PHOTO_BATCH) {
    const batch = pending.slice(i, i + PHOTO_BATCH);
    const urls = check(
      await call(() =>
        createMaterialPhotoUploads({ request_id: item.client_ref, photos: batch.map((p) => ({ id: p.id, size: p.full.size, thumb_size: p.thumb.size, ...(p.marked ? { marked: true } : {}) })) }),
      ),
    );
    for (const photo of batch) {
      const t = urls.find((x) => x.id === photo.id)!;
      await uploadWithProgress(t.thumbUrl, photo.thumb, (n) => report(n));
      await uploadWithProgress(t.fullUrl, photo.full, (n) => report(photo.thumb.size + n));
      check(await call(() => registerMaterialPhotos({ request_id: item.client_ref, photos: [{ id: photo.id, width: photo.width, height: photo.height, size: photo.full.size, ...(photo.marked ? { marked: true } : {}) }] })));
      photo.uploaded = true;
      doneBytes += photo.full.size + photo.thumb.size;
      photosDone += 1;
      await materialOutbox.put(item);
      report();
    }
  }
}

let running: Promise<SyncResult> | null = null;

type Phase = "record" | "uploads";
type Queued = { kind: "daily"; item: OutboxItem } | { kind: "material"; item: MaterialOutboxItem };

const store = (q: Queued) => (q.kind === "daily" ? outbox : materialOutbox) as { get: (r: string) => Promise<OutboxItem | MaterialOutboxItem | undefined>; put: (i: never) => Promise<void>; remove: (r: string) => Promise<void> };
const recordDone = (q: Queued) => (q.kind === "daily" ? !!q.item.update_id && (q.item.materials ?? []).every((m) => m.created) : !!q.item.created);
const uploadsDone = (q: Queued) => q.item.photos.every((p) => p.uploaded) && (q.kind === "material" || (q.item.files ?? []).every((f) => f.uploaded));

/**
 * Sends everything waiting in the outbox. Only one sync runs at a time.
 *
 * Two passes: first every update / request itself (small and quick), then the photos and files. So a
 * big photo on one update never holds up the next update — and punches / visit changes have their
 * own queue (quick-sync.ts) that doesn't wait for either. A connection problem on one item sets its
 * own wait (30 s, 1, 2, 4 … min) and the others still go, unless the phone is plainly offline.
 * Sending again is always safe: every update, request, photo and file has an id fixed on the phone.
 */
export function syncOutbox(userId: string, onProgress: (p: SyncProgress) => void = () => {}, opts: { force?: boolean; onSent?: (q: { kind: "daily" | "material"; item: OutboxItem | MaterialOutboxItem }) => void } = {}): Promise<SyncResult> {
  if (running) return running;
  const job = (async () => {
    await Promise.resolve(); // see quick-sync.ts: `running` is set before any work
    const result: SyncResult = { sent: [], sentMaterials: [], failed: [], offline: false, signedOut: false };
    try {
      const queue: Queued[] = [
        ...(await outbox.list(userId)).map((item) => ({ kind: "daily" as const, item })),
        ...(await materialOutbox.list(userId)).map((item) => ({ kind: "material" as const, item })),
      ].sort((a, b) => a.item.created_at - b.item.created_at);
      const skip = new Set<string>();
      let networkFails = 0;
      for (const phase of ["record", "uploads"] as Phase[]) {
        for (const q of queue) {
          const ref = q.item.client_ref;
          if (skip.has(ref) || q.item.status === "failed" || (!opts.force && !isDue(q.item, Date.now()))) continue;
          if (phase === "record" && recordDone(q)) continue;
          if (typeof navigator !== "undefined" && navigator.onLine === false) {
            result.offline = true;
            break;
          }
          try {
            if (q.kind === "daily") await sendItem(q.item, onProgress, phase);
            else await sendMaterial(q.item, onProgress, phase);
            networkFails = 0;
            if (phase === "uploads" || uploadsDone(q)) {
              await store(q).remove(ref);
              (q.kind === "daily" ? result.sent : result.sentMaterials).push(ref);
              opts.onSent?.(q);
              skip.add(ref);
            }
          } catch (e) {
            skip.add(ref);
            const fresh = (await store(q).get(ref)) ?? q.item;
            fresh.attempts += 1;
            fresh.last_error = (e as Error).message;
            if (e instanceof NetworkError) {
              fresh.next_retry_at = Date.now() + retryDelay(fresh.attempts);
              await store(q).put(fresh as never);
              if (e instanceof SignedOutError) {
                result.signedOut = true;
                break;
              }
              result.offline = true;
              // Two connection problems in a row: the signal is gone — stop and try again later.
              if (++networkFails >= 2) break;
              continue;
            }
            fresh.status = "failed";
            fresh.next_retry_at = undefined;
            await store(q).put(fresh as never);
            result.failed.push({ ref, error: fresh.last_error });
          }
        }
        if (result.signedOut || networkFails >= 2 || (typeof navigator !== "undefined" && navigator.onLine === false)) break;
      }
    } catch (e) {
      // Storage trouble: report nothing sent rather than failing the caller.
      console.warn("outbox sync", e);
    }
    return result;
  })();
  running = job;
  void job.finally(() => {
    if (running === job) running = null;
  }).catch(() => {});
  return job;
}

/** Puts a failed item back in the queue (after the user taps "Try again"). */
export async function retryItem(ref: string) {
  const item = await outbox.get(ref);
  if (item) {
    item.status = "pending";
    item.last_error = undefined;
    item.next_retry_at = undefined;
    await outbox.put(item);
    return;
  }
  const m = await materialOutbox.get(ref);
  if (!m) return;
  m.status = "pending";
  m.last_error = undefined;
  m.next_retry_at = undefined;
  await materialOutbox.put(m);
}
