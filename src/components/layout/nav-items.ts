import { Activity, Boxes, CalendarDays, Clock, Headset, History, LayoutDashboard, Building2, CircleHelp, Package, NotebookTabs, ClipboardPenLine, FolderKanban, House, ListChecks, MessagesSquare, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";
import type { AppRole } from "@/types/database";

export type NavItem = { href: string; label: string; icon: LucideIcon; minRole?: AppRole };

/** Main places. On phones Profile is the picture at the top right instead of a tab. */
export const PRIMARY_NAV: NavItem[] = [
  { href: "/home", label: "Home", icon: House },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/daily-update", label: "Daily Update", icon: ClipboardPenLine },
  { href: "/chats", label: "Chats", icon: MessagesSquare },
  { href: "/profile", label: "Profile", icon: UserRound },
];

/** Managers and admins get Overview instead of Daily Update in the phone tab bar (posting is a button on Overview). */
export const OVERVIEW_ITEM: NavItem = { href: "/overview", label: "Overview", icon: LayoutDashboard, minRole: "manager" };

/** People with the Aftersales module get it right after Projects (a 6th tab on phones). */
const withAftersales = (items: NavItem[], aftersales: boolean) =>
  aftersales ? items.flatMap((i) => (i.href === "/projects" ? [i, AFTERSALES_ITEM] : [i])) : items;
/** Time & Attendance in the desktop sidebar after Projects/Aftersales (on phones: the last tab, and the Home card). */
const withAttendance = (items: NavItem[], attendance: boolean) => {
  if (!attendance) return items;
  const at = Math.max(items.findIndex((i) => i.href === "/aftersales"), items.findIndex((i) => i.href === "/projects")) + 1;
  return [...items.slice(0, at), ATTENDANCE_ITEM, ...items.slice(at)];
};

/**
 * Phone tab bar: Profile isn't a tab (it's the picture at the top right).
 * Time & Attendance is the last tab, only for people with access.
 */
export function phoneNav(isManager: boolean, aftersales = false, attendance = false): NavItem[] {
  const base = (isManager ? PRIMARY_NAV.map((i) => (i.href === "/daily-update" ? OVERVIEW_ITEM : i)) : PRIMARY_NAV).filter((i) => i.href !== "/profile");
  const items = withAftersales(base, aftersales);
  return attendance ? [...items, ATTENDANCE_TAB] : items;
}

/** Desktop sidebar: Overview goes right after Home for managers and admins. */
export function sidebarNav(isManager: boolean, aftersales = false, attendance = false): NavItem[] {
  return withAttendance(withAftersales(isManager ? [PRIMARY_NAV[0], OVERVIEW_ITEM, ...PRIMARY_NAV.slice(1)] : PRIMARY_NAV, aftersales), attendance);
}

/** Extra items in the desktop sidebar (on phones they're reached from Profile — the picture at the top right). */
export const SECONDARY_NAV: NavItem[] = [
  { href: "/my-tasks", label: "My Tasks", icon: ListChecks },
  { href: "/schedule", label: "Schedule", icon: CalendarDays },
  { href: "/materials", label: "Materials", icon: Package },
  { href: "/personal", label: "Personal", icon: NotebookTabs },
  { href: "/products", label: "Products", icon: Boxes, minRole: "manager" },
  { href: "/clients", label: "Customers", icon: Building2, minRole: "manager" },
  { href: "/admin", label: "Admin", icon: ShieldCheck, minRole: "admin" },
  { href: "/admin/activity", label: "Activity", icon: Activity, minRole: "admin" },
  { href: "/admin/audit", label: "Audit log", icon: History, minRole: "admin" },
  { href: "/help", label: "Help", icon: CircleHelp },
];

/** Modules — only for people an administrator gave access to (Admin → Modules). */
export const AFTERSALES_ITEM: NavItem = { href: "/aftersales", label: "Aftersales", icon: Headset };
export const ATTENDANCE_ITEM: NavItem = { href: "/attendance", label: "Time & Attendance", icon: Clock };
/** Shorter label so six tabs fit on small phones. */
export const ATTENDANCE_TAB: NavItem = { ...ATTENDANCE_ITEM, label: "Attendance" };

export function isActive(pathname: string, href: string) {
  // Activity and Audit log have their own menu items, so Admin isn't highlighted there too.
  if (href === "/admin" && (pathname.startsWith("/admin/activity") || pathname.startsWith("/admin/audit"))) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}
