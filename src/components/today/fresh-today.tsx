"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { isStale } from "@/lib/today";
import { cn } from "@/lib/utils";

/**
 * Today's numbers are worked out on the server when the page is made. Coming Back to Today (or
 * returning to a tab left open), the browser shows the copy it kept — numbers that may no longer
 * match the lists they open. When that copy is older than a few seconds, ask for a fresh one and
 * show the old numbers dimmed ("Updating…") until it arrives, so a stale count is never presented as current.
 */
export function FreshToday({ renderedAt, children }: { renderedAt: number; children: React.ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [stale, setStale] = useState(false);

  useEffect(() => {
    const check = () => {
      if (!isStale(renderedAt, Date.now())) return setStale(false);
      setStale(true);
      startTransition(() => router.refresh());
    };
    check();
    const onShow = () => check();
    const onVisible = () => document.visibilityState === "visible" && check();
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [renderedAt, router]);

  const updating = stale && pending;
  return (
    <div aria-busy={updating || undefined} data-today-fresh={updating ? "updating" : "current"} className="relative">
      {updating && (
        <p role="status" className="absolute -top-8 right-0 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Updating…
        </p>
      )}
      <div className={cn("transition-opacity", updating && "pointer-events-none opacity-50")}>{children}</div>
    </div>
  );
}
