/**
 * Access rights (database update 0075): the permissions, scopes and grant states in plain words. Pure, so
 * it can be tested. The database decides (app.user_can); this only names and groups things for the screens.
 */
import { maltaLocalToISO } from "@/lib/attendance";

export const PERMISSIONS = [
  { key: "tender.view", label: "See tenders", group: "Record" },
  { key: "tender.create", label: "Add tenders", group: "Record" },
  { key: "tender.edit", label: "Change tenders", group: "Record" },
  { key: "tender.approve", label: "Approve tenders", group: "Record" },
  { key: "tender.delete", label: "Delete tenders", group: "Record" },
  { key: "tender.export", label: "Export", group: "Record" },
  { key: "tender.download", label: "Download files", group: "Record" },
  { key: "pricing.view", label: "See pricing", group: "Pricing" },
  { key: "pricing.edit", label: "Change pricing", group: "Pricing" },
  { key: "discount.approve", label: "Approve discounts", group: "Pricing" },
  { key: "tender.assign", label: "Choose owner & team", group: "People" },
  { key: "tender.accept_reject", label: "Accept or reject a tender", group: "Decisions" },
  { key: "tender.submit", label: "Submit", group: "Decisions" },
  { key: "tender.outcome", label: "Mark won / lost", group: "Decisions" },
  // Opportunities (database update 0077). CRM staff only; pricing uses the Pricing permissions above.
  { key: "opportunity.view", label: "See opportunities", group: "Opportunities" },
  { key: "opportunity.edit", label: "Change opportunities", group: "Opportunities" },
  { key: "opportunity.export", label: "Export opportunities", group: "Opportunities" },
  // Quotes (database update 0080). CRM staff only. Seeing a quote follows the opportunity; its customer
  // prices use pricing.view / pricing.edit; cost, margin and supplier need cost.view.
  { key: "quote.edit", label: "Change quotes", group: "Quotes" },
  { key: "quote.approve", label: "Approve quotes (later)", group: "Quotes" },
  { key: "quote.send", label: "Send quotes (later)", group: "Quotes" },
  { key: "quote.export", label: "Export quotes (later)", group: "Quotes" },
  { key: "cost.view", label: "See costs & margin", group: "Quotes" },
] as const;
export type Permission = (typeof PERMISSIONS)[number]["key"];
export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key) as [Permission, ...Permission[]];
export const PERMISSION_LABEL = Object.fromEntries(PERMISSIONS.map((p) => [p.key, p.label])) as Record<Permission, string>;
export const PERMISSION_GROUPS = ["Record", "Pricing", "People", "Decisions", "Opportunities", "Quotes"] as const;
/** Permissions tender-only / external people can never use (they never have CRM). */
export const isCrmPermission = (p: string) => p.startsWith("opportunity.") || p.startsWith("quote.") || p === "cost.view";

export const SCOPES = [
  { key: "module", label: "A whole module" },
  { key: "client", label: "One client" },
  { key: "project", label: "One project" },
  { key: "team", label: "One team's tenders" },
  { key: "category", label: "One category" },
  { key: "tender", label: "One tender" },
] as const;
export type ScopeType = (typeof SCOPES)[number]["key"];
export const SCOPE_KEYS = SCOPES.map((s) => s.key) as [ScopeType, ...ScopeType[]];
export const SCOPE_LABEL = Object.fromEntries(SCOPES.map((s) => [s.key, s.label])) as Record<ScopeType, string>;

/** What "A whole module" can mean: all tenders, all opportunities (0077) or all quotes (0080). */
export const MODULE_SCOPES = [
  { id: "tenders", label: "All tenders" },
  { id: "opportunities", label: "All opportunities" },
  { id: "quotes", label: "All quotes" },
] as const;
export type ModuleScope = (typeof MODULE_SCOPES)[number]["id"];

/** Tender-only / external access always ends: 90 days unless an administrator chooses. */
export const DEFAULT_LIMITED_DAYS = 90;
export const REMIND_DAYS = 7;
export const ENDING_SOON_DAYS = 14;

export type Grant = {
  id: string;
  user_id: string | null;
  team_id: string | null;
  permission: Permission;
  scope_type: ScopeType;
  scope_id: string;
  max_value: number | string | null;
  expires_at: string | null;
  reason: string;
  request_id: string | null;
  granted_by: string | null;
  granted_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
  revoke_reason: string | null;
};

export type GrantState = "active" | "ending" | "ended" | "revoked";

/** Live or not — the same rule as the database (an end date in the past = no access, job or no job). */
export function grantState(g: Pick<Grant, "expires_at" | "revoked_at">, now = Date.now()): GrantState {
  if (g.revoked_at) return "revoked";
  if (g.expires_at) {
    const end = Date.parse(g.expires_at);
    if (end <= now) return "ended";
    if (end - now <= ENDING_SOON_DAYS * 86_400_000) return "ending";
  }
  return "active";
}
export const isLive = (g: Pick<Grant, "expires_at" | "revoked_at">, now = Date.now()) => ["active", "ending"].includes(grantState(g, now));

export const STATE_LABEL: Record<GrantState, string> = { active: "Active", ending: "Ends soon", ended: "Ended", revoked: "Revoked" };

/** "≤ €250,000 excl. VAT" */
export function valueLimitText(v: number | string | null | undefined): string | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return `≤ €${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} excl. VAT`;
}

/** Where a grant applies, in words: "All tenders", "Client Harbour Holdings Ltd", "Tender 75000000…". */
export function scopeText(type: ScopeType, id: string, names: Record<string, string> = {}): string {
  if (type === "module") return id === "opportunities" ? "All opportunities" : "All tenders";
  const name = names[id] ?? (type === "tender" ? `${id.slice(0, 8)}…` : id);
  return `${{ client: "Client", project: "Project", team: "Team", category: "Category", tender: "Tender" }[type]} ${name}`;
}

/** Access ends at the end of that day in Malta (yyyy-mm-dd → ISO), or null for no end. */
export function endOfDay(day: string | null | undefined): string | null {
  if (!day) return null;
  return maltaLocalToISO(`${day}T23:59`);
}

/** The default end date for a new grant (yyyy-mm-dd), or "" (no end) for staff. */
export function defaultEndDate(limited: boolean, today = new Date()): string {
  if (!limited) return "";
  const d = new Date(today.getTime() + DEFAULT_LIMITED_DAYS * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** The permission grid: one row per permission, one column per scope that has any grant; cells = grants. */
export function permissionGrid(grants: Grant[]) {
  const cols: { key: string; type: ScopeType; id: string }[] = [];
  for (const g of grants) {
    const key = `${g.scope_type}:${g.scope_id}`;
    if (!cols.some((c) => c.key === key)) cols.push({ key, type: g.scope_type, id: g.scope_id });
  }
  const order = SCOPE_KEYS;
  cols.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.id.localeCompare(b.id));
  const rows = PERMISSIONS.map((p) => ({
    permission: p.key,
    label: p.label,
    group: p.group,
    cells: cols.map((c) => grants.filter((g) => g.permission === p.key && `${g.scope_type}:${g.scope_id}` === c.key).sort((a, b) => b.granted_at.localeCompare(a.granted_at))),
  }));
  return { cols, rows };
}

/** The soonest end date among live grants (for the People list). */
export function nextEnd(grants: Pick<Grant, "expires_at" | "revoked_at">[], now = Date.now()): string | null {
  const ends = grants.filter((g) => isLive(g, now) && g.expires_at).map((g) => g.expires_at!);
  return ends.length ? ends.sort()[0] : null;
}

/** Audit log entities that are about access (Admin → Audit log → "Access rights" filter). */
export const ACCESS_AUDIT_ENTITIES = ["access grant", "access team", "access team member", "access request", "module access", "user"];
