import { Activity, Bell, BellRing, ChartNoAxesColumn, ShieldAlert, ScrollText, Tags, FileText, Gavel, Inbox, ListTodo, TriangleAlert, Boxes, CalendarDays, CalendarPlus, Clock, Headset, History, KeyRound, Building2, CircleHelp, Package, NotebookTabs, ClipboardPenLine, FolderKanban, FolderPlus, House, ListChecks, MessagesSquare, ShieldCheck, SquareCheckBig, Ticket, UserRound, Wrench, type LucideIcon } from "lucide-react";
import { hasRole } from "@/lib/auth/roles";
import type { AppRole } from "@/types/database";

/** The one client list, for people with Aftersales: /clients (clients, their sites, contacts, tickets and visits). */
export const CUSTOMERS_AND_SITES = "Clients & sites";
/** /clients for managers without Aftersales: names and logos of project customers only. */
export const PROJECT_CUSTOMERS = "Project customers";

/** What a person can open: their role, and the Aftersales / Time & Attendance / CRM modules. */
export type Access = { role: AppRole; aftersales?: boolean; attendance?: boolean; crm?: boolean; /** CRM manager level (Data quality). */ crmManager?: boolean; /** May add tenders (administrators, or a tender.create grant). */ tenderCreate?: boolean };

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
  /** Not built yet: shown last, muted, with a "Later" tag. */
  later?: boolean;
};

/** Main places (sidebar groups on computers, tabs and More on phones). */
export const PRIMARY_NAV: NavItem[] = [
  { href: "/home", label: "Today", icon: House },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/daily-update", label: "Daily Update", icon: ClipboardPenLine },
  { href: "/chats", label: "Chats", icon: MessagesSquare },
  { href: "/profile", label: "Profile", icon: UserRound },
];
/** My Tasks: where tasks are edited (phones: More; computers: from My Work and Ctrl K). */
export const MY_TASKS_ITEM: NavItem = { href: "/my-tasks", label: "My Tasks", icon: ListChecks, description: "Edit your tasks" };
/** Profile: on phones in More; on computers the name card at the bottom of the menu (and Ctrl K). */
export const PROFILE_ITEM = PRIMARY_NAV.find((i) => i.href === "/profile")!;

/** Managers and admins: today's daily updates and material requests of the team. */

/** Other places (sidebar groups on computers; on phones they're in More). */
export const SECONDARY_NAV: NavItem[] = [
  MY_TASKS_ITEM,
  { href: "/schedule", label: "Schedule", icon: CalendarDays, description: "Visits and who is off" },
  { href: "/materials", label: "Material requests", icon: Package },
  { href: "/personal", label: "Personal", icon: NotebookTabs, description: "Your private notes & to-dos" },
  { href: "/products", label: "Products", icon: Boxes, minRole: "manager", description: "The list to pick from in material requests" },
  { href: "/clients", label: PROJECT_CUSTOMERS, icon: Building2, minRole: "manager", description: "Names and logos of your projects' customers" },
  { href: "/access", label: "Access requests", icon: KeyRound, minRole: "manager", description: "Ask an administrator for tender access" },
  { href: "/admin", label: "Admin", icon: ShieldCheck, minRole: "admin", description: "Users & settings" },
  // On phones, Activity is the icon in the top bar; the audit log is opened from Admin.
  { href: "/admin/activity", label: "Activity", icon: Activity, minRole: "admin", phoneMenu: false },
  { href: "/admin/audit", label: "Audit log", icon: History, minRole: "admin", phoneMenu: false },
  { href: "/admin/access", label: "Access rights", icon: KeyRound, minRole: "admin", phoneMenu: false },
  { href: "/help", label: "Help", icon: CircleHelp, description: "How-to guides" },
];

/**
 * The secondary items this person can open. /clients goes
 * to the one customer list for Aftersales users, so it's named after it there;
 * for other managers it's the read-only list of project customers.
 */
export function secondaryNav(role: AppRole, aftersales = false, crm = false): NavItem[] {
  // Clients & sites is for everyone with Aftersales or CRM (whatever their role); Project customers for managers.
  const full = aftersales || crm;
  return SECONDARY_NAV.filter((i) => !i.minRole || hasRole(role, i.minRole) || (i.href === "/clients" && full)).map((i) =>
    i.href === "/clients" && full ? { ...i, label: CUSTOMERS_AND_SITES, description: crm ? "Clients, contacts, sites and their timeline" : "Clients, sites, open tickets and next visits", minRole: undefined } : i,
  );
}

/** CRM (database update 0076): its own menu group. Quotes: database update 0080 (before it, the page says so). */
export const CRM_ITEMS: NavItem[] = [
  { href: "/crm", label: "Pipeline", icon: ChartNoAxesColumn, description: "Opportunities from lead to won, and the forecast" },
  { href: "/tenders", label: "Tenders", icon: Gavel, description: "Tenders from e-PPS: decide, bid and record the result" },
  { href: "/crm/follow-ups", label: "Follow-ups", icon: BellRing, description: "Calls and emails to make, by due date" },
  { href: "/crm/quotes", label: "Quotes", icon: FileText, description: "Quotes for opportunities: lines, options and revisions" },
];
/** CRM setup: Data quality (CRM managers) and Work categories (everyone with CRM; administrators edit). */
export const DATA_QUALITY_ITEM: NavItem = { href: "/crm/data-quality", label: "Data quality", icon: ShieldAlert, description: "Duplicates and gaps to fix, client by client" };
export const CATEGORIES_ITEM: NavItem = { href: "/crm/categories", label: "Work categories", icon: Tags, description: "ELV, CCTV, fire… and who owns each" };
/** The quote terms library (25B): everyone with CRM reads it; CRM managers and administrators edit. */
export const QUOTE_TERMS_ITEM: NavItem = { href: "/crm/quotes/terms", label: "Quote terms", icon: ScrollText, description: "Standard wording to insert into quotes" };
const crmSetupItems = (a: Access): NavItem[] => (a.crm ? [...(a.crmManager ? [DATA_QUALITY_ITEM] : []), CATEGORIES_ITEM, QUOTE_TERMS_ITEM] : []);

/** Modules — only for people an administrator gave access to (Admin → Modules). */
export const AFTERSALES_ITEM: NavItem = { href: "/aftersales", label: "Aftersales", icon: Headset, description: "Support tickets" };
export const ATTENDANCE_ITEM: NavItem = { href: "/attendance", label: "Time & Attendance", icon: Clock };
/** Aftersales → Maintenance (the page only needs the Aftersales module). */
export const MAINTENANCE_ITEM: NavItem = { href: "/aftersales/maintenance", label: "Maintenance", icon: Wrench };
/** The three queues (Prompt 7): decisions & mentions, everything I own, and what's blocked. */
export const INBOX_ITEM: NavItem = { href: "/inbox", label: "Inbox", icon: Inbox, description: "Decisions waiting for you, mentions, updates" };
export const WORK_ITEM: NavItem = { href: "/work", label: "My Work", icon: ListTodo, description: "Everything you own, by due date" };
export const ATTENTION_ITEM: NavItem = { href: "/attention", label: "Needs attention", icon: TriangleAlert, description: "What's blocked or slipping" };
export const QUEUE_ITEMS = [INBOX_ITEM, WORK_ITEM, ATTENTION_ITEM];
/** Your notifications (on phones: the 🔔 in the top bar). */
export const NOTIFICATIONS_ITEM: NavItem = { href: "/notifications", label: "Notifications", icon: Bell };

// ------------------------------------------------------------------ Computers

/** Sidebar collapsed or open, remembered on this device (a cookie, so pages open the same way without a flash). */
export const SIDEBAR_COOKIE = "orion-sidebar";

export type SidebarGroup = { key: "today" | "work" | "operations" | "crm" | "crmsetup" | "people" | "admin"; label: string; items: NavItem[] };

/** Which places go in which sidebar group, in order. Anything the person can't open is left out. */
const SIDEBAR_LAYOUT: { key: SidebarGroup["key"]; label: string; hrefs: string[] }[] = [
  // My Tasks (where tasks are edited) opens from My Work and Ctrl K on computers; its pages light My Work.
  { key: "today", label: "Today", hrefs: ["/home", "/inbox", "/work", "/attention", "/notifications", "/daily-update"] },
  { key: "work", label: "Work", hrefs: ["/projects", "/aftersales", "/schedule", "/chats"] },
  { key: "operations", label: "Operations", hrefs: ["/attendance", "/materials", "/aftersales/maintenance", "/products"] },
  // With CRM, Clients & sites moves into the CRM group (same page and address).
  { key: "crm", label: "CRM", hrefs: ["/clients", "/crm", "/tenders", "/crm/follow-ups", "/crm/quotes"] },
  { key: "crmsetup", label: "CRM setup", hrefs: ["/crm/data-quality", "/crm/categories", "/crm/quotes/terms"] },
  { key: "people", label: "People & clients", hrefs: ["/clients", "/personal"] },
  // Profile isn't listed: it's the card with your name at the bottom of the menu.
  { key: "admin", label: "Admin", hrefs: ["/admin", "/admin/activity", "/admin/audit", "/help"] },
];

/**
 * Desktop sidebar, in labelled groups. Built from the same items (names and
 * permissions) as the phone More menu. The last group is called "Support"
 * for people who aren't administrators (it only has Help then).
 */
export function sidebarGroups(a: Access): SidebarGroup[] {
  const pool: NavItem[] = [
    ...PRIMARY_NAV,
    ...QUEUE_ITEMS,
    NOTIFICATIONS_ITEM,
    ...(a.aftersales ? [AFTERSALES_ITEM, MAINTENANCE_ITEM] : []),
    ...(a.attendance ? [ATTENDANCE_ITEM] : []),
    ...secondaryNav(a.role, a.aftersales, a.crm),
    ...(a.crm ? CRM_ITEMS : []),
    ...crmSetupItems(a),
  ];
  const byHref = new Map(pool.map((i) => [i.href, i]));
  return SIDEBAR_LAYOUT.filter((g) => (g.key !== "crm" && g.key !== "crmsetup") || a.crm).map((g) => {
    const items = g.hrefs.filter((h) => !(a.crm && g.key === "people" && h === "/clients")).map((h) => byHref.get(h)).filter((i): i is NavItem => !!i);
    const label = g.key === "admin" && !items.some((i) => i.href.startsWith("/admin")) ? "Support" : g.key === "people" && a.crm ? "Personal" : g.label;
    return { key: g.key, label, items };
  }).filter((g) => g.items.length > 0);
}

/** The one item to highlight: the longest match, so Maintenance (not Aftersales too) is lit on its own pages. */
export function activeHref(pathname: string, hrefs: string[]): string | undefined {
  return hrefs.filter((h) => isActive(pathname, h)).sort((x, y) => y.length - x.length)[0];
}

/** A badge's text: nothing for 0 (or less), then the number, then 99+. */
export function badgeText(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 99 ? "99+" : String(Math.floor(count));
}

// ------------------------------------------------------------------ Phones

/**
 * Which bottom tab is lit: a tab's own pages light that tab; Notifications (the 🔔 in the top bar)
 * lights none; every other page — More's items and their sub-pages (Admin → Activity, a leave
 * request…) — lights More.
 */
export function phoneActiveTab(pathname: string, a: Access): PhoneTab["key"] | null {
  const tab = phoneTabs(a).find((t) => t.href && isActive(pathname, t.href));
  if (tab) return tab.key;
  if (under(pathname, "/notifications")) return null;
  return "more";
}


/** A bottom-bar tab: a link, or a button that opens the Create or More sheet. */
export type PhoneTab = { key: "today" | "projects" | "create" | "aftersales" | "schedule" | "more"; label: string; icon?: LucideIcon; href?: string };

/** Today: the one home screen (/home), the same name as in the computer menu. */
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
  return moreGroups(a).flatMap((g) => g.items);
}

/** A part of the phone More menu, with the sidebar's group names. */
export type MoreGroup = { key: SidebarGroup["key"]; label: string; items: NavItem[] };

/**
 * The phone More menu in the sidebar's groups — Today · Work · Operations · CRM · CRM setup · Personal
 * (or People & clients) · Admin (or Support) — leaving out what the bottom tabs already show. Same
 * items and permissions as before; My Tasks and Profile are listed here (computers reach them elsewhere).
 */
export function moreGroups(a: Access): MoreGroup[] {
  const byHref = new Map([...PRIMARY_NAV, ...QUEUE_ITEMS, ATTENDANCE_ITEM, ...secondaryNav(a.role, a.aftersales, a.crm), ...(a.crm ? CRM_ITEMS : []), ...crmSetupItems(a)].map((i) => [i.href, i]));
  const pick = (hrefs: string[]) =>
    hrefs
      .map((h) => byHref.get(h))
      .filter((i): i is NavItem => !!i && (!i.minRole || hasRole(a.role, i.minRole)) && (i.href !== "/attendance" || !!a.attendance));
  const crm = (key: "crm" | "crmsetup") => (a.crm ? SIDEBAR_LAYOUT.find((g) => g.key === key)!.hrefs : []);
  const admin = pick(["/admin", "/help", "/profile"]);
  const groups: MoreGroup[] = [
    { key: "today", label: "Today", items: pick(["/inbox", "/work", "/my-tasks", "/attention", "/daily-update"]) },
    { key: "work", label: "Work", items: pick(["/schedule", "/chats"]) },
    { key: "operations", label: "Operations", items: pick(["/attendance", "/materials", "/products"]) },
    { key: "crm", label: "CRM", items: pick(crm("crm")) },
    { key: "crmsetup", label: "CRM setup", items: pick(crm("crmsetup")) },
    { key: "people", label: a.crm ? "Personal" : "People & clients", items: pick([...(a.crm ? [] : ["/clients"]), "/personal"]) },
    { key: "admin", label: admin.some((i) => i.href === "/admin") ? "Admin" : "Support", items: admin },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/** An action in + Create (phone sheet, computer menu and Ctrl K), linking to the existing create flow. */
export type CreateAction = { key: "task" | "ticket" | "daily" | "material" | "visit" | "project" | "customer" | "follow_up" | "opportunity" | "quote" | "tender"; label: string; description: string; href: string; icon: LucideIcon };

/** + Create in three groups (24E): Work · CRM · Operations, in the order the actions come. */
const CREATE_GROUP: Record<CreateAction["key"], "work" | "crm" | "operations"> = {
  task: "work",
  daily: "work",
  project: "work",
  ticket: "work",
  visit: "work",
  customer: "crm",
  follow_up: "crm",
  opportunity: "crm",
  quote: "crm",
  tender: "crm",
  material: "operations",
};
const CREATE_GROUP_LABEL = { work: "Work", crm: "CRM", operations: "Operations" } as const;
export function createGroups(actions: CreateAction[]): { key: "work" | "crm" | "operations"; label: string; actions: CreateAction[] }[] {
  // The first action (the one for this page) keeps its group first.
  const first = actions[0] ? CREATE_GROUP[actions[0].key] : "work";
  const order = [...new Set([first, "work", "crm", "operations"] as const)];
  return order.map((key) => ({ key, label: CREATE_GROUP_LABEL[key], actions: actions.filter((x) => CREATE_GROUP[x.key] === key) })).filter((g) => g.actions.length > 0);
}

const UUID_RE = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * Where the person is: the project / customer to fill in, and which action
 * comes first (Material request on material pages, Ticket in Aftersales, Visit on the Schedule).
 */
export type CreateContext = { projectId?: string; customerId?: string; first?: CreateAction["key"] };
const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);
export function createContext(pathname: string): CreateContext {
  const project = new RegExp(`^/projects/(${UUID_RE})(/[^?]*)?$`, "i").exec(pathname);
  if (project) return { projectId: project[1], ...(under(project[2] ?? "", "/materials") ? { first: "material" as const } : {}) };
  const customer = new RegExp(`^/(?:clients|aftersales/customers)/(${UUID_RE})(/|$)`, "i").exec(pathname);
  if (customer) return { customerId: customer[1], first: "ticket" };
  if (under(pathname, "/clients")) return { first: "customer" };
  if (under(pathname, "/materials")) return { first: "material" };
  if (under(pathname, "/aftersales/schedule") || under(pathname, "/aftersales/visits") || under(pathname, "/schedule")) return { first: "visit" };
  if (under(pathname, "/aftersales")) return { first: "ticket" };
  return {};
}

/**
 * What this person can create, each opening the existing form (or the closest
 * existing place for it). Inside a project the task, daily update and material
 * request are for that project; on a customer's page a ticket is for that
 * customer. `desktop` adds Project and Customer (the computer's + Create menu
 * and Ctrl K). The server still checks every save.
 */
export function createActions(a: Access, opts: { pathname?: string; desktop?: boolean } = {}): CreateAction[] {
  const manager = hasRole(a.role, "manager");
  const tech = hasRole(a.role, "technician");
  const ctx = createContext(opts.pathname ?? "");
  const p = ctx.projectId;
  const out: CreateAction[] = [];
  // Managers get the New task form (the project filled in when inside one); technicians add on the Board.
  if (manager) out.push({ key: "task", label: "Task", description: p ? "For this project" : "In a project, or a general task", href: p ? `/my-tasks?general=new&project=${p}` : "/my-tasks?general=new", icon: SquareCheckBig });
  else if (tech && p) out.push({ key: "task", label: "Task", description: "Add it on this project's Board", href: `/projects/${p}/board`, icon: SquareCheckBig });
  else if (tech) out.push({ key: "task", label: "Task", description: "Open a project and add it on its board", href: "/projects", icon: SquareCheckBig });
  if (a.aftersales)
    out.push(
      ctx.customerId
        ? { key: "ticket", label: "Ticket", description: "For this client", href: `/clients/${ctx.customerId}?new=1`, icon: Ticket }
        : { key: "ticket", label: "Ticket", description: "A new Aftersales ticket", href: "/aftersales?new=1", icon: Ticket },
    );
  if (tech) out.push({ key: "daily", label: "Daily Update", description: p ? "Post today's update for this project" : "Post what you did today", href: p ? `/daily-update?project=${p}` : "/daily-update", icon: ClipboardPenLine });
  if (tech) out.push({ key: "material", label: "Material request", description: p ? "For this project" : "Get materials delivered to site", href: p ? `/projects/${p}/materials?new=1` : "/materials?new=1", icon: Package });
  if (a.aftersales && tech) out.push({ key: "visit", label: "Visit", description: "Book a visit on the Schedule", href: "/schedule?book=1", icon: CalendarPlus });
  if (opts.desktop && manager) out.push({ key: "project", label: "Project", description: "Start a new project", href: "/projects/new", icon: FolderPlus });
  if (opts.desktop && (a.aftersales || a.crm)) out.push({ key: "customer", label: "Client", description: "Add sites and contacts on its page", href: "/clients?new=1", icon: Building2 });
  // CRM: a follow-up on this client's page (or pick the client on Follow-ups).
  if (a.crm && (opts.desktop || ctx.customerId))
    out.push(
      ctx.customerId
        ? { key: "follow_up", label: "Follow-up", description: "For this client", href: `/clients/${ctx.customerId}?log=follow_up#timeline`, icon: BellRing }
        : { key: "follow_up", label: "Follow-up", description: "Choose the client, then add it to its timeline", href: "/crm/follow-ups?new=1", icon: BellRing },
    );
  // CRM: a new opportunity (for this client on its page). Database update 0077 — before it, the Pipeline says so.
  if (a.crm && (opts.desktop || ctx.customerId))
    out.push({
      key: "opportunity",
      label: "Opportunity",
      description: ctx.customerId ? "For this client" : "A lead, enquiry or quote to win",
      href: ctx.customerId ? `/crm?new=1&client=${ctx.customerId}` : "/crm?new=1",
      icon: ChartNoAxesColumn,
    });
  // CRM: a new quote (for this client on its page; it always belongs to an opportunity). Database update 0080.
  if (a.crm && (opts.desktop || ctx.customerId))
    out.push({
      key: "quote",
      label: "Quote",
      description: ctx.customerId ? "For this client" : "For an opportunity or a client",
      href: ctx.customerId ? `/crm/quotes/new?client=${ctx.customerId}` : "/crm/quotes/new",
      icon: FileText,
    });
  // CRM: a tender added by hand (people who may add tenders; most come from Scott's e-PPS list).
  if (a.crm && a.tenderCreate && opts.desktop) out.push({ key: "tender", label: "Tender", description: "Add one by hand (most come from the e-PPS list)", href: "/tenders?new=1", icon: Gavel });
  // The action for this part of the app comes first (if the person can do it).
  if (ctx.first) out.sort((x, y) => Number(y.key === ctx.first) - Number(x.key === ctx.first));
  return out;
}

export function isActive(pathname: string, href: string) {
  // My Tasks is where My Work's tasks are edited: it lights up My Work (it has no menu item of its own).
  if (href === "/work" && under(pathname, "/my-tasks")) return true;
  // Activity and Audit log have their own menu items, so Admin isn't highlighted there too.
  if (href === "/admin" && (pathname.startsWith("/admin/activity") || pathname.startsWith("/admin/audit"))) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** A name short enough for the collapsed menu on wide screens ("Material requests" → "Materials"). */
export function railLabel(label: string) {
  const SHORT: Record<string, string> = { "Data quality": "Quality", "Work categories": "Categories", "Needs attention": "Attention", "Material requests": "Materials", "Time & Attendance": "Time", "Daily Update": "Daily", "Clients & sites": "Clients", "Audit log": "Audit" };
  return SHORT[label] ?? label;
}
