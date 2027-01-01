"use client";

import type { SyncOp } from "./sync-ops";

type Res<T> = { ok: true; data?: T } | { ok: false; error: string };

/** A connection problem (or no answer in time): keep the item and try again later. */
export class RemoteNetworkError extends Error {}

/**
 * Calls one Sync Centre operation on the server (/api/sync) with a real timeout. Throws
 * RemoteNetworkError when there's no connection, no answer in time, or a server hiccup (5xx);
 * a refusal comes back as { ok: false, error }. An expired sign-in answers "SIGNED_OUT".
 */
export async function remote<T = unknown>(op: SyncOp, arg: unknown, timeoutMs = 20_000): Promise<Res<T>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch("/api/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op, arg }),
      credentials: "same-origin",
      cache: "no-store",
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new RemoteNetworkError(ctrl.signal.aborted ? "The connection timed out" : (e as Error).message || "No connection");
  } finally {
    clearTimeout(timer);
  }
  // Signed out: the app sends the request to the sign-in page.
  if (res.redirected && new URL(res.url).pathname.startsWith("/login")) return { ok: false, error: "SIGNED_OUT" };
  if (res.status >= 500) throw new RemoteNetworkError(`Server busy (${res.status})`);
  try {
    return (await res.json()) as Res<T>;
  } catch {
    throw new RemoteNetworkError("Unexpected answer from the server");
  }
}
