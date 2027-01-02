"use client";

import { openDB, type DBSchema, type IDBPDatabase } from "idb";

/**
 * Daily updates waiting to be sent, stored on the phone (IndexedDB) so nothing
 * is lost on a bad connection or if the app is closed. Photos are stored as
 * already-compressed Blobs.
 */
export type OutboxPhoto = {
  id: string;
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
  uploaded: boolean;
  /** A marked copy (Prompt 17), uploaded like any photo and labelled Marked. Older queued photos have none. */
  marked?: boolean;
};
/** A file kept as it is (PDF, drawing…), up to 50 MB. */
export type OutboxFile = { id: string; blob: Blob; name: string; type: string; uploaded: boolean };
export type OutboxDailyMaterial = {
  /** The request's id, chosen here so a retry never makes a second one. */
  id: string;
  needed_by: string | null;
  items: { name: string; quantity: number; unit: string; note: string | null; product_id?: string | null }[];
  number?: number;
  created?: boolean;
};
export type OutboxItem = {
  client_ref: string;
  user_id: string;
  /** null = an other job (not a project). */
  project_id: string | null;
  project_name: string;
  job_name?: string | null;
  job_location?: string | null;
  ticket_id?: string | null;
  work_date: string;
  work_done: string;
  hours: number | null;
  issues: string | null;
  photos: OutboxPhoto[];
  /** Files (0065). Older queued items have none. */
  files?: OutboxFile[];
  /** "Materials needed": one material request per needed-by date, made right after the update and linked to it. */
  materials?: OutboxDailyMaterial[];
  update_id?: string;
  created_at: number;
  attempts: number;
  /** "failed" = the server refused it (needs the user); otherwise it retries automatically. */
  status: "pending" | "failed";
  last_error?: string;
  /** No automatic try before this time (ms) — the wait grows after each connection problem. */
  next_retry_at?: number;
};

/** A material request waiting to be sent (client_ref is also the request's id, so retries never duplicate). */
export type MaterialOutboxItem = {
  client_ref: string;
  user_id: string;
  project_id: string;
  project_name: string;
  needed_by: string | null;
  urgent: boolean;
  delivery_note: string | null;
  items: { name: string; quantity: number; unit: string; note: string | null; product_id?: string | null; suggested_source?: "stores" | "supplier"; suggested_supplier?: string }[];
  copied_from: string | null;
  /** Made from a won quote's material draft (0083): marked as used once the request exists. */
  quote_draft_id?: string | null;
  photos: OutboxPhoto[];
  created?: boolean;
  number?: number;
  created_at: number;
  attempts: number;
  status: "pending" | "failed";
  last_error?: string;
  /** No automatic try before this time (ms) — the wait grows after each connection problem. */
  next_retry_at?: number;
};

interface OutboxDB extends DBSchema {
  daily: { key: string; value: OutboxItem; indexes: { by_user: string } };
  materials: { key: string; value: MaterialOutboxItem; indexes: { by_user: string } };
}

let dbPromise: Promise<IDBPDatabase<OutboxDB>> | null = null;
function db() {
  dbPromise ??= openDB<OutboxDB>("orion-offline", 2, {
    upgrade(d, oldVersion) {
      if (oldVersion < 1) d.createObjectStore("daily", { keyPath: "client_ref" }).createIndex("by_user", "user_id");
      if (oldVersion < 2) d.createObjectStore("materials", { keyPath: "client_ref" }).createIndex("by_user", "user_id");
    },
  });
  return dbPromise;
}

export const outbox = {
  async put(item: OutboxItem) {
    await (await db()).put("daily", item);
    notify();
  },
  async list(userId: string): Promise<OutboxItem[]> {
    const items = await (await db()).getAllFromIndex("daily", "by_user", userId);
    return items.sort((a, b) => a.created_at - b.created_at);
  },
  async get(ref: string) {
    return (await db()).get("daily", ref);
  },
  async remove(ref: string) {
    await (await db()).delete("daily", ref);
    notify();
  },
};

export const materialOutbox = {
  async put(item: MaterialOutboxItem) {
    await (await db()).put("materials", item);
    notify();
  },
  async list(userId: string): Promise<MaterialOutboxItem[]> {
    const items = await (await db()).getAllFromIndex("materials", "by_user", userId);
    return items.sort((a, b) => a.created_at - b.created_at);
  },
  async get(ref: string) {
    return (await db()).get("materials", ref);
  },
  async remove(ref: string) {
    await (await db()).delete("materials", ref);
    notify();
  },
};

// Lets every open screen (form, banner) know the outbox changed.
const listeners = new Set<() => void>();
export function onOutboxChange(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function notify() {
  listeners.forEach((fn) => fn());
}
