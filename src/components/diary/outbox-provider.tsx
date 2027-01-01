"use client";

import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { materialOutbox, onOutboxChange, outbox, type MaterialOutboxItem, type OutboxItem } from "@/lib/offline/outbox";
import { onQueuesChange, punchQueue, syncLog, visitChangeTitle, visitQueue, type QueuedPunch, type QueuedVisitChange } from "@/lib/offline/quick-queue";
import { retryQuick, syncQuick } from "@/lib/offline/quick-sync";
import { isDue, summarize, toEntries, type RecentSync, type SyncEntry } from "@/lib/offline/sync-model";
import { retryItem, syncOutbox, type SyncProgress } from "@/lib/offline/sync";

/** Everything waiting on this phone: daily updates and material requests. */
export type QueueEntry = (OutboxItem & { kind: "daily" }) | (MaterialOutboxItem & { kind: "material" });

type Ctx = {
  /** Daily updates and material requests (IndexedDB). */
  items: QueueEntry[];
  /** Every queue as Sync Centre rows (daily updates, material requests, punches, visit changes). */
  entries: SyncEntry[];
  summary: ReturnType<typeof summarize>;
  recent: RecentSync[];
  lastSynced: number | null;
  progress: Record<string, SyncProgress>;
  syncing: boolean;
  online: boolean;
  /** Saves an update on this phone and starts sending it. */
  enqueue: (item: Omit<OutboxItem, "user_id" | "created_at" | "attempts" | "status">) => Promise<void>;
  /** Saves a material request on this phone and starts sending it. */
  enqueueMaterial: (item: Omit<MaterialOutboxItem, "user_id" | "created_at" | "attempts" | "status">) => Promise<void>;
  /** Sends everything now (ignores the wait between automatic tries). */
  syncNow: () => Promise<void>;
  /** Starts a sync without waiting (after a punch / visit change was saved). */
  kick: () => void;
  retry: (key: string) => Promise<void>;
  retryAll: () => Promise<void>;
  /** Removes one unsent item from this phone (the screen asks first). */
  discard: (key: string) => Promise<void>;
  userId: string;
};

const OutboxContext = createContext<Ctx | null>(null);
export function useOutbox() {
  const ctx = use(OutboxContext);
  if (!ctx) throw new Error("useOutbox must be used inside <OutboxProvider>");
  return ctx;
}
/** For screens that are sometimes shown outside the app shell (previews): null there. */
export function useSyncOptional() {
  return use(OutboxContext);
}

export function OutboxProvider({ userId, children }: { userId: string; children: React.ReactNode }) {
  const [items, setItems] = useState<QueueEntry[]>([]);
  const [punches, setPunches] = useState<QueuedPunch[]>([]);
  const [visits, setVisits] = useState<QueuedVisitChange[]>([]);
  const [recent, setRecent] = useState<RecentSync[]>([]);
  const [lastSynced, setLastSynced] = useState<number | null>(null);
  const [progress, setProgress] = useState<Record<string, SyncProgress>>({});
  const [sendingQuick, setSendingQuick] = useState<string | null>(null);
  const [busy, setBusy] = useState(0);
  const [online, setOnline] = useState(true);
  const router = useRouter();
  const userRef = useRef(userId);

  const reloadQuick = useCallback(() => {
    setPunches(punchQueue.list(userRef.current));
    setVisits(visitQueue.list(userRef.current));
    setRecent(syncLog.recent(userRef.current));
    setLastSynced(syncLog.lastSynced(userRef.current));
  }, []);

  const reload = useCallback(async () => {
    reloadQuick();
    try {
      const [daily, materials] = await Promise.all([outbox.list(userRef.current), materialOutbox.list(userRef.current)]);
      setItems(
        [...daily.map((d) => ({ ...d, kind: "daily" as const })), ...materials.map((m) => ({ ...m, kind: "material" as const }))].sort((a, b) => a.created_at - b.created_at),
      );
    } catch {
      // IndexedDB unavailable (e.g. some private browsing modes): nothing queued there.
    }
  }, [reloadQuick]);

  /** Punches and visit changes: their own runner, so photos never hold them up. */
  const runQuick = useCallback(
    async (force: boolean) => {
      setBusy((n) => n + 1);
      try {
        const res = await syncQuick(userRef.current, { force, onSending: setSendingQuick });
        if (res.punchesSent) toast.success(res.punchesSent === 1 ? "Punch sent" : `${res.punchesSent} punches sent`);
        if (res.problems) toast.error(res.problems === 1 ? "Something saved on this device needs your attention — see Sync Centre." : `${res.problems} things saved on this device need your attention — see Sync Centre.`);
        if (res.sent) router.refresh();
      } finally {
        setBusy((n) => n - 1);
        reloadQuick();
      }
    },
    [reloadQuick, router],
  );

  const runOutbox = useCallback(
    async (force: boolean) => {
      setBusy((n) => n + 1);
      try {
        const res = await syncOutbox(userRef.current, (p) => setProgress((all) => ({ ...all, [p.ref]: p })), {
          force,
          onSent: ({ kind, item }) =>
            syncLog.add(userRef.current, {
              key: item.client_ref,
              kind,
              title: kind === "daily" ? "Daily update" : "Material request",
              where: item.project_name,
              href: kind === "daily" && (item as OutboxItem).project_id ? `/projects/${(item as OutboxItem).project_id}/diary` : kind === "daily" ? "/daily-update" : "/materials",
            }),
        });
        if (res.sent.length) toast.success(res.sent.length === 1 ? "Daily update sent" : `${res.sent.length} daily updates sent`);
        if (res.sentMaterials.length) toast.success(res.sentMaterials.length === 1 ? "Material request sent" : `${res.sentMaterials.length} material requests sent`);
        if (res.sent.length || res.sentMaterials.length) router.refresh();
        if (res.failed.length) toast.error(res.failed.length === 1 ? "An update couldn't be sent — see Sync Centre." : `${res.failed.length} items couldn't be sent — see Sync Centre.`);
        if (!res.offline && !res.signedOut && !res.failed.length) syncLog.markSynced(userRef.current);
      } catch {
        // Storage not available — ignore; the form shows its own error.
      } finally {
        setBusy((n) => n - 1);
        setProgress({});
        await reload();
      }
    },
    [reload, router],
  );

  const run = useCallback((force: boolean) => Promise.all([runQuick(force), runOutbox(force)]).then(() => undefined), [runQuick, runOutbox]);
  const syncNow = useCallback(() => run(true), [run]);
  const kick = useCallback(() => {
    reloadQuick();
    if (navigator.onLine) void runQuick(true);
  }, [reloadQuick, runQuick]);

  const retry = useCallback(
    async (key: string) => {
      if (items.some((i) => i.client_ref === key)) await retryItem(key);
      else retryQuick(userRef.current, key);
      await reload();
      await run(true);
    },
    [items, reload, run],
  );
  const retryAll = useCallback(async () => {
    for (const i of items) if (i.status === "failed" || i.next_retry_at) await retryItem(i.client_ref);
    for (const p of punchQueue.list(userRef.current)) if (p.status && p.status !== "pending") retryQuick(userRef.current, p.client_ref);
    for (const v of visitQueue.list(userRef.current)) if (v.status && v.status !== "pending") retryQuick(userRef.current, v.key);
    await reload();
    await run(true);
  }, [items, reload, run]);
  const discard = useCallback(
    async (key: string) => {
      const item = items.find((i) => i.client_ref === key);
      if (item) await (item.kind === "daily" ? outbox : materialOutbox).remove(key);
      else if (punchQueue.list(userRef.current).some((p) => p.client_ref === key)) punchQueue.remove(userRef.current, key);
      else visitQueue.remove(userRef.current, key);
      await reload();
    },
    [items, reload],
  );

  const enqueue: Ctx["enqueue"] = useCallback(
    async (item) => {
      await outbox.put({ ...item, user_id: userRef.current, created_at: Date.now(), attempts: 0, status: "pending" });
      await reload();
      if (!navigator.onLine) {
        toast.info("You're offline. The update is saved on this phone and will be sent automatically.");
        return;
      }
      void runOutbox(true);
    },
    [reload, runOutbox],
  );

  const enqueueMaterial: Ctx["enqueueMaterial"] = useCallback(
    async (item) => {
      await materialOutbox.put({ ...item, user_id: userRef.current, created_at: Date.now(), attempts: 0, status: "pending" });
      await reload();
      if (!navigator.onLine) {
        toast.info("You're offline. The request is saved on this phone and will be sent automatically.");
        return;
      }
      void runOutbox(true);
    },
    [reload, runOutbox],
  );

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial online state comes from the browser
    setOnline(navigator.onLine);
    const off = onOutboxChange(() => void reload());
    const offQuick = onQueuesChange(reloadQuick);
    const goOnline = () => {
      setOnline(true);
      void run(true);
    };
    const goOffline = () => setOnline(false);
    const onVisible = () => document.visibilityState === "visible" && navigator.onLine && void run(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    document.addEventListener("visibilitychange", onVisible);
    // Try everything once on start — opening the app is a fresh chance, so the wait after a failed
    // try doesn't apply (this also sends what was saved before the app was closed). Then every 20 s
    // check whether anything is due (each item waits a little longer after every failed try).
    void run(true);
    const timer = setInterval(() => {
      if (!navigator.onLine) return;
      const now = Date.now();
      const quickDue = [...punchQueue.list(userRef.current), ...visitQueue.list(userRef.current)].some((i) => (i.status ?? "pending") === "pending" && isDue(i, now));
      if (quickDue) void runQuick(false);
      void Promise.all([outbox.list(userRef.current), materialOutbox.list(userRef.current)])
        .then(([a, b]) => {
          if ([...a, ...b].some((i) => i.status === "pending" && isDue(i, now))) void runOutbox(false);
        })
        .catch(() => {});
    }, 20_000);
    return () => {
      off();
      offQuick();
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, [reload, reloadQuick, run, runQuick, runOutbox]);

  const entries = useMemo(
    () =>
      toEntries({
        daily: items.filter((i) => i.kind === "daily"),
        materials: items.filter((i) => i.kind === "material"),
        punches,
        visits: visits.map((v) => ({ ...v, title: visitChangeTitle(v) })),
        progress,
        sending: new Set(sendingQuick ? [sendingQuick] : []),
      }),
    [items, punches, visits, progress, sendingQuick],
  );
  const summary = useMemo(() => summarize(entries), [entries]);

  return (
    <OutboxContext
      value={{ items, entries, summary, recent, lastSynced, progress, syncing: busy > 0, online, enqueue, enqueueMaterial, syncNow, kick, retry, retryAll, discard, userId }}
    >
      {children}
    </OutboxContext>
  );
}
