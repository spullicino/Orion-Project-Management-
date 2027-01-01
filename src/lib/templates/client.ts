"use client";

import type { TemplateKind, TemplateRow } from "./model";

/**
 * Loading templates for a picker (Prompt 21). Each list is also kept on this device, so Daily update and
 * Material request templates can be used with no signal (the form then goes through the offline queue
 * like any other update or request). Per person: someone else signing in on a shared device never sees
 * another person's templates.
 */
const key = (userId: string, kind: TemplateKind) => `orion:templates:${userId}:${kind}`;

export function cachedTemplates(userId: string | null | undefined, kind: TemplateKind): TemplateRow[] {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(key(userId, kind));
    const list = raw ? (JSON.parse(raw) as TemplateRow[]) : [];
    return Array.isArray(list) ? list.filter((t) => t && t.kind === kind && !t.archived_at) : [];
  } catch {
    return [];
  }
}

export function rememberTemplates(userId: string | null | undefined, kind: TemplateKind, list: TemplateRow[]) {
  if (!userId) return;
  try {
    localStorage.setItem(key(userId, kind), JSON.stringify(list.filter((t) => !t.archived_at).slice(0, 200)));
  } catch {
    /* storage full or unavailable: the picker still works online */
  }
}

/** Forget every saved template list on this device (signing out). */
export function forgetTemplates() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith("orion:templates:")) localStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

export type LoadResult = { list: TemplateRow[]; offline: boolean };

/** From the server (with a timeout); with no or weak signal, the copy saved on this device. */
export async function fetchTemplates(userId: string | null | undefined, kind: TemplateKind, timeoutMs = 8000): Promise<LoadResult> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { list: cachedTemplates(userId, kind), offline: true };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`/api/templates?kind=${kind}`, { signal: ctrl.signal, cache: "no-store", credentials: "same-origin" });
    const json = (await res.json()) as { ok: boolean; data?: TemplateRow[] };
    if (!res.ok || !json.ok || !Array.isArray(json.data)) throw new Error("bad answer");
    rememberTemplates(userId, kind, json.data);
    return { list: json.data, offline: false };
  } catch {
    return { list: cachedTemplates(userId, kind), offline: true };
  } finally {
    clearTimeout(timer);
  }
}

/** A fresh id (templates and the records made from them are saved with an id chosen here: no duplicates). */
export const newId = () => crypto.randomUUID();
