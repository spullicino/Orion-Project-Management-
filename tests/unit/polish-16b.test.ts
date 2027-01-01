import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AttentionList } from "@/components/work/attention-list";
import { aftersalesTabsFor, canManageAftersales } from "@/lib/aftersales-model";
import { groupHits, projectCodeHits, tidyHit, type SearchHit } from "@/lib/search";
import { codeAndName } from "@/lib/utils";
import { WHATS_NEW } from "@/lib/whats-new";
import { attentionKind, CRITICAL_OVERDUE_HOURS, groupAttention, overdueTicketSeverity, sortAttention, type AttentionItem } from "@/lib/work";

const src = (p: string) => readFileSync(p, "utf8");
const NOW = Date.parse("2027-01-10T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const item = (o: Partial<AttentionItem>): AttentionItem => ({ key: "k", kind: "overdue-task", title: "T", context: null, since: hoursAgo(1), href: "/x", action: "Update", ...o });
const task = (key: string, project: string, since = hoursAgo(30)) =>
  item({ key, title: key, context: project, since, group: { key: `project:${project}`, label: project, href: `/projects/${project}/board` } });

describe("16B · Needs attention: High by default, Critical only when it really is", () => {
  it("an overdue ticket is High; Urgent or more than 3 days overdue is Critical", () => {
    expect(attentionKind("overdue-ticket").severity).toBe("high");
    expect(overdueTicketSeverity("normal", hoursAgo(5), NOW)).toBe("high");
    expect(overdueTicketSeverity("high", hoursAgo(CRITICAL_OVERDUE_HOURS - 1), NOW)).toBe("high");
    expect(overdueTicketSeverity("normal", hoursAgo(CRITICAL_OVERDUE_HOURS + 1), NOW)).toBe("critical");
    expect(overdueTicketSeverity("urgent", hoursAgo(1), NOW)).toBe("critical");
    expect(overdueTicketSeverity(null, null, NOW)).toBe("high");
  });
  it("every row button is an outline button; only Critical is solid red", () => {
    const html = renderToStaticMarkup(
      createElement(AttentionList, {
        items: sortAttention([
          item({ key: "a", kind: "overdue-ticket", severity: "critical", action: "Open ticket" }),
          item({ key: "b", kind: "overdue-ticket", severity: "high", action: "Open ticket" }),
        ]),
        nowMs: NOW,
      }),
    );
    expect(html).not.toMatch(/bg-primary text-primary-foreground/);
    expect(html.match(/bg-destructive text-white/g)?.length).toBe(1);
    expect(html).toContain("border border-destructive/50 text-destructive");
  });
});

describe("16B · overdue tasks grouped by project when there are 2+", () => {
  it("groups them at the first one's place; a project with one stays a plain row", () => {
    const blocks = groupAttention([task("t1", "Valletta"), item({ key: "tk", kind: "overdue-ticket" }), task("t2", "Valletta"), task("t3", "Sliema")]);
    expect(blocks.map((b) => (b.type === "row" ? b.item.key : `group:${b.label}:${b.items.map((i) => i.key).join(",")}`))).toEqual(["group:Valletta:t1,t2", "tk", "t3"]);
  });
  it("renders a project heading with the count and a link to its board; rows drop the repeated project name", () => {
    const html = renderToStaticMarkup(createElement(AttentionList, { items: [task("Wiring", "Valletta"), { ...task("Ceiling", "Valletta"), context: "Valletta · nobody assigned" }], nowMs: NOW }));
    expect(html).toMatch(/data-attention-group="project:Valletta" data-count="2"/);
    expect(html).toContain('href="/projects/Valletta/board"');
    expect(html).toContain("2 overdue tasks");
    expect(html).toContain("nobody assigned");
    expect(html).not.toMatch(/<\/span>Valletta · nobody assigned/);
  });
});

describe("16B · manager Today: material requests waiting, like the admin view", () => {
  it("Blockers include the waiting row (opens ?show=new)", () => {
    const s = src("src/components/today/team-day.tsx");
    expect(s).toContain("rows: actionable([t?.overdue, t?.waiting, m.waiting, m.late])");
    expect(s).toContain('href: "/materials?show=new"');
  });
});

describe("16B · Aftersales Report and Settings only for people who run Aftersales", () => {
  it("who can", () => {
    expect(canManageAftersales("technician", "agent")).toBe(false);
    expect(canManageAftersales("basic", "agent")).toBe(false);
    expect(canManageAftersales("technician", "manager")).toBe(true);
    expect(canManageAftersales("manager", "agent")).toBe(true);
    expect(canManageAftersales("admin", "manager")).toBe(true);
  });
  it("tabs", () => {
    expect(aftersalesTabsFor(false).map((t) => t.label)).toEqual(["Tickets", "Visits", "Maintenance"]);
    expect(aftersalesTabsFor(true).map((t) => t.label)).toEqual(["Tickets", "Visits", "Maintenance", "Report", "Settings"]);
  });
  it("direct addresses send others back with “no access”; no database permission changed", () => {
    for (const p of ["src/app/(app)/aftersales/report/page.tsx", "src/app/(app)/aftersales/settings/page.tsx"]) {
      expect(src(p)).toMatch(/if \(!canManageAftersales\(profile\.role, level\)\) redirect\("\/home\?denied=1"\);/);
    }
    expect(src("src/app/(app)/aftersales/layout.tsx")).toContain("<AftersalesTabs canManage={canManageAftersales(profile.role, level)} />");
  });
});

describe("16B · a project code that's already in the name isn't repeated", () => {
  const hit = (title: string): SearchHit => ({ kind: "project", id: "p", title, subtitle: null, link: "/p", score: 0.9 });
  it("codeAndName", () => {
    expect(codeAndName("Valletta Office Fit-out", "VAL-001")).toBe("VAL-001 – Valletta Office Fit-out");
    expect(codeAndName("OG5376 Sliema Fit-out", "OG5376")).toBe("OG5376 Sliema Fit-out");
    expect(codeAndName("Sliema", null)).toBe("Sliema");
  });
  it("search results (database and code look-up) and Recent", () => {
    expect(tidyHit(hit("OG5376 – OG5376 Sliema Fit-out")).title).toBe("OG5376 Sliema Fit-out");
    expect(tidyHit(hit("og5376 – OG5376 Sliema")).title).toBe("OG5376 Sliema");
    expect(tidyHit(hit("VAL-001 – Valletta Office Fit-out")).title).toBe("VAL-001 – Valletta Office Fit-out");
    expect(tidyHit({ ...hit("OG1 – OG1 thing"), kind: "task" }).title).toBe("OG1 – OG1 thing");
    expect(projectCodeHits([{ id: "x", code: "OG5376", name: "OG5376 Sliema", status: "active" }], "og5376", [])[0].title).toBe("OG5376 Sliema");
    expect(groupHits([tidyHit(hit("A1 – A1 Site"))])[0].hits[0].title).toBe("A1 Site");
    const search = src("src/components/layout/search.tsx");
    expect(search).toContain("((data ?? []) as SearchHit[]).map(tidyHit)");
    expect(search).toContain("readRecent(localStorage.getItem(RECENT_KEY)).map(tidyHit)");
  });
  it("everywhere else a code sits beside the name", () => {
    expect(src("src/components/aftersales/ticket-view.tsx")).toContain("Original project: {codeAndName(siteProject.name, siteProject.code)}");
    expect(src("src/components/aftersales/customers-view.tsx")).toContain("codeAndName(p.name, p.code)");
    expect(src("src/components/gantt/shared-project-view.tsx")).toContain("extraCode(project.name, project.code)");
    expect(src("src/components/gantt/export-dialog.tsx")).toContain("code: extraCode(project.name, project.code)");
    expect(src("src/lib/materials/pdf.ts")).toContain("extraCode(r.project.name, r.project.code)");
  });
});

describe("16B · Today on a computer: no big gaps", () => {
  it("admin: operation and recently changed flow in the same balanced columns", () => {
    expect(src("src/components/today/team-day.tsx")).toMatch(/more=\{\s*<>\s*<Section id="operation"/);
  });
  it("number cards wrap and grow, so the last row never has an empty slot", () => {
    const s = src("src/components/today/today-parts.tsx");
    expect(s).toContain('<ul className="flex flex-wrap gap-2" data-metric-grid>');
    expect(s).toContain("flex-1 basis-[calc(50%-0.25rem)] sm:basis-36");
  });
  it("my day: Daily update moves up beside Punch when there's no Up next; a lone Assigned card spans both columns", () => {
    const s = src("src/components/today/my-day.tsx");
    expect(s).toContain('className={top === 1 ? "lg:-order-1" : undefined}');
    expect(s).toContain('className={top === 1 || day.update === undefined ? "lg:col-span-2" : undefined}');
  });
});

describe("16B · Profile: Find a setting isn't cut off", () => {
  it("short placeholder, examples underneath", () => {
    const s = src("src/components/notifications/notification-settings.tsx");
    expect(s).toContain('placeholder="Find a setting" aria-label="Find a setting" aria-describedby="prefs-find-hint"');
    expect(s).toContain("e.g. leave, quiet, email, test");
  });
  it("What's new", () => {
    expect(WHATS_NEW.some((e) => e.id === "2027-01-23-calmer-attention")).toBe(true);
  });
});
