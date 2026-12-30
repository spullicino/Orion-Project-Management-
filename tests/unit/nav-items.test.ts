import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CUSTOMERS_AND_SITES, PROJECT_CUSTOMERS, createActions, moreNav, phoneTabs, secondaryNav, sidebarNav, type Access } from "@/components/layout/nav-items";
import type { AppRole } from "@/types/database";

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
    expect(moreNav(TECH).map((i) => i.label)).toEqual(["My Tasks", "Schedule", "Material requests", "Daily Update", "Chats", "Personal", "Help", "Profile"]);
    expect(moreNav(MANAGER).map((i) => i.label)).toEqual(["My Tasks", "Schedule", "Material requests", "Daily Update", "Team overview", "Chats", "Time & Attendance", PROJECT_CUSTOMERS, "Personal", "Products", "Help", "Profile"]);
    expect(moreNav(ADMIN).map((i) => i.label)).toEqual(["My Tasks", "Schedule", "Material requests", "Daily Update", "Team overview", "Chats", "Time & Attendance", CUSTOMERS_AND_SITES, "Personal", "Products", "Help", "Profile", "Admin"]);
    for (const role of ROLES)
      for (const aftersales of [false, true]) {
        const manager = role === "manager" || role === "admin";
        const sidebar = new Map([...sidebarNav(manager, aftersales, true), ...secondaryNav(role, aftersales)].map((i) => [i.href, i.label]));
        for (const item of moreNav({ role, aftersales, attendance: true })) expect(item.label, `${role} ${item.href}`).toBe(sidebar.get(item.href));
      }
  });
  it("a technician reaches My Tasks, Schedule, Material requests and Daily Update in two taps (More → item)", () => {
    for (const a of [TECH, TECH_AS]) expect(hrefs(moreNav(a))).toEqual(expect.arrayContaining(["/my-tasks", "/schedule", "/materials", "/daily-update"]));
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
    const title = (route: string) => /metadata: Metadata = \{ title: "([^"]+)" \}/.exec(src(path.join("src/app/(app)", route, "page.tsx")))?.[1];
    const items = [...sidebarNav(true, true, true), ...secondaryNav("admin")].filter((i) => !["/clients", "/attendance", "/admin/activity", "/admin/audit"].includes(i.href));
    for (const i of items) expect(title(i.href.slice(1)), i.href).toBe(i.label);
    expect(title("clients")).toBe(PROJECT_CUSTOMERS);
    expect(title("projects/[projectId]/materials")).toBe("Material requests");
    expect(title("projects/[projectId]/diary")).toBe("Daily updates");
    expect(title("attendance/overview")).toBe("Attendance overview");
  });
});
