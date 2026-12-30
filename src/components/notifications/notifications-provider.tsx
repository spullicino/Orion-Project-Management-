"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { loadNotificationCount } from "@/app/(app)/notifications/actions";
import { badgeText } from "@/components/layout/nav-items";
import { recallBadges, rememberBadges } from "@/lib/badges";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Where the count shown came from — on every Notifications badge link as
 * data-badge-source, so a read-only check can tell why it shows what it shows:
 * layout (server, page load) · refresh (server, later) · live (a live update) ·
 * page (unread rows on the Notifications page) · memory (last proven, this tab) · unknown.
 */
export type BadgeSource = "layout" | "refresh" | "live" | "page" | "memory" | "unknown";
type Ctx = { count: number; source: BadgeSource; refresh: () => void; atLeast: (n: number) => void };
const NotificationsContext = createContext<Ctx>({ count: 0, source: "unknown", refresh: () => {}, atLeast: () => {} });
export const useNotifications = () => use(NotificationsContext);

/** Live unread-notification count, and a small pop-up when something new arrives. */
export function NotificationsProvider({ userId, initial, children }: { userId: string; initial: number | null; children: React.ReactNode }) {
  // `initial` is null when the server couldn't prove a number (we then show none until it can).
  const [count, setCount] = useState(initial ?? 0);
  const [source, setSource] = useState<BadgeSource>(initial === null ? "unknown" : "layout");
  // A new proven count from the server (the menu's Refresh re-renders the layout) replaces ours.
  const [lastInitial, setLastInitial] = useState(initial);
  if (initial !== lastInitial) {
    setLastInitial(initial);
    if (initial !== null) {
      setCount(initial);
      setSource("layout");
    }
  }
  // Unknown after a reload: the last proven count in this tab. Proven counts are remembered.
  useEffect(() => {
    const m = recallBadges(userId).notifications;
    if (initial === null && typeof m === "number") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage is only readable after mount
      setCount(m);
      setSource("memory");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  useEffect(() => rememberBadges(userId, { notifications: count }), [userId, count]);
  /** The Notifications page has this many unread on screen: the badge never shows fewer. */
  const atLeast = useCallback((n: number) => {
    setCount((c) => {
      if (n > c) setSource("page");
      return Math.max(c, n);
    });
  }, []);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const router = useRouter();

  const refresh = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const res = await loadNotificationCount().catch(() => null);
      // Only a proven number replaces what is shown (a failed or empty answer is not 0).
      if (res?.ok && typeof res.data === "number") {
        setCount(res.data);
        setSource("refresh");
      }
    }, 500);
  }, []);

  useEffect(() => {
    const supabase = createClient();
    const sub = supabase
      .channel(`notifications:${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, (p) => {
        const n = p.new as { title: string; body: string | null; link: string | null };
        // Don't pop up a notice about the chat you're already reading.
        if (!(n.link && window.location.pathname === n.link)) {
          toast(n.title, {
            description: n.body ?? undefined,
            action: n.link ? { label: "Open", onClick: () => router.push(n.link!) } : undefined,
          });
        }
        refresh();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, refresh)
      .subscribe();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearTimeout(timer.current);
      void supabase.removeChannel(sub);
    };
  }, [userId, refresh, router]);

  return <NotificationsContext value={{ count, source, refresh, atLeast }}>{children}</NotificationsContext>;
}

export function NotificationBell({ className, withLabel }: { className?: string; withLabel?: boolean }) {
  const { count, source } = useNotifications();
  return (
    <Link
      href="/notifications"
      data-count={count}
      data-badge-source={source}
      aria-label={count ? `Notifications, ${count} unread` : "Notifications"}
      className={cn("relative flex items-center gap-3 rounded-lg", withLabel ? "h-11 px-3 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground" : "size-11 justify-center", className)}
    >
      <span className="relative">
        <Bell className={withLabel ? "size-5" : "size-6"} aria-hidden />
        {badgeText(count) && (
          <span className="absolute -right-2 -top-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-bold leading-5 text-white" aria-hidden>
            {badgeText(count)}
          </span>
        )}
      </span>
      {withLabel && "Notifications"}
    </Link>
  );
}
