"use client";

import { Bell, CircleHelp, FileText, UserRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useNotifications } from "@/components/notifications/notifications-provider";
import { cn } from "@/lib/utils";

/** The whole menu of a tender-only / external account: nothing else of Orion is listed (or opens). */
export const LIMITED_NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/tenders", label: "Tenders", icon: FileText },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/profile", label: "Profile", icon: UserRound },
  { href: "/help", label: "Help", icon: CircleHelp },
];

const active = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

function Count() {
  const n = useNotifications()?.count ?? 0;
  if (!n) return null;
  return (
    <span className="ml-auto min-w-5 rounded-full bg-destructive px-1.5 text-center text-xs font-semibold leading-5 text-white" aria-label={`${n} unread`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

/** Computers: a short sidebar. */
export function LimitedSidebar({ name, kindLabel }: { name: string; kindLabel: string }) {
  const path = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r bg-card p-4 md:flex" data-limited-nav>
      {/* eslint-disable-next-line @next/next/no-img-element -- the same logo file as the full menu */}
      <img src="/brand/orion-logo.png" alt="Orion Projects" className="mb-6 h-9 w-auto self-start" />
      <nav aria-label="Main" className="grid gap-1">
        {LIMITED_NAV.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={active(path, href) ? "page" : undefined}
            className={cn("flex h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium hover:bg-accent", active(path, href) && "bg-primary/10 text-primary")}
          >
            <Icon className="size-4" aria-hidden />
            {label}
            {href === "/notifications" && <Count />}
          </Link>
        ))}
      </nav>
      <div className="mt-auto rounded-lg border p-3 text-sm">
        <p className="truncate font-medium">{name}</p>
        <p className="text-xs text-muted-foreground">{kindLabel} account</p>
      </div>
    </aside>
  );
}

/** Phones: four tabs at the bottom. */
export function LimitedTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden" data-limited-tabs>
      {LIMITED_NAV.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={active(path, href) ? "page" : undefined}
          className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground", active(path, href) && "text-primary")}
        >
          <Icon className="size-5" aria-hidden />
          {label}
          {href === "/notifications" && (
            <span className="absolute right-[22%] top-1.5">
              <Count />
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}

/** Nothing of theirs stays on this device: wipe any saved pages and photos as soon as they sign in. */
export function NoOfflineSaving() {
  useEffect(() => {
    navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_USER_DATA" });
  }, []);
  return null;
}
