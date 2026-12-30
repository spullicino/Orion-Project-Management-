import { Activity, Boxes, CalendarDays, Clock, Headset, History, LayoutDashboard, Building2, CircleHelp, Package, NotebookTabs, ClipboardPenLine, FolderKanban, House, ListChecks, MessagesSquare, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";
import { hasRole } from "@/lib/auth/roles";
import type { AppRole } from "@/types/database";

/** The real customer list (Aftersales → Customers & sites). */
export const CUSTOMERS_AND_SITES = "Customers & sites";
/** /clients for managers without Aftersales: names and logos of project customers only. */
export const PROJECT_CUSTOMERS = "Project customers";

export type NavItem = {
  href: string;
  /** The name used everywhere: sidebar, phone menu and the page title. */
  label: string;
  icon: LucideIcon;
  minRole?: AppRole;
  /** A short second line in the phone menu (Profile). */
  description?: string;
  /** false: not listed in the phone menu (it has its own button on phones). */
  phoneMenu?: boolean;
};

/** Main places. On phones Profile is the picture at the top right instead of a tab. */
export const PRIMARY_NAV: NavItem[] = [
  { href: "/home", label: "Home", icon: House },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/daily-update", label: "Daily Update", icon: ClipboardPenLine },
  { href: "/chats", label: "Chats", icon: MessagesSquare },
  { href: "/profile", label: "Profile", icon: UserRound },
];

/** Managers and admins get Team overview instead of Daily Update in the phone tab bar (posting is a button on it). */
export const OVERVIEW_ITEM: NavItem = { href: "/overview", label: "Team overview", icon: LayoutDashboard, minRole: "manager" };
/** Shorter label so six tabs fit on small phones. */
export const OVERVIEW_TAB: NavItem = { ...OVERVIEW_ITEM, label: "Overview" };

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
  const base = (isManager ? PRIMARY_NAV.map((i) => (i.href === "/daily-update" ? OVERVIEW_TAB : i)) : PRIMARY_NAV).filter((i) => i.href !== "/profile");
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
  { href: "/schedule", label: "Schedule", icon: CalendarDays, description: "Visits and who is off" },
  { href: "/materials", label: "Material requests", icon: Package },
  { href: "/personal", label: "Personal", icon: NotebookTabs, description: "Your private notes & to-dos" },
  { href: "/products", label: "Products", icon: Boxes, minRole: "manager", description: "The list to pick from in material requests" },
  { href: "/clients", label: PROJECT_CUSTOMERS, icon: Building2, minRole: "manager", description: "Names and logos of your projects' customers" },
  { href: "/admin", label: "Admin", icon: ShieldCheck, minRole: "admin", description: "Users & settings" },
  // On phones, Activity is the icon in the top bar; the audit log is opened from Admin.
  { href: "/admin/activity", label: "Activity", icon: Activity, minRole: "admin", phoneMenu: false },
  { href: "/admin/audit", label: "Audit log", icon: History, minRole: "admin", phoneMenu: false },
  { href: "/help", label: "Help", icon: CircleHelp, description: "How-to guides" },
];

/**
 * The secondary items this person sees (sidebar on computers). /clients goes
 * to the one customer list for Aftersales users, so it's named after it there;
 * for other managers it's the read-only list of project customers.
 */
export function secondaryNav(role: AppRole, aftersales = false): NavItem[] {
  return SECONDARY_NAV.filter((i) => !i.minRole || hasRole(role, i.minRole)).map((i) =>
    i.href === "/clients" && aftersales ? { ...i, label: CUSTOMERS_AND_SITES, description: undefined } : i,
  );
}

/**
 * The phone menu on Profile (the picture at the top right): Aftersales if you
 * have it, then the secondary items with the same names as the sidebar, Admin last.
 */
export function phoneMenuNav(role: AppRole, aftersales = false): NavItem[] {
  const items = secondaryNav(role, aftersales).filter((i) => i.phoneMenu !== false);
  const admin = items.filter((i) => i.href === "/admin");
  return [...(aftersales ? [AFTERSALES_ITEM] : []), ...items.filter((i) => i.href !== "/admin"), ...admin];
}

/** Modules — only for people an administrator gave access to (Admin → Modules). */
export const AFTERSALES_ITEM: NavItem = { href: "/aftersales", label: "Aftersales", icon: Headset, description: "Support tickets" };
export const ATTENDANCE_ITEM: NavItem = { href: "/attendance", label: "Time & Attendance", icon: Clock };
/** Shorter label so six tabs fit on small phones. */
export const ATTENDANCE_TAB: NavItem = { ...ATTENDANCE_ITEM, label: "Attendance" };

export function isActive(pathname: string, href: string) {
  // Activity and Audit log have their own menu items, so Admin isn't highlighted there too.
  if (href === "/admin" && (pathname.startsWith("/admin/activity") || pathname.startsWith("/admin/audit"))) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}
