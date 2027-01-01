"use client";

import type { PunchInput } from "@/lib/validation/attendance";
import { keepRecent, type RecentSync } from "./sync-model";

/**
 * Small changes saved on this device (Prompt 20): punches and visit changes (timer, work done,
 * materials). They're tiny, so they live in localStorage — readable straight away on open, and they
 * survive closing the app. Each has an id the server recognises, so sending twice never duplicates.
 * Daily updates and material requests (with photos) are in IndexedDB — see outbox.ts.
 */

export type QueueMeta = {
  /** pending = will be sent; failed = refused (needs the person); conflict = the server disagrees (needs review). */
  status?: "pending" | "failed" | "conflict";
  attempts?: number;
  last_error?: string;
  next_retry_at?: number;
  /** When it was saved here (ms). Older punches only have client_time. */
  created_at?: number;
};

export type QueuedPunch = PunchInput & { client_time: string; client_ref: string } & QueueMeta;

export type VisitAction = "travel" | "start" | "pause" | "resume" | "finish";
export type VisitMaterial = { id: string; description: string; quantity: number; unit: string | null; [k: string]: unknown };
export type VisitChangeBody =
  | { type: "action"; action: VisitAction; at: string; lat: number | null; lng: number | null; ref: string }
  | { type: "work"; text: string }
  | { type: "material"; m: VisitMaterial }
  | { type: "remove"; id: string };
export type QueuedVisitChange = VisitChangeBody & QueueMeta & {
  /** Its own id (for actions the same as `ref`). */
  key: string;
  visit_id: string;
  /** "T-1042 · Visit 2" — for the Sync Centre. */
  label?: string;
  href?: string;
};

function store<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
const read = <T>(key: string): T[] => store(() => JSON.parse(localStorage.getItem(key) ?? "[]") as T[], []);
const write = <T>(key: string, list: T[]) => {
  store(() => (list.length ? localStorage.setItem(key, JSON.stringify(list)) : localStorage.removeItem(key)), undefined);
  notifyQueues();
};

export const QUEUE_EVENT = "orion:queue-change";
/** Tells every open screen (this tab; other tabs hear the storage event) that a queue changed. */
export function notifyQueues() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(QUEUE_EVENT));
}
export function onQueuesChange(fn: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key.startsWith("orion:ta-outbox:") || e.key.startsWith("orion:visit-") || e.key.startsWith("orion:sync-")) fn();
  };
  window.addEventListener(QUEUE_EVENT, fn);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(QUEUE_EVENT, fn);
    window.removeEventListener("storage", onStorage);
  };
}

// ---------- Punches (same key as before, so punches already waiting on phones still send) ----------
const punchKey = (user: string) => `orion:ta-outbox:${user}`;

export const punchQueue = {
  list: (user: string) => read<QueuedPunch>(punchKey(user)),
  add(user: string, p: QueuedPunch) {
    write(punchKey(user), [...this.list(user), { ...p, status: "pending", attempts: 0, created_at: Date.now() }]);
  },
  update(user: string, ref: string, patch: Partial<QueuedPunch>) {
    write(punchKey(user), this.list(user).map((p) => (p.client_ref === ref ? { ...p, ...patch } : p)));
  },
  remove(user: string, ref: string) {
    write(punchKey(user), this.list(user).filter((p) => p.client_ref !== ref));
  },
};

// ---------- Visit changes (one list per person; before Prompt 20 there was one per visit) ----------
const visitKey = (user: string) => `orion:visit-outbox:${user}`;
const LEGACY_VISIT = "orion:visit-queue:";

export const visitQueue = {
  list(user: string): QueuedVisitChange[] {
    migrateLegacyVisits(user);
    return read<QueuedVisitChange>(visitKey(user));
  },
  add(user: string, visitId: string, body: VisitChangeBody, where: { label?: string; href?: string } = {}) {
    const key = body.type === "action" ? body.ref : crypto.randomUUID();
    const list = this.list(user);
    // A newer "work done" for the same visit replaces the one still waiting (it holds the whole text).
    const kept = body.type === "work" ? list.filter((c) => !(c.type === "work" && c.visit_id === visitId && c.status !== "conflict" && c.status !== "failed")) : list;
    write(visitKey(user), [...kept, { ...body, key, visit_id: visitId, ...where, status: "pending", attempts: 0, created_at: Date.now() } as QueuedVisitChange]);
  },
  update(user: string, key: string, patch: Partial<QueueMeta>) {
    write(visitKey(user), this.list(user).map((c) => (c.key === key ? ({ ...c, ...patch } as QueuedVisitChange) : c)));
  },
  remove(user: string, key: string) {
    write(visitKey(user), this.list(user).filter((c) => c.key !== key));
  },
  forVisit(user: string, visitId: string) {
    return this.list(user).filter((c) => c.visit_id === visitId);
  },
};

/** Changes saved by the older per-visit queue move into this person's list (once). */
function migrateLegacyVisits(user: string) {
  store(() => {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(LEGACY_VISIT)) keys.push(k);
    }
    if (!keys.length) return;
    const list = read<QueuedVisitChange>(visitKey(user));
    for (const k of keys) {
      const visitId = k.slice(LEGACY_VISIT.length);
      for (const body of read<VisitChangeBody>(k))
        list.push({ ...body, key: body.type === "action" ? body.ref : crypto.randomUUID(), visit_id: visitId, status: "pending", attempts: 0, created_at: Date.now() } as QueuedVisitChange);
      localStorage.removeItem(k);
    }
    localStorage.setItem(visitKey(user), JSON.stringify(list));
  }, undefined);
}

// ---------- Recently sent + last synced ----------
const recentKey = (user: string) => `orion:sync-recent:${user}`;
const lastKey = (user: string) => `orion:sync-last:${user}`;

export const syncLog = {
  recent: (user: string) => keepRecent(read<RecentSync>(recentKey(user)), Date.now()),
  add(user: string, r: Omit<RecentSync, "at">) {
    const now = Date.now();
    store(() => localStorage.setItem(recentKey(user), JSON.stringify(keepRecent([{ ...r, at: now }, ...read<RecentSync>(recentKey(user))], now))), undefined);
    this.markSynced(user);
  },
  /** The last time this device reached the server and had nothing it couldn't send. */
  lastSynced: (user: string): number | null => store(() => Number(localStorage.getItem(lastKey(user))) || null, null),
  markSynced(user: string) {
    store(() => localStorage.setItem(lastKey(user), String(Date.now())), undefined);
    notifyQueues();
  },
};

export const VISIT_ACTION_LABEL: Record<VisitAction, string> = {
  travel: "Start travel",
  start: "Start work",
  pause: "Pause",
  resume: "Resume",
  finish: "Finish",
};

export function visitChangeTitle(c: VisitChangeBody) {
  if (c.type === "action") return `Visit · ${VISIT_ACTION_LABEL[c.action]}`;
  if (c.type === "work") return "Visit · Work done";
  if (c.type === "material") return `Visit · Material: ${c.m.description}`;
  return "Visit · Remove material";
}
