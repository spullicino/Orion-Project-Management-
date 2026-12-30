import { Activity, Boxes, CalendarDays, CalendarPlus, Clock, Headset, History, LayoutDashboard, Building2, CircleHelp, Package, NotebookTabs, ClipboardPenLine, FolderKanban, House, ListChecks, MessagesSquare, ShieldCheck, SquareCheckBig, Ticket, UserRound, type LucideIcon } from "lucide-react";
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
  /** A short second line in the phone More menu. */
  description?: string;
  /** false: not listed in the phone More menu (it has its own button on phones). */
  phoneMenu?: boolean;
};

/** Main places in the desktop sidebar. */
export const PRIMARY_NAV: NavItem[] = [
  { href: "/home", label: "Home", icon: House },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/daily-update", label: "Daily Update", icon: ClipboardPenLine },
  { href: "/chats", label: "Chats", icon: MessagesSquare },
  { href: "/profile", label: "Profile", icon: UserRound },
];

/** Managers and admins: today's daily updates and material requests of the team. */
export const OVERVIEW_ITEM: NavItem = { href: "/overview", label: "Team overview", icon: LayoutDashboard, minRole: "manager" };

/** People with the Aftersales module get it right after Projects. */
const withAftersales = (items: NavItem[], aftersales: boolean) =>
  aftersales ? items.flatMap((i) => (i.href === "/projects" ? [i, AFTERSALES_ITEM] : [i])) : items;
/** Time & Attendance in the desktop sidebar after Projects/Aftersales. */
const withAttendance = (items: NavItem[], attendance: boolean) => {
  if (!attendance) return items;
  const at = Math.max(items.findIndex((i) => i.href === "/aftersales"), items.findIndex((i) => i.href === "/projects")) + 1;
  return [...items.slice(0, at), ATTENDANCE_ITEM, ...items.slice(at)];
};

/** Desktop sidebar: Overview goes right after Home for managers and admins. */
export function sidebarNav(isManager: boolean, aftersales = false, attendance = false): NavItem[] {
  return withAttendance(withAftersales(isManager ? [PRIMARY_NAV[0], OVERVIEW_ITEM, ...PRIMARY_NAV.slice(1)] : PRIMARY_NAV, aftersales), attendance);
}

/** Extra items in the desktop sidebar (on phones they're in More). */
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

/** Modules — only for people an administrator gave access to (Admin → Modules). */
export const AFTERSALES_ITEM: NavItem = { href: "/aftersales", label: "Aftersales", icon: Headset, description: "Support tickets" };
export const ATTENDANCE_ITEM: NavItem = { href: "/attendance", label: "Time & Attendance", icon: Clock };

// ------------------------------------------------------------------ Phones

/** What a person can open, for the phone navigation. */
export type Access = { role: AppRole; aftersales?: boolean; attendance?: boolean };

/** A bottom-bar tab: a link, or a button that opens the Create or More sheet. */
export type PhoneTab = { key: "today" | "projects" | "create" | "aftersales" | "schedule" | "more"; label: string; icon?: LucideIcon; href?: string };

/** Today opens Home for now (a role-aware Today screen comes later). */
export const TODAY_TAB: NavItem = { href: "/home", label: "Today", icon: House };

/**
 * Phone bottom bar, at most five tabs: Today · Projects · + Create · Aftersales (or Schedule
 * without Aftersales) · More. + Create is left out when there is nothing this person can create.
 */
export function phoneTabs(a: Access): PhoneTab[] {
  const schedule = SECONDARY_NAV.find((i) => i.href === "/schedule")!;
  const projects = PRIMARY_NAV.find((i) => i.href === "/projects")!;
  return [
    { key: "today", label: TODAY_TAB.label, icon: TODAY_TAB.icon, href: TODAY_TAB.href },
    { key: "projects", label: projects.label, icon: projects.icon, href: projects.href },
    ...(createActions(a).length ? [{ key: "create" as const, label: "Create" }] : []),
    a.aftersales
      ? { key: "aftersales" as const, label: AFTERSALES_ITEM.label, icon: AFTERSALES_ITEM.icon, href: AFTERSALES_ITEM.href }
      : { key: "schedule" as const, label: schedule.label, icon: schedule.icon, href: schedule.href },
    { key: "more", label: "More" },
  ];
}

/**
 * The phone More menu: everything that isn't a tab, daily work first, with the
 * same names as the sidebar. Activity (top-bar icon) and the audit log (from Admin) aren't listed.
 */
export function moreNav(a: Access): NavItem[] {
  const byHref = new Map([...PRIMARY_NAV, OVERVIEW_ITEM, ATTENDANCE_ITEM, ...secondaryNav(a.role, a.aftersales)].map((i) => [i.href, i]));
  const order = ["/my-tasks", "/schedule", "/materials", "/daily-update", "/overview", "/chats", "/attendance", "/clients", "/personal", "/products", "/help", "/profile", "/admin"];
  return order
    .map((h) => byHref.get(h))
    .filter((i): i is NavItem => !!i && (!i.minRole || hasRole(a.role, i.minRole)) && (i.href !== "/attendance" || !!a.attendance));
}

/** An action in the + Create sheet, linking to the existing create flow. */
export type CreateAction = { key: "task" | "ticket" | "daily" | "material" | "visit"; label: string; description: string; href: string; icon: LucideIcon };

/** What this person can create, each opening the existing form (or the closest existing place for it). */
export function createActions(a: Access): CreateAction[] {
  const manager = hasRole(a.role, "manager");
  const tech = hasRole(a.role, "technician");
  const out: CreateAction[] = [];
  if (manager) out.push({ key: "task", label: "Task", description: "In a project, or a general task", href: "/my-tasks?general=new", icon: SquareCheckBig });
  else if (tech) out.push({ key: "task", label: "Task", description: "Open a project and add it on its board", href: "/projects", icon: SquareCheckBig });
  if (a.aftersales) out.push({ key: "ticket", label: "Ticket", description: "A new Aftersales ticket", href: "/aftersales?new=1", icon: Ticket });
  if (tech) out.push({ key: "daily", label: "Daily Update", description: "What you did today", href: "/daily-update", icon: ClipboardPenLine });
  if (tech) out.push({ key: "material", label: "Material request", description: "Get materials delivered to site", href: "/materials?new=1", icon: Package });
  if (a.aftersales && tech) out.push({ key: "visit", label: "Visit", description: "Book a visit on the Schedule", href: "/schedule?book=1", icon: CalendarPlus });
  return out;
}

export function isActive(pathname: string, href: string) {
  // Activity and Audit log have their own menu items, so Admin isn't highlighted there too.
  if (href === "/admin" && (pathname.startsWith("/admin/activity") || pathname.startsWith("/admin/audit"))) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}
