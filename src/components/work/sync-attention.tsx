"use client";

import { CloudOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useOutbox } from "@/components/diary/outbox-provider";
import { Button } from "@/components/ui/button";
import { ageText } from "@/lib/work";

type Waiting = { key: string; title: string; detail: string; since: string; href: string; failed: boolean };

/** Punches queued on this phone (the punch button's own queue). */
function punchQueue(userId: string): { client_time: string; kind?: string }[] {
  try {
    return JSON.parse(localStorage.getItem(`orion:ta-outbox:${userId}`) ?? "[]");
  } catch {
    return [];
  }
}

/**
 * Sync failures: daily updates, material requests and punches saved on this phone that haven't
 * reached the server (only this device knows about them, so they're read here, not on the server).
 */
export function SyncAttention({ userId }: { userId: string }) {
  const { items, online } = useOutbox();
  const [punches, setPunches] = useState<{ client_time: string; kind?: string }[]>([]);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const read = () => {
      setPunches(punchQueue(userId));
      setNow(Date.now());
    };
    read();
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, [userId]);
  if (now === null) return null;
  const rows: Waiting[] = [
    ...items.map((i) => ({
      key: i.client_ref,
      title: i.kind === "daily" ? `Daily Update — ${i.project_name}` : `Material request — ${i.project_name}`,
      detail: i.status === "failed" ? `Refused by the server${i.last_error ? `: ${i.last_error}` : ""}` : online ? "Sending…" : "Waiting for signal",
      since: new Date(i.created_at).toISOString(),
      href: i.kind === "daily" ? "/daily-update" : "/materials",
      failed: i.status === "failed",
    })),
    ...punches.map((p, n) => ({ key: `punch:${n}`, title: `Punch ${p.kind ?? ""}`.trim(), detail: "Waiting for signal", since: p.client_time, href: "/attendance", failed: false })),
  ];
  if (!rows.length) return null;
  return (
    <section aria-labelledby="sync-h" className="mb-6" data-sync-count={rows.length}>
      <h2 id="sync-h" className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        <CloudOff className="size-4" aria-hidden /> Not sent from this phone <span className="rounded-full bg-destructive/15 px-2 text-xs text-destructive">{rows.length}</span>
      </h2>
      <ul className="divide-y overflow-hidden rounded-xl border border-destructive/40 bg-card">
        {rows.map((r) => (
          <li key={r.key} className="grid gap-2 p-4 md:grid-cols-[minmax(0,1fr)_9rem_7.5rem] md:items-center md:gap-3 md:py-2" data-attention-row="sync">
            <div className="min-w-0">
              <p className="line-clamp-1 font-medium">{r.title}</p>
              <p className={r.failed ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{r.detail}</p>
            </div>
            <span className="text-sm font-semibold tabular-nums">Waiting {ageText(r.since, now)}</span>
            <Button asChild size="sm" variant={r.failed ? "default" : "outline"} className="w-full md:w-auto md:justify-self-end">
              <Link href={r.href}>{r.failed ? "Fix" : "Open"}</Link>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
