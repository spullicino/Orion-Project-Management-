"use client";

import { badgeText } from "@/components/layout/nav-items";
import { createContext, use, useCallback, useEffect, useRef, useState } from "react";
import { loadUnreadTotal } from "@/app/(app)/chats/actions";
import { recallBadges, rememberBadges } from "@/lib/badges";
import { createClient } from "@/lib/supabase/client";

type Ctx = { unread: number; refresh: () => void };
const UnreadContext = createContext<Ctx>({ unread: 0, refresh: () => {} });
export const useUnread = () => use(UnreadContext);

/** Keeps the unread-messages badge up to date (live, via Supabase Realtime). */
export function UnreadProvider({ userId, initial, children }: { userId?: string; initial: number | null; children: React.ReactNode }) {
  // `initial` is null when the server couldn't prove a number; a new proven one (Refresh) replaces ours.
  const [unread, setUnread] = useState(initial ?? 0);
  const [lastInitial, setLastInitial] = useState(initial);
  if (initial !== lastInitial) {
    setLastInitial(initial);
    if (initial !== null) setUnread(initial);
  }
  // Unknown after a reload: the last proven count in this tab. Proven counts are remembered.
  useEffect(() => {
    const m = userId ? recallBadges(userId).unread : undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage is only readable after mount
    if (initial === null && typeof m === "number") setUnread(m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  useEffect(() => void (userId && rememberBadges(userId, { unread })), [userId, unread]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const refresh = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const res = await loadUnreadTotal().catch(() => null);
      // Only a proven number replaces what is shown (a failed or empty answer is not 0).
      if (res?.ok && typeof res.data === "number") setUnread(res.data);
    }, 800);
  }, []);

  useEffect(() => {
    const supabase = createClient();
    // RLS means we only hear about messages in chats we can read.
    const channel = supabase
      .channel("unread-badge")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, refresh)
      .subscribe();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearTimeout(timer.current);
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  // Show the count on the installed app's icon where supported (Android/desktop PWA).
  useEffect(() => {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (unread > 0) void nav.setAppBadge?.(unread).catch(() => {});
    else void nav.clearAppBadge?.().catch(() => {});
  }, [unread]);

  return <UnreadContext value={{ unread, refresh }}>{children}</UnreadContext>;
}

export function UnreadBadge({ className = "" }: { className?: string }) {
  const { unread } = useUnread();
  const text = badgeText(unread);
  if (!text) return null;
  return (
    <span className={`inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold leading-5 text-white ${className}`} aria-label={`${unread} unread messages`}>
      {text}
    </span>
  );
}
