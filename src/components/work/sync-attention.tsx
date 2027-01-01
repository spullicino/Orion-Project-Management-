"use client";

import { CloudOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useOutbox } from "@/components/diary/outbox-provider";
import { Button } from "@/components/ui/button";
import { STATE_LABEL } from "@/lib/offline/sync-model";
import { ageText } from "@/lib/work";

/**
 * Sync failures: daily updates, material requests, punches and visit changes saved on this device that
 * haven't reached the server (only this device knows about them, so they're read here, not on the
 * server). The Sync Centre has the full list and the actions.
 */
export function SyncAttention() {
  const { entries, online } = useOutbox();
  const [now, setNow] = useState<number | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock is only read in the browser
  useEffect(() => setNow(Date.now()), []);
  if (now === null || !entries.length) return null;
  return (
    <section aria-labelledby="sync-h" className="mb-6" data-sync-count={entries.length}>
      <h2 id="sync-h" className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        <CloudOff className="size-4" aria-hidden /> Not sent from this device <span className="rounded-full bg-destructive/15 px-2 text-xs text-destructive">{entries.length}</span>
        <Link href="/sync" className="ml-auto inline-flex min-h-11 items-center normal-case tracking-normal text-primary">
          Sync Centre
        </Link>
      </h2>
      <ul className="divide-y overflow-hidden rounded-xl border border-destructive/40 bg-card">
        {entries.map((e) => {
          const problem = e.state === "attention" || e.state === "failed";
          return (
            <li key={e.key} className="grid gap-2 p-4 md:grid-cols-[minmax(0,1fr)_9rem_7.5rem] md:items-center md:gap-3 md:py-2" data-attention-row="sync">
              <div className="min-w-0">
                <p className="line-clamp-1 font-medium">
                  {e.title} — {e.where}
                </p>
                <p className={problem ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
                  {STATE_LABEL[e.state]}
                  {problem && e.error ? `: ${e.error}` : e.state === "waiting" && !online ? " · waiting for signal" : ""}
                </p>
              </div>
              <span className="text-sm font-semibold tabular-nums">Waiting {ageText(new Date(e.created_at).toISOString(), now)}</span>
              <Button asChild size="sm" variant={problem ? "default" : "outline"} className="w-full md:w-auto md:justify-self-end">
                <Link href="/sync">{problem ? "Fix" : "Open"}</Link>
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
