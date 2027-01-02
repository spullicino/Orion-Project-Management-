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
  /** id → name for every person, team, client and project (for scope and "who" text). */
  names: Record<string, string>;
};

/** Before database update 0075 the tables don't exist: the screens show the update notice instead. */
export const missingTable = (msg?: string) => !!msg && /does not exist|schema cache|Could not find the table/i.test(msg);

/** Administrators: everything on the Access rights pages (the database only lets administrators read it all). */
export async function loadAccessAdmin(): Promise<{ ok: true; data: AccessData } | { ok: false; missing: boolean; error: string }> {
  const supabase = await createClient();
  const [people, grants, teams, members, requests, clients, projects] = await Promise.all([
    supabase.from("profiles").select("*").order("first_name"),
    supabase.from("access_grants").select("*").order("granted_at", { ascending: false }),
    supabase.from("access_teams").select("*").order("name"),
    supabase.from("access_team_members").select("team_id, user_id, expires_at, added_at"),
    supabase.from("access_requests").select("*").order("created_at", { ascending: false }).limit(300),
    supabase.from("clients").select("id, name").order("name"),
    supabase.from("projects").select("id, name, code").eq("is_template", false).order("name"),
  ]);
  const err = [people, grants, teams, members, requests, clients, projects].find((r) => r.error)?.error;
  if (err) return { ok: false, missing: missingTable(err.message), error: err.message };
  const ppl: AccessPerson[] = (people.data ?? []).map((p) => ({ id: p.id, name: fullName(p), email: p.email, role: p.role, status: p.status, kind: accountKind(p) }));
  const teamRows = (teams.data ?? []) as AccessTeam[];
  const clientRows = (clients.data ?? []) as Named[];
  const projectRows = ((projects.data ?? []) as { id: string; name: string; code: string | null }[]).map((p) => ({ id: p.id, name: p.code && !p.name.includes(p.code) ? `${p.code} – ${p.name}` : p.name }));
  const names: Record<string, string> = {};
  for (const x of [...ppl, ...teamRows, ...clientRows, ...projectRows]) names[x.id] = x.name;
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
      names,
    },
  };
}

/** Managers: what they asked for, and the people, teams, clients and projects they can choose from. */
export async function loadMyAccessRequests(userId: string) {
  const supabase = await createClient();
  const [requests, people, clients, projects] = await Promise.all([
    supabase.from("access_requests").select("*").eq("requested_by", userId).order("created_at", { ascending: false }).limit(100),
    supabase.from("profiles").select("id, first_name, last_name, email").eq("status", "active").order("first_name"),
    supabase.from("clients").select("id, name").order("name"),
    supabase.from("projects").select("id, name").eq("is_template", false).order("name"),
  ]);
  if (requests.error) return { ok: false as const, missing: missingTable(requests.error.message), error: requests.error.message };
  const ppl = (people.data ?? []).map((p) => ({ id: p.id, name: fullName(p) }));
  const names: Record<string, string> = {};
  for (const x of [...ppl, ...((clients.data ?? []) as Named[]), ...((projects.data ?? []) as Named[])]) names[x.id] = x.name;
  return {
    ok: true as const,
    data: { requests: (requests.data ?? []) as AccessRequest[], people: ppl, clients: (clients.data ?? []) as Named[], projects: (projects.data ?? []) as Named[], names },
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
