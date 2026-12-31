import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createActions, createContext, sidebarGroups, type Access } from "@/components/layout/nav-items";
import { CreateMenu } from "@/components/layout/create-menu";
import { assignedTaskHits, assignedTicketHits, commandTitle, nextIndex, paletteSections } from "@/lib/palette";
import type { SearchHit } from "@/lib/search";
import type { MyTask } from "@/types/board";

vi.mock("next/navigation", () => ({ usePathname: () => "/home", useRouter: () => ({ push: () => {} }) }));

const P = "11111111-2222-4333-8444-555555555555";
const C = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const list = (a: Access, pathname = "/home", desktop = true) => createActions(a, { pathname, desktop }).map((x) => `${x.key} ${x.href}`);

describe("+ Create by role and module", () => {
  it("basic: nothing (no button), or only Ticket + Customer with Aftersales", () => {
    expect(list({ role: "basic" })).toEqual([]);
    expect(list({ role: "basic", aftersales: true })).toEqual(["ticket /aftersales?new=1", "customer /aftersales/customers?new=1"]);
  });
  it("technician: task via projects, daily update, material request; ticket, visit and customer with Aftersales; no project", () => {
    expect(list({ role: "technician" })).toEqual(["task /projects", "daily /daily-update", "material /materials?new=1"]);
    expect(list({ role: "technician", aftersales: true })).toEqual(["task /projects", "ticket /aftersales?new=1", "daily /daily-update", "material /materials?new=1", "visit /schedule?book=1", "customer /aftersales/customers?new=1"]);
  });
  it("manager / admin: general task and Project too", () => {
    for (const role of ["manager", "admin"] as const)
      expect(list({ role, aftersales: true })).toEqual(["task /my-tasks?general=new", "ticket /aftersales?new=1", "daily /daily-update", "material /materials?new=1", "visit /schedule?book=1", "project /projects/new", "customer /aftersales/customers?new=1"]);
  });
  it("the phone sheet keeps its five-or-fewer list (no Project / Customer)", () => {
    expect(list({ role: "admin", aftersales: true }, "/home", false)).toEqual(["task /my-tasks?general=new", "ticket /aftersales?new=1", "daily /daily-update", "material /materials?new=1", "visit /schedule?book=1"]);
  });
});

describe("context", () => {
  it("reads the project or customer from the address", () => {
    expect(createContext(`/projects/${P}/board`)).toEqual({ projectId: P });
    expect(createContext(`/projects/${P}`)).toEqual({ projectId: P });
    expect(createContext("/projects/new")).toEqual({});
    expect(createContext(`/aftersales/customers/${C}`)).toEqual({ customerId: C, first: "ticket" });
    expect(createContext("/aftersales/customers")).toEqual({ first: "ticket" });
    expect(createContext("/materials")).toEqual({ first: "material" });
    expect(createContext(`/projects/${P}/materials`)).toEqual({ projectId: P, first: "material" });
    expect(createContext("/aftersales")).toEqual({ first: "ticket" });
    expect(createContext("/aftersales/tickets/1010")).toEqual({ first: "ticket" });
    expect(createContext("/schedule")).toEqual({ first: "visit" });
    expect(createContext("/aftersales/schedule")).toEqual({ first: "visit" });
    expect(createContext("/home")).toEqual({});
  });
  it("inside a project: task on its Board, daily update and material request for it", () => {
    const l = list({ role: "manager" }, `/projects/${P}/gantt`);
    // Prompt 10: managers get the New task form with the project filled in.
    expect(l).toContain(`task /my-tasks?general=new&project=${P}`);
    expect(l).toContain(`daily /daily-update?project=${P}`);
    expect(l).toContain(`material /projects/${P}/materials?new=1`);
    expect(list({ role: "technician" }, `/projects/${P}/board`)[0]).toBe(`task /projects/${P}/board`);
  });
  it("on a customer's page: a ticket for that customer", () => {
    expect(list({ role: "technician", aftersales: true }, `/aftersales/customers/${C}`)).toContain(`ticket /aftersales/customers/${C}?new=1`);
  });
  it("the action for where you are comes first", () => {
    const tech: Access = { role: "technician", aftersales: true };
    expect(list(tech, "/materials")[0]).toBe("material /materials?new=1");
    expect(list(tech, `/projects/${P}/materials`)[0]).toBe(`material /projects/${P}/materials?new=1`);
    expect(list(tech, `/projects/${P}/board`)[0]).toBe(`task /projects/${P}/board`);
    expect(list(tech, "/aftersales")[0]).toBe("ticket /aftersales?new=1");
    expect(list(tech, "/schedule")[0]).toBe("visit /schedule?book=1");
    // Not permitted: nothing is moved up (no Visit without Aftersales).
    expect(list({ role: "technician" }, "/schedule")[0]).toBe("task /projects");
    // The rest keep their order.
    expect(list(tech, "/schedule")).toEqual(["visit /schedule?book=1", "task /projects", "ticket /aftersales?new=1", "daily /daily-update", "material /materials?new=1", "customer /aftersales/customers?new=1"]);
  });
  it("the forms the links rely on accept them", () => {
    const f = (p: string) => readFileSync(p, "utf8");
    expect(f("src/app/(app)/daily-update/page.tsx")).toContain("searchParams: Promise<{ project?: string; photo?: string }>");
    expect(f("src/components/materials/materials-view.tsx")).toContain('params.get("new") === "1"');
    expect(f("src/app/(app)/aftersales/customers/[id]/page.tsx")).toContain('openNewTicket={sp.new === "1"}');
    expect(f("src/app/(app)/aftersales/customers/page.tsx")).toContain('openNew={sp.new === "1"}');
    expect(f("src/app/(app)/projects/new/page.tsx")).toContain('requireRole("manager")');
  });
});

describe("computer + Create button", () => {
  const actions = createActions({ role: "technician" }, { desktop: true });
  it("collapsed: an icon with a name and a tooltip", () => {
    const html = renderToStaticMarkup(createElement(CreateMenu, { actions, collapsed: true }));
    expect(html).toContain('aria-label="Create"');
    expect(html).toContain('title="Create"');
    expect(html).toContain("w-11");
  });
  it("expanded: the word Create; nothing at all when there's nothing to create", () => {
    expect(renderToStaticMarkup(createElement(CreateMenu, { actions, collapsed: false }))).toContain("<span>Create</span>");
    expect(renderToStaticMarkup(createElement(CreateMenu, { actions: [], collapsed: false }))).toBe("");
  });
  it("is in the sidebar (both widths), above Search", () => {
    const s = readFileSync("src/components/layout/sidebar.tsx", "utf8");
    expect(s).toContain("<CreateMenu actions={creates} collapsed={collapsed} />");
    expect(s.indexOf("<CreateMenu")).toBeLessThan(s.indexOf("<SearchButton"));
  });
});

describe("Ctrl K palette", () => {
  const a: Access = { role: "manager", aftersales: true };
  const actions = createActions(a, { desktop: true });
  const destinations = sidebarGroups(a).flatMap((g) => g.items.map((i) => ({ href: i.href, label: i.label, description: i.description })));
  const hit = (kind: SearchHit["kind"], title: string, score = 0.8): SearchHit => ({ kind, id: title, title, subtitle: null, link: `/${kind}/${title}`, score });
  const base = { actions, destinations, assigned: [hit("task", "Fix pump")], recent: [hit("ticket", "OGT-1 · Leak")], results: [] as SearchHit[] };

  it("before typing: Create, Assigned to me, Recent, Go to", () => {
    const s = paletteSections({ ...base, query: "" });
    expect(s.map((x) => x.label)).toEqual(["Create", "Assigned to me", "Recent", "Go to"]);
    expect(s[0].items.map((i) => (i.type === "create" ? i.title : ""))).toEqual(["Create task", "Create ticket", "Add daily update", "Request material", "Book visit", "Create project", "Add customer"]);
    expect(s[3].items.map((i) => (i.type === "nav" ? i.title : ""))).toContain("Customers & sites");
    // Empty or still loading: the section stays, with a note (not hidden).
    const empty = paletteSections({ ...base, query: "", assigned: [], recent: [], assignedState: "loading" });
    expect(empty.map((x) => x.label)).toEqual(["Create", "Assigned to me", "Recent", "Go to"]);
    expect(empty[1]).toMatchObject({ items: [], empty: "Loading your tasks and tickets…" });
    expect(empty[2].empty).toMatch(/^Nothing yet/);
    expect(paletteSections({ ...base, query: "", assigned: [], assignedState: "ready" })[1].empty).toBe("Nothing open is assigned to you.");
    expect(paletteSections({ ...base, query: "", assigned: [], assignedState: "error" })[1].empty).toMatch(/^Couldn't load/);
    // Basic user with nothing to create: the Create section explains, rather than vanishing.
    expect(paletteSections({ ...base, actions: [], query: "" })[0]).toMatchObject({ key: "create", items: [] });
    // While typing, empty sections are left out.
    expect(paletteSections({ ...base, query: "zzzz" })).toEqual([]);
  });
  it("while typing: matching commands and places, then records grouped by type", () => {
    const s = paletteSections({ ...base, query: "ticket", results: [hit("task", "Ticket follow-up"), hit("ticket", "OGT-9 · Door", 2), hit("customer", "Ticketmaster")] });
    expect(s.map((x) => x.label)).toEqual(["Create", "Go to", "Tickets", "Customers & sites", "Tasks"]);
    expect(s[0].items.map((i) => (i.type === "create" ? i.title : ""))).toEqual(["Create ticket"]);
    expect(paletteSections({ ...base, query: "daily" }).flatMap((x) => x.items.map((i) => (i.type === "record" ? i.hit.title : i.title)))).toEqual(["Add daily update", "Daily Update"]);
    expect(paletteSections({ ...base, query: "schedule" }).find((x) => x.key === "nav")?.items[0]).toMatchObject({ href: "/schedule" });
  });
  it("commands follow permissions: no Create project for technicians", () => {
    const tech = createActions({ role: "technician" }, { desktop: true });
    expect(tech.map(commandTitle)).not.toContain("Create project");
  });
  it("arrow keys wrap, Home / End jump", () => {
    expect(nextIndex(0, "ArrowDown", 3)).toBe(1);
    expect(nextIndex(2, "ArrowDown", 3)).toBe(0);
    expect(nextIndex(0, "ArrowUp", 3)).toBe(2);
    expect(nextIndex(1, "Home", 3)).toBe(0);
    expect(nextIndex(1, "End", 3)).toBe(2);
    expect(nextIndex(0, "ArrowDown", 0)).toBe(0);
  });
  it("assigned work has context: project · status · due, ticket status", () => {
    const t = { id: "t", title: "Wire DB", project_id: P, completed_at: null, due_date: "2027-01-05", project: { name: "Solair", color: "#000" }, status: { name: "Working on it", color: "#3b82f6", is_done: false } } as unknown as MyTask;
    const done = { ...t, id: "d", completed_at: "2027-01-01" } as MyTask;
    expect(assignedTaskHits([t, done])).toEqual([{ kind: "task", id: "t", title: "Wire DB", subtitle: "Solair · Working on it · due 05/01", link: `/projects/${P}/board?task=t`, score: 0 }]);
    expect(assignedTicketHits([{ id: "x", number: 1010, subject: "Leak", status: "waiting" }])[0]).toMatchObject({ title: "OGT-1010 · Leak", subtitle: "Waiting for customer", link: "/aftersales/tickets/1010" });
  });
});
