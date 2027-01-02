import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { activeHref, moreGroups, moreNav, railLabel, sidebarGroups, type Access } from "@/components/layout/nav-items";
import type { AppRole } from "@/types/database";

const CRM_ORDER = ["Clients & sites", "Pipeline", "Tenders", "Follow-ups", "Quotes"];
const MGR: Access = { role: "manager", crm: true };
const CRM_MGR: Access = { role: "admin", crm: true, crmManager: true, aftersales: true, attendance: true };
const labels = (a: Access, key: string) => moreGroups(a).find((g) => g.key === key)?.items.map((i) => i.label);
const src = (f: string) => readFileSync(f, "utf8");

describe("Prompt 24E — CRM menu (computers and phones)", () => {
  it("CRM: Clients & sites, Pipeline, Tenders, Follow-ups, Quotes (last; live since 25A) — sidebar and More alike", () => {
    for (const a of [MGR, CRM_MGR, { role: "technician", crm: true }] as Access[]) {
      const side = sidebarGroups(a).find((g) => g.key === "crm")!;
      expect(side.items.map((i) => i.label), a.role).toEqual(CRM_ORDER);
      expect(labels(a, "crm"), a.role).toEqual(CRM_ORDER);
      expect(side.items.at(-1)?.label).toBe("Quotes");
      expect(side.items.at(-1)?.later).toBeFalsy();
      expect(moreNav(a).filter((i) => i.href === "/clients")).toHaveLength(1);
    }
  });

  it("CRM setup: Data quality only for CRM managers; Work categories and Quote terms (25B) for everyone with CRM", () => {
    expect(sidebarGroups(CRM_MGR).find((g) => g.key === "crmsetup")?.items.map((i) => i.label)).toEqual(["Data quality", "Work categories", "Quote terms"]);
    expect(sidebarGroups(MGR).find((g) => g.key === "crmsetup")?.items.map((i) => i.label)).toEqual(["Work categories", "Quote terms"]);
    expect(labels(CRM_MGR, "crmsetup")).toEqual(["Data quality", "Work categories", "Quote terms"]);
    expect(labels(MGR, "crmsetup")).toEqual(["Work categories", "Quote terms"]);
  });

  it("their pages light their own item (not Pipeline)", () => {
    const hrefs = sidebarGroups(CRM_MGR).flatMap((g) => g.items.map((i) => i.href));
    expect(activeHref("/crm/data-quality", hrefs)).toBe("/crm/data-quality");
    expect(activeHref("/crm/categories", hrefs)).toBe("/crm/categories");
    expect(activeHref("/crm/opportunities/x", hrefs)).toBe("/crm");
    expect(activeHref("/tenders/checklists", hrefs)).toBe("/tenders");
  });

  it("without CRM: no CRM or CRM setup groups and nothing CRM listed", () => {
    for (const role of ["basic", "technician", "manager", "admin"] as AppRole[])
      for (const aftersales of [false, true]) {
        const a: Access = { role, aftersales, attendance: true, crmManager: true };
        for (const gs of [sidebarGroups(a), moreGroups(a)]) expect(gs.some((g) => g.key === "crm" || g.key === "crmsetup"), role).toBe(false);
        expect(moreNav(a).some((i) => i.href.startsWith("/crm") || i.href === "/tenders"), role).toBe(false);
      }
  });

  it("phone More uses the sidebar's group names, never empty groups, each place once", () => {
    const gs = moreGroups(CRM_MGR);
    expect(gs.map((g) => g.label)).toEqual(["Today", "Work", "Operations", "CRM", "CRM setup", "Personal", "Admin"]);
    expect(moreGroups({ role: "basic" }).map((g) => g.label)).toEqual(["Today", "Work", "Operations", "People & clients", "Support"]);
    expect(gs.every((g) => g.items.length > 0)).toBe(true);
    const hrefs = moreNav(CRM_MGR).map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("collapsed rail names are short and wrap instead of being cut off", () => {
    expect(railLabel("Data quality")).toBe("Quality");
    expect(railLabel("Work categories")).toBe("Categories");
    expect(railLabel("Follow-ups")).toBe("Follow-ups");
    const side = src("src/components/layout/sidebar.tsx");
    expect(side).toMatch(/break-words px-1 text-center text-xs leading-tight 2xl:block" data-rail-label/);
    expect(side).not.toMatch(/truncate px-1 text-center/);
    // The lit item is scrolled into view.
    expect(side).toMatch(/scrollIntoView\(\{ block: "center" \}\)/);
  });

  it("badges: tenders to decide, follow-ups due, clients to fix — sidebar and More", () => {
    const side = src("src/components/layout/sidebar.tsx");
    for (const h of ['"/tenders"', '"/crm/follow-ups"', '"/crm/data-quality"']) expect(side).toContain(`href === ${h}) return { count: badges.`);
    const tabs = src("src/components/layout/bottom-tabs.tsx");
    expect(tabs).toMatch(/item.href === "\/tenders" && <CountBadge count=\{crm.tendersToDecide\}/);
    expect(tabs).toMatch(/item.href === "\/crm\/data-quality" && <CountBadge count=\{crm.dataQuality\}/);
    expect(tabs).toMatch(/<h3 id=\{`more-\$\{g.key\}`\}/);
    expect(tabs).toMatch(/min-h-12/);
    const badges = src("src/lib/data/badges.ts");
    expect(badges).toMatch(/tender_decisions_waiting/);
    expect(badges).toMatch(/level === "manager"\s*\? loadDataQuality/);
    expect(badges).toMatch(/qualityByClient\(r.items\).clients.length/);
    // Tender-only / external accounts keep their own shell (no BottomTabs / Sidebar for them).
    const layout = src("src/app/(app)/layout.tsx");
    expect(layout.indexOf("LimitedSidebar")).toBeLessThan(layout.indexOf("<Sidebar "));
  });
});
