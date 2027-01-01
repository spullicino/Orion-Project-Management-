"use client";

import { remote } from "./remote";
import { punchQueue, syncLog, visitChangeTitle, visitQueue, type QueuedPunch, type QueuedVisitChange } from "./quick-queue";
import { isConflict, isDue, retryDelay, safeError } from "./sync-model";

export type QuickResult = { sent: number; punchesSent: number; problems: number; offline: boolean; signedOut: boolean };

type Outcome = { ok: true } | { ok: false; network: boolean; signedOut?: boolean; error: string };

/** remote() throws when there's no connection or no answer in time; a refusal comes back as { ok: false }. */
async function attempt(fn: () => Promise<{ ok: boolean; error?: string }>): Promise<Outcome> {
  try {
    const res = await fn();
    if (res.ok) return { ok: true };
    if (res.error === "SIGNED_OUT") return { ok: false, network: true, signedOut: true, error: "SIGNED_OUT" };
    return { ok: false, network: false, error: res.error ?? "Refused" };
  } catch (e) {
    return { ok: false, network: true, error: (e as Error).message || "No connection" };
  }
}

const punchTitle = (p: QueuedPunch) => `Punch ${p.kind}`;

function sendVisit(c: QueuedVisitChange) {
  if (c.type === "action")
    return attempt(() => remote("visitAction", { visit_id: c.visit_id, action: c.action, at: c.at, lat: c.lat, lng: c.lng, client_ref: c.ref }));
  if (c.type === "work") return attempt(() => remote("saveWorkDone", { visitId: c.visit_id, text: c.text }));
  if (c.type === "material") return attempt(() => remote("saveMaterial", { ...c.m, visit_id: c.visit_id }));
  return attempt(() => remote("removeMaterial", c.id));
}

let running: Promise<QuickResult> | null = null;

/**
 * Sends waiting punches and visit changes. Runs apart from daily updates, so a big photo never holds
 * up a punch. `force` (Sync now / Retry) ignores the wait between automatic tries.
 *
 * Order: punches oldest first — a connection problem stops there (the next waits for it). A refused
 * punch is kept as "Needs attention" (never dropped) and the next one still goes: the server checks
 * each punch against what it already has, so it can't record a wrong sequence.
 * Visit changes: in order per visit; a refused change holds back the later changes of that visit only.
 */
export function syncQuick(userId: string, opts: { force?: boolean; onSending?: (key: string | null) => void } = {}): Promise<QuickResult> {
  if (running) return running;
  const job = (async () => {
    // Let `running` be set before any work: with nothing to send the body would otherwise finish
    // (and clear `running`) before it was even assigned, leaving a finished job marked as running.
    await Promise.resolve();
    const out: QuickResult = { sent: 0, punchesSent: 0, problems: 0, offline: false, signedOut: false };
    const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;
    const onNetwork = (o: Extract<Outcome, { ok: false }>) => {
      if (o.signedOut) out.signedOut = true;
      else out.offline = true;
    };
    try {
      // Punches
      for (const p of punchQueue.list(userId)) {
        if ((p.status ?? "pending") !== "pending") continue;
        // An earlier punch still waiting for its next try: later ones wait too (order is kept).
        if (!opts.force && !isDue(p, Date.now())) break;
        if (offline()) {
          out.offline = true;
          break;
        }
        opts.onSending?.(p.client_ref);
        const input = { kind: p.kind, lat: p.lat, lng: p.lng, accuracy: p.accuracy, project_id: p.project_id, note: p.note, client_time: p.client_time, client_ref: p.client_ref };
        const r = await attempt(() => remote("punch", input));
        const attempts = (p.attempts ?? 0) + 1;
        if (r.ok) {
          punchQueue.remove(userId, p.client_ref);
          syncLog.add(userId, { key: p.client_ref, kind: "punch", title: punchTitle(p), where: "Time & Attendance", href: "/attendance" });
          out.sent++;
          out.punchesSent++;
        } else if (r.network) {
          punchQueue.update(userId, p.client_ref, { attempts, last_error: r.error, next_retry_at: Date.now() + retryDelay(attempts) });
          onNetwork(r);
          break;
        } else {
          // Never dropped: the person reviews it (it's "Needs attention" if it clashes with what's saved).
          punchQueue.update(userId, p.client_ref, { attempts, last_error: safeError(r.error), status: isConflict("punch", r.error) ? "conflict" : "failed", next_retry_at: undefined });
          out.problems++;
        }
      }

      // Visit changes
      if (!out.offline && !out.signedOut) {
        const held = new Set<string>(); // visits with an earlier change that didn't go
        for (const c of visitQueue.list(userId)) {
          if (held.has(c.visit_id)) continue;
          if ((c.status ?? "pending") !== "pending") {
            held.add(c.visit_id);
            continue;
          }
          if (!opts.force && !isDue(c, Date.now())) {
            held.add(c.visit_id);
            continue;
          }
          if (offline()) {
            out.offline = true;
            break;
          }
          opts.onSending?.(c.key);
          const r = await sendVisit(c);
          const attempts = (c.attempts ?? 0) + 1;
          if (r.ok) {
            visitQueue.remove(userId, c.key);
            syncLog.add(userId, { key: c.key, kind: "visit", title: visitChangeTitle(c), where: c.label ?? "Visit", href: c.href ?? "/aftersales/visits" });
            out.sent++;
          } else if (r.network) {
            visitQueue.update(userId, c.key, { attempts, last_error: r.error, next_retry_at: Date.now() + retryDelay(attempts) });
            onNetwork(r);
            break;
          } else {
            visitQueue.update(userId, c.key, { attempts, last_error: safeError(r.error), status: isConflict("visit", r.error) ? "conflict" : "failed", next_retry_at: undefined });
            held.add(c.visit_id);
            out.problems++;
          }
        }
      }
      if (!out.offline && !out.signedOut) syncLog.markSynced(userId);
    } finally {
      opts.onSending?.(null);
    }
    return out;
  })();
  running = job;
  void job.finally(() => {
    if (running === job) running = null;
  }).catch(() => {});
  return job;
}

/** Puts a failed / needs-attention item back in line and clears the wait (Retry). */
export function retryQuick(userId: string, key: string) {
  if (punchQueue.list(userId).some((p) => p.client_ref === key)) punchQueue.update(userId, key, { status: "pending", next_retry_at: undefined, last_error: undefined });
  else visitQueue.update(userId, key, { status: "pending", next_retry_at: undefined, last_error: undefined });
}
