import "server-only";
import { addDaysISO, maltaLocalToISO, type Punch } from "@/lib/attendance";
import { resolveAvatarUrls } from "@/lib/storage";
import type { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";

type Db = Awaited<ReturnType<typeof createClient>>;

export type TaPerson = { id: string; name: string; first_name: string; last_name: string; email: string; avatar_src: string | null; level: "agent" | "manager" | "viewer" };
export type TaLocation = { id: string; name: string; project_id: string | null; lat: number; lng: number; radius_m: number; active: boolean };

const PUNCH_COLS = "id, user_id, kind, at, place, location_name, distance_m, accuracy_m, lat, lng, project_id, note, source, edited_at, edit_reason, original_at, project_place, project_location_name, project_distance_m";

/** My latest punch (null: never punched, or no access / before database update 0040). */
export async function myLastPunch(supabase: Db, me: string): Promise<Punch | null> {
  const { data, error } = await supabase.from("ta_punches").select(PUNCH_COLS).eq("user_id", me).order("at", { ascending: false }).order("seq", { ascending: false }).limit(1).maybeSingle();
  if (error) return null;
  return (data as Punch | null) ?? null;
}

/** Punches whose shifts may fall between two Malta dates (a day either side for shifts over midnight). */
export async function loadPunches(supabase: Db, from: string, to: string, user?: string | null): Promise<Punch[]> {
  let q = supabase
    .from("ta_punches")
    .select(PUNCH_COLS)
    .gte("at", maltaLocalToISO(`${addDaysISO(from, -1)}T00:00`)!)
    .lt("at", maltaLocalToISO(`${addDaysISO(to, 2)}T00:00`)!)
    .order("at")
    .limit(10000);
  if (user) q = q.eq("user_id", user);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Punch[];
}

/** Everyone with Time & Attendance (administrators included), with photos. */
export async function loadTaPeople(supabase: Db): Promise<TaPerson[]> {
  const { data } = await supabase.rpc("module_members", { p_module: "attendance" });
  const members = data ?? [];
  const { data: profiles } = members.length
    ? await supabase.from("profiles").select("id, avatar_url").in("id", members.map((m) => m.user_id))
    : { data: [] as { id: string; avatar_url: string | null }[] };
  const avatar = new Map((profiles ?? []).map((p) => [p.id, p.avatar_url]));
  const urls = await resolveAvatarUrls(supabase, members.map((m) => avatar.get(m.user_id) ?? null));
  return members.map((m, i) => ({ id: m.user_id, name: fullName(m), first_name: m.first_name, last_name: m.last_name, email: m.email, avatar_src: urls[i], level: m.level }));
}

/** Each person's latest punch. */
export async function loadLastPunches(supabase: Db): Promise<Punch[]> {
  const { data, error } = await supabase.rpc("ta_last_punches");
  if (error) throw error;
  return (data ?? []) as unknown as Punch[];
}

export async function loadLocations(supabase: Db): Promise<TaLocation[]> {
  const { data, error } = await supabase.from("ta_locations").select("id, name, project_id, lat, lng, radius_m, active").order("name");
  if (error) throw error;
  return data ?? [];
}
