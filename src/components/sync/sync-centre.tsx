"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  FileText,
  Loader2,
  Package,
  RefreshCw,
  RotateCcw,
  Timer,
  Trash2,
  UploadCloud,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useOutbox, useSyncOptional } from "@/components/diary/outbox-provider";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { ProgressBar } from "@/components/ui/progress";
import { nextTryText, STATE_LABEL, whenText, type SyncEntry, type SyncKind, type SyncState } from "@/lib/offline/sync-model";
import { cn } from "@/lib/utils";

const KIND_ICON: Record<SyncKind, typeof FileText> = { daily: FileText, material: Package, punch: Timer, visit: Wrench };

const STATE_STYLE: Record<SyncState, string> = {
  attention: "bg-destructive/15 text-red-800 dark:text-red-300",
  failed: "bg-destructive/15 text-red-800 dark:text-red-300",
  syncing: "bg-primary/15 text-primary",
  waiting: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  blocked: "bg-muted text-muted-foreground",
};

/** Ticks every 15 s so "next try in …" stays true. */
function useNow() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock is only read in the browser
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function StateBadge({ state }: { state: SyncState }) {
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold", STATE_STYLE[state])} data-sync-state={state}>
      {state === "syncing" ? <Loader2 className="size-3 animate-spin" aria-hidden /> : state === "attention" || state === "failed" ? <AlertTriangle className="size-3" aria-hidden /> : <Clock className="size-3" aria-hidden />}
      {STATE_LABEL[state]}
    </span>
  );
}

/** One thing saved on this device, with what to do about it. */
export function SyncRow({ entry: e, now, online }: { entry: SyncEntry; now: number; online: boolean }) {
  const { retry, discard } = useOutbox();
  const { confirm, dialog } = useConfirm();
  const Icon = KIND_ICON[e.kind];
  const problem = e.state === "attention" || e.state === "failed";
  // Punches: only once the server has refused them, and only after typing "remove" — never silently.
  const canDiscard = e.state !== "syncing" && (e.kind !== "punch" || problem);
  return (
    <li className="grid gap-2 p-4" data-sync-row={e.kind} data-sync-key={e.key}>
      <div className="flex items-start gap-3">
        <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg", problem ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>
          <Icon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="font-medium">{e.title}</p>
            <StateBadge state={e.state} />
          </div>
          <p className="truncate text-sm text-muted-foreground">{e.where}</p>
          <p className="text-xs text-muted-foreground">
            Saved {whenText(e.created_at, now)}
            {e.attempts > 0 && ` · ${e.attempts} ${e.attempts === 1 ? "try" : "tries"}`}
            {e.state === "waiting" && (online ? (e.attempts > 0 ? ` · next try ${nextTryText(e.next_retry_at, now)}` : "") : " · sends when you're back online")}
            {e.recordSaved && " · already saved, photos/files still sending"}
          </p>
        </div>
      </div>
      {e.state === "syncing" && e.percent !== undefined && <ProgressBar value={e.percent} color="var(--primary)" />}
      {(e.photos || e.files) && (
        <p className="text-xs text-muted-foreground" data-sync-photos>
          {e.photos && `Photos ${e.photos.done} of ${e.photos.total} sent`}
          {e.photos && e.files && " · "}
          {e.files && `Files ${e.files.done} of ${e.files.total} sent`}
        </p>
      )}
      {e.error && (problem || e.attempts > 0) && (
        <p className={cn("rounded-lg px-3 py-2 text-sm", problem ? "bg-destructive/10 text-red-800 dark:text-red-300" : "bg-muted text-muted-foreground")} data-sync-error>
          {e.state === "attention" && <strong className="font-semibold">The server already has something different. </strong>}
          {e.error}
        </p>
      )}
      {e.state === "attention" && (
        <p className="text-sm text-muted-foreground">
          Nothing is changed automatically. Open it to check what&apos;s saved, then try again or remove it from this device.
        </p>
      )}
      {e.state === "blocked" && <p className="text-sm text-muted-foreground">It sends after the change above is sorted, so the visit stays in the right order.</p>}
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href={e.href}>Open</Link>
        </Button>
        {problem && (
          <Button size="sm" onClick={() => void retry(e.key)} disabled={!online}>
            <RotateCcw aria-hidden /> Retry
          </Button>
        )}
        {canDiscard && (
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive"
            onClick={async () => {
              const ok = await confirm(e.kind === "punch" ? `Remove this ${e.title.toLowerCase()} from this device?` : "Remove this unsent item from this device?", {
                body: e.discardWarning,
                confirmLabel: e.kind === "punch" ? "Remove punch" : "Remove",
                cancelLabel: "Keep it",
                typeToConfirm: e.kind === "punch" ? "remove" : undefined,
              });
              if (ok) await discard(e.key);
            }}
          >
            <Trash2 aria-hidden /> Remove
          </Button>
        )}
      </div>
      {dialog}
    </li>
  );
}

/** The whole Sync Centre (page /sync). Everything here is on this device only, for the signed-in person. */
export function SyncCentre() {
  const { entries, summary, recent, lastSynced, syncing, online, syncNow, retryAll } = useOutbox();
  const now = useNow();
  if (now === null) return <p className="text-muted-foreground">Loading…</p>;
  const attention = entries.filter((e) => e.state === "attention" || e.state === "failed");
  const waiting = entries.filter((e) => e.state !== "attention" && e.state !== "failed");
  return (
    <div className="grid gap-6" data-sync-centre>
      <section aria-label="Sync status" className="grid gap-3 rounded-xl border bg-card p-4 md:flex md:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-full", !online ? "bg-muted text-muted-foreground" : summary.problems ? "bg-destructive/10 text-destructive" : summary.total ? "bg-amber-500/15 text-amber-700" : "bg-success/15 text-success")}>
            {!online ? <CloudOff className="size-5" aria-hidden /> : summary.problems ? <AlertTriangle className="size-5" aria-hidden /> : summary.total ? <UploadCloud className="size-5" aria-hidden /> : <CheckCircle2 className="size-5" aria-hidden />}
          </span>
          <div className="min-w-0" aria-live="polite">
            <p className="font-semibold" data-sync-headline>
              {!online
                ? summary.total
                  ? `You're offline — ${summary.total} saved on this device`
                  : "You're offline — anything you save stays on this device"
                : summary.total === 0
                  ? "Everything is sent"
                  : syncing
                    ? "Syncing…"
                    : summary.problems
                      ? `${summary.problems} ${summary.problems === 1 ? "needs" : "need"} you · ${summary.waiting} waiting`
                      : `${summary.waiting} waiting to send`}
            </p>
            <p className="text-sm text-muted-foreground" data-last-synced>
              {lastSynced ? `Last synced ${whenText(lastSynced, now)}` : "Not synced on this device yet"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void syncNow()} disabled={!online || syncing} className="flex-1 md:flex-none">
            {syncing ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />} Sync now
          </Button>
          {attention.length > 1 && (
            <Button variant="outline" onClick={() => void retryAll()} disabled={!online || syncing} className="flex-1 md:flex-none">
              <RotateCcw aria-hidden /> Retry all
            </Button>
          )}
        </div>
      </section>

      {attention.length > 0 && (
        <section aria-labelledby="sync-attention-h">
          <h2 id="sync-attention-h" className="mb-2 text-sm font-semibold uppercase tracking-wide text-red-700 dark:text-red-400">
            Needs attention · {attention.length}
          </h2>
          <ul className="divide-y overflow-hidden rounded-xl border border-destructive/40 bg-card">
            {attention.map((e) => (
              <SyncRow key={e.key} entry={e} now={now} online={online} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="sync-waiting-h">
        <h2 id="sync-waiting-h" className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Waiting to send · {waiting.length}
        </h2>
        {waiting.length ? (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {waiting.map((e) => (
              <SyncRow key={e.key} entry={e} now={now} online={online} />
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">Nothing waiting. Punches, visit changes, daily updates and material requests you save without signal appear here until they&apos;re sent.</p>
        )}
      </section>

      <section aria-labelledby="sync-recent-h">
        <h2 id="sync-recent-h" className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Synced recently
        </h2>
        {recent.length ? (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card" data-sync-recent>
            {recent.map((r) => {
              const Icon = KIND_ICON[r.kind];
              return (
                <li key={`${r.key}-${r.at}`}>
                  <Link href={r.href} className="flex min-h-11 items-center gap-3 px-4 py-2 hover:bg-muted/50">
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{r.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{r.where}</span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-green-700 dark:text-green-400">
                      <CheckCircle2 className="size-3.5" aria-hidden /> Synced {whenText(r.at, now)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">Nothing sent from this device in the last 24 hours.</p>
        )}
      </section>
    </div>
  );
}

/** Daily update page: its own updates and requests, with the same rows as the Sync Centre. */
export function OutboxPanel({ compact = false }: { compact?: boolean }) {
  const ctx = useSyncOptional();
  const now = useNow();
  const pathname = usePathname();
  if (!ctx || now === null) return null;
  const { entries, summary, online } = ctx;
  if (compact) {
    if (!summary.total || pathname === "/sync") return null;
    return (
      <Link
        href="/sync"
        data-sync-strip
        className={cn("mb-4 flex min-h-11 items-center gap-3 rounded-xl border p-3 text-sm", summary.problems ? "border-destructive/40 bg-destructive/5" : "border-amber-500/40 bg-amber-500/10")}
      >
        {summary.problems ? <AlertTriangle className="size-5 shrink-0 text-destructive" aria-hidden /> : online ? <UploadCloud className="size-5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden /> : <CloudOff className="size-5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />}
        <span className="flex-1">
          {summary.waiting > 0 && `${summary.waiting} saved on this device ${online ? "and sending" : "— sends when you're back online"}. `}
          {summary.problems > 0 && `${summary.problems} ${summary.problems === 1 ? "needs" : "need"} your attention.`}
        </span>
        <span className="shrink-0 font-semibold text-primary">Sync Centre</span>
      </Link>
    );
  }
  const mine = entries.filter((e) => e.kind === "daily" || e.kind === "material");
  if (!mine.length) return null;
  return (
    <section aria-label="Waiting to send" className="mb-5 grid gap-2">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-semibold">{online ? "Sending from this device" : "Saved on this device — you're offline"}</h2>
        <Button asChild size="sm" variant="outline">
          <Link href="/sync">Sync Centre</Link>
        </Button>
      </div>
      <ul className="divide-y overflow-hidden rounded-xl border border-amber-500/40 bg-card">
        {mine.map((e) => (
          <SyncRow key={e.key} entry={e} now={now} online={online} />
        ))}
      </ul>
    </section>
  );
}

/** Header / sidebar: a cloud with the number waiting. Shown only when there's something to know. */
export function SyncIndicator({ className }: { className?: string }) {
  const ctx = useSyncOptional();
  if (!ctx) return null;
  const { summary, online, syncing } = ctx;
  if (!summary.total && online) return null;
  const label = !online
    ? `Offline${summary.total ? ` — ${summary.total} saved on this device` : ""}. Open Sync Centre`
    : summary.problems
      ? `${summary.problems} not sent — needs attention. Open Sync Centre`
      : `${summary.total} waiting to send. Open Sync Centre`;
  const Icon = !online ? CloudOff : syncing ? Loader2 : UploadCloud;
  return (
    <Link href="/sync" aria-label={label} title={label} data-sync-indicator={summary.problems ? "problem" : summary.total ? "waiting" : "ok"} className={cn("relative flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground", summary.problems && "text-destructive", className)}>
      <Icon className={cn("size-5", syncing && online && "animate-spin")} aria-hidden />
      {summary.total > 0 && (
        <span className={cn("absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold", summary.problems ? "bg-destructive text-white" : "bg-amber-500 text-black")} data-sync-badge>
          {summary.total}
        </span>
      )}
    </Link>
  );
}

/** Profile: how this device is doing, and the way into the Sync Centre. */
export function SyncProfileCard() {
  const ctx = useSyncOptional();
  const now = useNow();
  if (!ctx || now === null) return null;
  const { summary, lastSynced, online } = ctx;
  return (
    <section aria-labelledby="sync-card-h" className="grid gap-3 rounded-xl border bg-card p-5" data-sync-profile>
      <div>
        <h2 id="sync-card-h" className="font-semibold">Sync Centre</h2>
        <p className="text-sm text-muted-foreground">
          {!online ? "You're offline. " : ""}
          {summary.total ? `${summary.total} saved on this device${summary.problems ? `, ${summary.problems} need${summary.problems === 1 ? "s" : ""} you` : ""}.` : "Nothing waiting on this device."}{" "}
          {lastSynced ? `Last synced ${whenText(lastSynced, now)}.` : ""}
        </p>
      </div>
      <Button asChild variant="outline">
        <Link href="/sync">Open Sync Centre</Link>
      </Button>
    </section>
  );
}
