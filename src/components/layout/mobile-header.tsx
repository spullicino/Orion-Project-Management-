import { Activity, CalendarDays, CircleHelp } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { NotificationBell } from "@/components/notifications/notifications-provider";
import { RefreshButton } from "@/components/pwa/refresh";
import { SyncIndicator } from "@/components/sync/sync-centre";
import { SearchButton } from "./search";
import { UserAvatar } from "@/components/ui/avatar";
import type { Profile } from "@/types/database";

export function MobileHeader({ profile, avatarUrl }: { profile: Profile; avatarUrl: string | null }) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-card px-4 pt-safe md:hidden">
      <Link href="/home" aria-label="Orion Projects home" className="-m-1.5 flex size-11 items-center justify-center rounded-lg">
        <Logo showText={false} />
      </Link>
      {/* On the narrowest phones (e.g. iPhone SE) the buttons are a little narrower so they all fit. */}
      {/* While the Sync Centre cloud shows, the narrowest phones drop Schedule (it's also in the menu) so it all fits. */}
      <div className="flex items-center max-[359px]:[&>*]:!w-10 max-[359px]:has-[[data-sync-indicator]]:[&>[data-schedule-link]]:hidden">
      {profile.role === "admin" && (
        <Link href="/admin/activity" aria-label="Activity — who's using the app" className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground">
          <Activity className="size-5" aria-hidden />
        </Link>
      )}
      <SyncIndicator />
      <SearchButton />
      <RefreshButton />
      {/* Narrowest phones: Help is in Profile (and Search finds its guides). */}
      <Link href="/help" aria-label="Help" className="flex size-11 max-[359px]:hidden items-center justify-center rounded-lg text-muted-foreground hover:text-foreground">
        <CircleHelp className="size-5" aria-hidden />
      </Link>
      <Link href="/schedule" data-schedule-link aria-label="Schedule — visits and who is off" className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground">
        <CalendarDays className="size-5" aria-hidden />
      </Link>
      <NotificationBell />
      <Link href="/profile" aria-label="Your profile and menu" className="flex size-11 items-center justify-center">
        <UserAvatar person={profile} src={avatarUrl} size={32} />
      </Link>
      </div>
    </header>
  );
}
