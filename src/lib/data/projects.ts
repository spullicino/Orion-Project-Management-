import "server-only";
import { isStaff } from "@/lib/access/account";
import { cache } from "react";
import { dbError } from "@/lib/data/db-errors";
import { resolveAvatarUrls } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import type { Board, Client, MyTask, ProjectSummary } from "@/types/board";
import type { Profile } from "@/types/database";

/** Full board for a project, or null if it doesn't exist / the user can't see it. */
export const getBoard = cache(async (projectId: string): Promise<Board | null> => {
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_project_board", { p_project: projectId });
  if (error) throw dbError("Could not load the project", error);
  if (!data) return null;
  const board = data as unknown as Board;
  const urls = await resolveAvatarUrls(supabase, board.members.map((m) => m.avatar_url));
  board.members = board.members.map((m, i) => ({ ...m, avatar_src: urls[i] }));
  return board;
});

export async function listProjects(opts: { archived?: boolean; templates?: boolean } = {}): Promise<ProjectSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_projects", {
    p_include_archived: opts.archived ?? false,
    p_templates: opts.templates ?? false,
  });
  if (error) throw dbError("Could not load projects", error);
  return (data ?? []) as unknown as ProjectSummary[];
}

export async function getMyTasks(): Promise<MyTask[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_my_tasks");
  if (error) throw dbError("Could not load your tasks", error);
  return (data ?? []) as unknown as MyTask[];
}

/**
 * Project customers. Their contact details (person, email, phone, notes) come from client_contacts()
 * (database update 0075): only managers and Aftersales users get them — everyone else sees names and logos.
 * Before 0075 the columns are read directly, as before.
 */
export async function listClients(): Promise<Client[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("clients").select("id, name, logo_path").order("name");
  const rows = (data ?? []) as Pick<Client, "id" | "name" | "logo_path">[];
  const blank = { contact_name: null, contact_email: null, contact_phone: null, notes: null };
  const contacts = await supabase.rpc("client_contacts", { p_ids: null });
  if (!contacts.error) {
    const byId = new Map((contacts.data ?? []).map((c) => [c.id, c]));
    return rows.map((r) => ({ ...blank, ...r, ...(byId.get(r.id) ?? {}), id: r.id }));
  }
  if (!/client_contacts|does not exist|schema cache|Could not find the function/i.test(contacts.error.message)) return rows.map((r) => ({ ...blank, ...r }));
  const old = await supabase.from("clients").select("id, contact_name, contact_email, contact_phone, notes");
  const byId = new Map(((old.data ?? []) as Client[]).map((c) => [c.id, c]));
  return rows.map((r) => ({ ...blank, ...r, ...(byId.get(r.id) ?? {}), id: r.id }));
}

export type CustomerOption = { id: string; name: string; kind: string; client_id: string | null };

/**
 * The one customer list, for picking a project's customer (database update 0070) — names only.
 * Before 0070: the old Clients list, as "cl:<id>".
 */
export async function listCustomerOptions(): Promise<CustomerOption[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_options");
  if (!error) return data ?? [];
  return (await listClients()).map((c) => ({ id: `cl:${c.id}`, name: c.name, kind: "company", client_id: c.id }));
}

/** Active people, for "add member" pickers (managers). Includes resolved avatar URLs. */
export async function listActivePeople(): Promise<(Profile & { avatar_src: string | null })[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("*").eq("status", "active").order("first_name");
  // Staff only: tender-only / external people can't be added to projects, tasks or visits (0075 refuses it too).
  const people = (data ?? []).filter((p) => isStaff(p));
  const urls = await resolveAvatarUrls(supabase, people.map((p) => p.avatar_url));
  return people.map((p, i) => ({ ...p, avatar_src: urls[i] }));
}
