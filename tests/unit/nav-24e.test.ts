import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { moreGroups, moreNav, sidebarGroups, type Access } from "@/components/layout/nav-items";
import type { AppRole } from "@/types/database";

const CRM_ORDER = ["Pipeline", "Tenders", "Quotes", "Clients & sites", "Follow-ups"];
const labels = (a: Access, key: string) => moreGroups(a).find((g) => g.key === key)?.items.map((i) => i.label);

describe("Prompt 24E — CRM grouped on the phone", () => {
  it("More has a CRM heading with the sidebar's CRM items, in the same order", () => {
    for (const a of [{ role: "manager", crm: true }, { role: "admin", crm: true, aftersales: true, attendance: true }, { role: "technician", crm: true }] as Access[]) {
      const g = moreGroups(a).find((x) => x.key === "crm");
      expect(g?.label, a.role).toBe("CRM");
      expect(g?.items.map((i) => i.label), a.role).toEqual(CRM_ORDER);
      expect(g?.items.map((i) => i.label)).toEqual(sidebarGroups(a).find((x) => x.key === "crm")?.items.map((i) => i.label));
      // Clients & sites is listed once, inside CRM.
      expect(moreNav(a).filter((i) => i.href === "/clients")).toHaveLength(1);
      expect(labels(a, "main")).not.toContain("Clients & sites");
    }
  });

  it("without CRM: no CRM group, nothing CRM listed, and Clients stays with the daily work as before", () => {
    for (const role of ["basic", "technician", "manager", "admin"] as AppRole[]) {
      for (const aftersales of [false, true]) {
        const a: Access = { role, aftersales, attendance: true };
        expect(moreGroups(a).some((g) => g.key === "crm"), role).toBe(false);
        expect(moreNav(a).some((i) => i.href.startsWith("/crm") || i.href === "/tenders"), role).toBe(false);
        const clients = moreNav(a).find((i) => i.href === "/clients");
        if (clients) expect(labels(a, "main")).toContain(clients.label);
      }
    }
  });

  it("only headed group is CRM; groups are never empty; every More item appears once", () => {
    const a: Access = { role: "admin", crm: true, aftersales: true, attendance: true };
    const gs = moreGroups(a);
    expect(gs.filter((g) => g.label).map((g) => g.label)).toEqual(["CRM"]);
    expect(gs.every((g) => g.items.length > 0)).toBe(true);
    const hrefs = moreNav(a).map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("the phone sheet renders the groups with a heading and keeps 48px rows; tender-only/external keep their own shell", () => {
    const tabs = readFileSync("src/components/layout/bottom-tabs.tsx", "utf8");
    expect(tabs).toMatch(/moreGroups\(access\)/);
    expect(tabs).toMatch(/data-more-group=\{g.key\}/);
    expect(tabs).toMatch(/<h3 id=\{`more-\$\{g.key\}`\}/);
    expect(tabs).toMatch(/min-h-12/);
    const layout = readFileSync("src/app/(app)/layout.tsx", "utf8");
    expect(layout).toMatch(/BottomTabs/);
  });
});
