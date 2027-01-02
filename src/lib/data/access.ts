import "server-only";
import { accountKind, type AccountKind } from "@/lib/access/account";
import type { Grant, Permission, ScopeType } from "@/lib/access/model";
import { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";
import type { AppRole } from "@/types/database";

export type AccessTeam = { id: string; name: string; description: string | null; archived_at: string | null; created_at: string };
export type AccessMember = { team_id: string; user_id: string; expires_at: string | null; added_at: string };
export type AccessRequest = {
  id: string;
  requested_by: string;
  for_user: string | null;
  for_team: string | null;
  permissions: Permission[];
  scope_type: ScopeType;
  scope_id: string;
  max_value: number | string | null;
  expires_at: string | null;
  reason: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
};
export type AccessPerson = { id: string; name: string; email: string; role: AppRole; status: string; kind: AccountKind };
export type Named = { id: string; name: string };

export type AccessData = {
  people: AccessPerson[];
  grants: Grant[];
  teams: AccessTeam[];
  members: AccessMember[];
  requests: AccessRequest[];
  clients: Named[];
  projects: Named[];
  /** Work categories (database update 0076); empty before it (category typed in). */
  categories: Named[];
  /** Tenders this person may see (database update 0078); empty before it (the id is pasted). */
  tenders: Named[];
  /** id → name for every person, team, client and project (for scope and "who" text). */
  names: Record<string, string>;
};

/** Before database update 0075 the tables don't exist: the screens show the update notice instead. */
export const missingTable = (msg?: string) => !!msg && /does not exist|schema cache|Could not find the table/i.test(msg);

/**
 * Where a client or category grant can point. After database update 0076 a client grant names the client
 * in Clients & sites (merged ones left out) and a category one of the work categories; before it, the old
 * project-client record and free text.
 */
async function scopeChoices(supabase: Awaited<ReturnType<typeof createClient>>): Promise<{ clients: Named[]; categories: Named[]; tenders: Named[] }> {
  const [cats, tenders] = await Promise.all([
    supabase.from("crm_categories").select("id, name").is("archived_at", null).order("position"),
    // Only the tenders this person may see (the database decides); none before update 0078.
    supabase.from("tenders").select("id, number, reference, title").order("number", { ascending: false }).limit(500),
  ]);
  const tenderRows: Named[] = tenders.error
    ? []
    : ((tenders.data ?? []) as { id: string; number: number; reference: string; title: string }[]).map((t) => ({ id: t.id, name: `TND-${t.number} · ${t.reference} · ${t.title}` }));
  if (cats.error) {
    const { data } = await supabase.from("clients").select("id, name").order("name");
    return { clients: (data ?? []) as Named[], categories: [], tenders: tenderRows };
  }
  const { data } = await supabase.from("as_customers").select("id, name").is("merged_into_id", null).order("name").limit(5000);
  return { clients: (data ?? []) as Named[], categories: (cats.data ?? []) as Named[], tenders: tenderRows };
}

/** Administrators: everything on the Access rights pages (the database only lets administrators read it all). */
export async function loadAccessAdmin(): Promise<{ ok: true; data: AccessData } | { ok: false; missing: boolean; error: string }> {
  const supabase = await createClient();
  const [people, grants, teams, members, requests, scope, projects] = await Promise.all([
    supabase.from("profiles").select("*").order("first_name"),
    supabase.from("access_grants").select("*").order("granted_at", { ascending: false }),
    supabase.from("access_teams").select("*").order("name"),
    supabase.from("access_team_members").select("team_id, user_id, expires_at, added_at"),
    supabase.from("access_requests").select("*").order("created_at", { ascending: false }).limit(300),
    scopeChoices(supabase),
    supabase.from("projects").select("id, name, code").eq("is_template", false).order("name"),
  ]);
  const err = [people, grants, teams, members, requests, projects].find((r) => r.error)?.error;
  if (err) return { ok: false, missing: missingTable(err.message), error: err.message };
  const ppl: AccessPerson[] = (people.data ?? []).map((p) => ({ id: p.id, name: fullName(p), email: p.email, role: p.role, status: p.status, kind: accountKind(p) }));
  const teamRows = (teams.data ?? []) as AccessTeam[];
  const clientRows = scope.clients;
  const projectRows = ((projects.data ?? []) as { id: string; name: string; code: string | null }[]).map((p) => ({ id: p.id, name: p.code && !p.name.includes(p.code) ? `${p.code} – ${p.name}` : p.name }));
  const names: Record<string, string> = {};
  for (const x of [...ppl, ...teamRows, ...clientRows, ...projectRows, ...scope.categories, ...scope.tenders]) names[x.id] = x.name;
  return {
    ok: true,
    data: {
      people: ppl,
      grants: (grants.data ?? []) as Grant[],
      teams: teamRows,
      members: (members.data ?? []) as AccessMember[],
      requests: (requests.data ?? []) as AccessRequest[],
      clients: clientRows,
      projects: projectRows,
      categories: scope.categories,
      tenders: scope.tenders,
      names,
    },
  };
}

/** Managers: what they asked for, and the people, teams, clients and projects they can choose from. */
export async function loadMyAccessRequests(userId: string) {
  const supabase = await createClient();
  const [requests, people, scope, projects] = await Promise.all([
    supabase.from("access_requests").select("*").eq("requested_by", userId).order("created_at", { ascending: false }).limit(100),
    supabase.from("profiles").select("id, first_name, last_name, email").eq("status", "active").order("first_name"),
    scopeChoices(supabase),
    supabase.from("projects").select("id, name").eq("is_template", false).order("name"),
  ]);
  if (requests.error) return { ok: false as const, missing: missingTable(requests.error.message), error: requests.error.message };
  const ppl = (people.data ?? []).map((p) => ({ id: p.id, name: fullName(p) }));
  const names: Record<string, string> = {};
  for (const x of [...ppl, ...scope.clients, ...((projects.data ?? []) as Named[]), ...scope.categories, ...scope.tenders]) names[x.id] = x.name;
  return {
    ok: true as const,
    data: { requests: (requests.data ?? []) as AccessRequest[], people: ppl, clients: scope.clients, projects: (projects.data ?? []) as Named[], categories: scope.categories, tenders: scope.tenders, names },
  };
}

/** Anyone: their own live grants — not taken away, not ended (the Tenders page shows them what they have and until when). */
export async function loadMyGrants(userId: string): Promise<{ ok: true; data: Grant[] } | { ok: false; missing: boolean }> {
  const supabase = await createClient();
  // Mine and my teams' only (administrators can read everyone's).
  const now = new Date().toISOString();
  const { data: teams } = await supabase.from("access_team_members").select("team_id").eq("user_id", userId).or(`expires_at.is.null,expires_at.gt.${now}`);
  const teamIds = (teams ?? []).map((t) => t.team_id);
  const { data, error } = await supabase
    .from("access_grants")
    .select("*")
    .or(teamIds.length ? `user_id.eq.${userId},team_id.in.(${teamIds.join(",")})` : `user_id.eq.${userId}`)
    .is("revoked_at", null)
    .or(`expires_at.is.null,expires_at.gt.${now}`)
    .order("expires_at", { ascending: true, nullsFirst: false });
  if (error) return { ok: false, missing: missingTable(error.message) };
  return { ok: true, data: (data ?? []) as Grant[] };
}
