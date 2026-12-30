import type { Priority } from "./board";

export type GeneralStatus = "not_started" | "working" | "waiting" | "done";

// Labels and colours live in lib/status.ts (one place for every status).
export { GENERAL_STATUSES } from "@/lib/status";

export type ChecklistItem = { text: string; done: boolean };

export type GeneralTaskPerson = { id: string; first_name: string | null; last_name: string | null; email: string | null; avatar_url?: string | null };

/** A task not linked to any project (database update 0026). */
export type GeneralTask = {
  id: string;
  title: string;
  description: string | null;
  status: GeneralStatus;
  priority: Priority;
  due_date: string | null;
  checklist: ChecklistItem[];
  completed_at: string | null;
  created_at: string;
  created_by: string | null;
  creator_name: string;
  client: { id: string; name: string } | null;
  assignees: GeneralTaskPerson[];
  comment_count: number;
};

export type GeneralCommentFile = { id: string; comment_id: string; file_name: string; mime_type: string | null; uploaded_by: string | null; created_at: string };
export type GeneralTaskComment = {
  id: string;
  body: string;
  created_at: string;
  author_id: string | null;
  author_name: string;
  mentions?: string[];
  /** When the author last changed the text (database update 0053). */
  edited_at?: string | null;
  files: GeneralCommentFile[];
};
