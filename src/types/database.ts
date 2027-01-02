/**
 * Database types for the Supabase client.
 *
 * Hand-maintained for the tables used so far. Once your Supabase project exists
 * you can regenerate the full file with:
 *   npx supabase gen types typescript --project-id <your-project-ref> > src/types/database.ts
 */
export type VisitMode = "onsite" | "remote";
export type RemoteMethod = "phone" | "remote_desktop" | "email" | "other";
export type VisitLogKind = "travel" | "onsite" | "pause" | "remote";

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type AppRole = "admin" | "manager" | "technician" | "basic";
export type TicketStatus = "new" | "assigned" | "in_progress" | "waiting" | "resolved" | "closed";
export type TicketPriority = "low" | "normal" | "high" | "urgent";
export type UserStatus = "pending" | "active" | "deactivated";

export type TenderImportResult = { row_no: number; action: "new" | "updated" | "unchanged" | "cancelled" | "error"; reference: string | null; title: string | null; tender_id: string | null; changes: Json; message: string | null };

type Table<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Profile = {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  role: AppRole;
  status: UserStatus;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
  /** Database update 0075 (missing before it: staff). */
  account_kind?: "staff" | "tender_only" | "external";
};

export type Invite = {
  id: string;
  email: string;
  role: AppRole;
  invited_by: string | null;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};

export type AppSettings = {
  id: boolean;
  company_name: string;
  basic_can_post_chat: boolean;
  daily_update_weekdays: number[];
  timezone: string;
  updated_at: string;
  /** Daily update reminder (database update 0023). */
  daily_reminder_enabled?: boolean;
  daily_reminder_time?: string; // "16:30:00"
  daily_reminder_sent_on?: string | null;
  reminder_checked_at?: string | null;
  /** When unread important messages are sent again (database update 0027). */
  message_repeat_from?: string; // "07:00:00"
  message_repeat_to?: string;
  message_repeat_weekdays_only?: boolean;
  message_repeat_days?: number;
};

import type { Client, ColumnKind, CustomColumn, Priority, StatusLabel } from "./board";

export type GroupRow = { id: string; project_id: string; name: string; color: string; position: number; collapsed: boolean; created_at: string };
export type RepeatRule = "daily" | "weekdays" | "weekly" | "fortnightly" | "monthly" | "quarterly" | "yearly";
export type TaskRow = {
  id: string;
  project_id: string;
  group_id: string;
  title: string;
  description: string | null;
  status_id: string | null;
  priority: Priority;
  start_date: string | null;
  due_date: string | null;
  progress: number;
  position: number;
  custom_values: Json;
  internal_notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  repeat_rule: RepeatRule | null;
  repeat_until: string | null;
  repeated_from: string | null;
  is_internal: boolean;
  /** Database update 0055. */
  managers_only?: boolean;
};
export type MaterialRequestRow = {
  id: string;
  project_id: string;
  number: number;
  requested_by: string;
  status: "requested" | "ordered" | "partly_delivered" | "delivered" | "rejected" | "cancelled";
  needed_by: string | null;
  urgent: boolean;
  delivery_note: string | null;
  supplier: string | null;
  po_number: string | null;
  expected_date: string | null;
  reject_reason: string | null;
  copied_from: string | null;
  ordered_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
};
export type MaterialItemRow = { id: string; request_id: string; position: number; name: string; quantity: number; unit: string; note: string | null; delivered_qty: number; product_id: string | null; delivery_id?: string | null; suggested_source?: "supplier" | "stores" | null; suggested_supplier?: string | null };
export type ProductRow = { id: string; name: string; unit: string; category: string | null; code: string | null; active: boolean; created_by: string | null; created_at: string; updated_at: string };
export type MaterialPhotoRow = { id: string; request_id: string; project_id: string; storage_path: string; width: number | null; height: number | null; size_bytes: number | null; uploaded_by: string | null; created_at: string };
export type MaterialCommentRow = { id: string; request_id: string; author_id: string; body: string; created_at: string };
export type ChecklistRow = { id: string; task_id: string; title: string; is_done: boolean; position: number; created_at: string };
export type CommentRow = { id: string; task_id: string; author_id: string; body: string; created_at: string; edited_at: string | null; mentions?: string[] };
export type AttachmentRow = {
  id: string;
  task_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  uploaded_by: string | null;
  created_at: string;
  /** Set when the file belongs to a comment (database update 0049). */
  comment_id?: string | null;
};

export type ProjectRow = {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  client_id: string | null;
  status: "active" | "on_hold" | "completed" | "archived";
  start_date: string | null;
  end_date: string | null;
  color: string;
  is_template: boolean;
  hidden_columns: string[];
  created_by: string | null;
  created_at: string;
  updated_at: string;
  /** Database update 0044. */
  budget_hours?: number | null;
};

/** Clients' CRM details (database update 0076). Missing before it is run. */
export type CrmCustomerColumns = {
  account_type: "client" | "prospect" | "authority" | "developer" | "contractor" | "supplier" | "partner" | null;
  status: "active" | "dormant" | "archived";
  owner_id: string | null;
  tags: string[];
  source: "referral" | "website" | "tender" | "repeat" | "walk_in" | "portal" | "import" | "other" | null;
  parent_id: string | null;
  vat_no: string | null;
  email: string | null;
  website: string | null;
  merged_into_id: string | null;
  merged_at: string | null;
};
/** Contacts' CRM details (database update 0076). */
export type CrmContactColumns = {
  job_title: string | null;
  role: "decision_maker" | "technical" | "finance" | "site" | "procurement" | "other" | null;
  mobile: string | null;
  is_primary: boolean;
  is_billing: boolean;
  preferred_channel: "email" | "phone" | "whatsapp" | "portal" | null;
  marketing_consent: boolean;
  consent_at: string | null;
  consent_source: "verbal" | "written" | "email" | "portal" | "form" | null;
  archived_at: string | null;
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<Profile, Partial<Profile> & { id: string; email: string }>;
      // Access rights (database update 0075).
      access_teams: Table<
        { id: string; name: string; description: string | null; created_by: string | null; created_at: string; archived_at: string | null },
        { id?: string; name: string; description?: string | null; created_by?: string | null; archived_at?: string | null }
      >;
      access_team_members: Table<
        { team_id: string; user_id: string; added_by: string | null; added_at: string; expires_at: string | null },
        { team_id: string; user_id: string; added_by?: string | null; expires_at?: string | null }
      >;
      access_grants: Table<
        {
          id: string;
          user_id: string | null;
          team_id: string | null;
          permission: string;
          scope_type: string;
          scope_id: string;
          max_value: number | null;
          expires_at: string | null;
          reason: string;
          request_id: string | null;
          granted_by: string | null;
          granted_at: string;
          revoked_at: string | null;
          revoked_by: string | null;
          revoke_reason: string | null;
          reminded_at: string | null;
          expired_noted_at: string | null;
        },
        {
          user_id?: string | null;
          team_id?: string | null;
          permission: string;
          scope_type: string;
          scope_id: string;
          max_value?: number | null;
          expires_at?: string | null;
          reason: string;
          request_id?: string | null;
          revoked_at?: string | null;
          revoked_by?: string | null;
          revoke_reason?: string | null;
        }
      >;
      access_requests: Table<
        {
          id: string;
          requested_by: string;
          for_user: string | null;
          for_team: string | null;
          permissions: string[];
          scope_type: string;
          scope_id: string;
          max_value: number | null;
          expires_at: string | null;
          reason: string;
          status: "pending" | "approved" | "rejected" | "withdrawn";
          decided_by: string | null;
          decided_at: string | null;
          decision_note: string | null;
          created_at: string;
        },
        {
          id?: string;
          requested_by: string;
          for_user?: string | null;
          for_team?: string | null;
          permissions: string[];
          scope_type: string;
          scope_id: string;
          max_value?: number | null;
          expires_at?: string | null;
          reason: string;
          status?: "pending" | "approved" | "rejected" | "withdrawn";
        }
      >;
      invites: Table<Invite, Partial<Invite> & { email: string }>;
      app_settings: Table<AppSettings>;
      job_secrets: Table<{ name: string; token: string }>;
      material_request_documents: Table<
        {
          id: string;
          request_id: string;
          project_id: string;
          kind: "delivery_note" | "invoice" | "other";
          storage_path: string;
          file_name: string;
          mime_type: string | null;
          size_bytes: number | null;
          uploaded_by: string | null;
          created_at: string;
          delivery_id: string | null;
        },
        { id: string; request_id: string; project_id: string; kind?: "delivery_note" | "invoice" | "other"; storage_path: string; file_name: string; mime_type?: string | null; size_bytes?: number | null; uploaded_by?: string; delivery_id?: string | null }
      >;
      audit_log: Table<{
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
        changes: Json;
      }>;
      deleted_tasks: Table<{
        task_id: string;
        project_id: string;
        project_name: string | null;
        title: string;
        deleted_at: string;
        deleted_by: string | null;
        deleted_by_name: string | null;
        snapshot: Json;
        restored_at: string | null;
        restored_by: string | null;
      }>;
      general_tasks: Table<
        {
          id: string;
          title: string;
          description: string | null;
          client_id: string | null;
          status: "not_started" | "working" | "waiting" | "done";
          priority: Priority;
          due_date: string | null;
          checklist: Json;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          completed_at: string | null;
        },
        { id?: string; title: string; description?: string | null; client_id?: string | null; due_date?: string | null; priority?: Priority; created_by?: string; checklist?: Json }
      >;
      templates: Table<
        {
          id: string;
          kind: "project" | "task" | "ticket" | "daily_update" | "material_request";
          scope: "personal" | "company";
          owner_id: string;
          name: string;
          note: string | null;
          body: Json;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
          updated_by: string | null;
        },
        { id?: string; kind: "project" | "task" | "ticket" | "daily_update" | "material_request"; scope: "personal" | "company"; owner_id: string; name: string; note?: string | null; body: Json; archived_at?: string | null }
      >;
      general_task_assignees: Table<{ task_id: string; user_id: string; added_at: string }, { task_id: string; user_id: string }>;
      comment_reactions: Table<
        { id: string; task_comment_id: string | null; general_comment_id: string | null; user_id: string; emoji: string; created_at: string },
        { task_comment_id?: string; general_comment_id?: string; user_id: string; emoji: string }
      >;
      comment_followups: Table<{
        id: string;
        task_comment_id: string | null;
        general_comment_id: string | null;
        author_id: string;
        remind_at: string | null;
        auto_sent_at: string | null;
        nudged_at: string | null;
        nudge_count: number;
        done_at: string | null;
        created_at: string;
      }>;
      general_task_comments: Table<{ id: string; task_id: string; author_id: string | null; body: string; created_at: string; mentions?: string[]; edited_at?: string | null }, { task_id: string; body: string; author_id?: string; mentions?: string[] }>;
      general_task_comment_files: Table<
        { id: string; comment_id: string; task_id: string; storage_path: string; file_name: string; mime_type: string | null; size_bytes: number | null; uploaded_by: string | null; created_at: string },
        { comment_id: string; task_id: string; storage_path: string; file_name: string; mime_type?: string | null; size_bytes?: number | null; uploaded_by?: string }
      >;
      announcements: Table<{
        id: string;
        title: string;
        body: string;
        remind_every_hours: number | null;
        created_by: string | null;
        created_at: string;
        repeat_from?: string;
        repeat_to?: string;
        repeat_weekdays_only?: boolean;
        repeat_days?: number;
      }>;
      announcement_recipients: Table<{ announcement_id: string; user_id: string; read_at: string | null; last_sent_at: string; times_sent: number }>;
      projects: Table<ProjectRow, Partial<ProjectRow> & { name: string }>;
      project_members: Table<{ project_id: string; user_id: string; added_by: string | null; added_at: string }>;
      clients: Table<Client & { created_by: string | null }, Partial<Client & { created_by: string | null }> & { name: string }>;
      groups: Table<GroupRow, Partial<GroupRow> & { project_id: string; name: string }>;
      tasks: Table<TaskRow, Partial<TaskRow> & { project_id: string; group_id: string; title: string }>;
      material_requests: Table<MaterialRequestRow, Partial<MaterialRequestRow> & { id: string; project_id: string }>;
      products: Table<ProductRow, Partial<ProductRow> & { name: string }>;
      material_request_items: Table<MaterialItemRow, Partial<MaterialItemRow> & { request_id: string; name: string; quantity: number }>;
      material_deliveries: Table<{
        id: string;
        request_id: string;
        number: number;
        source: "supplier" | "stores";
        supplier: string | null;
        po_number: string | null;
        expected_date: string | null;
        status: "waiting" | "ordered" | "picked" | "partly_delivered" | "delivered" | "cancelled";
        ordered_at: string | null;
        delivered_at: string | null;
        received_by: string | null;
        received_at: string | null;
        created_at: string;
      }>;
      material_request_photos: Table<MaterialPhotoRow, Partial<MaterialPhotoRow> & { id: string; request_id: string; project_id: string; storage_path: string }>;
      material_request_comments: Table<MaterialCommentRow, Partial<MaterialCommentRow> & { request_id: string; body: string }>;
      status_labels: Table<StatusLabel, Partial<StatusLabel> & { project_id: string; name: string; color: string }>;
      project_columns: Table<CustomColumn, Partial<CustomColumn> & { project_id: string; name: string; kind: ColumnKind }>;
      task_assignees: Table<{ task_id: string; user_id: string; assigned_by: string | null; assigned_at: string }>;
      task_dependencies: Table<{ task_id: string; depends_on_task_id: string; created_at: string }>;
      task_checklist_items: Table<ChecklistRow, Partial<ChecklistRow> & { task_id: string; title: string }>;
      comments: Table<CommentRow, Partial<CommentRow> & { task_id: string; body: string }>;
      milestones: Table<
        { id: string; project_id: string; title: string; description: string | null; date: string; color: string; created_by: string | null; created_at: string },
        { project_id: string; title: string; date: string; color?: string; description?: string | null; created_by?: string | null }
      >;
      share_links: Table<
        {
          id: string;
          project_id: string;
          token: string;
          label: string | null;
          hide_owners: boolean;
          hide_internal_notes: boolean;
          expires_at: string | null;
          revoked_at: string | null;
          last_viewed_at: string | null;
          created_by: string | null;
          created_at: string;
        },
        {
          project_id: string;
          label?: string | null;
          hide_owners?: boolean;
          hide_internal_notes?: boolean;
          expires_at?: string | null;
          revoked_at?: string | null;
          created_by?: string | null;
        }
      >;
      daily_updates: Table<
        {
          id: string;
          /** null = an other job (not a project). */
          project_id: string | null;
          author_id: string;
          work_date: string;
          work_done: string;
          hours: number | null;
          issues: string | null;
          client_ref: string | null;
          job_name: string | null;
          job_location: string | null;
          ticket_id: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          project_id: string | null;
          work_done: string;
          author_id?: string;
          work_date?: string;
          hours?: number | null;
          issues?: string | null;
          client_ref?: string | null;
          job_name?: string | null;
          job_location?: string | null;
          ticket_id?: string | null;
        }
      >;
      daily_update_photos: Table<
        {
          id: string;
          daily_update_id: string;
          project_id: string | null;
          storage_path: string;
          width: number | null;
          height: number | null;
          size_bytes: number | null;
          caption: string | null;
          uploaded_by: string | null;
          created_at: string;
        },
        {
          id?: string;
          daily_update_id: string;
          project_id: string | null;
          storage_path: string;
          width?: number | null;
          height?: number | null;
          size_bytes?: number | null;
          caption?: string | null;
          uploaded_by?: string | null;
        }
      >;
      daily_update_files: Table<
        {
          id: string;
          daily_update_id: string;
          project_id: string | null;
          storage_path: string;
          file_name: string;
          mime_type: string | null;
          size_bytes: number | null;
          uploaded_by: string | null;
          created_at: string;
        },
        {
          id?: string;
          daily_update_id: string;
          project_id: string | null;
          storage_path: string;
          file_name: string;
          mime_type?: string | null;
          size_bytes?: number | null;
          uploaded_by?: string | null;
        }
      >;
      channels: Table<
        { id: string; type: "project" | "management" | "general" | "direct"; project_id: string | null; name: string; description: string | null; archived: boolean; created_by: string | null; created_at: string; dm_user_a: string | null; dm_user_b: string | null },
        { type: "management" | "general"; name: string; description?: string | null; created_by?: string | null; archived?: boolean }
      >;
      channel_members: Table<{ channel_id: string; user_id: string; last_read_at: string; muted: boolean }, { channel_id: string; user_id?: string; last_read_at?: string; muted?: boolean }>;
      messages: Table<
        {
          id: string;
          channel_id: string;
          author_id: string;
          parent_id: string | null;
          task_id: string | null;
          body: string;
          mentions: string[];
          edited_at: string | null;
          deleted_at: string | null;
          created_at: string;
        },
        { channel_id: string; body: string; author_id?: string; parent_id?: string | null; task_id?: string | null; mentions?: string[] }
      >;
      message_attachments: Table<{ id: string; message_id: string; storage_path: string; file_name: string; mime_type: string | null; size_bytes: number | null; width: number | null; height: number | null; created_at: string }>;
      message_reactions: Table<{ message_id: string; user_id: string; emoji: string; created_at: string }, { message_id: string; emoji: string; user_id?: string }>;
      notifications: Table<
        {
          id: string;
          user_id: string;
          type: string;
          title: string;
          body: string | null;
          link: string | null;
          project_id: string | null;
          task_id: string | null;
          actor_id: string | null;
          read_at: string | null;
          pushed_at: string | null;
          created_at: string;
          files?: number;
          /** Files (not photos) on a daily update (0065). */
          docs?: number;
        },
        { user_id: string; type: string; title: string; body?: string | null; link?: string | null; project_id?: string | null; task_id?: string | null; actor_id?: string | null }
      >;
      module_access: Table<
        { user_id: string; module: "aftersales" | "attendance" | "crm"; level: "agent" | "manager" | "viewer"; granted_by: string | null; granted_at: string },
        { user_id: string; module: "aftersales" | "attendance" | "crm"; level: "agent" | "manager" | "viewer"; granted_by?: string }
      >;
      as_customers: Table<
        { id: string; name: string; kind: "company" | "person"; phone: string | null; address: string | null; notes: string | null; client_id: string | null; portal_shared: boolean; created_by: string | null; created_at: string; updated_at: string } & CrmCustomerColumns,
        { id?: string; name: string; kind?: "company" | "person"; phone?: string | null; address?: string | null; notes?: string | null; client_id?: string | null; portal_shared?: boolean; created_by?: string | null } & Partial<Omit<CrmCustomerColumns, "merged_into_id" | "merged_at">>
      >;
      as_contacts: Table<
        { id: string; customer_id: string; name: string; email: string | null; phone: string | null; created_at: string } & CrmContactColumns,
        { id?: string; customer_id: string; name?: string; email?: string | null; phone?: string | null } & Partial<Omit<CrmContactColumns, "consent_at">>
      >;
      // CRM base (database update 0076)
      as_site_contacts: Table<
        { site_id: string; contact_id: string; role: string; note: string | null; created_by: string | null; created_at: string },
        { site_id: string; contact_id: string; role?: string; note?: string | null; created_by?: string | null }
      >;
      crm_categories: Table<
        { id: string; name: string; position: number; owner_id: string | null; team_id: string | null; backup_id: string | null; approver_id: string | null; archived_at: string | null; created_at: string; updated_at: string },
        { id: string; name: string; position?: number; owner_id?: string | null; team_id?: string | null; backup_id?: string | null; approver_id?: string | null; archived_at?: string | null }
      >;
      crm_activities: Table<
        {
          id: string;
          kind: "note" | "call" | "email" | "meeting" | "site_visit" | "follow_up";
          customer_id: string;
          contact_id: string | null;
          site_id: string | null;
          subject: string;
          body: string | null;
          occurred_at: string;
          due_at: string | null;
          assigned_to: string | null;
          done_at: string | null;
          done_by: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          kind: "note" | "call" | "email" | "meeting" | "site_visit" | "follow_up";
          customer_id: string;
          subject: string;
          contact_id?: string | null;
          site_id?: string | null;
          body?: string | null;
          occurred_at?: string;
          due_at?: string | null;
          assigned_to?: string | null;
          done_at?: string | null;
          created_by?: string | null;
        }
      >;
      crm_not_duplicates: Table<{ a: string; b: string; marked_by: string | null; marked_at: string }, { a: string; b: string }>;
      crm_merges: Table<
        {
          id: string;
          keep_id: string;
          merged_id: string;
          reason: string;
          moved: Json;
          keep_before: Json;
          merged_before: Json;
          merged_by: string | null;
          merged_at: string;
          undone_at: string | null;
          undone_by: string | null;
          undo_reason: string | null;
        },
        never
      >;
      // Opportunities and the pipeline (database update 0077)
      crm_opportunities: Table<
        {
          id: string;
          number: number;
          title: string;
          category_id: string | null;
          source: string | null;
          stage: "lead" | "enquiry" | "survey" | "quote" | "negotiation" | "won" | "lost";
          customer_id: string | null;
          site_id: string | null;
          contact_id: string | null;
          prospect_name: string | null;
          prospect_contact: string | null;
          prospect_phone: string | null;
          prospect_email: string | null;
          owner_id: string | null;
          team_id: string | null;
          probability: number;
          expected_close: string | null;
          next_action: string | null;
          next_action_at: string | null;
          published_estimate: number | string | null;
          outcome_reason: string | null;
          outcome_note: string | null;
          closed_at: string | null;
          closed_by: string | null;
          notes: string | null;
          project_id: string | null;
          ticket_id: string | null;
          converted_at: string | null;
          converted_by: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          title: string;
          category_id?: string | null;
          source?: string | null;
          stage?: "lead" | "enquiry" | "survey" | "quote" | "negotiation" | "won" | "lost";
          customer_id?: string | null;
          site_id?: string | null;
          contact_id?: string | null;
          prospect_name?: string | null;
          prospect_contact?: string | null;
          prospect_phone?: string | null;
          prospect_email?: string | null;
          owner_id?: string | null;
          team_id?: string | null;
          probability?: number;
          expected_close?: string | null;
          next_action?: string | null;
          next_action_at?: string | null;
          published_estimate?: number | null;
          outcome_reason?: string | null;
          outcome_note?: string | null;
          notes?: string | null;
          created_by?: string | null;
        }
      >;
      crm_opportunity_pricing: Table<
        {
          opportunity_id: string;
          value: number | string | null;
          cost: number | string | null;
          margin: number | string | null;
          discount_pct: number | string;
          approval: "not_needed" | "requested" | "approved" | "rejected";
          approval_note: string | null;
          approved_by: string | null;
          approved_at: string | null;
          updated_by: string | null;
          updated_at: string;
        },
        {
          opportunity_id: string;
          value?: number | null;
          cost?: number | null;
          discount_pct?: number;
          approval?: "not_needed" | "requested" | "approved" | "rejected";
          approval_note?: string | null;
        }
      >;
      crm_opportunity_events: Table<
        {
          id: string;
          opportunity_id: string;
          kind: "created" | "stage" | "won" | "lost" | "reopened" | "owner" | "converted";
          from_stage: string | null;
          to_stage: string | null;
          note: string | null;
          detail: Json;
          created_by: string | null;
          created_at: string;
        },
        never
      >;
      tenders: Table<
        {
          id: string; number: number; source: string; reference: string; ref_key: string; authority: string | null; customer_id: string | null;
          project_id: string | null; title: string; category_id: string | null; published_estimate: number | null; published_on: string | null;
          clarification_deadline: string | null; submission_deadline: string | null; url: string | null; documents: Json; fit_score: number | null;
          fit_reason: string | null; status: "new" | "watch" | "accepted" | "rejected" | "submitted" | "won" | "lost" | "no_bid"; reject_reason: string | null;
          decision_note: string | null; decided_by: string | null; decided_at: string | null; cancelled_at: string | null; owner_id: string | null;
          backup_id: string | null; approver_id: string | null; team_id: string | null; opportunity_id: string | null; changed_fields: Json;
          changed_at: string | null; update_count: number; created_by: string | null; created_at: string; updated_at: string; maint_plan_id?: string | null;
        },
        {
          source?: string; reference: string; authority?: string | null; customer_id?: string | null; project_id?: string | null; title: string;
          category_id?: string | null; published_estimate?: number | null; published_on?: string | null; clarification_deadline?: string | null;
          submission_deadline?: string | null; url?: string | null; documents?: Json; fit_score?: number | null; fit_reason?: string | null;
          owner_id?: string | null; backup_id?: string | null; approver_id?: string | null; team_id?: string | null; created_by: string;
        }
      >;
      tender_people: Table<{ tender_id: string; user_id: string; role: "lead" | "member" | "reviewer"; added_by: string | null; added_at: string }, { tender_id: string; user_id: string; role?: "lead" | "member" | "reviewer"; added_by: string }>;
      tender_watchers: Table<{ tender_id: string; user_id: string; created_at: string }, { tender_id: string; user_id: string }>;
      tender_contacts: Table<
        { id: string; tender_id: string; name: string; organisation: string | null; role: string | null; email: string | null; phone: string | null; note: string | null; created_by: string | null; created_at: string },
        { tender_id: string; name: string; organisation?: string | null; role?: string | null; email?: string | null; phone?: string | null; note?: string | null; created_by: string }
      >;
      tender_tasks: Table<
        { id: string; tender_id: string; kind: string; title: string; position: number; due_at: string | null; assignee_id: string | null; done_at: string | null; done_by: string | null; created_by: string | null; created_at: string; updated_at: string },
        { tender_id: string; kind?: string; title: string; position?: number; due_at?: string | null; assignee_id?: string | null; created_by: string }
      >;
      tender_files: Table<
        { id: string; tender_id: string; storage_path: string; file_name: string; mime_type: string | null; size_bytes: number | null; uploaded_by: string | null; uploaded_at: string; visibility?: string; message_id?: string | null },
        { tender_id: string; storage_path: string; file_name: string; mime_type?: string | null; size_bytes?: number | null; uploaded_by: string; visibility?: string; message_id?: string | null }
      >;
      tender_notes: Table<{ id: string; tender_id: string; body: string; author_id: string | null; created_at: string }, { tender_id: string; body: string; author_id: string }>;
      // 24D (database update 0079)
      tender_messages: Table<
        { id: string; tender_id: string; body: string; visibility: string; mentions: string[]; author_id: string | null; from_note: string | null; created_at: string },
        { tender_id: string; body: string; visibility?: string; mentions?: string[]; author_id: string }
      >;
      tender_clarifications: Table<
        { id: string; tender_id: string; number: number; question: string; asked_at: string | null; answer: string | null; answered_at: string | null; deadline: string | null; owner_id: string | null; status: string; visibility: string; created_by: string | null; created_at: string; updated_at: string },
        { tender_id: string; question: string; answer?: string | null; deadline?: string | null; owner_id?: string | null; status?: string; visibility?: string }
      >;
      tender_checklist_templates: Table<
        { id: string; name: string; category_id: string | null; archived_at: string | null; created_by: string | null; created_at: string; updated_at: string },
        { name: string; category_id?: string | null; archived_at?: string | null }
      >;
      tender_checklist_template_items: Table<
        { id: string; template_id: string; position: number; title: string; kind: string; required: boolean; hint: string | null },
        { template_id: string; position?: number; title: string; kind?: string; required?: boolean; hint?: string | null }
      >;
      tender_checklist_items: Table<
        { id: string; tender_id: string; template_item_id: string | null; position: number; title: string; kind: string; required: boolean; hint: string | null; done_at: string | null; done_by: string | null; file_id: string | null; created_by: string | null; created_at: string },
        { tender_id: string; position?: number; title: string; kind?: string; required?: boolean; hint?: string | null }
      >;
      tender_submissions: Table<
        { tender_id: string; signed_off_by: string | null; signed_off_at: string | null; sign_off_note: string | null; submitted_by: string | null; submitted_at: string | null; receipt_reference: string | null; receipt_file_id: string | null; note: string | null; updated_at: string },
        never
      >;
      tender_outcomes: Table<
        { tender_id: string; outcome: string; reason: string; note: string | null; competitor: string | null; winning_price: number | null; lessons: string | null; recorded_by: string | null; recorded_at: string; updated_at: string },
        never
      >;
      tender_pricing: Table<
        { tender_id: string; bid_price: number | null; cost: number | null; margin: number | null; note: string | null; updated_by: string | null; updated_at: string },
        { tender_id: string; bid_price?: number | null; cost?: number | null; note?: string | null }
      >;
      tender_events: Table<{ id: string; tender_id: string; kind: string; detail: Json; actor_id: string | null; created_at: string }, never>;
      tender_imports: Table<
        { id: string; source: string; via: string; file_name: string | null; total: number; added: number; updated: number; unchanged: number; cancelled: number; errors: number; token_id: string | null; imported_by: string | null; created_at: string },
        never
      >;
      tender_import_tokens: Table<
        { id: string; name: string; token_hash: string; source: string; created_by: string | null; created_at: string; last_used_at: string | null; revoked_at: string | null; revoked_by: string | null },
        { name: string; token_hash: string; source?: string; created_by: string }
      >;
      as_sites: Table<
        { id: string; customer_id: string; name: string; address: string | null; handover_date: string | null; warranty_end: string | null; project_id: string | null; notes: string | null; created_at: string; updated_at: string; previous_customer_id?: string | null; owner_since?: string | null },
        { id?: string; customer_id: string; name: string; address?: string | null; handover_date?: string | null; warranty_end?: string | null; project_id?: string | null; notes?: string | null }
      >;
      as_categories: Table<{ id: string; name: string; position: number; active: boolean }, { id?: string; name: string; position?: number; active?: boolean }>;
      as_tickets: Table<
        {
          id: string;
          number: number;
          subject: string;
          status: TicketStatus;
          priority: TicketPriority;
          category_id: string | null;
          customer_id: string | null;
          contact_id: string | null;
          site_id: string | null;
          assigned_to: string | null;
          source: "email" | "portal" | "staff";
          created_by: string | null;
          created_at: string;
          updated_at: string;
          first_response_at: string | null;
          last_customer_at: string | null;
          last_staff_at: string | null;
          resolved_at: string | null;
          closed_at: string | null;
          resolved_emailed_at: string | null;
          gmail_thread_id: string | null;
          first_response_due: string | null;
          resolve_due: string | null;
          paused_minutes: number;
          paused_since: string | null;
          visit_at?: string | null;
          visit_until?: string | null;
          visit_grace_until?: string | null;
          sla_first_warned_at: string | null;
          sla_first_breached_at: string | null;
          sla_resolve_warned_at: string | null;
          sla_resolve_breached_at: string | null;
        },
        {
          id?: string;
          subject: string;
          gmail_thread_id?: string | null;
          status?: TicketStatus;
          priority?: TicketPriority;
          category_id?: string | null;
          customer_id?: string | null;
          contact_id?: string | null;
          site_id?: string | null;
          assigned_to?: string | null;
          source?: "email" | "portal" | "staff";
          created_by?: string | null;
        }
      >;
      as_messages: Table<
        {
          id: string;
          ticket_id: string;
          kind: "customer" | "reply" | "note" | "event";
          author_id: string | null;
          from_name: string | null;
          from_email: string | null;
          body: string;
          email_message_id: string | null;
          email_status: "pending" | "sent" | "failed" | null;
          gmail_id: string | null;
          email_to: string | null;
          email_error: string | null;
          created_at: string;
        },
        {
          id?: string;
          ticket_id: string;
          kind: "customer" | "reply" | "note" | "event";
          author_id?: string | null;
          from_name?: string | null;
          from_email?: string | null;
          body: string;
          email_message_id?: string | null;
          email_status?: "pending" | "sent" | "failed" | null;
          gmail_id?: string | null;
          email_to?: string | null;
          email_error?: string | null;
          created_at?: string;
        }
      >;
      ta_locations: Table<
        { id: string; name: string; project_id: string | null; lat: number; lng: number; radius_m: number; active: boolean; created_by: string | null; created_at: string },
        { id?: string; name: string; project_id?: string | null; lat: number; lng: number; radius_m?: number; active?: boolean }
      >;
      ta_punches: Table<
        {
          id: string; seq: number; user_id: string; kind: "in" | "out"; at: string; lat: number | null; lng: number | null; accuracy_m: number | null;
          location_id: string | null; location_name: string | null; distance_m: number | null; place: "on_site" | "away" | "no_location";
          project_id: string | null; note: string | null; source: "app" | "offline" | "manager"; client_ref: string | null; reminded_at: string | null;
          created_by: string | null; created_at: string; edited_by: string | null; edited_at: string | null; edit_reason: string | null; original_at: string | null;
          project_place: "at_project" | "away_from_project" | "no_project_location" | null; project_location_name: string | null; project_distance_m: number | null;
        },
        { user_id: string; kind: "in" | "out"; at?: string; source: "manager"; edit_reason: string; project_id?: string | null; note?: string | null },
        { at?: string; kind?: "in" | "out"; edit_reason?: string; project_id?: string | null; note?: string | null }
      >;
      ta_employees: Table<
        { user_id: string; employee_no: string | null; position: string | null; start_date: string | null; daily_hours: number; work_days: number[]; ot_multiplier: number; annual_leave_hours: number; updated_by: string | null; updated_at: string },
        { user_id: string; employee_no?: string | null; position?: string | null; start_date?: string | null; daily_hours?: number; work_days?: number[]; ot_multiplier?: number; annual_leave_hours?: number }
      >;
      ta_employee_private: Table<
        { user_id: string; id_card_no: string | null; hourly_cost: number | null; updated_by: string | null; updated_at: string },
        { user_id: string; id_card_no?: string | null; hourly_cost?: number | null }
      >;
      ta_leave_types: Table<
        { id: string; name: string; paid: boolean; deducts_annual: boolean; needs_certificate: boolean; color: string; position: number; active: boolean; created_at: string },
        { id?: string; name: string; paid?: boolean; deducts_annual?: boolean; needs_certificate?: boolean; color?: string; position?: number; active?: boolean }
      >;
      ta_settings: Table<
        { id: boolean; ot_after_daily_hours: number; ot_saturday: boolean; ot_sunday: boolean; ot_public_holidays: boolean; updated_by: string | null; updated_at: string },
        { id?: boolean; ot_after_daily_hours?: number; ot_saturday?: boolean; ot_sunday?: boolean; ot_public_holidays?: boolean; updated_by?: string | null }
      >;
      ta_leave_requests: Table<
        {
          id: string; user_id: string; type_id: string; start_date: string; end_date: string; unit: "day" | "half_am" | "half_pm" | "hours"; note: string | null;
          status: "pending" | "approved" | "partly_approved" | "rejected" | "cancelled"; requested_by: string | null; decided_by: string | null; decided_at: string | null;
          decision_note: string | null; certificate_path: string | null; certificate_name: string | null; created_at: string;
        },
        never
      >;
      ta_leave_days: Table<{ request_id: string; user_id: string; day: string; hours: number; status: "pending" | "approved" | "rejected" | "cancelled" }, never>;
      ta_leave_adjustments: Table<
        { id: string; user_id: string; year: number; hours: number; reason: string; created_by: string | null; created_at: string },
        { user_id: string; year: number; hours: number; reason: string; created_by: string }
      >;
      ta_days: Table<{ user_id: string; day: string; status: "working" | "absent" | "holiday"; note: string | null; approved_by: string | null; approved_at: string | null }, never>;
      ta_day_lines: Table<
        { id: string; user_id: string; day: string; kind: "project" | "ticket" | "other"; project_id: string | null; ticket_id: string | null; label: string | null; start_time: string; end_time: string; break_min: number; minutes: number; position: number },
        never
      >;
      ta_punch_requests: Table<
        { id: string; user_id: string; kind: "in" | "out"; at: string; reason: string; status: "pending" | "approved" | "rejected" | "cancelled"; decided_by: string | null; decided_at: string | null; decision_note: string | null; punch_id: string | null; created_at: string },
        never
      >;
      as_visits: Table<
        {
          id: string; ticket_id: string; number: number; status: "open" | "signed"; work_done: string | null; created_by: string | null; created_at: string; updated_at: string;
          customer_name: string | null; customer_signature_path: string | null; customer_absent_reason: string | null; technician_signature_path: string | null;
          technician_signed_by: string | null; signed_at: string | null; sign_lat: number | null; sign_lng: number | null; version: number; reopened_reason: string | null;
          report_file_id: string | null; emailed_at: string | null; email_to: string | null; email_error: string | null;
          mode?: VisitMode; remote_method?: RemoteMethod | null; remote_ref?: string | null;
        },
        { id?: string; ticket_id: string; created_by?: string; number?: number; mode?: VisitMode; remote_method?: RemoteMethod | null },
        { work_done?: string | null; remote_method?: RemoteMethod | null; remote_ref?: string | null; report_file_id?: string | null; emailed_at?: string | null; email_to?: string | null; email_error?: string | null }
      >;
      as_maint_plans: Table<
        {
          id: string; customer_id: string; site_id: string | null; project_id: string | null; kind: "visit" | "equipment" | "renewal"; title: string; notes: string | null;
          every_unit: "weeks" | "months" | "years" | null; every_count: number | null; next_due: string | null; remind_days: number; assigned_to: string | null;
          status: "active" | "paused" | "ended"; last_done: string | null; supplier: string | null; reference: string | null; notice_days: number | null;
          open_ticket_id: string | null; created_by: string | null; created_at: string; updated_at: string; auto_job?: boolean; reminded_due?: string | null; undated_since?: string | null; chased_at?: string | null;
        },
        {
          id?: string; customer_id: string; site_id?: string | null; project_id?: string | null; kind: "visit" | "equipment" | "renewal"; title: string; notes?: string | null;
          every_unit?: "weeks" | "months" | "years" | null; every_count?: number | null; next_due?: string | null; remind_days?: number; assigned_to?: string | null;
          status?: "active" | "paused" | "ended"; supplier?: string | null; reference?: string | null; notice_days?: number | null; created_by?: string | null; auto_job?: boolean;
        }
      >;
      as_maint_equipment: Table<
        {
          id: string; plan_id: string; location: string | null; kind: string; size: string | null; serial: string | null; manufactured: string | null;
          last_service: string | null; next_test: string | null; status: "active" | "replaced" | "removed"; notes: string | null; position: number; created_at: string;
        },
        {
          id?: string; plan_id: string; location?: string | null; kind: string; size?: string | null; serial?: string | null; manufactured?: string | null;
          last_service?: string | null; next_test?: string | null; status?: "active" | "replaced" | "removed"; notes?: string | null; position?: number;
        }
      >;
      as_maint_history: Table<
        { id: string; plan_id: string; done_on: string; due_was: string | null; done_by: string | null; notes: string | null; ticket_id: string | null; equipment: string[]; created_at: string },
        never
      >;
      as_visit_people: Table<{ visit_id: string; user_id: string; added_at: string }, never>;
      /** Database update 0066: booked visits on the Aftersales Schedule. */
      as_bookings: Table<
        {
          id: string; ticket_id: string | null; plan_id: string | null; starts_at: string; ends_at: string; mode: "onsite" | "remote"; note: string | null;
          status: "booked" | "done" | "cancelled"; visit_id: string | null; reminded_at: string | null; customer_emailed_at: string | null; email_to: string | null;
          email_error: string | null; created_by: string | null; created_at: string; updated_at: string;
        },
        { id?: string; ticket_id?: string | null; plan_id?: string | null; starts_at: string; ends_at: string; mode?: "onsite" | "remote"; note?: string | null; created_by: string },
        {
          ticket_id?: string | null; starts_at?: string; ends_at?: string; mode?: "onsite" | "remote"; note?: string | null; status?: "booked" | "done" | "cancelled"; visit_id?: string | null;
          customer_emailed_at?: string | null; email_to?: string | null; email_error?: string | null;
        }
      >;
      as_booking_people: Table<{ booking_id: string; user_id: string }>;
      as_visit_logs: Table<
        { id: string; visit_id: string; user_id: string; kind: VisitLogKind; started_at: string; ended_at: string | null; start_lat: number | null; start_lng: number | null; end_lat: number | null; end_lng: number | null; client_ref: string | null; manual?: boolean },
        never
      >;
      as_visit_materials: Table<
        { id: string; visit_id: string; description: string; quantity: number; unit: string | null; position: number; created_by: string | null; created_at: string },
        { id?: string; visit_id: string; description: string; quantity?: number; unit?: string | null; position?: number }
      >;
      as_files: Table<
        { id: string; ticket_id: string; message_id: string | null; storage_path: string; file_name: string; mime_type: string | null; size_bytes: number | null; uploaded_by: string | null; created_at: string; visit_id?: string | null; file_role?: "photo_before" | "photo_after" | "photo" | "report" | null },
        { id: string; ticket_id: string; message_id?: string | null; storage_path: string; file_name: string; mime_type?: string | null; size_bytes?: number | null; uploaded_by?: string | null; visit_id?: string | null; file_role?: "photo_before" | "photo_after" | "photo" | "report" | null }
      >;
      as_mail_settings: Table<{
        id: boolean;
        mailbox: string | null;
        refresh_token: string | null;
        access_token: string | null;
        access_expires_at: string | null;
        label_id: string | null;
        connected_at: string | null;
        connected_by: string | null;
        import_after: string | null;
        last_sync_at: string | null;
        sync_lock_at: string | null;
        imported_count: number;
        last_error: string | null;
        last_error_at: string | null;
        auto_ack: boolean;
        ack_text: string;
        signature: string;
        auto_resolved: boolean;
        resolved_text: string;
        updated_at: string;
      }>;
      as_sla_settings: Table<{
        id: boolean;
        work_start: string;
        work_end: string;
        work_days: number[];
        targets: Record<TicketPriority, { first: number; resolve: number }>;
        auto_close_days: number;
        updated_at: string;
      }>;
      as_holidays: Table<{ day: string; name: string }>;
      daily_update_comments: Table<
        { id: string; update_id: string; project_id: string | null; author_id: string | null; body: string; mentions: string[]; created_at: string; edited_at: string | null },
        { id?: string; update_id: string; project_id: string | null; author_id?: string; body: string; mentions?: string[] }
      >;
      banner_messages: Table<
        {
          id: string;
          body: string;
          link: string | null;
          tone: "info" | "reminder" | "urgent";
          starts_at: string;
          ends_at: string | null;
          paused: boolean;
          audience_type: "everyone" | "levels" | "projects" | "people";
          audience_roles: AppRole[];
          audience_projects: string[];
          audience_people: string[];
          position: number;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          body: string;
          link?: string | null;
          tone?: "info" | "reminder" | "urgent";
          starts_at?: string;
          ends_at?: string | null;
          paused?: boolean;
          audience_type?: "everyone" | "levels" | "projects" | "people";
          audience_roles?: AppRole[];
          audience_projects?: string[];
          audience_people?: string[];
          position?: number;
          created_by?: string;
        }
      >;
      notification_preferences: Table<
        { user_id: string; push_enabled: boolean; email_digest: boolean; types: Json; quiet_hours_from: string | null; quiet_hours_to: string | null; updated_at: string },
        { user_id?: string; push_enabled?: boolean; email_digest?: boolean; types?: Json; quiet_hours_from?: string | null; quiet_hours_to?: string | null }
      >;
      push_subscriptions: Table<
        { id: string; user_id: string; endpoint: string; p256dh: string; auth: string; user_agent: string | null; created_at: string; last_used_at: string | null },
        { endpoint: string; p256dh: string; auth: string; user_id?: string; user_agent?: string | null }
      >;
      personal_todos: Table<
        { id: string; user_id: string; title: string; due_date: string | null; done_at: string | null; position: number; created_at: string; updated_at: string },
        { title: string; user_id?: string; due_date?: string | null; done_at?: string | null; position?: number }
      >;
      personal_notes: Table<
        { id: string; user_id: string; title: string; body: string; color: string; pinned: boolean; created_at: string; updated_at: string },
        { user_id?: string; title?: string; body?: string; color?: string; pinned?: boolean }
      >;
      attachments: Table<AttachmentRow, Partial<AttachmentRow> & { task_id: string; storage_path: string; file_name: string }>;
    };
    Views: Record<string, never>;
    Functions: {
      get_project_board: { Args: { p_project: string }; Returns: Json };
      list_projects: { Args: { p_include_archived?: boolean; p_templates?: boolean }; Returns: Json };
      get_my_tasks: { Args: Record<string, never>; Returns: Json };
      get_shared_project: { Args: { p_token: string }; Returns: Json };
      get_daily_feed: {
        Args: {
          p_project?: string | null;
          p_from?: string | null;
          p_to?: string | null;
          p_author?: string | null;
          p_before_date?: string | null;
          p_before_created?: string | null;
          p_limit?: number;
        };
        Returns: Json;
      };
      get_project_photos: {
        Args: { p_project: string; p_from?: string | null; p_to?: string | null; p_before_created?: string | null; p_limit?: number };
        Returns: Json;
      };
      get_daily_status: { Args: { p_date: string }; Returns: Json };
      get_postable_projects: { Args: Record<string, never>; Returns: Json };
      list_my_channels: { Args: Record<string, never>; Returns: Json };
      create_due_notifications: { Args: Record<string, never>; Returns: number };
      queue_daily_update_reminders: { Args: { p_now?: string }; Returns: number };
      touch_last_seen: { Args: Record<string, never>; Returns: undefined };
      restore_task: { Args: { p_task: string }; Returns: string };
      create_variation: {
        Args: { p_project: string; p_source: string | null; p_title: string | null; p_reason: string | null; p_requested_by?: string | null; p_requested_on?: string | null };
        Returns: string;
      };
      receive_material_request: { Args: { p_id: string; p_deliveries: Json; p_note?: string | null }; Returns: string };
      split_material_request: { Args: { p_request: string; p_groups: Json }; Returns: undefined };
      update_material_delivery: { Args: { p_delivery: string; p_status: string; p_po?: string | null; p_expected?: string | null }; Returns: undefined };
      receive_material_delivery: { Args: { p_delivery: string; p_items: Json; p_note?: string | null }; Returns: string };
      material_suppliers: { Args: Record<string, never>; Returns: string[] };
      cleanup_audit: { Args: Record<string, never>; Returns: undefined };
      get_general_tasks: { Args: { p_all?: boolean }; Returns: Json };
      create_general_task_due_notifications: { Args: Record<string, never>; Returns: number };
      queue_announcement_reminders: { Args: { p_now?: string }; Returns: number };
      send_announcement: {
        Args: {
          p_title: string;
          p_body: string;
          p_user_ids: string[];
          p_remind_every_hours?: number | null;
          p_repeat_from?: string | null;
          p_repeat_to?: string | null;
          p_weekdays_only?: boolean | null;
          p_repeat_days?: number | null;
        };
        Returns: string;
      };
      mark_announcement_read: { Args: { p_id: string }; Returns: undefined };
      get_user_activity: { Args: Record<string, never>; Returns: Json };
      claim_push_batch: { Args: { p_limit?: number }; Returns: Json };
      claim_chat_push_batch: { Args: { p_limit?: number }; Returns: Json };
      get_channel_media: { Args: { p_channel: string; p_kind?: string; p_before?: string | null; p_limit?: number }; Returns: Json };
      copy_task_to_projects: { Args: { p_task: string; p_targets: Json }; Returns: Json };
      create_material_request: {
        Args: { p_id: string; p_project: string; p_needed_by: string | null; p_urgent: boolean; p_note: string; p_items: Json; p_copied_from: string | null };
        Returns: Json;
      };
      create_material_request_for_daily: {
        Args: { p_id: string; p_project: string; p_daily_update: string; p_needed_by: string | null; p_urgent: boolean; p_note: string; p_items: Json };
        Returns: Json;
      };
      get_material_requests: { Args: { p_project: string | null; p_open_only: boolean }; Returns: Json };
      get_material_request: { Args: { p_id: string }; Returns: Json };
      get_project_materials: { Args: { p_project: string }; Returns: Json };
      move_task: { Args: { p_task: string; p_group: string; p_before: string | null }; Returns: undefined };
      insert_task_at: { Args: { p_anchor: string; p_where: string; p_title: string; p_start: string | null; p_due: string | null; p_rewire: boolean }; Returns: string };
      get_material_report: { Args: { p_project: string; p_from: string | null; p_to: string | null }; Returns: Json };
      get_digest_recipients: { Args: Record<string, never>; Returns: Json };
      cleanup_old_data: { Args: Record<string, never>; Returns: undefined };
      get_unread_total: { Args: Record<string, never>; Returns: number };
      ta_punch: {
        Args: { p_kind: "in" | "out"; p_lat?: number | null; p_lng?: number | null; p_accuracy?: number | null; p_project?: string | null; p_note?: string | null; p_client_time?: string | null; p_client_ref?: string | null };
        Returns: Database["public"]["Tables"]["ta_punches"]["Row"];
      };
      ta_last_punches: { Args: Record<string, never>; Returns: Database["public"]["Tables"]["ta_punches"]["Row"][] };
      queue_attendance_reminders: { Args: Record<string, never>; Returns: number };
      my_id_card_no: { Args: Record<string, never>; Returns: string | null };
      ta_request_leave: { Args: { p_user: string; p_type: string; p_from: string; p_to: string; p_unit: string; p_hours: number | null; p_note: string | null; p_approve?: boolean }; Returns: string };
      ta_cancel_leave_days: { Args: { p_request: string; p_days: string[]; p_reason: string | null }; Returns: string };
      ta_change_leave: { Args: { p_request: string; p_type: string; p_from: string; p_to: string; p_unit: string; p_hours: number | null; p_reason: string | null }; Returns: string };
      ta_decide_leave: { Args: { p_request: string; p_approve: string[]; p_note: string | null }; Returns: string };
      ta_cancel_leave: { Args: { p_request: string }; Returns: undefined };
      ta_attach_certificate: { Args: { p_request: string; p_path: string; p_name: string }; Returns: undefined };
      ta_leave_balance: { Args: { p_user: string; p_year: number }; Returns: unknown };
      ta_on_leave: { Args: { p_day?: string | null }; Returns: { user_id: string; type_name: string; color: string; hours: number }[] };
      ta_approve_day: { Args: { p_user: string; p_day: string; p_status: string; p_lines: unknown; p_note: string | null; p_reason: string | null }; Returns: number };
      ta_reopen_day: { Args: { p_user: string; p_day: string; p_reason: string }; Returns: undefined };
      ta_request_punch_fix: { Args: { p_kind: string; p_at: string; p_reason: string }; Returns: string };
      ta_decide_punch_fix: { Args: { p_request: string; p_approve: boolean; p_note: string | null }; Returns: undefined };
      ta_cancel_punch_fix: { Args: { p_request: string }; Returns: undefined };
      as_visit_action: { Args: { p_visit: string; p_action: string; p_at: string | null; p_lat: number | null; p_lng: number | null; p_client_ref: string | null }; Returns: string };
      as_visit_add_time: { Args: { p_visit: string; p_start: string; p_end: string; p_client_ref: string | null }; Returns: string };
      as_visit_remove_time: { Args: { p_log: string }; Returns: undefined };
      as_finish_remote_visit: { Args: { p_visit: string; p_confirmed_by: string | null }; Returns: undefined };
      as_sign_visit: { Args: { p_visit: string; p_customer_name: string | null; p_customer_signature: string | null; p_absent_reason: string | null; p_technician_signature: string; p_lat: number | null; p_lng: number | null }; Returns: undefined };
      as_reopen_visit: { Args: { p_visit: string; p_reason: string }; Returns: undefined };
      as_maint_done: { Args: { p_plan: string; p_done_on: string | null; p_notes: string | null; p_equipment: string[] | null }; Returns: string | null };
      as_maint_create_job: { Args: { p_plan: string }; Returns: number };
      as_maint_list: { Args: Record<string, never>; Returns: Json };
      as_maint_report: { Args: { p_from: string; p_to: string }; Returns: Json };
      queue_maint_reminders: { Args: Record<string, never>; Returns: number };
      queue_booking_reminders: { Args: Record<string, never>; Returns: number };
      queue_visit_followups: { Args: Record<string, never>; Returns: number };
      resume_ticket_clocks: { Args: Record<string, never>; Returns: number };
      combine_client: { Args: { p_client: string; p_customer: string | null; p_add_contact: boolean }; Returns: string };
      uncombine_client: { Args: { p_client: string }; Returns: undefined };
      search_all: {
        Args: { p_q: string; p_limit?: number };
        Returns: { kind: "ticket" | "customer" | "site" | "contact" | "project" | "task" | "material"; id: string; title: string; subtitle: string | null; link: string; score: number }[];
      };
      customer_options: { Args: Record<string, never>; Returns: { id: string; name: string; kind: string; client_id: string | null }[] };
      customer_client: { Args: { p_customer: string }; Returns: string };
      add_customer: { Args: { p_name: string; p_kind?: string }; Returns: { customer_id: string; client_id: string }[] };
      as_project_options: { Args: Record<string, never>; Returns: { id: string; name: string; code: string | null; client_id: string | null; status: string }[] };
      as_site_sold: {
        Args: { p_site: string; p_customer: string | null; p_name: string | null; p_kind: string; p_email: string | null; p_phone: string | null; p_on: string | null };
        Returns: string;
      };
      as_booking_start: { Args: { p_booking: string }; Returns: { ticket_number: number; visit_id: string }[] };
      schedule_leave: { Args: { p_from: string; p_to: string }; Returns: { user_id: string; name: string; day: string; part: "day" | "am" | "pm" | "hours"; hours: number }[] };
      as_schedule_leave: { Args: { p_from: string; p_to: string }; Returns: { user_id: string; day: string; part: "day" | "am" | "pm" | "hours"; hours: number }[] };
      comment_nudge: { Args: { p_comment: string }; Returns: number };
      comment_set_reminder: { Args: { p_comment: string; p_days: number }; Returns: string | null };
      comment_stop_waiting: { Args: { p_comment: string }; Returns: undefined };
      my_waiting_comments: { Args: Record<string, never>; Returns: Json };
      queue_comment_reminders: { Args: Record<string, never>; Returns: number };
      as_visit_time: { Args: { p_user: string; p_day: string }; Returns: { ticket_id: string; ref: string; subject: string; visit_number: number; start_at: string; end_at: string; work_min: number; pause_min: number }[] };
      open_direct_chat: { Args: { p_user: string }; Returns: string };
      move_daily_update_to_project: { Args: { p_update: string; p_project: string }; Returns: undefined };
      daily_comment_people: { Args: { p_update: string }; Returns: { user_id: string; first_name: string; last_name: string; email: string }[] };
      task_comment_people: { Args: { p_task: string }; Returns: { user_id: string; first_name: string; last_name: string; email: string }[] };
      general_task_comment_people: { Args: { p_task: string }; Returns: { user_id: string; first_name: string; last_name: string; email: string }[] };
      portal_me: { Args: Record<string, never>; Returns: Json };
      portal_tickets: { Args: Record<string, never>; Returns: Json };
      portal_ticket: { Args: { p_number: number }; Returns: Json };
      portal_add_message: { Args: { p_number: number; p_body: string }; Returns: string };
      portal_open_ticket: { Args: { p_subject: string; p_body: string; p_site: string | null }; Returns: number };
      portal_ticket_id: { Args: { p_number: number }; Returns: string | null };
      portal_file_path: { Args: { p_file: string }; Returns: Json };
      queue_ticket_sla_alerts: { Args: Record<string, never>; Returns: number };
      aftersales_mail_status: { Args: Record<string, never>; Returns: Json };
      set_aftersales_mail_options: { Args: { p_auto_ack: boolean; p_ack_text: string; p_signature: string }; Returns: undefined };
      set_aftersales_resolved_email: { Args: { p_on: boolean; p_text: string }; Returns: undefined };
      module_members: { Args: { p_module: string }; Returns: { user_id: string; first_name: string; last_name: string; email: string; level: "agent" | "manager" | "viewer" }[] };
      my_banner_messages: { Args: Record<string, never>; Returns: Database["public"]["Tables"]["banner_messages"]["Row"][] };
      get_channel_messages: { Args: { p_channel: string; p_before?: string | null; p_limit?: number }; Returns: Json };
      get_channel_messages_since: { Args: { p_channel: string; p_since: string }; Returns: Json };
      get_message: { Args: { p_message: string }; Returns: Json };
      get_thread: { Args: { p_parent: string }; Returns: Json };
      get_channel_people: { Args: { p_channel: string }; Returns: Json };
      mark_channel_read: { Args: { p_channel: string }; Returns: undefined };
      send_chat_message: {
        Args: {
          p_id: string;
          p_channel: string;
          p_body: string;
          p_parent?: string | null;
          p_task?: string | null;
          p_mentions?: string[];
          p_attachments?: Json;
        };
        Returns: Json;
      };
      get_task_detail: { Args: { p_task: string }; Returns: Json };
      duplicate_project: {
        Args: { p_source: string; p_name: string; p_as_template?: boolean; p_start_date?: string | null; p_client_id?: string | null };
        Returns: string;
      };
      check_rate_limit: {
        Args: { p_key: string; p_max: number; p_window_seconds: number };
        Returns: boolean;
      };
      // Access rights (database update 0075).
      access_decide_request: {
        Args: { p_request: string; p_approve: boolean; p_note?: string | null; p_expires_at?: string | null; p_max_value?: number | null };
        Returns: string[];
      };
      access_can: { Args: { p_permission: string; p_ctx?: Record<string, unknown> }; Returns: boolean };
      access_expiry_run: { Args: Record<string, never>; Returns: { reminded: number; ended: number } };
      crm_timeline: {
        Args: { p_customer: string; p_before?: string | null; p_limit?: number };
        Returns: { at: string; kind: string; ref: string; title: string; detail: string | null; link: string; actor: string | null; due_at: string | null; done: boolean | null }[];
      };
      crm_duplicate_candidates: { Args: { p_limit?: number }; Returns: { a: string; a_name: string; b: string; b_name: string; score: number; reasons: string[] }[] };
      crm_data_quality: { Args: { p_limit?: number }; Returns: { kind: string; ref: string; title: string; detail: string | null; link: string }[] };
      crm_people: { Args: Record<string, never>; Returns: string[] };
      crm_convert_opportunity: {
        Args: { p_opp: string; p_site?: Json | null; p_project?: Json | null; p_ticket?: Json | null };
        Returns: { customer_id: string; site_id: string | null; project_id: string | null; ticket_id: string | null; made: Record<string, string> };
      };
      crm_discount_requests: { Args: Record<string, never>; Returns: string[] };
      crm_opportunity_export: { Args: { p_ids: string[]; p_pricing?: boolean }; Returns: string[] };
      crm_opportunity_rights: {
        Args: { p_ids: string[] };
        Returns: { id: string; edit: boolean; pricing_view: boolean; pricing_edit: boolean; approve: boolean; export: boolean }[];
      };
      tender_import_preview: { Args: { p_rows: Json; p_source?: string }; Returns: TenderImportResult[] };
      tender_import: { Args: { p_rows: Json; p_source?: string; p_via?: string; p_file?: string | null }; Returns: TenderImportResult[] };
      tender_import_token: { Args: { p_hash: string; p_rows: Json }; Returns: Json };
      tender_accept: { Args: { p_tender: string }; Returns: string };
      tender_reject: { Args: { p_tender: string; p_reason: string; p_note?: string | null }; Returns: undefined };
      tender_watch: { Args: { p_tender: string; p_on?: boolean }; Returns: undefined };
      tender_set_status: { Args: { p_tender: string; p_status: string; p_reason?: string | null; p_note?: string | null }; Returns: undefined };
      tender_task_done: { Args: { p_task: string; p_done?: boolean }; Returns: undefined };
      tender_file_download: { Args: { p_file: string }; Returns: { storage_path: string; file_name: string; mime_type: string | null }[] };
      tender_people_list: { Args: { p_tender: string }; Returns: { user_id: string; name: string; role: string; kind: string }[] };
      tender_assignable_people: { Args: { p_tender: string }; Returns: { id: string; name: string; kind: string }[] };
      tender_rights: {
        Args: { p_ids: string[] };
        Returns: { id: string; edit: boolean; assign: boolean; decide: boolean; submit: boolean; outcome: boolean; approve: boolean; download: boolean; pricing_view: boolean; pricing_edit: boolean; remove: boolean; watching: boolean; export?: boolean; internal?: boolean }[];
      };
      tender_inbox_rights: { Args: Record<string, never>; Returns: { admin: boolean; staff: boolean; create: boolean; export?: boolean } };
      // 24D (database update 0079)
      tender_checklist_apply: { Args: { p_tender: string; p_template?: string | null }; Returns: number };
      tender_checklist_tick: { Args: { p_item: string; p_done?: boolean; p_file?: string | null }; Returns: undefined };
      tender_sign_off: { Args: { p_tender: string; p_note?: string | null; p_on?: boolean }; Returns: undefined };
      tender_submit: { Args: { p_tender: string; p_reference: string; p_at?: string | null; p_note?: string | null; p_file?: string | null }; Returns: undefined };
      tender_record_outcome: {
        Args: { p_tender: string; p_outcome: string; p_reason: string; p_note?: string | null; p_competitor?: string | null; p_winning_price?: number | null; p_lessons?: string | null };
        Returns: undefined;
      };
      tender_convert: { Args: { p_tender: string; p_site?: Json | null; p_project?: Json | null; p_ticket?: Json | null; p_maintenance?: Json | null }; Returns: Json };
      tender_file_share: { Args: { p_file: string; p_visibility: string }; Returns: undefined };
      tender_message_people: { Args: { p_tender: string; p_visibility?: string }; Returns: { id: string; name: string; kind: string }[] };
      tender_export_log: { Args: { p_ids: string[]; p_format: string; p_what?: string }; Returns: { id: string; pricing: boolean; internal: boolean }[] };
      tender_decisions_waiting: { Args: Record<string, never>; Returns: string[] };
      tender_categories: { Args: Record<string, never>; Returns: { id: string; name: string; archived: boolean }[] };
      tender_deadline_run: { Args: Record<string, never>; Returns: number };
      crm_pipeline_rights: { Args: Record<string, never>; Returns: { crm: boolean; add: boolean; admin: boolean; export: boolean; pricing: boolean } };
      crm_merge_customers: { Args: { p_keep: string; p_merge: string; p_reason: string }; Returns: string };
      crm_unmerge_customers: { Args: { p_merge: string; p_reason: string }; Returns: undefined };
      // 25A (database update 0080)
      quote_create: { Args: { p_opportunity: string; p_title?: string | null; p_tender?: string | null; p_ticket?: string | null }; Returns: string };
      quote_create_for_client: {
        Args: { p_customer: string; p_title: string; p_site?: string | null; p_contact?: string | null; p_category?: string | null; p_ticket?: string | null };
        Returns: string;
      };
      quote_save: { Args: { p_revision: string; p_version: number; p_doc: unknown }; Returns: number };
      quote_new_revision: { Args: { p_quote: string; p_note?: string | null }; Returns: string };
      quote_set_status: { Args: { p_quote: string; p_status: string; p_note?: string | null }; Returns: undefined };
      quote_totals: { Args: { p_revision: string }; Returns: unknown };
      quote_summaries: {
        Args: { p_ids: string[] };
        Returns: { id: string; edit: boolean; pricing_view: boolean; pricing_edit: boolean; cost_view: boolean; sell_excl: number | null; sell_incl: number | null; manage?: boolean }[];
      };
      search_quotes: { Args: { p_q: string; p_limit?: number }; Returns: { kind: string; id: string; title: string; subtitle: string | null; link: string; score: number }[] };
      // 25B (database update 0081)
      quote_workflow: { Args: { p_revision: string }; Returns: unknown };
      quote_request_approval: { Args: { p_revision: string; p_version: number; p_note?: string | null }; Returns: string };
      quote_decide_approval: { Args: { p_approval: string; p_decision: string; p_note?: string | null }; Returns: undefined };
      quote_back_to_draft: { Args: { p_revision: string; p_note?: string | null }; Returns: undefined };
      quote_approvals_waiting: { Args: Record<string, never>; Returns: string[] };
      quote_pdf_doc: { Args: { p_revision: string }; Returns: unknown };
      quote_send_prepare: { Args: { p_revision: string }; Returns: unknown };
      quote_send_commit: {
        Args: {
          p_revision: string;
          p_hash: string;
          p_pdf_path: string;
          p_pdf_sha256: string;
          p_pdf_bytes: number;
          p_channel: string;
          p_name?: string | null;
          p_email?: string | null;
          p_message?: string | null;
          p_follow_up?: string | null;
        };
        Returns: unknown;
      };
      quote_share: { Args: { p_revision: string; p_channel: string; p_name?: string | null; p_email?: string | null; p_message?: string | null }; Returns: unknown };
      quote_send_email_result: { Args: { p_send: string; p_ok: boolean; p_error?: string | null }; Returns: undefined };
      quote_link_token: { Args: { p_revision: string }; Returns: string | null };
      quote_link_revoke: { Args: { p_revision: string }; Returns: undefined };
      quote_link_open: { Args: { p_token: string; p_count?: boolean }; Returns: unknown };
      // 0082: the client answers (start / confirm / void are for the service role only).
      quote_response_start: {
        Args: { p_token: string; p_kind: string; p_options: number[]; p_name: string; p_email_index: number; p_message?: string | null; p_ip?: string | null; p_user_agent?: string | null };
        Returns: unknown;
      };
      quote_response_confirm: { Args: { p_token: string; p_code_id: string; p_code: string; p_ip?: string | null; p_user_agent?: string | null }; Returns: unknown };
      quote_response_void: { Args: { p_code: string }; Returns: undefined };
      quote_responses_for: { Args: { p_quote: string }; Returns: unknown };
      // 0083: win, convert, milestones, variations.
      quote_win_convert: {
        Args: {
          p_quote: string;
          p_reason: string;
          p_note?: string | null;
          p_site?: unknown;
          p_project?: unknown;
          p_ticket?: unknown;
          p_link_project?: string | null;
          p_maintenance?: unknown;
          p_materials?: string[] | null;
        };
        Returns: unknown;
      };
      quote_contract_for: { Args: { p_quote: string }; Returns: unknown };
      quote_milestone_set: { Args: { p_milestone: string; p_status: string; p_invoice_ref?: string | null; p_note?: string | null }; Returns: undefined };
      quote_milestones_export: { Args: { p_contract: string }; Returns: unknown };
      quote_variation_create: { Args: { p_quote: string; p_title?: string | null }; Returns: string };
      project_material_drafts: { Args: { p_project: string }; Returns: unknown };
      material_draft_close: { Args: { p_draft: string; p_request?: string | null }; Returns: undefined };
      quote_link_file: { Args: { p_token: string; p_file?: string | null }; Returns: { storage_path: string; file_name: string }[] };
      quote_attachment_add: {
        Args: { p_revision: string; p_path: string; p_name: string; p_kind?: string; p_size?: number | null; p_visible?: boolean };
        Returns: string;
      };
      quote_attachment_update: { Args: { p_file: string; p_visible: boolean; p_kind?: string | null }; Returns: undefined };
      quote_attachment_remove: { Args: { p_file: string }; Returns: string | null };
      quote_attachment_download: { Args: { p_file: string }; Returns: { storage_path: string; file_name: string }[] };
      quote_record_reminder: { Args: { p_quote: string; p_channel: string; p_note?: string | null }; Returns: undefined };
      client_contacts: {
        Args: { p_ids?: string[] | null };
        Returns: { id: string; contact_name: string | null; contact_email: string | null; contact_phone: string | null; notes: string | null }[];
      };
    };
    Enums: {
      app_role: AppRole;
      user_status: UserStatus;
    };
    CompositeTypes: Record<string, never>;
  };
};
