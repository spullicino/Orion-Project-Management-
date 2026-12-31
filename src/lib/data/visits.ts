import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { fullName } from "@/lib/utils";
import { minutesOf } from "@/lib/visits";
import type { RemoteMethod, VisitLogKind, VisitMode } from "@/types/database";

type Db = Awaited<ReturnType<typeof createClient>>;

export type VisitLog = { id: string; user_id: string; who: string; kind: VisitLogKind; started_at: string; ended_at: string | null; manual: boolean };
export type VisitSummary = {
  id: string;
  number: number;
  status: "open" | "signed";
  mode: VisitMode;
  remote_method: RemoteMethod | null;
  version: number;
  created_at: string;
  signed_at: string | null;
  customer_name: string | null;
  customer_absent_reason: string | null;
  people: string[];
  travelMin: number;
  onsiteMin: number;
  remoteMin: number;
  running: boolean;
  report_file_id: string | null;
  emailed_at: string | null;
  email_to: string | null;
  email_error: string | null;
};
export type VisitDetail = VisitSummary & {
  ticket_id: string;
  work_done: string | null;
  remote_ref: string | null;
  reopened_reason: string | null;
  logs: VisitLog[];
  materials: { id: string; description: string; quantity: number; unit: string | null }[];
  photos: { id: string; file_name: string; role: "photo_before" | "photo_after" | "photo" }[];
  reports: { id: string; file_name: string; created_at: string }[];
};

const minutes = minutesOf;

async function names(supabase: Db, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const { data } = await supabase.from("profiles").select("id, first_name, last_name, email").in("id", ids);
  return new Map((data ?? []).map((p) => [p.id, fullName(p)]));
}

const SUMMARY = "id, number, status, version, created_at, signed_at, customer_name, customer_absent_reason, report_file_id, emailed_at, email_to, email_error";

/** The visits on a ticket (empty before database update 0048; all on site before 0063). */
export async function loadVisits(supabase: Db, ticketId: string, nowMs: number): Promise<VisitSummary[]> {
  type Row = { id: string; number: number; status: "open" | "signed"; version: number; created_at: string; signed_at: string | null; customer_name: string | null; customer_absent_reason: string | null; report_file_id: string | null; emailed_at: string | null; email_to: string | null; email_error: string | null; mode?: VisitMode; remote_method?: RemoteMethod | null };
  const first = await supabase.from("as_visits").select(`${SUMMARY}, mode, remote_method`).eq("ticket_id", ticketId).order("number");
  const res = first.error ? await supabase.from("as_visits").select(SUMMARY).eq("ticket_id", ticketId).order("number") : first;
  const visits = res.data as Row[] | null;
  if (res.error || !visits?.length) return [];
  const ids = visits.map((v) => v.id);
  const [{ data: logs }, { data: people }] = await Promise.all([
    supabase.from("as_visit_logs").select("visit_id, user_id, kind, started_at, ended_at").in("visit_id", ids),
    supabase.from("as_visit_people").select("visit_id, user_id").in("visit_id", ids),
  ]);
  const who = await names(supabase, [...new Set((people ?? []).map((p) => p.user_id))]);
  return visits.map((v) => {
    const mine = (logs ?? []).filter((l) => l.visit_id === v.id);
    return {
      ...v,
      mode: v.mode ?? "onsite",
      remote_method: v.remote_method ?? null,
      people: (people ?? []).filter((p) => p.visit_id === v.id).map((p) => who.get(p.user_id) ?? "Someone"),
      travelMin: minutes(mine, "travel", nowMs),
      onsiteMin: minutes(mine, "onsite", nowMs),
      remoteMin: minutes(mine, "remote", nowMs),
      running: mine.some((l) => !l.ended_at),
    };
  });
}

export async function loadVisit(supabase: Db, visitId: string, nowMs: number): Promise<VisitDetail | null> {
  const { data: v, error } = await supabase.from("as_visits").select("*").eq("id", visitId).maybeSingle();
  if (error || !v) return null;
  const loadLogs = async () => {
    const r = await supabase.from("as_visit_logs").select("id, user_id, kind, started_at, ended_at, manual").eq("visit_id", visitId).order("started_at");
    if (!r.error) return r;
    return supabase.from("as_visit_logs").select("id, user_id, kind, started_at, ended_at").eq("visit_id", visitId).order("started_at");
  };
  const [{ data: logs }, { data: people }, { data: materials }, { data: files }] = await Promise.all([
    loadLogs(),
    supabase.from("as_visit_people").select("user_id").eq("visit_id", visitId),
    supabase.from("as_visit_materials").select("id, description, quantity, unit").eq("visit_id", visitId).order("position").order("created_at"),
    supabase.from("as_files").select("id, file_name, file_role, created_at").eq("visit_id", visitId).order("created_at"),
  ]);
  const who = await names(supabase, [...new Set([...(people ?? []).map((p) => p.user_id), ...(logs ?? []).map((l) => l.user_id)])]);
  return {
    id: v.id,
    ticket_id: v.ticket_id,
    number: v.number,
    status: v.status,
    mode: v.mode ?? "onsite",
    remote_method: v.remote_method ?? null,
    remote_ref: v.remote_ref ?? null,
    version: v.version,
    created_at: v.created_at,
    signed_at: v.signed_at,
    customer_name: v.customer_name,
    customer_absent_reason: v.customer_absent_reason,
    report_file_id: v.report_file_id,
    emailed_at: v.emailed_at,
    email_to: v.email_to,
    email_error: v.email_error,
    work_done: v.work_done,
    reopened_reason: v.reopened_reason,
    people: (people ?? []).map((p) => who.get(p.user_id) ?? "Someone"),
    logs: (logs ?? []).map((l) => ({ ...l, manual: "manual" in l ? !!l.manual : false, who: who.get(l.user_id) ?? "Someone" })),
    travelMin: minutes(logs ?? [], "travel", nowMs),
    onsiteMin: minutes(logs ?? [], "onsite", nowMs),
    remoteMin: minutes(logs ?? [], "remote", nowMs),
    running: (logs ?? []).some((l) => !l.ended_at),
    materials: (materials ?? []).map((m) => ({ ...m, quantity: Number(m.quantity) })),
    photos: (files ?? [])
      .filter((f) => f.file_role && f.file_role !== "report")
      .map((f) => ({ id: f.id, file_name: f.file_name, role: f.file_role as "photo_before" | "photo_after" | "photo" })),
    reports: (files ?? []).filter((f) => f.file_role === "report").map((f) => ({ id: f.id, file_name: f.file_name, created_at: f.created_at })),
  };
}

export type RecentVisit = {
  id: string;
  number: number;
  status: "open" | "signed";
  mode: VisitMode;
  created_at: string;
  signed_at: string | null;
  people: string[];
  ticket: { number: number; subject: string; customer_id: string | null; site_id: string | null };
};

/** Visits recorded in the last `days` days, newest first, for Aftersales → Visits ([] before database update 0048). */
export async function loadRecentVisits(supabase: Db, days: number, nowMs: number): Promise<RecentVisit[]> {
  const since = new Date(nowMs - days * 86400000).toISOString();
  type Row = Omit<RecentVisit, "people" | "mode"> & { mode?: VisitMode };
  const cols = "id, number, status, created_at, signed_at, ticket:as_tickets!inner(number, subject, customer_id, site_id)";
  const first = await supabase.from("as_visits").select(`${cols}, mode`).gte("created_at", since).order("created_at", { ascending: false }).limit(100);
  const res = first.error ? await supabase.from("as_visits").select(cols).gte("created_at", since).order("created_at", { ascending: false }).limit(100) : first;
  if (res.error || !res.data?.length) return [];
  const rows = res.data as unknown as Row[];
  const { data: people } = await supabase.from("as_visit_people").select("visit_id, user_id").in("visit_id", rows.map((v) => v.id));
  const who = await names(supabase, [...new Set((people ?? []).map((p) => p.user_id))]);
  return rows.map((v) => ({
    ...v,
    mode: v.mode ?? "onsite",
    people: (people ?? []).filter((p) => p.visit_id === v.id).map((p) => who.get(p.user_id) ?? "Someone"),
  }));
}
