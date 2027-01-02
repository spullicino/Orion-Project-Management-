import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CUSTOMERS_AND_SITES, PROJECT_CUSTOMERS, activeHref, badgeText, createActions, moreNav, phoneTabs, sidebarGroups, type Access } from "@/components/layout/nav-items";
import { CountBadge } from "@/components/layout/bottom-tabs";
import type { AppRole } from "@/types/database";

// CountBadge lives with the bottom bar; its chat and navigation hooks aren't needed here.
vi.mock("@/components/chat/unread-provider", () => ({ UnreadBadge: () => null, useUnread: () => ({ unread: 0, refresh: () => {} }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/home" }));
vi.mock("@/app/(app)/badge-actions", () => ({ refreshBadges: async () => ({ ok: false, error: "test" }) }));

const ROLES: AppRole[] = ["basic", "technician", "manager", "admin"];
const hrefs = (items: { href: string }[]) => items.map((i) => i.href);
const tabs = (a: Access) => phoneTabs(a).map((t) => t.label);
const src = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

const TECH: Access = { role: "technician" };
const TECH_AS: Access = { role: "technician", aftersales: true };
const MANAGER: Access = { role: "manager", attendance: true };
const ADMIN: Access = { role: "admin", aftersales: true, attendance: true };

describe("phone bottom bar", () => {
  it("five tabs: Today · Projects · Create · Aftersales or Schedule · More", () => {
    expect(tabs(TECH)).toEqual(["Today", "Projects", "Create", "Schedule", "More"]);
    expect(tabs(TECH_AS)).toEqual(["Today", "Projects", "Create", "Aftersales", "More"]);
    expect(tabs(MANAGER)).toEqual(["Today", "Projects", "Create", "Schedule", "More"]);
    expect(tabs(ADMIN)).toEqual(["Today", "Projects", "Create", "Aftersales", "More"]);
    for (const role of ROLES) for (const aftersales of [false, true]) for (const attendance of [false, true]) expect(phoneTabs({ role, aftersales, attendance }).length).toBeLessThanOrEqual(5);
  });
  it("Today opens Home; a tab you can't open isn't shown", () => {
    expect(phoneTabs(TECH)[0]).toMatchObject({ label: "Today", href: "/home" });
    expect(hrefs(phoneTabs(TECH).filter((t): t is { href: string } & typeof t => !!t.href))).not.toContain("/aftersales");
    // Basic can't create anything (without Aftersales): no Create tab.
    expect(tabs({ role: "basic" })).toEqual(["Today", "Projects", "Schedule", "More"]);
  });
});

describe("+ Create", () => {
  const keys = (a: Access) => createActions(a).map((c) => `${c.label} → ${c.href}`);
  it("only what you can do, each to the existing form", () => {
    expect(keys(TECH)).toEqual(["Task → /projects", "Daily Update → /daily-update", "Material request → /materials?new=1"]);
    expect(keys(TECH_AS)).toEqual(["Task → /projects", "Ticket → /aftersales?new=1", "Daily Update → /daily-update", "Material request → /materials?new=1", "Visit → /schedule?book=1"]);
    expect(keys(MANAGER)).toEqual(["Task → /my-tasks?general=new", "Daily Update → /daily-update", "Material request → /materials?new=1"]);
    expect(keys(ADMIN)).toEqual(["Task → /my-tasks?general=new", "Ticket → /aftersales?new=1", "Daily Update → /daily-update", "Material request → /materials?new=1", "Visit → /schedule?book=1"]);
    // Basic with Aftersales may open tickets (database rule) but not book visits (needs technician).
    expect(keys({ role: "basic", aftersales: true })).toEqual(["Ticket → /aftersales?new=1"]);
  });
  it("the links are ones the pages already understand", () => {
    expect(src("src/components/materials/materials-view.tsx")).toContain('params.get("new") === "1"');
    expect(src("src/app/(app)/my-tasks/page.tsx")).toContain("general: openId");
    expect(src("src/components/my-tasks/my-tasks-view.tsx")).toContain('open === "new"');
    expect(src("src/app/(app)/aftersales/page.tsx")).toContain('openOnLoad={sp.new === "1"}');
    expect(src("src/app/(app)/schedule/page.tsx")).toContain('openBook={sp.book === "1"}');
  });
});

describe("More", () => {
  it("daily work first; same names as the sidebar; permission-filtered", () => {
    // 24E: in the sidebar's groups (Today · Work · Operations · People & clients · Admin/Support).
    expect(moreNav(TECH).map((i) => i.label)).toEqual(["Inbox", "My Work", "My Tasks", "Needs attention", "Daily Update", "Schedule", "Chats", "Material requests", "Personal", "Help", "Profile"]);
    expect(moreNav(MANAGER).map((i) => i.label)).toEqual(["Inbox", "My Work", "My Tasks", "Needs attention", "Daily Update", "Schedule", "Chats", "Time & Attendance", "Material requests", "Products", PROJECT_CUSTOMERS, "Personal", "Help", "Profile"]);
    expect(moreNav(ADMIN).map((i) => i.label)).toEqual(["Inbox", "My Work", "My Tasks", "Needs attention", "Daily Update", "Schedule", "Chats", "Time & Attendance", "Material requests", "Products", CUSTOMERS_AND_SITES, "Personal", "Admin", "Help", "Profile"]);
    for (const role of ROLES)
      for (const aftersales of [false, true]) {
        const sidebar = new Map(sidebarGroups({ role, aftersales, attendance: true }).flatMap((g) => g.items).map((i) => [i.href, i.label]));
        // Profile: on a computer it's the name card at the bottom of the menu, not a row.
        // My Tasks: phones only (7B) — on computers it opens from My Work and Ctrl K.
        for (const item of moreNav({ role, aftersales, attendance: true })) if (item.href !== "/profile" && item.href !== "/my-tasks") expect(item.label, `${role} ${item.href}`).toBe(sidebar.get(item.href));
      }
  });
  it("a technician reaches My Work, Schedule, Material requests and Daily Update in two taps (More → item)", () => {
    // Prompt 7: My Work (all their work, tasks included) replaces the My Tasks row; My Tasks opens from it.
    for (const a of [TECH, TECH_AS]) expect(hrefs(moreNav(a))).toEqual(expect.arrayContaining(["/work", "/schedule", "/materials", "/daily-update"]));
  });
  it("Activity and the audit log stay off the phone menu", () => {
    expect(hrefs(moreNav(ADMIN))).not.toContain("/admin/activity");
    expect(hrefs(moreNav(ADMIN))).not.toContain("/admin/audit");
  });
});

describe("Profile is account and settings only", () => {
  it("no menu list on Profile", () => {
    const profile = src("src/app/(app)/profile/page.tsx");
    for (const gone of ["PhoneMenu", "moreNav", "secondaryNav", 'href="/my-tasks"', 'href="/admin"']) expect(profile).not.toContain(gone);
    for (const kept of ["NotificationSettings", "ThemeToggle", "SignOutButton", "ProfileForm"]) expect(profile).toContain(kept);
  });
});

describe("menu names match page titles", () => {
  it("sidebar and More", () => {
    expect(/title: "([^"]+)"/.exec(src("src/app/(app)/aftersales/maintenance/page.tsx"))?.[1]).toBe("Maintenance · Aftersales");
    const title = (route: string) => /metadata: Metadata = \{ title: "([^"]+)" \}/.exec(src(path.join("src/app/(app)", route, "page.tsx")))?.[1];
    const items = sidebarGroups(ADMIN).flatMap((g) => g.items).filter((i) => !["/clients", "/attendance", "/aftersales", "/aftersales/maintenance", "/admin/activity", "/admin/audit"].includes(i.href));
    for (const i of items) expect(title(i.href.slice(1)), i.href).toBe(i.label);
    // /clients is named after who opens it (generateMetadata): Clients & sites with Aftersales or CRM, else Project customers.
    const clients = src("src/app/(app)/clients/page.tsx");
    expect(clients).toContain('title: (await getModuleLevel(profile, "aftersales")) || (await getModuleLevel(profile, "crm")) ? "Clients & sites" : "Project customers"');
    expect([CUSTOMERS_AND_SITES, PROJECT_CUSTOMERS]).toEqual(["Clients & sites", "Project customers"]);
    expect(title("projects/[projectId]/materials")).toBe("Material requests");
    expect(title("projects/[projectId]/diary")).toBe("Diary");
    expect(title("attendance/overview")).toBe("Attendance overview");
  });
});

// The flat sidebar before Prompt 2 (what each person could open), kept here to prove nothing went missing.
function previousSidebar(role: AppRole, aftersales: boolean, attendance: boolean): string[] {
  const manager = role === "manager" || role === "admin";
  const admin = role === "admin";
  return [
    // Team overview (/overview) is now Today's Crew / Company view (Prompt 6); the address redirects there.
    "/home", "/projects", ...(aftersales ? ["/aftersales"] : []), ...(attendance ? ["/attendance"] : []),
    // Profile: now only the name card at the bottom of the menu (Prompt 5B), checked below.
    "/daily-update", "/chats", "/notifications",
    "/my-tasks", "/schedule", "/materials", "/personal", ...(manager ? ["/products", "/clients"] : []),
    ...(admin ? ["/admin", "/admin/activity", "/admin/audit"] : []), "/help",
  ];
}

describe("desktop sidebar groups", () => {
  const groups = (a: Access) => sidebarGroups(a).map((g) => `${g.label}: ${g.items.map((i) => i.label).join(", ")}`);
  it("technician, manager and admin, with and without the modules", () => {
    expect(groups(TECH)).toEqual([
      "Today: Today, Inbox, My Work, Needs attention, Notifications, Daily Update",
      "Work: Projects, Schedule, Chats",
      "Operations: Material requests",
      "People & clients: Personal",
      "Support: Help",
    ]);
    expect(groups({ role: "technician", aftersales: true, attendance: true })).toEqual([
      "Today: Today, Inbox, My Work, Needs attention, Notifications, Daily Update",
      "Work: Projects, Aftersales, Schedule, Chats",
      "Operations: Time & Attendance, Material requests, Maintenance",
      // Prompt 12: Clients & sites is the one client list for everyone with Aftersales (it was an Aftersales tab).
      `People & clients: ${CUSTOMERS_AND_SITES}, Personal`,
      "Support: Help",
    ]);
    expect(groups(MANAGER)).toEqual([
      "Today: Today, Inbox, My Work, Needs attention, Notifications, Daily Update",
      "Work: Projects, Schedule, Chats",
      "Operations: Time & Attendance, Material requests, Products",
      `People & clients: ${PROJECT_CUSTOMERS}, Personal`,
      "Support: Help",
    ]);
    expect(groups(ADMIN)).toEqual([
      "Today: Today, Inbox, My Work, Needs attention, Notifications, Daily Update",
      "Work: Projects, Aftersales, Schedule, Chats",
      "Operations: Time & Attendance, Material requests, Maintenance, Products",
      `People & clients: ${CUSTOMERS_AND_SITES}, Personal`,
      "Admin: Admin, Activity, Audit log, Help",
    ]);
  });
  it("Profile once: the card at the bottom, not a menu row as well", () => {
    for (const role of ROLES) expect(sidebarGroups({ role, aftersales: true, attendance: true }).flatMap((g) => g.items.map((i) => i.href))).not.toContain("/profile");
    expect(src("src/components/layout/sidebar.tsx")).toContain('href="/profile"');
  });
  it("group order is fixed; empty groups are left out", () => {
    const order = ["today", "work", "operations", "people", "admin"];
    for (const role of ROLES)
      for (const aftersales of [false, true])
        for (const attendance of [false, true]) {
          const keys = sidebarGroups({ role, aftersales, attendance }).map((g) => g.key);
          expect(keys).toEqual(order.filter((k) => keys.includes(k as never)));
          expect(sidebarGroups({ role, aftersales, attendance }).every((g) => g.items.length > 0)).toBe(true);
        }
  });
  it("every place from the old sidebar is still there, for every role and module mix", () => {
    for (const role of ROLES)
      for (const aftersales of [false, true])
        for (const attendance of [false, true]) {
          const now = sidebarGroups({ role, aftersales, attendance }).flatMap((g) => g.items.map((i) => i.href));
          // My Tasks has no row of its own any more: My Work lights up on its pages and links to it.
          expect(now, `${role} aftersales=${aftersales} attendance=${attendance}`).toEqual(expect.arrayContaining(previousSidebar(role, aftersales, attendance).filter((h) => h !== "/my-tasks")));
          expect(activeHref("/my-tasks", now)).toBe("/work");
          // New: the three queues (Prompt 7), Maintenance (only with Aftersales) and, for non-managers with Aftersales,
          // Clients & sites (Prompt 12: it was the Aftersales "Customers & sites" tab). Nothing else was added.
          const clientsTab = aftersales && role !== "manager" && role !== "admin" ? ["/clients"] : [];
          expect(now.filter((h) => !previousSidebar(role, aftersales, attendance).includes(h)).sort()).toEqual(["/inbox", "/work", "/attention", ...(aftersales ? ["/aftersales/maintenance"] : []), ...clientsTab].sort());
          expect(new Set(now).size).toBe(now.length);
        }
  });
  it("My Work, Schedule and Material requests are in the first three groups, near the top", () => {
    for (const a of [TECH, TECH_AS, MANAGER, ADMIN]) {
      const flat = sidebarGroups(a).slice(0, 3).flatMap((g) => g.items.map((i) => i.href));
      expect(flat).toEqual(expect.arrayContaining(["/work", "/schedule", "/materials"]));
    }
  });
  it("one item lit at a time (Maintenance, not Aftersales too)", () => {
    const hrefs = sidebarGroups(ADMIN).flatMap((g) => g.items.map((i) => i.href));
    expect(activeHref("/aftersales/maintenance/123", hrefs)).toBe("/aftersales/maintenance");
    expect(activeHref("/aftersales/tickets/9", hrefs)).toBe("/aftersales");
    expect(activeHref("/admin/audit", hrefs)).toBe("/admin/audit");
    expect(activeHref("/projects/abc/board", hrefs)).toBe("/projects");
  });
  it("Refresh is an action next to Search, not a place in the menu", () => {
    for (const role of ROLES) for (const g of sidebarGroups({ role, aftersales: true, attendance: true })) for (const i of g.items) expect(i.label).not.toMatch(/refresh/i);
    const sidebar = src("src/components/layout/sidebar.tsx");
    const nav = sidebar.indexOf("<nav");
    expect(sidebar.indexOf("<RefreshButton")).toBeGreaterThan(-1);
    expect(sidebar.indexOf("<RefreshButton")).toBeLessThan(nav);
    expect(sidebar.slice(nav)).not.toContain("RefreshButton");
    expect(sidebar.slice(nav, sidebar.indexOf("</nav>"))).not.toContain("NotificationBell");
  });
});

describe("badges", () => {
  it("0 hides, 9 shows, 100 and up is 99+", () => {
    expect([0, -3, Number.NaN, 1, 9, 99, 100, 120, 5000].map(badgeText)).toEqual([null, null, null, "1", "9", "99", "99+", "99+", "99+"]);
  });
  it("the badge never grows past 99+ and doesn't shrink in a tight row", () => {
    const html = (n: number) => renderToStaticMarkup(createElement(CountBadge, { count: n, label: "things" }));
    expect(html(0)).toBe("");
    expect(html(9)).toContain(">9</span>");
    expect(html(250)).toContain(">99+</span>");
    expect(html(250)).toContain('aria-label="250 things"');
    expect(html(9)).toContain("shrink-0");
  });
});
