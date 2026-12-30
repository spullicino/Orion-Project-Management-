import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CUSTOMERS_AND_SITES, PROJECT_CUSTOMERS, phoneMenuNav, phoneNav, secondaryNav, sidebarNav } from "@/components/layout/nav-items";
import type { AppRole } from "@/types/database";

const ROLES: AppRole[] = ["basic", "technician", "manager", "admin"];
const hrefs = (items: { href: string }[]) => items.map((i) => i.href);

describe("Profile phone menu comes from nav-items.ts", () => {
  it("uses exactly the sidebar's names for the same places", () => {
    for (const role of ROLES)
      for (const aftersales of [false, true]) {
        const manager = role === "manager" || role === "admin";
        const sidebar = new Map([...sidebarNav(manager, aftersales), ...secondaryNav(role, aftersales)].map((i) => [i.href, i.label]));
        for (const item of phoneMenuNav(role, aftersales)) expect(item.label, `${role} ${item.href}`).toBe(sidebar.get(item.href));
      }
  });

  it("keeps the same places and permissions as the old hand-written list", () => {
    const tech = ["/my-tasks", "/schedule", "/materials", "/personal", "/help"];
    expect(hrefs(phoneMenuNav("basic"))).toEqual(tech);
    expect(hrefs(phoneMenuNav("technician"))).toEqual(tech);
    expect(hrefs(phoneMenuNav("technician", true))).toEqual(["/aftersales", ...tech]);
    const mgr = ["/my-tasks", "/schedule", "/materials", "/personal", "/products", "/clients", "/help"];
    expect(hrefs(phoneMenuNav("manager"))).toEqual(mgr);
    expect(hrefs(phoneMenuNav("admin", true))).toEqual(["/aftersales", ...mgr, "/admin"]);
    // Activity (top-bar icon on phones) and the audit log stay out of the phone menu, as before.
    expect(hrefs(secondaryNav("admin"))).toEqual(expect.arrayContaining(["/admin/activity", "/admin/audit"]));
    expect(hrefs(phoneMenuNav("admin"))).not.toContain("/admin/activity");
  });

  it("names: Material requests, Team overview, and /clients after what it opens", () => {
    expect(secondaryNav("technician").find((i) => i.href === "/materials")!.label).toBe("Material requests");
    expect(sidebarNav(true).find((i) => i.href === "/overview")!.label).toBe("Team overview");
    expect(phoneNav(true).find((i) => i.href === "/overview")!.label).toBe("Overview"); // short tab label, like "Attendance"
    expect(secondaryNav("manager").find((i) => i.href === "/clients")!.label).toBe(PROJECT_CUSTOMERS);
    expect(secondaryNav("manager", true).find((i) => i.href === "/clients")!.label).toBe(CUSTOMERS_AND_SITES);
  });

  it("menu names match the page titles", () => {
    const title = (route: string) => {
      const src = readFileSync(path.join(process.cwd(), "src/app/(app)", route, "page.tsx"), "utf8");
      return /metadata: Metadata = \{ title: "([^"]+)" \}/.exec(src)?.[1];
    };
    const items = [...sidebarNav(true, true, true), ...secondaryNav("admin")].filter((i) => !["/clients", "/attendance", "/admin/activity", "/admin/audit"].includes(i.href));
    for (const i of items) expect(title(i.href.slice(1)), i.href).toBe(i.label);
    expect(title("clients")).toBe(PROJECT_CUSTOMERS);
    expect(title("projects/[projectId]/materials")).toBe("Material requests");
    expect(title("projects/[projectId]/diary")).toBe("Daily updates");
    expect(title("attendance/overview")).toBe("Attendance overview");
  });
});
