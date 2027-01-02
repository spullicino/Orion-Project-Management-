import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createActions, moreNav, sidebarGroups, type Access } from "@/components/layout/nav-items";
import { AUDIT_ENTITIES } from "@/lib/audit";
import {
  ACTIVITY_KINDS,
  TIMELINE_FILTERS,
  canEditCrm,
  followUpGroup,
  followUpSeverity,
  groupFollowUps,
  groupQuality,
  inFilter,
  isCrmManager,
  isoToMaltaLocal,
  maltaLocalToIso,
  nextAction,
  parseTags,
} from "@/lib/crm";
import { HELP_TOPICS } from "@/lib/help";
import { tidyHit } from "@/lib/search";
import { accountSchema, activitySchema, contactCrmSchema, mergeSchema, unmergeSchema } from "@/lib/validation/crm";
import { WHATS_NEW } from "@/lib/whats-new";
import { ATTENTION_KINDS, ATTENTION_RULES, WORK_TYPE_LABEL } from "@/lib/work";

const src = (f: string) => readFileSync(f, "utf8");
const MIG = src("supabase/migrations/20270126000076_crm_base.sql");
const ROLLBACK = "supabase/rollbacks/20270126000076_crm_base.sql";
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const H = 3_600_000;

describe("Prompt 24A — who has CRM (the same rule as app.crm_level())", () => {
  it("administrators manage; managers are agents; others only by Admin → Modules; tender-only never", () => {
    const modules = src("src/lib/modules.ts");
    expect(modules).toContain('if (role === "admin") return "manager";');
    expect(modules).toContain('if (role === "manager") return "agent";');
    expect(modules).toContain('if (profile.account_kind && profile.account_kind !== "staff") return null;');
    // Before database update 0076 nobody has CRM and the app looks as before.
    expect(modules).toContain('if (module === "crm" && !(await crmReady())) return null;');
    // HEAD on a missing table comes back as success in supabase-js: the check must be a GET.
    expect(modules).toContain('await supabase.from("crm_categories").select("id").limit(1);');
    expect(modules.slice(modules.indexOf("export const crmReady"), modules.indexOf("export function crmLevelFor"))).not.toContain("{ head: true");
    expect(MIG).toMatch(/when app\.is_admin\(\) then 'manager'[\s\S]*when app\.is_manager_or_above\(\) then 'agent'/);
    expect(MIG).toContain("when not app.is_active() then null"); // is_active() is staff-only since 0075
    expect([canEditCrm("viewer"), canEditCrm("agent"), canEditCrm("manager"), canEditCrm(null)]).toEqual([false, true, true, false]);
    expect([isCrmManager("agent"), isCrmManager("manager")]).toEqual([false, true]);
  });
  it("Admin → Modules has CRM (view only, agent, manager) once 0076 is in", () => {
    const view = src("src/components/admin/modules-view.tsx");
    expect(view).toContain('title: "CRM"');
    expect(view).toContain('.filter((m) => m !== "crm" || crm)');
    const act = src("src/app/(app)/admin/modules/actions.ts");
    expect(act).toContain('module: z.enum(["aftersales", "attendance", "crm"])');
    expect(act).toContain("Run database update 0076 first.");
  });
});

describe("Prompt 24A — menu", () => {
  const MGR: Access = { role: "manager", crm: true };
  it("a CRM group: Clients & sites · Pipeline · Tenders · Follow-ups · Quotes (24E order; Clients & sites moves into it)", () => {
    const groups = sidebarGroups(MGR);
    const crm = groups.find((g) => g.key === "crm")!;
    expect(crm.label).toBe("CRM");
    expect(crm.items.map((i) => `${i.label} ${i.href}`)).toEqual(["Clients & sites /clients", "Pipeline /crm", "Tenders /tenders", "Follow-ups /crm/follow-ups", "Quotes /crm/quotes"]);
    const all = groups.flatMap((g) => g.items.map((i) => i.href));
    expect(all.filter((h) => h === "/clients")).toHaveLength(1);
    expect(groups.find((g) => g.key === "people")?.label).toBe("Personal");
  });
  it("without CRM (or before 0076) the menu is exactly as before", () => {
    const before = sidebarGroups({ role: "manager" });
    expect(before.some((g) => g.key === "crm")).toBe(false);
    expect(before.find((g) => g.key === "people")).toMatchObject({ label: "People & clients" });
    expect(moreNav({ role: "manager" }).map((i) => i.href)).not.toContain("/crm/follow-ups");
  });
  it("phones: CRM grouped in More (24E: the sidebar's order); + Create → Follow-up on a client's page", () => {
    const more = moreNav(MGR).map((i) => i.href);
    expect(more.slice(more.indexOf("/clients"), more.indexOf("/clients") + 5)).toEqual(["/clients", "/crm", "/tenders", "/crm/follow-ups", "/crm/quotes"]);
    const C = "33333333-3333-4333-8333-333333333333";
    expect(createActions(MGR, { pathname: `/clients/${C}` }).map((a) => a.href)).toContain(`/clients/${C}?log=follow_up#timeline`);
    expect(createActions(MGR, { desktop: true }).map((a) => a.key)).toEqual(expect.arrayContaining(["customer", "follow_up"]));
    expect(createActions({ role: "manager" }, { desktop: true }).map((a) => a.key)).not.toContain("follow_up");
  });
  it("search opens clients at /clients (CRM users without Aftersales can't open the old address)", () => {
    expect(tidyHit({ kind: "customer", id: "x", title: "Żammit", subtitle: null, link: "/aftersales/customers/abc", score: 1 }).link).toBe("/clients/abc");
    expect(tidyHit({ kind: "ticket", id: "y", title: "#1", subtitle: null, link: "/aftersales/tickets/1", score: 1 }).link).toBe("/aftersales/tickets/1");
  });
});

describe("Prompt 24A — follow-ups (Malta time)", () => {
  const now = Date.parse("2027-01-04T10:00:00Z"); // Monday 11:00 in Malta
  it("overdue · today · this week · later, and the next action is the earliest", () => {
    expect(followUpGroup("2027-01-04T09:00:00Z", now)).toBe("overdue");
    expect(followUpGroup("2027-01-04T21:00:00Z", now)).toBe("today"); // 22:00 Malta
    expect(followUpGroup("2027-01-04T23:30:00Z", now)).toBe("week"); // 00:30 Tuesday in Malta
    expect(followUpGroup("2027-01-11T10:00:00Z", now)).toBe("week");
    expect(followUpGroup("2027-01-12T10:00:00Z", now)).toBe("later");
    const g = groupFollowUps([{ due_at: "2027-01-20T10:00:00Z" }, { due_at: "2027-01-01T10:00:00Z" }, { due_at: "2027-01-04T15:00:00Z" }], now);
    expect([g.overdue.length, g.today.length, g.week.length, g.later.length]).toEqual([1, 1, 0, 1]);
    expect(nextAction([{ due_at: "2027-01-20T10:00:00Z" }, { due_at: "2027-01-01T10:00:00Z" }])?.due_at).toBe("2027-01-01T10:00:00Z");
    expect(nextAction([])).toBeNull();
  });
  it("Needs attention: High from 3 days late", () => {
    expect(followUpSeverity(new Date(now - 2 * 24 * H).toISOString(), now)).toBe("medium");
    expect(followUpSeverity(new Date(now - 3 * 24 * H).toISOString(), now)).toBe("high");
    expect(ATTENTION_KINDS.find((k) => k.key === "overdue-follow-up")).toMatchObject({ label: "Overdue follow-ups", severity: "medium" });
    expect(ATTENTION_RULES["overdue-follow-up"]).toMatch(/3 days/);
    expect(WORK_TYPE_LABEL.follow_up).toBe("Follow-up");
  });
  it("the form's Malta time is stored as the right moment, winter and summer", () => {
    expect(maltaLocalToIso("2027-01-05T09:00")).toBe("2027-01-05T08:00:00.000Z");
    expect(maltaLocalToIso("2027-07-05T09:00")).toBe("2027-07-05T07:00:00.000Z");
    expect(maltaLocalToIso("2027-03-28T09:00")).toBe("2027-03-28T07:00:00.000Z"); // the day the clocks go forward
    expect(isoToMaltaLocal("2027-07-05T07:00:00.000Z")).toBe("2027-07-05T09:00");
    expect(maltaLocalToIso("tomorrow")).toBeNull();
    expect(maltaLocalToIso("2027-01-05T09:00:00Z")).toBe("2027-01-05T09:00:00.000Z");
  });
  it("shown on Today, My Work and Needs attention (only with CRM)", () => {
    const work = src("src/lib/data/work.ts");
    expect(work).toContain('if (access.crm)\n    parts.push(\n      part("follow-ups"');
    expect(work).toContain('kind: "overdue-follow-up" as const');
    expect(src("src/lib/data/today.ts")).toContain("access.crm ? soft(loadMyFollowUpsDue(supabase, me, nowMs), [])");
    for (const f of ["src/app/(app)/work/page.tsx", "src/app/(app)/attention/page.tsx", "src/app/(app)/home/page.tsx", "src/lib/data/badges.ts"]) expect(src(f), f).toContain('getModuleLevel(profile, "crm")');
  });
});

describe("Prompt 24A — forms", () => {
  it("account details: tags tidied, empty pickers are none, no own parent", () => {
    const ok = accountSchema.parse({ id: U1, account_type: "", status: "active", owner_id: "", tags: " VIP, vip ,Sliema,, ", source: "tender", parent_id: U2, vat_no: " ", email: " Info@X.MT ", website: "" });
    expect(ok).toMatchObject({ account_type: null, owner_id: null, tags: ["VIP", "Sliema"], source: "tender", parent_id: U2, vat_no: null, email: "info@x.mt", website: null });
    expect(accountSchema.safeParse({ id: U1, account_type: "", status: "active", owner_id: "", tags: "", source: "", parent_id: U1 }).success).toBe(false);
    expect(accountSchema.safeParse({ id: U1, account_type: "alien", status: "active", owner_id: "", tags: "", source: "", parent_id: "" }).success).toBe(false);
    expect(parseTags(Array.from({ length: 30 }, (_, i) => `t${i}`).join(","))).toHaveLength(20);
    expect(parseTags("x".repeat(60))[0]).toHaveLength(40);
  });
  it("a follow-up needs a date; marketing consent needs how it was given; merge needs two clients and a reason", () => {
    expect(activitySchema.safeParse({ customer_id: U1, kind: "follow_up", subject: "Call back" }).success).toBe(false);
    expect(activitySchema.safeParse({ customer_id: U1, kind: "follow_up", subject: "Call back", due_at: "2027-01-05T09:00" }).success).toBe(true);
    expect(activitySchema.safeParse({ customer_id: U1, kind: "call", subject: "" }).success).toBe(false);
    const c = { id: U1, job_title: "", role: "", mobile: "", is_primary: false, is_billing: false, preferred_channel: "", consent_source: "" };
    expect(contactCrmSchema.safeParse({ ...c, marketing_consent: true }).success).toBe(false);
    expect(contactCrmSchema.safeParse({ ...c, marketing_consent: true, consent_source: "written" }).success).toBe(true);
    expect(mergeSchema.safeParse({ keep: U1, merge: U1, reason: "same" }).success).toBe(false);
    expect(mergeSchema.safeParse({ keep: U1, merge: U2, reason: "x" }).success).toBe(false);
    expect(unmergeSchema.safeParse({ mergeId: U1, reason: "two companies" }).success).toBe(true);
    expect(ACTIVITY_KINDS.map((k) => k.value)).toEqual(["note", "call", "email", "meeting", "site_visit", "follow_up"]);
  });
  it("timeline chips and the data-quality queue", () => {
    expect(TIMELINE_FILTERS.map((f) => f.label)).toEqual(["All", "Notes & calls", "Follow-ups", "Opportunities", "Messages", "Tickets & visits", "Projects & files"]);
    expect([inFilter("ticket", "all"), inFilter("ticket", "notes"), inFilter("call", "notes"), inFilter("portal", "messages")]).toEqual([true, false, true, true]);
    const q = groupQuality([
      { kind: "no_owner", ref: "a", title: "A", detail: null, link: "/clients/a" },
      { kind: "duplicate", ref: "b", title: "B / C", detail: "Same phone", link: "/crm/data-quality?a=b&b=c" },
    ]);
    expect(q.map((g) => g.key)).toEqual(["duplicate", "no_owner"]); // duplicates first
  });
});

describe("Prompt 24A — pages, actions and permissions", () => {
  it("every CRM page needs CRM; Data quality needs a CRM manager; actions check first", () => {
    expect(src("src/app/(app)/crm/layout.tsx")).toContain("await requireCrm();");
    expect(src("src/app/(app)/crm/data-quality/page.tsx")).toContain('await requireCrm("manager");');
    const act = src("src/app/(app)/crm/actions.ts");
    expect(act).toContain("const me = await requireActiveProfile();");
    expect(act.match(/if \(!\(await crm\(\)\)\) return fail\(NO_CRM\);/g)?.length).toBeGreaterThanOrEqual(7);
    expect(act).toContain('if (!(await crm("manager"))) return fail("Only CRM managers and administrators can merge clients.");');
    expect(act).not.toContain("createAdminClient");
  });
  it("the client page: Aftersales or CRM; tickets only with Aftersales; merged clients open the kept one", () => {
    const page = src("src/app/(app)/clients/[id]/page.tsx");
    expect(page).toContain('if (!aftersales && !crmLevel) redirect("/home?denied=1");');
    expect(page).toContain("if (data?.merged_into_id) redirect(`/clients/${data.merged_into_id}`);");
    const view = src("src/components/aftersales/customers-view.tsx");
    expect(view).toContain("{aftersales && <PortalCard customer={customer} contacts={contacts} />}");
    expect(view).toContain("{aftersales && <NewTicketButton");
    expect(src("src/lib/data/aftersales.ts")).toContain("customers: (customers.data ?? []).filter((c) => !c.merged_into_id),");
  });
  it("Clients, contacts and sites can be kept by CRM agents (deleting: Aftersales or CRM managers)", () => {
    const act = src("src/app/(app)/aftersales/actions.ts");
    expect(act).toContain('const ok = minimum === "manager" ? as === "manager" || crm === "manager" : !!as || crm === "agent" || crm === "manager";');
    for (const fn of ["saveCustomer", "saveContact", "deleteContact", "saveSite"]) expect(act.slice(act.indexOf(`export async function ${fn}(`)).slice(0, 200), fn).toContain("await clientKeeper();");
    for (const fn of ["deleteCustomer", "deleteSite"]) expect(act.slice(act.indexOf(`export async function ${fn}(`)).slice(0, 200), fn).toContain('await clientKeeper("manager");');
  });
  it("access rights: client grants point at Clients & sites, category grants at a real category", () => {
    const data = src("src/lib/data/access.ts");
    expect(data).toContain('supabase.from("as_customers").select("id, name").is("merged_into_id", null)');
    expect(data).toContain('supabase.from("crm_categories").select("id, name").is("archived_at", null)');
    expect(src("src/components/access/access-form.tsx")).toContain('scopeType === "category" && categories.length ? categories :');
    expect(MIG).toContain("elsif p_type = 'client' and not exists (select 1 from public.as_customers c where c.id = app.try_uuid(p_id) and c.merged_into_id is null)");
    expect(MIG).toContain("elsif p_type = 'category' and not exists (select 1 from public.crm_categories c where c.id = p_id and c.archived_at is null)");
  });
});

describe("Prompt 24A — the database update (0076) and its rollback", () => {
  it("every new table has row level security and the 12 categories are the only seed", () => {
    for (const t of ["as_site_contacts", "crm_categories", "crm_activities", "crm_not_duplicates", "crm_merges"]) expect(MIG, t).toContain(`alter table public.${t} enable row level security;`);
    const seed = MIG.slice(MIG.indexOf("insert into public.crm_categories"), MIG.indexOf(";", MIG.indexOf("insert into public.crm_categories")));
    expect(seed.match(/\('([a-z_]+)'/g)?.map((x) => x.slice(2, -1))).toEqual([
      "elv_security", "cctv", "intruder", "fire_alarm", "fire_suppression", "access_control", "data_networks", "electrical", "mechanical_hvac", "plumbing", "packaged_mep", "maintenance",
    ]);
    expect(MIG.match(/^insert into public\./gm)).toHaveLength(1);
    // Timeline, duplicates and data quality run as the person asking (RLS decides what they see).
    for (const f of ["crm_timeline", "crm_duplicate_candidates", "crm_data_quality"]) expect(MIG).toMatch(new RegExp(`function public\\.${f}\\([^)]*\\)[\\s\\S]{0,200}security invoker`));
    // Staff only: owners, assignees and category people.
    for (const c of ["owner_id')", "assigned_to')", "backup_id')", "approver_id')"]) expect(MIG).toContain(`app.staff_only_person('${c}`);
  });
  it("a tested rollback sits outside the migrations and refuses while CRM data or merged clients exist", () => {
    expect(existsSync(ROLLBACK)).toBe(true);
    const rb = src(ROLLBACK);
    expect(rb).toContain("raise exception 'Some clients are merged: undo those merges first");
    expect(rb).toContain("CRM data would be lost: %.");
    expect(rb).toContain("-- select set_config('app.rollback_force', 'on', true);");
    expect(rb).toMatch(/^begin;/m);
    expect(rb).toMatch(/^commit;/m);
    expect(MIG).toContain("supabase/rollbacks/20270126000076_crm_base.sql");
  });
});

describe("Prompt 24A — help, what's new, audit", () => {
  it("a guide, a What's new entry at the top, and the audit log knows merges and categories", () => {
    // Near the top (24B's Pipeline and 24C's Tender Inbox entries are above it).
    expect(WHATS_NEW.find((w) => w.id === "2027-01-03-crm-base")).toMatchObject({ help: "/help#crm", minRole: "manager" });
    expect(WHATS_NEW.findIndex((w) => w.id === "2027-01-03-crm-base")).toBeLessThan(6);
    const t = HELP_TOPICS.find((x) => x.id === "crm")!;
    expect(t.guides.map((g) => g.title)).toEqual(["Who has CRM", "A client's page (Client 360)", "Follow-ups", "Contacts and site contacts", "Data quality and merging duplicates (CRM managers)", "Work categories"]);
    expect(AUDIT_ENTITIES.map((e) => e.value)).toEqual(expect.arrayContaining(["crm activity", "crm category"]));
    expect(src("src/lib/audit.ts")).toContain('if (e.action === "merged") return `merged client');
  });
});
