import type { MaintKind, MaintStatus, MaintUnit } from "@/lib/maintenance";
import type { TicketPriority, TicketStatus } from "@/types/database";

export type AsPerson = { id: string; name: string; level: "agent" | "manager" };
export type AsCategory = { id: string; name: string; active: boolean };
export type AsCustomer = {
  id: string;
  name: string;
  kind: "company" | "person";
  phone: string | null;
  address: string | null;
  notes: string | null;
  client_id: string | null;
  portal_shared?: boolean;
  /** CRM (database update 0076) — missing before it is run. */
  account_type?: string | null;
  status?: string;
  owner_id?: string | null;
  tags?: string[];
  merged_into_id?: string | null;
};
export type AsContact = { id: string; customer_id: string; name: string; email: string | null; phone: string | null };
export type AsSite = {
  id: string;
  customer_id: string;
  name: string;
  address: string | null;
  handover_date: string | null;
  warranty_end: string | null;
  project_id: string | null;
  notes: string | null;
  /** Flat sold (database update 0070): who had it before, and since when the current owner has it. */
  previous_customer_id?: string | null;
  owner_since?: string | null;
};

/** A project, by name, for Aftersales screens (database update 0070). */
export type ProjectOption = { id: string; name: string; code: string | null; client_id: string | null; status: string };

/** One row on the Tickets list. */
export type TicketRow = {
  id: string;
  number: number;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  source: "email" | "portal" | "staff";
  created_at: string;
  updated_at: string;
  last_customer_at: string | null;
  customer: string | null;
  site: string | null;
  category: string | null;
  assignee: string | null;
  assigned_to: string | null;
  first_response_at: string | null;
  first_response_due: string | null;
  resolve_due: string | null;
  paused_since: string | null;
  /** The booked visit that stops the clock (database update 0068). */
  visit_at?: string | null;
  visit_until?: string | null;
};

export type TicketMessage = {
  id: string;
  kind: "customer" | "reply" | "note" | "event";
  /** Where a customer message came from. */
  via: "email" | "portal" | "staff" | null;
  author: string | null;
  from_name: string | null;
  from_email: string | null;
  body: string;
  email_status: "pending" | "sent" | "failed" | null;
  email_to: string | null;
  email_error: string | null;
  created_at: string;
};
export type TicketFile = {
  id: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  uploaded_by: string | null;
  uploader: string | null;
  created_at: string;
  /** Kept on a marked copy so it sits with the same message / visit (Prompt 17). */
  message_id?: string | null;
  visit_id?: string | null;
  file_role?: "photo_before" | "photo_after" | "photo" | "report" | null;
};

export type TicketDetail = {
  id: string;
  number: number;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  source: "email" | "portal" | "staff";
  category_id: string | null;
  customer_id: string | null;
  contact_id: string | null;
  site_id: string | null;
  assigned_to: string | null;
  created_at: string;
  created_by: string | null;
  creator: string | null;
  first_response_at: string | null;
  last_customer_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  first_response_due: string | null;
  resolve_due: string | null;
  paused_since: string | null;
  /** The booked visit that stops the clock (database update 0068). */
  visit_at?: string | null;
  visit_until?: string | null;
  messages: TicketMessage[];
  files: TicketFile[];
};

/** What the ticket screens need to choose from. */
export type AsLookups = {
  people: AsPerson[];
  categories: AsCategory[];
  customers: AsCustomer[];
  contacts: AsContact[];
  sites: AsSite[];
};

// ---------------------------------------------------------------------------
// Maintenance (database update 0056)
// ---------------------------------------------------------------------------

/** One plan on the Maintenance list (from as_maint_list()). */
export type MaintListItem = {
  id: string;
  kind: MaintKind;
  title: string;
  status: MaintStatus;
  every_unit: MaintUnit | null;
  every_count: number | null;
  /** Null = "Date to confirm" (database update 0062). */
  next_due: string | null;
  /** The plan's date, or an earlier equipment test date (null when neither is set). */
  due: string | null;
  remind_days: number;
  last_done: string | null;
  customer: { id: string; name: string };
  site: { id: string; name: string } | null;
  project_id: string | null;
  assigned_to: string | null;
  assigned_name: string | null;
  equipment_count: number;
  supplier: string | null;
  /** The job is made by itself on the first reminder day (database update 0057). */
  auto_job?: boolean;
  open_ticket: { id: string; number: number; status: TicketStatus } | null;
};

export type MaintPlan = {
  id: string;
  customer_id: string;
  site_id: string | null;
  project_id: string | null;
  kind: MaintKind;
  title: string;
  notes: string | null;
  every_unit: MaintUnit | null;
  every_count: number | null;
  /** Null = "Date to confirm" (database update 0062). */
  next_due: string | null;
  remind_days: number;
  assigned_to: string | null;
  status: MaintStatus;
  last_done: string | null;
  supplier: string | null;
  reference: string | null;
  notice_days: number | null;
  open_ticket_id: string | null;
  auto_job?: boolean;
};

export type MaintEquipment = {
  id: string;
  plan_id: string;
  location: string | null;
  kind: string;
  size: string | null;
  serial: string | null;
  manufactured: string | null;
  last_service: string | null;
  next_test: string | null;
  status: "active" | "replaced" | "removed";
  notes: string | null;
  position: number;
};

export type MaintHistory = { id: string; done_on: string; due_was: string | null; done_by: string | null; done_by_name: string | null; notes: string | null; ticket_number: number | null; equipment_count: number };

// ---------------------------------------------------------------------------
// Schedule: booked visits (database update 0066)
// ---------------------------------------------------------------------------

export type BookingStatus = "booked" | "done" | "cancelled";

/** A visit booked on a ticket or a maintenance plan, with what it's about. */
export type Booking = {
  id: string;
  ticket_id: string | null;
  plan_id: string | null;
  starts_at: string;
  ends_at: string;
  mode: "onsite" | "remote";
  note: string | null;
  status: BookingStatus;
  visit_id: string | null;
  created_by: string | null;
  /** Technicians booked (user ids). */
  people: string[];
  ticket: { id: string; number: number; subject: string; status: TicketStatus } | null;
  plan: { id: string; title: string; kind: MaintKind } | null;
  customer: { id: string; name: string } | null;
  site: { id: string; name: string; address: string | null } | null;
  /** Where a confirmation would be emailed (null = no address on file). */
  customer_email: string | null;
  emailed_at: string | null;
  email_to: string | null;
  email_error: string | null;
};

/** Something a visit can be booked on, for the Book a visit picker. */
export type BookTarget = {
  key: string;
  ticket_id: string | null;
  plan_id: string | null;
  /** "OGT-1234 · Lift alarm" or the plan's title. */
  label: string;
  /** Customer · site. */
  sub: string;
  customer_email: string | null;
  /** Who the ticket or plan is given to — booked by default. */
  assigned_to: string | null;
  kind: "ticket" | "maintenance";
};

/** Approved leave on the Schedule (only who, which day and which part). */
export type LeaveMark = { user_id: string; day: string; part: "day" | "am" | "pm" | "hours"; hours: number; name?: string };
