import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  blankBody,
  canManageCompany,
  findForbiddenKey,
  keepPerson,
  maltaToday,
  oneLine,
  parseBody,
  relDateText,
  resolveRelDate,
  summarize,
  toRelDate,
  TEMPLATE_KINDS,
} from "@/lib/templates/model";
import { HELP_TOPICS } from "@/lib/help";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (f: string) => readFileSync(f, "utf8");
const PERSON = "00000000-0000-4000-8000-000000000003";
const HIDDEN = "00000000-0000-4000-8000-000000000009";
const CAT = "00000000-0000-4000-8000-0000000000c1";

describe("Prompt 21 — relative dates (Europe/Malta)", () => {
  it("+N days and next weekday; next Monday on a Monday is a week later", () => {
    // 2027-01-04 is a Monday.
    expect(resolveRelDate({ in_days: 0 }, "2027-01-04")).toBe("2027-01-04");
    expect(resolveRelDate({ in_days: 3 }, "2027-01-04")).toBe("2027-01-07");
    expect(resolveRelDate({ in_days: 30 }, "2027-01-30")).toBe("2027-03-01");
    expect(resolveRelDate({ next_weekday: 1 }, "2027-01-04")).toBe("2027-01-11");
    expect(resolveRelDate({ next_weekday: 1 }, "2027-01-03")).toBe("2027-01-04"); // Sunday → tomorrow
    expect(resolveRelDate({ next_weekday: 5 }, "2027-01-04")).toBe("2027-01-08");
    expect(resolveRelDate({ next_weekday: 7 }, "2027-01-09")).toBe("2027-01-10");
    expect(resolveRelDate(null, "2027-01-04")).toBeNull();
    // Across the spring clock change (Malta, 28 Mar 2027).
    expect(resolveRelDate({ in_days: 2 }, "2027-03-27")).toBe("2027-03-29");
  });
  it("today is Malta's date, not the server's (UTC) one", () => {
    expect(maltaToday(new Date("2027-01-03T23:30:00Z"))).toBe("2027-01-04"); // 00:30 in Malta
    expect(maltaToday(new Date("2027-07-03T22:30:00Z"))).toBe("2027-07-04"); // summer, UTC+2
    expect(maltaToday(new Date("2027-01-04T10:00:00Z"))).toBe("2027-01-04");
  });
  it("labels, and real dates turned back into relative ones when saving a record", () => {
    expect(relDateText({ in_days: 0 })).toBe("Same day");
    expect(relDateText({ in_days: 1 })).toBe("+1 day");
    expect(relDateText({ in_days: 5 })).toBe("+5 days");
    expect(relDateText({ next_weekday: 1 })).toBe("Next Monday");
    expect(relDateText(null)).toBe("No date");
    expect(toRelDate("2027-01-09", "2027-01-04")).toEqual({ in_days: 5 });
    expect(toRelDate("2027-01-01", "2027-01-04")).toBeNull(); // before: no date, never a real date
    expect(toRelDate(null, "2027-01-04")).toBeNull();
  });
});

describe("Prompt 21 — what a template may hold", () => {
  it("every kind's blank start is valid once filled; unknown keys are refused", () => {
    expect(parseBody("task", { ...(blankBody("task") as object), title: "Check" }).ok).toBe(true);
    expect(parseBody("ticket", { ...(blankBody("ticket") as object), subject: "No heating" }).ok).toBe(true);
    expect(parseBody("daily_update", { ...(blankBody("daily_update") as object), work_done: "Tested" }).ok).toBe(true);
    expect(parseBody("material_request", { ...(blankBody("material_request") as object), items: [{ name: "Cable", quantity: 2, unit: "m", note: "", product_id: null }] }).ok).toBe(true);
    expect(parseBody("project", blankBody("project")).ok).toBe(true);
    expect(parseBody("task", { title: "x", colour: "red" }).ok).toBe(false);
  });
  it("never customers, sites, projects, dates, authors, photos, files, comments or signatures — nested too", () => {
    for (const key of ["customer_id", "client_id", "site_id", "contact_id", "asset_id", "project_id", "work_date", "needed_by", "author_id", "photos", "files", "comments", "signature"]) {
      expect(parseBody("ticket", { subject: "x", [key]: "y" })).toMatchObject({ ok: false });
    }
    expect(findForbiddenKey({ sections: [{ tasks: [{ title: "a", project_id: "p" }] }] })).toBe("project_id");
    expect(parseBody("project", { sections: [{ name: "A", tasks: [{ title: "T", photos: [] }] }] }).ok).toBe(false);
    // Only relative dates: a real date where a relative one goes is refused.
    expect(parseBody("task", { title: "x", due: "2027-01-09" }).ok).toBe(false);
  });
  it("a project template can't be huge", () => {
    const tasks = Array.from({ length: 150 }, (_, i) => ({ title: `T${i}` }));
    expect(parseBody("project", { sections: [{ name: "A", tasks }, { name: "B", tasks }, { name: "C", tasks: tasks.slice(0, 1) }] })).toMatchObject({ ok: false, error: expect.stringMatching(/300 tasks/) });
  });
});

describe("Prompt 21 — what it fills and what's still chosen", () => {
  const people = new Map([[PERSON, "Tina Camilleri"]]);
  it("a person you can't choose is left blank and never named", () => {
    const s = summarize("task", { title: "Snag walk", assignee_id: HIDDEN, checklist: ["a", "b"], due: { in_days: 3 } }, { people }, "2027-01-04");
    expect(s.fills).toContain("Title: Snag walk");
    expect(s.fills).toContain("Checklist: 2 steps");
    expect(s.fills).toContain("Due: +3 days → Thu 7 Jan");
    expect(s.blanked.join(" ")).toMatch(/isn't available to you/);
    expect(JSON.stringify(s)).not.toContain(HIDDEN);
    expect(summarize("task", { title: "x", assignee_id: PERSON }, { people }).fills).toContain("Assigned to: Tina Camilleri");
    expect(keepPerson(HIDDEN, people.keys())).toBeNull();
    expect(keepPerson(PERSON, people.keys())).toBe(PERSON);
  });
  it("tickets: client, site and contact always chosen; a deleted category is left blank", () => {
    const s = summarize("ticket", { subject: "No heating", priority: "high", category_id: CAT }, { categories: new Map() });
    expect(s.needs).toEqual(["Client", "Site", "Contact"]);
    expect(s.blanked.join(" ")).toMatch(/category/);
    expect(s.fills.join(" ")).toMatch(/High \(sets the response times\)/);
  });
  it("daily update: project, date, hours and photos come from the update; requests: project + confirm date", () => {
    expect(summarize("daily_update", { work_done: "x", materials: [{ name: "Cable" }] }).needs).toEqual(["Project", "Date", "Hours", "Photos & files"]);
    const m = summarize("material_request", { items: [{ name: "Cable" }], needed_in: { next_weekday: 1 } }, {}, "2027-01-04");
    expect(m.needs).toContain("Confirm the needed-by date");
    expect(m.fills).toContain("Needed by: Next Monday → Mon 11 Jan (check it)");
  });
  it("project: sections, tasks, people only if on the project, roles to choose later", () => {
    const s = summarize("project", { length: { in_days: 60 }, sections: [{ name: "First fix", tasks: [{ title: "Containment", assignee_id: PERSON, checklist: ["a"] }, { title: "Cables", assignee_role: "technician", due: { in_days: 5 } }] }] }, { people });
    expect(s.fills).toEqual(expect.arrayContaining(["1 section with 2 tasks", "Checklists: 1 step", "People on 1 task (only if they're on the project)"]));
    expect(s.needs).toEqual(expect.arrayContaining(["1 task need someone chosen on the board", "Customer", "Start date"]));
    expect(oneLine("project", { sections: [{ name: "A", tasks: [{ title: "x" }] }] })).toBe("1 section · 1 task");
  });
  it("company templates: managers/admins; Aftersales managers for tickets only", () => {
    expect(canManageCompany("task", "manager")).toBe(true);
    expect(canManageCompany("task", "technician")).toBe(false);
    expect(canManageCompany("ticket", "technician", true)).toBe(true);
    expect(canManageCompany("task", "technician", true)).toBe(false);
    expect(TEMPLATE_KINDS).toEqual(["project", "task", "ticket", "daily_update", "material_request"]);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Server actions with a pretend database: permissions, forbidden content, retries.
type Row = Record<string, unknown>;
const db = { rows: [] as Row[], inserted: [] as Row[], updated: [] as Row[], error: null as null | { code?: string; message: string } };
const me = { id: PERSON, role: "technician", status: "active" };
const rights = { project: { use: false, company: false }, task: { use: true, company: false }, ticket: { use: true, company: false }, daily_update: { use: true, company: false }, material_request: { use: true, company: false } };
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/session", () => ({ requireActiveProfile: async () => me }));
vi.mock("@/lib/data/templates", () => ({ templateRights: async () => rights, listTemplates: async () => db.rows }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      let filterId: unknown;
      let mode: "select" | "update" = "select";
      let patch: Row = {};
      Object.assign(q, {
        select: () => q,
        eq: (_k: string, v: unknown) => ((filterId = v), q),
        maybeSingle: async () => ({ data: db.rows.find((r) => r.id === filterId) ?? null, error: null }),
        update: (p: Row) => ((mode = "update"), (patch = p), q),
        insert: async (r: Row) => {
          if (db.error) return { error: db.error };
          db.inserted.push(r);
          return { error: null };
        },
        then: (res: (v: unknown) => void) => {
          if (mode === "update") {
            const hit = db.rows.filter((r) => r.id === filterId);
            db.updated.push({ ...patch, id: filterId });
            res({ data: hit.map((r) => ({ id: r.id })), error: null });
          } else res({ data: [], error: null });
        },
      });
      return q;
    },
  }),
}));

describe("Prompt 21 — template actions", () => {
  beforeEach(() => {
    db.rows = [];
    db.inserted = [];
    db.updated = [];
    db.error = null;
    me.role = "technician";
  });
  const ID = "74000000-0000-4000-8000-0000000000f1";

  it("staff save their own; company templates are refused for technicians", async () => {
    const { saveTemplate } = await import("@/app/(app)/templates/actions");
    expect(await saveTemplate({ id: ID, kind: "task", scope: "personal", name: "Snags", body: { title: "Snag walk" } })).toMatchObject({ ok: true });
    expect(db.inserted[0]).toMatchObject({ id: ID, kind: "task", scope: "personal", owner_id: PERSON, name: "Snags" });
    expect(await saveTemplate({ id: ID, kind: "task", scope: "company", name: "Snags", body: { title: "Snag walk" } })).toMatchObject({ ok: false, error: expect.stringMatching(/Only managers/) });
    expect(await saveTemplate({ id: ID, kind: "project", scope: "personal", name: "P", body: {} })).toMatchObject({ ok: false });
  });
  it("a customer or site is refused before it reaches the database", async () => {
    const { saveTemplate } = await import("@/app/(app)/templates/actions");
    const r = await saveTemplate({ id: ID, kind: "ticket", scope: "personal", name: "Leak", body: { subject: "Leak", customer_id: HIDDEN } });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/can't hold customers/) });
    expect(db.inserted).toHaveLength(0);
  });
  it("a retry after a lost answer (same id) saves once; same name twice is explained", async () => {
    const { saveTemplate } = await import("@/app/(app)/templates/actions");
    db.error = { code: "23505", message: 'duplicate key value violates unique constraint "templates_pkey"' };
    expect(await saveTemplate({ id: ID, kind: "task", scope: "personal", name: "Snags", body: { title: "x" } })).toMatchObject({ ok: true, data: { id: ID } });
    db.error = { code: "23505", message: 'duplicate key value violates unique constraint "templates_personal_name"' };
    expect(await saveTemplate({ id: ID, kind: "task", scope: "personal", name: "Snags", body: { title: "x" } })).toMatchObject({ ok: false, error: expect.stringMatching(/already a template called "Snags"/) });
  });
  it("editing can't move a template between personal and company", async () => {
    const { saveTemplate } = await import("@/app/(app)/templates/actions");
    db.rows = [{ id: ID, kind: "task", scope: "personal" }];
    me.role = "manager";
    rights.task.company = true;
    expect(await saveTemplate({ id: ID, kind: "task", scope: "company", name: "Snags", body: { title: "x" } })).toMatchObject({ ok: false, error: expect.stringMatching(/duplicate it instead/) });
    expect(await saveTemplate({ id: ID, kind: "task", scope: "personal", name: "Snags 2", body: { title: "x" } })).toMatchObject({ ok: true });
    expect(db.updated[0]).toMatchObject({ name: "Snags 2" });
    rights.task.company = false;
  });
  it("archive and rename only what you may change", async () => {
    const { archiveTemplate, renameTemplate } = await import("@/app/(app)/templates/actions");
    expect(await archiveTemplate(ID, true)).toMatchObject({ ok: false, error: "You can't change this template." }); // no row visible
    db.rows = [{ id: ID }];
    expect(await archiveTemplate(ID, true)).toMatchObject({ ok: true });
    expect(db.updated[0].archived_at).toBeTruthy();
    expect(await renameTemplate(ID, "  ")).toMatchObject({ ok: false });
  });
});

// ---------------------------------------------------------------------------------------------------------
describe("Prompt 21 — wiring", () => {
  const forms: [string, string][] = [
    ["src/components/projects/new-project-sheet.tsx", "project"],
    ["src/components/my-tasks/new-task-sheet.tsx", "task"],
    ["src/components/board/board-view.tsx", "task"],
    ["src/components/aftersales/new-ticket-dialog.tsx", "ticket"],
    ["src/components/diary/daily-update-form.tsx", "daily_update"],
    ["src/components/materials/material-form.tsx", "material_request"],
  ];
  it("every create flow has Use template, and applying only fills the form (never creates/sends)", () => {
    for (const [f, kind] of forms) {
      const s = src(f);
      expect(s, f).toMatch(new RegExp(`<UseTemplateButton kind="${kind}"`));
      const body = s.slice(s.indexOf("applyTemplate = ") >= 0 ? s.indexOf("applyTemplate = ") : s.indexOf("function applyTemplate"));
      const fn = body.slice(0, body.indexOf("\n  }") + 4);
      expect(fn, f).not.toMatch(/createProject\(|createTask\(|createTicket\(|createGeneralTask\(|createProjectTaskQuick\(|enqueue\(|enqueueMaterial\(|submit\(/);
    }
  });
  it("templates never set who/where/when from the template", () => {
    const daily = src("src/components/diary/daily-update-form.tsx");
    const apply = daily.slice(daily.indexOf("async function applyTemplate"), daily.indexOf("useTemplateLink(\"daily_update\""));
    expect(apply).not.toMatch(/setProjectId|setDate|setHours|setPhotos|setDocs/);
    const mat = src("src/components/materials/material-form.tsx");
    expect(mat.slice(mat.indexOf("function applyTemplate"), mat.indexOf("useTemplateLink(\"material_request\""))).not.toMatch(/setProjectId|setPhotos/);
    const ticket = src("src/components/aftersales/new-ticket-dialog.tsx");
    expect(ticket.slice(ticket.indexOf("function applyTemplate"), ticket.indexOf("useTemplateLink(\"ticket\""))).not.toMatch(/setCustomer|setSiteId|setContactId|setPhotos/);
  });
  it("duplicate protection: projects, tasks and tickets carry an id from the form; retries return the same record", () => {
    expect(src("src/app/(app)/aftersales/actions.ts")).toMatch(/error\?\.code === "23505" && t\.id && \/as_tickets_pkey\//);
    expect(src("src/app/(app)/my-tasks/general-actions.ts")).toMatch(/general_tasks_pkey/);
    expect(src("src/app/(app)/my-tasks/general-actions.ts")).toMatch(/\/tasks_pkey\//);
    const projects = src("src/app/(app)/projects/actions.ts");
    expect(projects).toMatch(/\/tasks_pkey\//);
    expect(projects).toMatch(/Already made by an earlier try/);
    expect(projects).toMatch(/stableId\(`\$\{projectId\}:t:\$\{i\}:\$\{k\}`\)/);
    expect(projects).toMatch(/ignoreDuplicates: true/);
    expect(src("src/components/projects/new-project-sheet.tsx")).toMatch(/id: projectId,\n\s+template_id: template\?\.id/);
    expect(src("src/components/aftersales/new-ticket-dialog.tsx")).toMatch(/id: ticketId,/);
    expect(src("src/components/my-tasks/new-task-sheet.tsx")).toMatch(/const common = \{ id: taskId,/);
    expect(src("src/components/board/board-view.tsx")).toMatch(/id: taskId,/);
  });
  it("project templates: people only if on the project; dates from the project start", () => {
    const p = src("src/app/(app)/projects/actions.ts");
    expect(p).toMatch(/t\.assignee_id && members\.has\(t\.assignee_id\)/);
    expect(p).toMatch(/resolveRelDate\(t\.due, start\)/);
  });
  it("offline: Daily update and Material request templates use the list saved on this device, per person", () => {
    const c = src("src/lib/templates/client.ts");
    expect(c).toMatch(/orion:templates:\$\{userId\}:\$\{kind\}/);
    expect(c).toMatch(/navigator\.onLine === false\) return \{ list: cachedTemplates/);
    expect(src("src/components/pwa/sign-out-button.tsx")).toMatch(/forgetTemplates\(\)/);
    expect(src("src/app/api/templates/route.ts")).toMatch(/SIGNED_OUT/);
  });
  it("the old project templates are no longer offered (kept, untouched)", () => {
    expect(src("src/app/(app)/projects/new/page.tsx")).toMatch(/filter\(\(p\) => !p\.is_template\)/);
    expect(src("src/components/projects/project-settings.tsx")).not.toMatch(/saveAsTemplate/);
    expect(src("src/app/(app)/projects/page.tsx")).not.toMatch(/templateList/);
    expect(src("src/components/projects/new-project-sheet.tsx")).not.toMatch(/"Template" : "Copy of a project"/);
  });
  it("entry points: library page, Search, Profile, Save as template on records", () => {
    expect(src("src/components/layout/search.tsx")).toMatch(/TEMPLATES_DESTINATION = \{ href: "\/templates", label: "Templates"/);
    expect(src("src/app/(app)/profile/page.tsx")).toMatch(/data-templates-profile/);
    expect(src("src/components/board/task-drawer.tsx")).toMatch(/asTemplate\.open\("task", task\.id\)/);
    expect(src("src/components/aftersales/ticket-view.tsx")).toMatch(/asTemplate\.open\("ticket", ticket\.id\)/);
    expect(src("src/components/diary/diary-card.tsx")).toMatch(/update\.author_id === me\.id && \(/);
    expect(src("src/components/materials/material-detail.tsx")).toMatch(/kind="material_request"/);
    expect(src("src/components/projects/project-settings.tsx")).toMatch(/<SaveAsTemplateButton kind="project"/);
    // A ticket's conversation is never copied into a template.
    expect(src("src/app/(app)/templates/actions.ts")).toMatch(/report: "", priority: t\.priority/);
  });
  it("Save as template opens its editor wherever it's offered", () => { for (const f of ["src/components/board/task-drawer.tsx", "src/components/aftersales/ticket-view.tsx", "src/components/diary/diary-card.tsx"]) expect(src(f), f).toMatch(/\{asTemplate\.element\}/); });
  it("What's new and Help", () => {
    const entry = WHATS_NEW.find((e) => e.id === "2027-01-01-templates")!;
    expect(entry.help).toBe("/help#templates");
    const topic = HELP_TOPICS.find((t) => t.id === "templates")!;
    expect(topic.guides.map((g) => g.title)).toEqual(["Use a template", "Make and look after templates"]);
    expect(topic.guides[0].steps.join(" ")).toMatch(/next Monday/);
  });
});
