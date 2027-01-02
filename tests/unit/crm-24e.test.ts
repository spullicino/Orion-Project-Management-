import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createActions, createGroups, type Access } from "@/components/layout/nav-items";
import { CLIENT_FILTERS, clientMatches, type ClientCrm } from "@/lib/client-filters";
import { defaultFollowUpScope, FOLLOW_UP_SCOPES, qualityByClient, searchFollowUps, siteAsClientDuplicates, type QualityItem } from "@/lib/crm";
import { similarClients, STAGE_LABEL } from "@/lib/opportunities";
import { groupHits, exactRef, rankExactRef, type SearchHit } from "@/lib/search";
import { acceptPlan, defaultRevisit, endOfMaltaDay, maltaDay } from "@/lib/tenders";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (f: string) => readFileSync(f, "utf8");
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

describe("24E — Data quality by client", () => {
  const items: QualityItem[] = [
    { kind: "no_type", ref: A, title: "Alpha Ltd", detail: null, link: `/clients/${A}` },
    { kind: "no_owner", ref: A, title: "Alpha Ltd", detail: null, link: `/clients/${A}` },
    { kind: "no_contact", ref: A, title: "Alpha Ltd", detail: null, link: `/clients/${A}` },
    { kind: "duplicate", ref: `${B}:${C}`, title: "Beta / Beta Co", detail: "Same phone", link: `/crm/data-quality?a=${B}&b=${C}` },
    { kind: "no_type", ref: C, title: "Beta Co", detail: null, link: `/clients/${C}` },
    { kind: "ticket_no_client", ref: "t1", title: "OGT-1 Leak", detail: null, link: "/aftersales/t1" },
  ];
  it("one row per client (the count is clients, not issues), duplicates first, evidence kept", () => {
    const { clients, orphans } = qualityByClient(items);
    // Duplicates first; among them, the one with more to fix first.
    expect(clients.map((c) => c.name)).toEqual(["Beta Co", "Beta", "Alpha Ltd"]);
    expect(clients).toHaveLength(3); // not 6 issues
    expect(clients[1].issues[0]).toMatchObject({ kind: "duplicate", evidence: "Same phone", other: { id: C, name: "Beta Co" } });
    expect(clients[0].issues.map((i) => i.kind)).toEqual(["duplicate", "no_type"]);
    // Within a client: no contact before no owner before no type.
    expect(clients[2].issues.map((i) => i.kind)).toEqual(["no_contact", "no_owner", "no_type"]);
    expect(orphans).toHaveLength(1);
  });
  it("a client that is really another client's site (same name or address), unless marked not the same", () => {
    const clients = [
      { id: A, name: "Mater Dei", address: null },
      { id: B, name: "Mater Dei Car Park Ltd", address: null },
      { id: C, name: "Someone", address: "12, Triq il-Kbira, Qormi" },
    ];
    const sites = [
      { customer_id: A, name: "Mater Dei car park", address: "Triq Dun Karm, Msida" },
      { customer_id: A, name: "Office", address: "12 Triq il Kbira Qormi" },
    ];
    const out = siteAsClientDuplicates(clients, sites);
    expect(out.map((o) => [o.ref, o.kind])).toEqual([
      [B, "site_duplicate"],
      [C, "site_duplicate"],
    ]);
    expect(out[0].detail).toContain("A site of Mater Dei");
    expect(out[1].detail).toContain("same address");
    expect(siteAsClientDuplicates(clients, sites, [{ a: A, b: B }]).map((o) => o.ref)).toEqual([C]);
    // In the by-client list, the site-duplicate sits on the client to fix.
    expect(qualityByClient(out).clients.map((c) => c.id)).toEqual([B, C]);
  });
});

describe("24E — Follow-ups", () => {
  it("scope: the address, then remembered, then Everyone's for CRM managers, Mine for others", () => {
    expect(FOLLOW_UP_SCOPES.find((s) => s.key === "team")?.label).toBe("Assigned by me");
    expect(defaultFollowUpScope("team", "all", false)).toBe("team");
    expect(defaultFollowUpScope(undefined, "mine", true)).toBe("mine");
    expect(defaultFollowUpScope(undefined, "junk", true)).toBe("all");
    expect(defaultFollowUpScope(undefined, undefined, false)).toBe("mine");
  });
  it("search: subject, client, contact or person, accents ignored", () => {
    const rows = [
      { subject: "Send quote", customer: "Żammit Ltd", contact: null, assignee: "Mark" },
      { subject: "Call back", customer: "Borg", contact: "Ann", assignee: null },
    ];
    expect(searchFollowUps(rows, "zammit")).toHaveLength(1);
    expect(searchFollowUps(rows, "ANN")[0].customer).toBe("Borg");
    expect(searchFollowUps(rows, " ")).toHaveLength(2);
  });
  it("due today ends at Malta midnight (summer and winter)", () => {
    expect(endOfMaltaDay(Date.parse("2027-07-10T12:00:00Z"))).toBe("2027-07-10T22:00:00.000Z");
    expect(endOfMaltaDay(Date.parse("2027-01-10T12:00:00Z"))).toBe("2027-01-10T23:00:00.000Z");
    expect(endOfMaltaDay(Date.parse("2027-01-10T23:30:00Z"))).toBe("2027-01-11T23:00:00.000Z");
  });
});

describe("24E — Tenders", () => {
  const now = Date.parse("2027-03-01T08:00:00Z");
  it("Accept preview: one opportunity (Enquiry) and the six tasks, with the database's due rules", () => {
    const p = acceptPlan({ title: "CCTV at X", clarification_deadline: "2027-03-10T11:00:00Z", submission_deadline: "2027-03-20T11:00:00Z", owner_id: null, approver_id: null }, now);
    expect(p.opportunity).toMatchObject({ stage: "Enquiry", expectedClose: "2027-03-20T11:00:00Z" });
    expect(p.tasks.map((t) => t.kind)).toEqual(["documents", "clarifications", "site_visit", "pricing", "approval", "submission"]);
    expect(p.tasks[1].due).toBe("2027-03-09T11:00:00.000Z");
    expect(p.tasks[3].due).toBe("2027-03-15T11:00:00.000Z");
    expect(p.tasks[4].who).toBe("approver");
    expect(p.tasks[5].due).toBe("2027-03-20T11:00:00Z");
  });
  it("Watch revisit: a week on, never after two days before submission, never before tomorrow", () => {
    expect(defaultRevisit({ submission_deadline: null }, now)).toBe("2027-03-08");
    expect(defaultRevisit({ submission_deadline: "2027-03-05T11:00:00Z" }, now)).toBe("2027-03-03");
    expect(defaultRevisit({ submission_deadline: "2027-03-02T11:00:00Z" }, now)).toBe(maltaDay(now + 86400000));
  });
  it("cards, quick decisions, clarifications closed, Accept preview and Watch date in the UI", () => {
    const inbox = src("src/components/tenders/tender-inbox.tsx");
    expect(inbox).toContain("data-tender-owner");
    expect(inbox).toContain("data-tender-clar");
    expect(inbox).toContain("data-tender-quick");
    expect(inbox).toMatch(/counts\.decide !== counts\.open/);
    const view = src("src/components/tenders/tender-view.tsx");
    expect(view).toContain("data-accept-confirm");
    expect(view).toContain("data-tender-watch-decide");
    expect(view).toMatch(/data-sticky=\{canDecide \? "phone" : undefined\}/);
    expect(src("src/components/tenders/tender-workflow.tsx")).toMatch(/data-clar-add=\{closed \? "closed" : "open"\}/);
  });
});

describe("24E — Clients", () => {
  const lookups = { contacts: [{ customer_id: A }], sites: [{ customer_id: B }] } as never;
  const crm: ClientCrm = { owners: {}, next: {}, duplicates: { [B]: { id: C, name: "Beta Co", reasons: "phone" } } };
  it("filters: no contact, no owner, no site, possible duplicate, open tickets", () => {
    expect(CLIENT_FILTERS.map((f) => f.label)).toEqual(["No contact", "No owner", "No site", "Possible duplicate", "Has open tickets"]);
    expect(clientMatches("no_contact", { id: B }, lookups, {})).toBe(true);
    expect(clientMatches("no_contact", { id: A }, lookups, {})).toBe(false);
    expect(clientMatches("no_site", { id: A }, lookups, {})).toBe(true);
    expect(clientMatches("no_owner", { id: A, owner_id: null }, lookups, {}, crm)).toBe(true);
    expect(clientMatches("no_owner", { id: A, owner_id: null }, lookups, {})).toBe(false); // no CRM: not offered
    expect(clientMatches("duplicate", { id: B }, lookups, {}, crm)).toBe(true);
    expect(clientMatches("open_tickets", { id: A }, lookups, { [A]: 2 })).toBe(true);
  });
  it("New opportunity warns about a prospect that's already a client", () => {
    const cs = [
      { id: A, name: "Borg Brothers Ltd" },
      { id: B, name: "Camilleri" },
    ];
    expect(similarClients("borg brothers", cs).map((c) => c.id)).toEqual([A]);
    expect(similarClients("Bo", cs)).toEqual([]);
  });
  it("client page: Follow-up and Opportunity first, one Edit, settings tucked away, missing contact details flagged", () => {
    const v = src("src/components/aftersales/customers-view.tsx");
    expect(v).toContain("data-client-follow-up");
    expect(v).toContain("data-client-opportunity");
    expect(v).toContain("data-client-settings");
    expect(v).toContain("data-contact-missing");
    expect(v).toContain("Delete client");
    expect(v).not.toContain("Delete customer");
    expect(src("src/components/crm/client-crm.tsx")).toMatch(/canEdit && !headerEdit/);
    const page = src("src/components/crm/client-page.tsx");
    expect(page).toContain("data-client-opportunities");
    expect(page).toContain("data-client-quality");
  });
});

describe("24E — Pipeline, Create, Search", () => {
  it("Quote is shown as Quoted; empty pipeline has a starter panel and no Export", () => {
    expect(STAGE_LABEL.quote).toBe("Quoted");
    const p = src("src/components/crm/pipeline-view.tsx");
    expect(p).toContain("data-pipeline-starter");
    expect(p).toContain('data-export="empty"');
  });
  it("+ Create is grouped Work / CRM / Operations, with Tender only for people who may add one", () => {
    const a: Access = { role: "manager", crm: true, aftersales: true, tenderCreate: true };
    const groups = createGroups(createActions(a, { pathname: "/home", desktop: true }));
    expect(groups.map((g) => g.label)).toEqual(["Work", "CRM", "Operations"]);
    expect(groups.find((g) => g.key === "crm")!.actions.map((x) => x.key)).toEqual(["customer", "follow_up", "opportunity", "quote", "tender"]);
    expect(createActions({ ...a, tenderCreate: false }, { pathname: "/home", desktop: true }).some((x) => x.key === "tender")).toBe(false);
    expect(createActions({ role: "technician", crm: false, tenderCreate: true }, { pathname: "/home", desktop: true }).some((x) => x.key === "tender")).toBe(false);
  });
  it("an exact reference goes to the top (TND-101 never ranks TND-1010 first)", () => {
    expect(exactRef("tnd 101")).toBe("TND-101");
    expect(exactRef("OPP-0012")).toBe("OPP-12");
    expect(exactRef("hello")).toBeNull();
    const hits: SearchHit[] = [
      { kind: "tender", id: "1", title: "TND-1010 · Roads", subtitle: null, link: "/tenders/1", score: 1 },
      { kind: "tender", id: "2", title: "TND-101 · Schools", subtitle: null, link: "/tenders/2", score: 0.5 },
      { kind: "ticket", id: "3", title: "OGT-5 TND-101 mention", subtitle: null, link: "/x", score: 0.9 },
    ];
    const ranked = rankExactRef(hits, "tnd101");
    expect(ranked.find((h) => h.id === "2")!.score).toBe(3);
    expect(ranked.find((h) => h.id === "1")!.score).toBe(1);
    expect(groupHits(ranked)[0].hits[0].id).toBe("2");
    expect(src("src/components/layout/search.tsx")).toMatch(/find clients, sites, tenders, opportunities, follow-ups/);
  });
  it("What's new and help", () => {
    expect(WHATS_NEW.slice(0, 5).find((w) => w.id === "2027-01-07-crm-polish")).toMatchObject({ id: "2027-01-07-crm-polish", help: "/help#crm" });
  });
});
