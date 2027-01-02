/** Admin → Audit log: one entry, and turning it into a plain sentence. */
export type AuditEntry = {
  id: number;
  created_at: string;
  actor_id: string | null;
  actor_name: string;
  action: string;
  entity: string;
  entity_id: string | null;
  project_id: string | null;
  project_name: string | null;
  title: string | null;
  changes: Record<string, unknown>;
};

/** "access": every access-rights change (grants, teams, requests, module access, account type). */
export const AUDIT_ACCESS_FILTER = "access";

export const AUDIT_ENTITIES: { value: string; label: string }[] = [
  { value: AUDIT_ACCESS_FILTER, label: "Access rights (all)" },
  { value: "access grant", label: "Access given or taken away" },
  { value: "access request", label: "Access requests" },
  { value: "access team", label: "Access teams" },
  { value: "module access", label: "Aftersales / Time & Attendance access" },
  { value: "task", label: "Tasks" },
  { value: "group", label: "Groups" },
  { value: "project", label: "Projects" },
  { value: "project_member", label: "People on projects" },
  { value: "general_task", label: "General tasks" },
  { value: "material_request", label: "Material requests" },
  { value: "daily_update", label: "Daily updates" },
  { value: "comment", label: "Comments" },
  { value: "daily_comment", label: "Comments on daily updates" },
  { value: "user", label: "People's details and levels" },
  { value: "banner", label: "Banner messages" },
  { value: "ticket", label: "Aftersales tickets" },
  { value: "client", label: "Clients & customers" },
  { value: "crm activity", label: "CRM notes and follow-ups deleted" },
  { value: "crm category", label: "Work categories" },
  { value: "opportunity", label: "Opportunities" },
  { value: "opportunity pricing", label: "Opportunity pricing and discounts" },
  { value: "opportunity export", label: "Opportunity exports" },
  { value: "tender", label: "Tenders" },
  { value: "tender person", label: "People on tenders" },
  { value: "tender file", label: "Tender files (uploads and downloads)" },
  { value: "tender pricing", label: "Tender pricing" },
  { value: "tender import", label: "Tender imports" },
  { value: "tender message", label: "Tender messages (deleted)" },
  { value: "tender clarification", label: "Tender clarifications" },
  { value: "tender submission", label: "Tender sign-off and submission" },
  { value: "tender outcome", label: "Tender outcomes" },
  { value: "tender export", label: "Tender exports" },
  { value: "site", label: "Sites sold" },
  { value: "attendance", label: "Time & Attendance corrections" },
  { value: "leave", label: "Leave (approvals and balances)" },
  { value: "employee", label: "Employee details" },
  { value: "hours", label: "Approved daily hours changed" },
];

const FIELD: Record<string, string> = {
  title: "name",
  name: "name",
  status: "status",
  progress: "progress",
  priority: "priority",
  start_date: "start date",
  due_date: "due date",
  end_date: "end date",
  is_internal: "internal",
  managers_only: "managers only",
  description: "description",
  group: "group",
  role: "level",
  first_name: "first name",
  last_name: "surname",
  work_done: "text",
  hours: "hours",
  body: "message",
  tone: "type",
  link: "link",
  starts_at: "start",
  ends_at: "end",
  paused: "paused",
  audience_type: "who sees it",
  subject: "subject",
  assigned_to: "assigned to",
  issues: "issues",
  account_type: "type",
  owner_id: "owner",
  tags: "tags",
  source: "came from",
  parent_id: "parent company",
  vat_no: "VAT number",
  email: "email",
  website: "website",
  backup_id: "backup",
  approver_id: "approver",
  team_id: "team",
  archived_at: "archived",
  position: "order",
};

const LABELS: Record<string, string> = {
  // Opportunity stages and discount approval (database update 0077)
  lead: "Lead",
  enquiry: "Enquiry",
  survey: "Survey",
  quote: "Quote",
  negotiation: "Negotiation",
  won: "Won",
  lost: "Lost",
  approved: "Approved",
  not_needed: "Not needed",
  not_started: "Not started",
  working: "Working on it",
  waiting: "Waiting",
  done: "Done",
  requested: "Requested",
  ordered: "Ordered",
  partly_delivered: "Partly delivered",
  delivered: "Delivered",
  rejected: "Rejected",
  cancelled: "Cancelled",
  on_hold: "On hold",
  completed: "Completed",
  archived: "Archived",
  active: "Active",
  deactivated: "Deactivated",
  pending: "Waiting for approval",
  admin: "Administrator",
  manager: "Manager",
  technician: "Technician",
  basic: "Basic",
  new: "New",
  assigned: "Assigned",
  in_progress: "In progress",
  resolved: "Resolved",
  closed: "Closed",
  low: "Low",
  normal: "Normal",
  high: "High",
  info: "Info",
  reminder: "Reminder",
  urgent: "Urgent",
  everyone: "Everyone",
  levels: "By level",
  projects: "By project",
  people: "Chosen people",
  stage: "stage",
  probability: "probability %",
  expected_close: "expected close",
  next_action: "next action",
  next_action_at: "next action time",
  published_estimate: "published estimate",
  outcome_reason: "reason",
  discount_pct: "discount %",
  approval: "discount approval",
  value: "value",
  cost: "cost",
};

function value(field: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "none";
  if (typeof v === "boolean") return v ? "yes" : "no";
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s))
    return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(s));
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  if (field === "progress") return `${s}%`;
  if (LABELS[s]) return LABELS[s];
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

/** "status Working on it → Done, progress 40% → 60%" */
export function describeChanges(changes: Record<string, unknown>): string {
  return Object.entries(changes)
    .filter(([, c]) => Array.isArray(c))
    .map(([f, c]) => {
      const [from, to] = c as [unknown, unknown];
      if (f === "description" || f === "work_done") return `edited the ${FIELD[f]}`;
      return `${FIELD[f] ?? f.replace(/_/g, " ")} ${value(f, from)} → ${value(f, to)}`;
    })
    .join(", ");
}

/** The sentence after the person's name, e.g. 'deleted task “Partition walls”'. */
export function describeAudit(e: Pick<AuditEntry, "action" | "entity" | "title" | "changes">): string {
  const t = `“${e.title ?? ""}”`;
  const c = e.changes ?? {};
  const changed = describeChanges(c);
  switch (e.entity) {
    case "task":
      if (e.action === "assigned") return `assigned ${c.person} to task ${t}`;
      if (e.action === "unassigned") return `removed ${c.person} from task ${t}`;
      if (e.action === "updated") return `changed task ${t}: ${changed}`;
      if (e.action === "deleted") return `deleted task ${t}${c.reason ? ` (${c.reason})` : ""}`;
      return `${e.action} task ${t}`;
    case "group":
      if (e.action === "updated") return `renamed a group: ${changed}`;
      if (e.action === "deleted") return `deleted group ${t}${typeof c.tasks_deleted === "number" && c.tasks_deleted ? ` and its ${c.tasks_deleted} tasks` : ""}`;
      return `${e.action} group ${t}`;
    case "project":
      return e.action === "updated" ? `changed project ${t}: ${changed}` : `${e.action} project ${t}`;
    case "project_member":
      return e.action === "added" ? `added ${e.title} to the project` : `removed ${e.title} from the project`;
    case "general_task":
      return e.action === "updated" ? `changed general task ${t}: ${changed}` : `${e.action} general task ${t}`;
    case "material_request":
      return e.action === "updated" ? `changed ${e.title}: ${changed}` : `${e.action} ${e.title}`;
    case "daily_update":
      return e.action === "updated" ? `edited ${e.title}: ${changed}` : `deleted ${e.title}${c.text ? `: “${value("text", c.text)}”` : ""}`;
    case "comment":
      return `deleted a comment by ${c.written_by ?? "someone"} on task ${t}${c.comment ? `: “${value("comment", c.comment)}”` : ""}`;
    case "banner":
      return e.action === "updated" ? `changed banner message ${t}: ${changed}` : `${e.action === "created" ? "added" : e.action} banner message ${t}`;
    case "client":
      if (e.action === "combined") return c.new ? `made Aftersales customer ${t} from the client` : `combined client ${t} with Aftersales customer “${c.customer ?? ""}”`;
      if (e.action === "uncombined") return `separated client ${t} from its Aftersales customer`;
      if (e.action === "merged") return `merged client “${c.merged ?? "?"}” into ${t}${c.reason ? ` — “${value("reason", c.reason)}”` : ""}`;
      if (e.action === "unmerged") return `undid the merge of “${c.separated ?? "?"}” into ${t}${c.reason ? ` — “${value("reason", c.reason)}”` : ""}`;
      if (e.action === "updated") return `changed client ${t}: ${changed}`;
      return `${e.action} client ${t}`;
    case "crm activity":
      return `deleted ${c.kind ? String(c.kind).replace(/_/g, " ") : "a note"} ${t}${c.client ? ` (${c.client})` : ""}`;
    case "crm category":
      return e.action === "created" ? `added work category ${t}` : `changed work category ${t}: ${changed}`;
    case "opportunity":
      if (e.action === "created") return `added opportunity ${t}`;
      if (e.action === "deleted") return `deleted opportunity ${t}${c.client ? ` (${c.client})` : ""}`;
      return `changed opportunity ${t}: ${changed}`;
    case "opportunity pricing":
      if (e.action === "created") return `priced opportunity ${t}${c.value != null ? ` at €${value("value", c.value)}` : ""}`;
      if (e.action === "deleted") return `removed the pricing of opportunity ${t}`;
      return `changed the pricing of opportunity ${t}: ${changed}`;
    case "opportunity export":
      return `exported ${e.title}${c.pricing ? " with pricing" : ""}`;
    case "tender":
      if (e.action === "created") return `added tender ${t}`;
      if (e.action === "deleted") return `deleted tender ${t}`;
      if (e.action === "converted") return `linked won tender ${t} to its client / project / maintenance`;
      return `changed tender ${t}: ${changed}`;
    case "tender person":
      return e.action === "added" ? `put ${t} (they can now see it)` : `took ${t} off the tender`;
    case "tender file":
      if (e.action === "downloaded") return `downloaded ${t}`;
      if (e.action === "shared") return `shared ${t} with the partners on the tender`;
      if (e.action === "made internal") return `made ${t} internal (partners can't see it)`;
      return e.action === "added" ? `uploaded ${t}` : `deleted file ${t}`;
    case "tender pricing":
      if (e.action === "created") return `priced tender ${t}`;
      if (e.action === "deleted") return `removed the pricing of tender ${t}`;
      return `changed the pricing of tender ${t}: ${changed}`;
    case "tender message":
      return `deleted a${c.visibility === "shared" ? " shared" : "n internal"} message${c.written_by ? ` by ${String(c.written_by)}` : ""}: ${t}`;
    case "tender clarification":
      if (e.action === "created") return `added clarification ${t}`;
      if (e.action === "deleted") return `removed clarification ${t}`;
      return `changed clarification ${t}: ${changed}`;
    case "tender submission":
      if (e.action === "signed off") return `signed off the bid for ${t}`;
      if (e.action === "sign-off undone") return `undid the sign-off of ${t}`;
      return `recorded the submission of ${t}${c.reference ? ` (receipt ${value("reference", c.reference)})` : ""}`;
    case "tender outcome":
      return `${e.action === "updated" ? "changed the outcome of" : "recorded the outcome of"} ${t}${c.outcome ? `: ${String(c.outcome).replace("no_bid", "no bid")}` : ""}`;
    case "tender export":
      return `exported ${e.title}${c.with_pricing ? " with pricing" : ""}`;
    case "tender import":
      return `imported ${t}: ${c.new ?? 0} new, ${c.updated ?? 0} updated, ${c.cancelled ?? 0} cancelled${c.via === "token" ? " (feed)" : ""}`;
    case "site":
      if (e.action === "sold") return `moved site ${t} to its new owner: ${c.from ?? "?"} → ${c.to ?? "?"}`;
      return `${e.action} site ${t}`;
    case "ticket":
      return e.action === "updated" ? `changed ticket ${t}: ${changed}` : `${e.action === "created" ? "opened" : e.action} ticket ${t}`;
    case "daily_comment":
      return `deleted a comment by ${c.written_by ?? "someone"} on ${e.title?.replace(/^Comment on /, "") ?? "a daily update"}${c.comment ? `: “${value("comment", c.comment)}”` : ""}`;
    case "attendance": {
      const why = c.reason ? ` — “${value("reason", c.reason)}”` : "";
      if (e.action === "created") return `added a missed punch: ${e.title}${why}`;
      if (e.action === "deleted") return `deleted a punch: ${e.title}`;
      const time = Array.isArray(c.time) ? ` (time ${c.time[0]} → ${c.time[1]})` : "";
      const kind = Array.isArray(c.kind) ? ` (${c.kind[0]} → ${c.kind[1]})` : "";
      return `corrected a punch: ${e.title}${time}${kind}${why}`;
    }
    case "leave": {
      const why = c.reason ? ` — “${value("reason", c.reason)}”` : c.note ? ` — “${value("note", c.note)}”` : "";
      if (e.action === "approved") return `approved leave: ${e.title}${typeof c.days === "number" && c.days_approved !== c.days ? ` (${c.days_approved} of ${c.days} days)` : ""}${why}`;
      if (e.action === "rejected") return `didn't approve leave: ${e.title}${why}`;
      if (e.action === "cancelled") return `cancelled leave: ${e.title}`;
      if (typeof c.before === "string") return `changed leave: ${value("before", c.before)} → ${e.title}${why}`;
      return `changed ${e.title}${why}`;
    }
    case "hours":
      return `${e.title}${c.reason ? ` — “${value("reason", c.reason)}”` : ""}`;
    case "employee":
      return `changed ${e.title}: ${Object.keys(c).map((k) => k.replace(/_/g, " ")).join(", ")}`;
    case "user":
      return `changed ${e.title}'s details: ${changed}`;
    case "access grant": {
      const why = typeof c.reason === "string" ? ` — “${value("reason", c.reason)}”` : "";
      if (e.action === "created") return `gave access: ${e.title}${why}`;
      if (e.action === "revoked") return `took away access: ${e.title}${why}`;
      if (e.action === "expired") return `access ended: ${e.title}`;
      return `changed access: ${e.title}: ${changed}`;
    }
    case "access request":
      if (e.action === "created") return `asked for access: ${(e.title ?? "").replace(/^Access asked for /, "for ")}`;
      return `${e.action === "withdrawn" ? "withdrew" : e.action} an access request: ${e.title}${c.note ? ` — “${value("note", c.note)}”` : ""}`;
    case "access team":
      return e.action === "updated" ? `changed ${e.title}: ${changed}` : `${e.action} ${e.title}`;
    case "access team member":
      return e.action === "created" ? `added ${e.title}` : e.action === "deleted" ? `removed ${e.title}` : `changed ${e.title}: ${changed}`;
    case "module access":
      return e.action === "created" ? `gave module access: ${e.title}` : e.action === "deleted" ? `took away module access: ${e.title}` : `changed module access: ${e.title}`;
    default:
      return `${e.action} ${e.entity} ${t}`;
  }
}
