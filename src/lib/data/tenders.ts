import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { TENDER_COLS, type ChecklistItem, type Clarification, type Tender, type TenderRights } from "@/lib/tenders";

type Db = Awaited<ReturnType<typeof createClient>>;
type Named = { id: string; name: string };

/** Is database update 0078 (Tender Inbox) in? Until it is, Tenders shows the old page and nothing else changes. */
export const tendersReady = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  // A plain GET (a HEAD to a missing table reads as success in supabase-js).
  const { error } = await supabase.from("tenders").select("id").limit(1);
  return !error;
});

/** Is database update 0079 (the rest of the tender workflow) in? Until it is, tender pages work as in 24C. */
export const workflowReady = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { error } = await supabase.from("tender_messages").select("id").limit(1);
  return !error;
});

/** "fire_alarm" → "Fire alarm" (when the name can't be read). */
export const categoryLabel = (id: string | null, names: Record<string, string>) => (id ? (names[id] ?? id.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())) : null);

export type InboxRights = { admin: boolean; staff: boolean; create: boolean; export?: boolean };
export type InboxData = {
  tenders: Tender[];
  /** tender id → open task count. */
  openTasks: Record<string, number>;
  /** tender id → the people on it (for "Mine"). */
  peopleOn: Record<string, string[]>;
  categories: { id: string; name: string; archived: boolean }[];
  waiting: string[];
  rights: InboxRights;
  /** 24E: owner / team names for the cards — only the ones this person may read (staff). */
  names: Record<string, string>;
  teams: Record<string, string>;
};

/** The Tender Inbox: only the tenders this person may see (the database decides), never pricing. */
export async function loadInbox(supabase: Db): Promise<InboxData> {
  const [tenders, tasks, people, categories, waiting, rights] = await Promise.all([
    supabase.from("tenders").select(TENDER_COLS).order("number", { ascending: false }).limit(1500),
    supabase.from("tender_tasks").select("tender_id").is("done_at", null).limit(5000),
    supabase.from("tender_people").select("tender_id, user_id").limit(5000),
    supabase.rpc("tender_categories"),
    supabase.rpc("tender_decisions_waiting"),
    supabase.rpc("tender_inbox_rights"),
  ]);
  if (tenders.error) throw new Error(tenders.error.message);
  const openTasks: Record<string, number> = {};
  for (const t of tasks.data ?? []) openTasks[t.tender_id] = (openTasks[t.tender_id] ?? 0) + 1;
  const peopleOn: Record<string, string[]> = {};
  for (const p of people.data ?? []) (peopleOn[p.tender_id] ??= []).push(p.user_id);
  const list = (tenders.data ?? []) as unknown as Tender[];
  const ownerIds = [...new Set(list.map((t) => t.owner_id).filter((x): x is string => !!x))];
  const teamIds = [...new Set(list.map((t) => t.team_id).filter((x): x is string => !!x))];
  const [owners, teamRows] = await Promise.all([
    ownerIds.length ? supabase.from("profiles").select("id, first_name, last_name, email").in("id", ownerIds.slice(0, 500)) : Promise.resolve({ data: [] }),
    teamIds.length ? supabase.from("access_teams").select("id, name").in("id", teamIds.slice(0, 500)) : Promise.resolve({ data: [] }),
  ]);
  const names: Record<string, string> = {};
  for (const p of (owners.data ?? []) as { id: string; first_name: string; last_name: string; email: string }[]) names[p.id] = `${p.first_name} ${p.last_name}`.trim() || p.email;
  const teams: Record<string, string> = {};
  for (const m of (teamRows.data ?? []) as { id: string; name: string }[]) teams[m.id] = m.name;
  return {
    names,
    teams,
    tenders: (tenders.data ?? []) as unknown as Tender[],
    openTasks,
    peopleOn,
    categories: (categories.data ?? []) as InboxData["categories"],
    waiting: ((waiting.data ?? []) as unknown as string[]).map(String),
    rights: (rights.data as InboxRights | null) ?? { admin: false, staff: false, create: false },
  };
}

export type TenderTask = { id: string; tender_id: string; kind: string; title: string; position: number; due_at: string | null; assignee_id: string | null; done_at: string | null; done_by: string | null };
export type TenderContact = { id: string; name: string; organisation: string | null; role: string | null; email: string | null; phone: string | null; note: string | null };
export type TenderFile = { id: string; file_name: string; mime_type: string | null; size_bytes: number | null; uploaded_by: string | null; uploaded_at: string; visibility?: "internal" | "shared"; message_id?: string | null };
export type TenderNote = { id: string; body: string; author_id: string | null; created_at: string };
export type TenderEvent = { id: string; kind: string; detail: Record<string, unknown>; actor_id: string | null; created_at: string };
export type TenderPerson = { user_id: string; name: string; role: string; kind: string };
export type TenderMessage = { id: string; body: string; visibility: "internal" | "shared"; mentions: string[]; author_id: string | null; created_at: string };
export type TenderSubmission = { signed_off_by: string | null; signed_off_at: string | null; sign_off_note: string | null; submitted_by: string | null; submitted_at: string | null; receipt_reference: string | null; receipt_file_id: string | null; note: string | null };
export type TenderOutcome = { outcome: "won" | "lost" | "no_bid"; reason: string; note: string | null; competitor: string | null; winning_price: number | string | null; lessons: string | null; recorded_by: string | null; recorded_at: string };
/** 24D (database update 0079): absent before it. */
export type Workflow = {
  messages: TenderMessage[];
  clarifications: Clarification[];
  checklist: ChecklistItem[];
  submission: TenderSubmission | null;
  outcome: TenderOutcome | null;
  /** Who a message / clarification could be for: only people on the tender who can see it. */
  mentionable: { internal: { id: string; name: string; kind: string }[]; shared: { id: string; name: string; kind: string }[] };
  templates: { id: string; name: string; category_id: string | null }[];
  maintPlan: Named | null;
  maintPlanId: string | null;
};
export type TenderPricing = { bid_price: number | string | null; cost: number | string | null; margin: number | string | null; note: string | null; updated_at: string };

export type TenderPage = {
  tender: Tender;
  rights: TenderRights;
  people: TenderPerson[];
  tasks: TenderTask[];
  contacts: TenderContact[];
  files: TenderFile[];
  notes: TenderNote[];
  events: TenderEvent[];
  pricing: TenderPricing | null;
  /** Names for "who" (staff can read names; tender-only people only those on the tender). */
  names: Record<string, string>;
  categoryName: string | null;
  /** Linked client / project / opportunity: a link only if this person can open it, otherwise plain text (or nothing). */
  customer: Named | null;
  project: Named | null;
  opportunity: { id: string; number: number; stage: string } | null;
  /** For changing routing and assigning (staff with the right). */
  assignable: { id: string; name: string; kind: string }[];
  staffPeople: Named[];
  teams: Named[];
  categories: { id: string; name: string; archived: boolean }[];
  workflow: Workflow | null;
  /** Set by the page: administrators may sign off any bid. */
  isAdmin?: boolean;
};

/** 24D: the thread, clarifications, checklist, submission and outcome — each only as far as this person may see. */
async function loadWorkflow(supabase: Db, id: string, staff: boolean, internal: boolean, names: Record<string, string>): Promise<Workflow> {
  const [messages, clar, checklist, submission, outcome, mInternal, mShared, templates, tenderRow] = await Promise.all([
    supabase.from("tender_messages").select("id, body, visibility, mentions, author_id, created_at").eq("tender_id", id).order("created_at").limit(300),
    supabase.from("tender_clarifications").select("id, tender_id, number, question, asked_at, answer, answered_at, deadline, owner_id, status, visibility").eq("tender_id", id).order("number"),
    supabase.from("tender_checklist_items").select("id, title, kind, required, hint, position, done_at, done_by, file_id").eq("tender_id", id).order("position").order("created_at"),
    supabase.from("tender_submissions").select("signed_off_by, signed_off_at, sign_off_note, submitted_by, submitted_at, receipt_reference, receipt_file_id, note").eq("tender_id", id).maybeSingle(),
    supabase.from("tender_outcomes").select("outcome, reason, note, competitor, winning_price, lessons, recorded_by, recorded_at").eq("tender_id", id).maybeSingle(),
    internal ? supabase.rpc("tender_message_people", { p_tender: id, p_visibility: "internal" }) : Promise.resolve({ data: [] }),
    supabase.rpc("tender_message_people", { p_tender: id, p_visibility: "shared" }),
    staff && internal ? supabase.from("tender_checklist_templates").select("id, name, category_id").is("archived_at", null).order("name") : Promise.resolve({ data: [] }),
    supabase.from("tenders").select("maint_plan_id").eq("id", id).maybeSingle(),
  ]);
  const people = [...((mInternal.data ?? []) as Workflow["mentionable"]["internal"]), ...((mShared.data ?? []) as Workflow["mentionable"]["shared"])];
  for (const p of people) names[p.id] ??= p.name;
  const maintPlanId = ((tenderRow.data as { maint_plan_id?: string | null } | null)?.maint_plan_id ?? null) as string | null;
  // The maintenance plan: a link only for people who can open it (Aftersales reads it), otherwise nothing.
  const maintPlan = maintPlanId && staff ? (((await supabase.from("as_maint_plans").select("id, title").eq("id", maintPlanId).maybeSingle()).data as { id: string; title: string } | null) ?? null) : null;
  return {
    messages: (messages.data ?? []) as TenderMessage[],
    clarifications: (clar.data ?? []) as Clarification[],
    checklist: (checklist.data ?? []) as ChecklistItem[],
    submission: (submission.data as TenderSubmission | null) ?? null,
    outcome: (outcome.data as TenderOutcome | null) ?? null,
    mentionable: { internal: (mInternal.data ?? []) as Workflow["mentionable"]["internal"], shared: (mShared.data ?? []) as Workflow["mentionable"]["shared"] },
    templates: (templates.data ?? []) as Workflow["templates"],
    maintPlan: maintPlan ? { id: maintPlan.id, name: maintPlan.title } : null,
    maintPlanId,
  };
}

/** One tender, or null when it doesn't exist or this person may not see it (the same answer either way). */
export async function loadTender(supabase: Db, id: string, staff: boolean, v79 = false): Promise<TenderPage | null> {
  const { data: row } = await supabase.from("tenders").select(TENDER_COLS).eq("id", id).maybeSingle();
  if (!row) return null;
  const tender = row as unknown as Tender;
  const fileCols = v79 ? "id, file_name, mime_type, size_bytes, uploaded_by, uploaded_at, visibility, message_id" : "id, file_name, mime_type, size_bytes, uploaded_by, uploaded_at";
  const [rights, people, tasks, contacts, files, notes, events, pricing, categories] = await Promise.all([
    supabase.rpc("tender_rights", { p_ids: [id] }),
    supabase.rpc("tender_people_list", { p_tender: id }),
    supabase.from("tender_tasks").select("id, tender_id, kind, title, position, due_at, assignee_id, done_at, done_by").eq("tender_id", id).order("position").order("created_at"),
    supabase.from("tender_contacts").select("id, name, organisation, role, email, phone, note").eq("tender_id", id).order("created_at"),
    supabase.from("tender_files").select(fileCols).eq("tender_id", id).order("uploaded_at", { ascending: false }),
    supabase.from("tender_notes").select("id, body, author_id, created_at").eq("tender_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.from("tender_events").select("id, kind, detail, actor_id, created_at").eq("tender_id", id).order("created_at", { ascending: false }).limit(100),
    supabase.from("tender_pricing").select("bid_price, cost, margin, note, updated_at").eq("tender_id", id).maybeSingle(),
    supabase.rpc("tender_categories"),
  ]);
  const r = ((rights.data ?? []) as TenderRights[])[0];
  if (!r) return null;
  const ppl = (people.data ?? []) as TenderPerson[];
  const names: Record<string, string> = {};
  for (const p of ppl) names[p.user_id] = p.name;
  let staffPeople: Named[] = [];
  let teams: Named[] = [];
  let customer: Named | null = null;
  let project: Named | null = null;
  let opportunity: TenderPage["opportunity"] = null;
  if (staff) {
    const [profiles, teamRows, cust, proj, opp] = await Promise.all([
      supabase.from("profiles").select("id, first_name, last_name, email, account_kind").eq("status", "active").order("first_name"),
      supabase.from("access_teams").select("id, name").is("archived_at", null).order("name"),
      tender.customer_id ? supabase.from("as_customers").select("id, name").eq("id", tender.customer_id).maybeSingle() : Promise.resolve({ data: null }),
      tender.project_id ? supabase.from("projects").select("id, name").eq("id", tender.project_id).maybeSingle() : Promise.resolve({ data: null }),
      tender.opportunity_id ? supabase.from("crm_opportunities").select("id, number, stage").eq("id", tender.opportunity_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    for (const p of profiles.data ?? []) {
      const n = `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.email;
      names[p.id] ??= n;
      if ((p as { account_kind?: string }).account_kind === "staff" || !(p as { account_kind?: string }).account_kind) staffPeople.push({ id: p.id, name: n });
    }
    staffPeople = staffPeople.sort((a, b) => a.name.localeCompare(b.name));
    teams = (teamRows.data ?? []) as Named[];
    customer = (cust.data as Named | null) ?? null;
    project = (proj.data as Named | null) ?? null;
    opportunity = (opp.data as TenderPage["opportunity"]) ?? null;
  }
  const workflow = v79 ? await loadWorkflow(supabase, id, staff, r.internal !== false, names) : null;
  const assignable = r.assign ? (((await supabase.rpc("tender_assignable_people", { p_tender: id })).data ?? []) as TenderPage["assignable"]) : [];
  const cats = (categories.data ?? []) as TenderPage["categories"];
  return {
    tender,
    rights: r,
    people: ppl,
    tasks: (tasks.data ?? []) as TenderTask[],
    contacts: (contacts.data ?? []) as TenderContact[],
    files: (files.data ?? []) as unknown as TenderFile[],
    notes: (notes.data ?? []) as TenderNote[],
    events: (events.data ?? []) as TenderEvent[],
    pricing: (pricing.data as TenderPricing | null) ?? null,
    names,
    categoryName: categoryLabel(tender.category_id, Object.fromEntries(cats.map((c) => [c.id, c.name]))),
    customer,
    project,
    opportunity,
    assignable,
    staffPeople,
    teams,
    categories: cats,
    workflow,
  };
}

export type TokenRow = { id: string; name: string; source: string; created_at: string; last_used_at: string | null; revoked_at: string | null };
export type ImportLog = { id: string; source: string; via: string; file_name: string | null; total: number; added: number; updated: number; unchanged: number; cancelled: number; errors: number; imported_by: string | null; created_at: string };

/** The import page: recent imports (administrators all, others their own) and, for administrators, the feed tokens. */
export async function loadImportPage(supabase: Db, admin: boolean) {
  const [logs, tokens, categories] = await Promise.all([
    supabase.from("tender_imports").select("id, source, via, file_name, total, added, updated, unchanged, cancelled, errors, imported_by, created_at").order("created_at", { ascending: false }).limit(20),
    admin ? supabase.from("tender_import_tokens").select("id, name, source, created_at, last_used_at, revoked_at").order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    supabase.rpc("tender_categories"),
  ]);
  return {
    logs: (logs.data ?? []) as ImportLog[],
    tokens: (tokens.data ?? []) as TokenRow[],
    categories: (categories.data ?? []) as { id: string; name: string; archived: boolean }[],
  };
}
