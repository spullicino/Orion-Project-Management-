import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { accountKind, isStaff, keepStaff, LIMITED_PATHS, limitedPathAllowed } from "@/lib/access/account";
import { defaultEndDate, endOfDay, grantState, isLive, nextEnd, PERMISSION_KEYS, permissionGrid, scopeText, valueLimitText, type Grant } from "@/lib/access/model";
import { AUDIT_ENTITIES } from "@/lib/audit";
import { HELP_TOPICS, LIMITED_HELP_TOPICS } from "@/lib/help";
import { decideSchema, grantSchema, requestSchema, revokeSchema } from "@/lib/validation/access";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (f: string) => readFileSync(f, "utf8");
const MIG = src("supabase/migrations/20270125000075_access_rights.sql");
const ROLLBACK = "supabase/rollbacks/20270125000075_access_rights.sql";
const NOW = Date.parse("2027-01-02T10:00:00Z");
const day = 86_400_000;
const g = (over: Partial<Grant> = {}): Grant => ({
  id: "g1",
  user_id: "u1",
  team_id: null,
  permission: "tender.view",
  scope_type: "module",
  scope_id: "tenders",
  max_value: null,
  expires_at: null,
  reason: "Pricing",
  request_id: null,
  granted_by: "a1",
  granted_at: "2027-01-01T09:00:00Z",
  revoked_at: null,
  revoked_by: null,
  revoke_reason: null,
  ...over,
});

describe("Prompt 23B — account types", () => {
  it("everyone without the column (before database update 0075) is staff", () => {
    expect(accountKind(undefined)).toBe("staff");
    expect(accountKind({})).toBe("staff");
    expect(isStaff({ account_kind: "staff" })).toBe(true);
    expect(isStaff({ account_kind: "tender_only" })).toBe(false);
    expect(isStaff({ account_kind: "external" })).toBe(false);
  });

  it("tender-only / external people open only Tenders, Notifications, Profile and Help", () => {
    expect(LIMITED_PATHS).toEqual(["/tenders", "/notifications", "/profile", "/help"]);
    for (const ok of ["/tenders", "/notifications", "/profile", "/help", "/help/anything"]) expect(limitedPathAllowed(ok)).toBe(true);
    for (const no of ["/home", "/projects", "/projects/x/board", "/chats", "/clients", "/aftersales", "/schedule", "/admin", "/templates", "/products", "/personal", "/attendance", "/work", "/inbox", "/helpdesk", "/profiles", "/tendersx", "/access"])
      expect(limitedPathAllowed(no)).toBe(false);
  });

  it("pickers and 'everyone' lists keep staff only", () => {
    expect(keepStaff([{ id: "a" }, { id: "b", account_kind: "staff" }, { id: "c", account_kind: "tender_only" }, { id: "d", account_kind: "external" }] as never[]).map((p: { id: string }) => p.id)).toEqual(["a", "b"]);
    expect(keepStaff(null)).toEqual([]);
  });
});

describe("Prompt 23B — grants in plain words", () => {
  it("an end date in the past means no access, whatever the nightly job has done", () => {
    expect(grantState(g(), NOW)).toBe("active");
    expect(grantState(g({ expires_at: new Date(NOW + 30 * day).toISOString() }), NOW)).toBe("active");
    expect(grantState(g({ expires_at: new Date(NOW + 5 * day).toISOString() }), NOW)).toBe("ending");
    expect(grantState(g({ expires_at: new Date(NOW - 1000).toISOString() }), NOW)).toBe("ended");
    expect(grantState(g({ revoked_at: "2027-01-02T09:00:00Z" }), NOW)).toBe("revoked");
    expect(isLive(g({ expires_at: new Date(NOW - 1).toISOString() }), NOW)).toBe(false);
    expect(isLive(g({ expires_at: new Date(NOW + day).toISOString() }), NOW)).toBe(true);
  });

  it("value limits are euro excluding VAT", () => {
    expect(valueLimitText(250000)).toBe("≤ €250,000 excl. VAT");
    expect(valueLimitText("1500.5")).toBe("≤ €1,500.5 excl. VAT");
    expect(valueLimitText(null)).toBeNull();
    expect(valueLimitText("")).toBeNull();
  });

  it("scope in words", () => {
    expect(scopeText("module", "tenders")).toBe("All tenders");
    expect(scopeText("client", "c1", { c1: "Harbour Holdings" })).toBe("Client Harbour Holdings");
    expect(scopeText("tender", "75000000-0000-4000-8000-000000000001")).toBe("Tender 75000000…");
  });

  it("tender-only / external access defaults to 90 days; staff to no end", () => {
    expect(defaultEndDate(true, new Date("2027-01-02T10:00:00Z"))).toBe("2027-04-02");
    expect(defaultEndDate(false)).toBe("");
    // Ends at the end of that day in Malta (winter: UTC+1).
    expect(endOfDay("2027-04-02")).toBe("2027-04-02T21:59:00.000Z");
    expect(endOfDay("2027-01-10")).toBe("2027-01-10T22:59:00.000Z");
    expect(endOfDay("")).toBeNull();
  });

  it("the permission grid: one row per permission, one column per scope given", () => {
    const grid = permissionGrid([
      g({ id: "1" }),
      g({ id: "2", permission: "pricing.view", scope_type: "client", scope_id: "c1" }),
      g({ id: "3", permission: "tender.view", scope_type: "client", scope_id: "c1" }),
    ]);
    expect(grid.cols.map((c) => c.key)).toEqual(["module:tenders", "client:c1"]);
    expect(grid.rows).toHaveLength(PERMISSION_KEYS.length);
    const view = grid.rows.find((r) => r.permission === "tender.view")!;
    expect(view.cells.map((c) => c.map((x) => x.id))).toEqual([["1"], ["3"]]);
    const price = grid.rows.find((r) => r.permission === "pricing.view")!;
    expect(price.cells.map((c) => c.length)).toEqual([0, 1]);
    expect(nextEnd([g({ expires_at: "2027-03-01T00:00:00Z" }), g({ expires_at: "2027-02-01T00:00:00Z" }), g({ expires_at: "2027-01-01T00:00:00Z" })], NOW)).toBe("2027-02-01T00:00:00Z");
  });

  it("the app's permissions are exactly the database's", () => {
    // The latest definition: 0077 added the opportunity permissions, 0080 the quote ones and cost.view.
    const LATEST = src("supabase/migrations/20270130000080_quotes_base.sql");
    const db = /array\[([^\]]+)\]/.exec(LATEST.slice(LATEST.indexOf("function app.access_permissions()")))![1].match(/'([^']+)'/g)!.map((s) => s.slice(1, -1));
    expect([...PERMISSION_KEYS].sort()).toEqual(db.sort());
  });
});

describe("Prompt 23B — forms check before the database does", () => {
  const base = { userId: "00000000-0000-4000-8000-000000000003", teamId: null, permissions: ["tender.view"], scopeType: "module", scopeId: "tenders", maxValue: null, endDate: "2027-04-02", reason: "Pricing work" };
  it("give access: a person or a team, at least one permission, a reason", () => {
    expect(grantSchema.safeParse(base).success).toBe(true);
    expect(grantSchema.safeParse({ ...base, userId: null }).success).toBe(false);
    expect(grantSchema.safeParse({ ...base, teamId: "00000000-0000-4000-8000-000000000009" }).success).toBe(false);
    expect(grantSchema.safeParse({ ...base, permissions: [] }).success).toBe(false);
    expect(grantSchema.safeParse({ ...base, permissions: ["projects.delete"] }).success).toBe(false);
    expect(grantSchema.safeParse({ ...base, reason: "x" }).success).toBe(false);
    expect(grantSchema.safeParse({ ...base, maxValue: -5 }).success).toBe(false);
    expect(grantSchema.safeParse({ ...base, maxValue: "" }).data?.maxValue).toBeNull();
  });
  it("requests carry their own id (a retry can't ask twice); revoking needs a reason", () => {
    expect(requestSchema.safeParse(base).success).toBe(false);
    expect(requestSchema.safeParse({ ...base, id: "00000000-0000-4000-8000-0000000000aa" }).success).toBe(true);
    expect(revokeSchema.safeParse({ grantId: "00000000-0000-4000-8000-0000000000aa", reason: "" }).success).toBe(false);
    expect(decideSchema.safeParse({ requestId: "00000000-0000-4000-8000-0000000000aa", approve: true }).success).toBe(true);
  });
});

describe("Prompt 23B — staff-only by default, in the app", () => {
  const session = src("src/lib/auth/session.ts");
  it("requireActiveProfile and getCurrentProfile are staff-only; requireAccount / getCurrentAccount are for the four shared places", () => {
    expect(session).toMatch(/export async function requireActiveProfile[\s\S]*?if \(!isStaff\(profile\)\) redirect\(LIMITED_HOME\)/);
    expect(session).toMatch(/export async function getCurrentProfile[\s\S]*?profile && isStaff\(profile\) \? profile : null/);
    expect(session).toMatch(/export async function requireAccount/);
    expect(session).toMatch(/export async function getCurrentAccount/);
    expect(session).toMatch(/export async function requireRole[\s\S]*?await requireActiveProfile\(\)/);
  });

  it("only Tenders, Notifications, Profile and Help (and the layout) accept non-staff", () => {
    const users: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = path.join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f) && /requireAccount\(|getCurrentAccount\(/.test(src(p))) users.push(p.replace(/\\/g, "/"));
      }
    };
    walk("src/app");
    expect(users.sort()).toEqual(
      [
        "src/app/(app)/badge-actions.ts",
        "src/app/(app)/help/page.tsx",
        "src/app/(app)/layout.tsx",
        "src/app/(app)/notifications/actions.ts",
        "src/app/(app)/notifications/page.tsx",
        "src/app/(app)/profile/actions.ts",
        "src/app/(app)/profile/page.tsx",
        "src/app/(app)/tenders/page.tsx",
        // 24C: a tender's page and the actions anyone on a tender may use (the database decides the rest).
        "src/app/(app)/tenders/[id]/page.tsx",
        "src/app/(app)/tenders/actions.ts",
        // 24D: messages, clarifications, checklist and outcome — the database checks each.
        "src/app/(app)/tenders/workflow-actions.ts",
      ].sort(),
    );
  });

  it("the layout gives non-staff the short shell: no search, offline saving, banners, messages or outbox", () => {
    const layout = src("src/app/(app)/layout.tsx");
    const start = layout.indexOf("if (!isStaff(profile))");
    const limited = layout.slice(start, layout.indexOf("\n    );\n  }\n", start));
    expect(limited).toMatch(/limitedPathAllowed\(path\)\) redirect\(LIMITED_HOME\)/);
    expect(limited).toMatch(/<LimitedSidebar/);
    expect(limited).toMatch(/<LimitedTabs/);
    expect(limited).toMatch(/<NoOfflineSaving/);
    expect(limited).toMatch(/NO_OFFLINE_META\.name/);
    for (const no of ["SearchDialog", "OfflineWarmup", "AnnouncementGate", "TopBanner", "Outbox", "<Sidebar", "<BottomTabs", "<MobileHeader", "UnreadProvider"]) expect(limited).not.toContain(no);
    expect(src("src/components/access/limited-nav.tsx")).toMatch(/LIMITED_NAV[\s\S]*"\/tenders"[\s\S]*"\/notifications"[\s\S]*"\/profile"[\s\S]*"\/help"/);
    expect(src("src/lib/supabase/proxy.ts")).toMatch(/headers\.set\(PATH_HEADER, request\.nextUrl\.pathname\)/);
  });

  it("their pages are never saved on the device", () => {
    const sw = src("public/sw.js");
    expect(sw).toContain(`const NO_OFFLINE = 'name="orion-offline" content="off"'`);
    expect(sw).toMatch(/async function keepPage[\s\S]*?includes\(NO_OFFLINE\)[\s\S]*?clearUserData\(\)/);
    expect(sw).toMatch(/handleNavigation[\s\S]*keepPage\(req\.url/);
    expect(src("src/components/access/limited-nav.tsx")).toMatch(/postMessage\(\{ type: "CLEAR_USER_DATA" \}\)/);
  });

  it("client contacts come only from client_contacts() (managers and Aftersales) — with the old read before 0075", () => {
    const p = src("src/lib/data/projects.ts");
    expect(p).toMatch(/from\("clients"\)\.select\("id, name, logo_path"\)/);
    expect(p).toMatch(/rpc\("client_contacts"/);
    expect(p).not.toMatch(/from\("clients"\)\.select\("\*"\)/);
    expect(MIG).toMatch(/revoke select on public\.clients from authenticated;\s*grant select \(id, name, logo_path, created_by, created_at, updated_at\) on public\.clients to authenticated;/);
    expect(MIG).toMatch(/function public\.client_contacts[\s\S]*?app\.is_manager_or_above\(\) or app\.has_module\('aftersales'\)/);
  });

  it("people pickers and 'everyone' messages are staff only", () => {
    expect(src("src/lib/data/projects.ts")).toMatch(/filter\(\(p\) => isStaff\(p\)\)/);
    expect(src("src/app/(app)/admin/messages/actions.ts")).toMatch(/keepStaff\(data\)/);
    for (const f of ["src/app/(app)/admin/modules/page.tsx", "src/app/(app)/admin/messages/page.tsx", "src/app/(app)/admin/banner/page.tsx", "src/app/(app)/templates/actions.ts"]) expect(src(f)).toMatch(/keepStaff\(r\.data\)/);
    expect(src("src/app/api/products/search/route.ts")).toMatch(/if \(!isStaff\(state\.profile\)\) return json/);
  });

  it("the nightly job sends reminders and notes ended access; access history is never cleaned up", () => {
    expect(src("src/app/api/cron/daily/route.ts")).toMatch(/admin\.rpc\("access_expiry_run"\)/);
    expect(MIG).toMatch(/function public\.cleanup_audit\(\)[\s\S]*?entity not in \('access grant', 'access team', 'access team member', 'access request', 'module access', 'user'\)/);
  });
});

describe("Prompt 23B — admin screens, help and rollback", () => {
  it("only administrators give access; managers can only ask", () => {
    const admin = src("src/app/(app)/admin/access/actions.ts");
    const firstLine = (file: string, fn: string) => {
      const body = file.slice(file.indexOf(`export async function ${fn}(`));
      return body.split("\n")[1].trim();
    };
    for (const fn of ["giveAccess", "revokeAccess", "changeEndDate", "setAccountKind", "createTeam", "archiveTeam", "addTeamMember", "removeTeamMember", "decideRequest"])
      expect(firstLine(admin, fn)).toMatch(/^(const me = )?await requireRole\("admin"\);$/);
    const ask = src("src/app/(app)/access/actions.ts");
    expect(firstLine(ask, "askForAccess")).toBe('const me = await requireRole("manager");');
    expect(firstLine(ask, "withdrawRequest")).toBe('const me = await requireRole("manager");');
    expect(ask).not.toMatch(/access_grants/);
    expect(src("src/app/(app)/admin/access/page.tsx")).toMatch(/await requireRole\("admin"\)/);
    expect(src("src/app/(app)/admin/access/[id]/page.tsx")).toMatch(/await requireRole\("admin"\)/);
  });

  it("the audit log has an Access rights filter, linked from Access rights", () => {
    expect(AUDIT_ENTITIES[0]).toEqual({ value: "access", label: "Access rights (all)" });
    expect(src("src/app/(app)/admin/audit/actions.ts")).toMatch(/AUDIT_ACCESS_FILTER\) q = q\.in\("entity", ACCESS_AUDIT_ENTITIES\)/);
    expect(src("src/components/access/access-admin.tsx")).toContain('href="/admin/audit?filter=access"');
  });

  it("help and what's new", () => {
    expect(HELP_TOPICS.find((t) => t.id === "access-rights")?.minRole).toBe("manager");
    expect(HELP_TOPICS.find((t) => t.id === "tender-account")).toBeTruthy();
    expect(LIMITED_HELP_TOPICS).toEqual(["tender-account"]);
    expect(WHATS_NEW.find((e) => e.id === "2027-01-02-access-rights")).toMatchObject({ help: "/help#access-rights", minRole: "manager" });
  });

  it("a tested rollback sits outside the migrations and refuses while non-staff accounts exist", () => {
    expect(existsSync(ROLLBACK)).toBe(true);
    const r = src(ROLLBACK);
    expect(r).toMatch(/if exists \(select 1 from public\.profiles where account_kind <> 'staff'\) then\s*raise exception/);
    expect(r).toMatch(/^begin;/m);
    expect(r).toMatch(/^commit;/m);
    expect(r).toMatch(/alter table public\.profiles drop column if exists account_kind;/);
    expect(r).toMatch(/CREATE OR REPLACE FUNCTION app\.is_active\(\)/);
    expect(MIG).toContain("supabase/rollbacks/20270125000075_access_rights.sql");
  });
});
