"use client";

import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, CalendarDays, Check, Copy, Download, FileText, Link2, Loader2, Lock, MessageSquare, Paperclip, Pencil, Play, Plus, RotateCcw, Send, Trash2, UserRound, X, CopyPlus, FileDiff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  addChecklistItem,
  addComment,
  createAttachmentUpload,
  deleteAttachment,
  deleteChecklistItem,
  deleteComment,
  deleteTask,
  editComment,
  saveAttachment,
  setDependency,
  taskCommentPeople,
  updateChecklistItem,
  updateTask,
} from "@/app/(app)/projects/actions";
import { CommentEditForm, CommentFileList, COMMENT_FILE_TYPES, FILES_ONLY, PendingFiles } from "@/components/comments/comment-files";
import { CommentNudge, RemindPicker, saveReminderAfterPost } from "@/components/comments/comment-nudge";
import { CommentReactions } from "@/components/comments/comment-reactions";
import { loadCommentFollowups, loadCommentReactions } from "@/app/(app)/my-tasks/nudge-actions";
import { nudgeableComment, type CommentFollowup, type CommentReaction } from "@/lib/nudges";
import { DetailHeader, OverflowMenu, StickyActions, type OverflowItem } from "@/components/detail/detail-shell";
import { UserAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { MentionBox, MentionText, keptMentions, type MentionPerson } from "@/components/ui/mention-box";
import { Textarea } from "@/components/ui/textarea";
import { describeChange, shortDate, WAITING_CLASS, waitingTone } from "@/lib/board";
import { MarkedBadge, MarkUpButton } from "@/components/markup/markup";
import { PendingTray } from "@/components/markup/pending-tray";
import { canMarkUp, isMarkedName } from "@/lib/markup";
import { createClient } from "@/lib/supabase/client";
import { cn, fullName } from "@/lib/utils";
import { ATTACHMENT_MAX_BYTES } from "@/lib/validation/projects";
import { prepareUpload } from "@/lib/offline/prepare-file";
import { uploadWithProgress } from "@/lib/offline/upload";
import type { BoardTask, TaskDetail } from "@/types/board";
import { BoardPermsOverride, useBoard } from "./board-context";
import { CopyTaskDialog } from "./copy-task-dialog";
import { DuplicateTaskDialog } from "./duplicate-task-dialog";
import { VariationDialog, VariationSection } from "./variations";
import { InsertTaskDialog } from "./insert-task-dialog";
import { DateCell, InternalSwitch, OwnerPicker, PriorityPicker, ProgressCell, RepeatPicker, StatusPicker } from "./cells";
import { LayoutTemplate } from "lucide-react";
import { useSaveAsTemplate } from "@/components/templates/save-as-template";

function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(iso));
}

function Section({ id, title, children, action }: { id?: string; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section id={id} className="grid scroll-mt-16 gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] items-center gap-2">
      <span className="text-sm text-muted-foreground">{label}</span>
      <div className="flex min-w-0 items-center">{children}</div>
    </div>
  );
}

/** Text that saves when you leave the field. */
function AutoSaveText({
  value,
  onSave,
  disabled,
  placeholder,
  label,
  multiline,
  className,
}: {
  value: string;
  onSave: (v: string) => Promise<void>;
  disabled?: boolean;
  placeholder?: string;
  label: string;
  multiline?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value;
  const commit = async () => {
    if (draft === null || draft === value) return setDraft(null);
    await onSave(draft);
    setDraft(null);
  };
  if (multiline)
    return (
      <Textarea
        aria-label={label}
        value={shown}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        className={className}
      />
    );
  return (
    <Input
      aria-label={label}
      value={shown}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className={className}
    />
  );
}

function DrawerBody({ task }: { task: BoardTask }) {
  const { board, perms: realPerms, patchTask, labelsById, openTask, byId, loadTaskDetail, tasks: allTasks, moveTask } = useBoard();
  // Opens as a view; people who can edit tap Edit to change the task. Status, checklist ticks
  // and comments still work in view mode — they're the everyday actions.
  const [editMode, setEditMode] = useState(false);
  const perms = useMemo(
    () => ({
      ...realPerms,
      canEdit: realPerms.canEdit && editMode,
      canManage: realPerms.canManage && editMode,
      canComment: realPerms.canComment ?? realPerms.canEdit,
    }),
    [realPerms, editMode],
  );
  const groupTasks = allTasks.filter((t) => t.group_id === task.group_id);
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [people, setPeople] = useState<MentionPerson[]>([]);
  const [tagged, setTagged] = useState<MentionPerson[]>([]);
  const [commentFiles, setCommentFiles] = useState<File[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [sendingComment, setSendingComment] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [remindDays, setRemindDays] = useState(0);
  const [followups, setFollowups] = useState<Record<string, CommentFollowup>>({});
  const [reactions, setReactions] = useState<Record<string, CommentReaction[]>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const commentFileInput = useRef<HTMLInputElement>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [variationOpen, setVariationOpen] = useState(false);
  const [insert, setInsert] = useState<"above" | "below" | null>(null);
  const [checkItem, setCheckItem] = useState("");
  const [uploading, setUploading] = useState<string | null>(null);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [pending, start] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const { confirm, dialog } = useConfirm();

  const load = useCallback(async () => {
    const res = await loadTaskDetail(task.id);
    if (res.ok) {
      setDetail(res.data ?? null);
      setError(null);
      setNowMs(Date.now());
      // Nudges and reminders on the comments (database update 0060; none before it).
      const ids = (res.data?.comments ?? []).map((c) => c.id);
      const [f, r] = ids.length ? await Promise.all([loadCommentFollowups(ids), loadCommentReactions(ids)]) : [null, null];
      setFollowups(f?.ok ? (f.data ?? {}) : {});
      setReactions(r?.ok ? (r.data ?? {}) : {});
    } else setError(res.error);
  }, [task.id, loadTaskDetail]);

  // People who can be tagged with @ in the comments (only those who can open the task).
  useEffect(() => {
    let alive = true;
    taskCommentPeople(task.id)
      .then((list) => alive && setPeople(list))
      .catch(() => {
        /* offline or before database update 0052: no tagging */
      });
    return () => {
      alive = false;
    };
  }, [task.id]);

  // Reload details when the task changes on the board (e.g. someone else edited it).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetching data from the server
    void load();
  }, [load, task.updated_at, task.comment_count, task.checklist_total, task.checklist_done, task.attachment_count]);

  // The Nudge button goes on my latest comment while nobody has answered it.
  const nudgeable = detail ? nudgeableComment(detail.comments, perms.meId, reactions) : null;

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) toast.error(res.error ?? "Something went wrong");
      else {
        after?.();
        await load();
      }
    });

  const saveField = async (patch: { description?: string | null; internal_notes?: string | null; title?: string }) => {
    const res = await updateTask(task.id, patch);
    if (!res.ok) toast.error(res.error);
    else await load();
  };

  /** One file to the project's storage, recorded on the task (or on a comment). */
  async function uploadOne(file: File, commentId: string | null) {
    const { blob, name, type } = await prepareUpload(file);
    const video = type.startsWith("video/");
    const ticket = await createAttachmentUpload({ taskId: task.id, fileName: name, size: blob.size, contentType: type });
    if (!ticket.ok || !ticket.data) throw new Error(ticket.ok ? "Upload failed" : ticket.error);
    try {
      // With progress, and plenty of time for a video on site signal.
      await uploadWithProgress(
        ticket.data.signedUrl,
        blob,
        (loaded) => setProgress(`${Math.min(99, Math.round((loaded / blob.size) * 100))}%`),
        type,
        video ? 30 * 60_000 : 120_000,
      );
    } catch (e) {
      throw new Error((e as Error).message.startsWith("The file") ? (e as Error).message : "Upload failed. Check your connection and try again.");
    } finally {
      setProgress(null);
    }
    const saved = await saveAttachment({ taskId: task.id, path: ticket.data.path, fileName: name, size: blob.size, contentType: type, commentId });
    if (!saved.ok) throw new Error(saved.error);
  }

  async function sendComment() {
    if (!comment.trim() && !commentFiles.length) return;
    setSendingComment(true);
    const mentions = keptMentions(comment, tagged);
    const res = await addComment({ task_id: task.id, body: comment.trim() || FILES_ONLY, ...(mentions.length ? { mentions } : {}) });
    if (!res.ok) {
      setSendingComment(false);
      return void toast.error(res.error);
    }
    let allSent = true;
    for (const f of commentFiles) {
      try {
        await uploadOne(f, res.data!.id);
      } catch (e) {
        allSent = false;
        toast.error((e as Error).message);
      }
    }
    await saveReminderAfterPost(res.data!.id, remindDays);
    setSendingComment(false);
    setComment("");
    setTagged([]);
    setCommentFiles([]);
    setRemindDays(0);
    if (!allSent) toast.error("Some files didn't attach — open the comment and try again with a better signal.");
    await load();
  }

  /** Saves an edited comment, then uploads any files added to it. */
  async function saveEdit(commentId: string, body: string, mentions: string[], newFiles: File[]) {
    const res = await editComment({ id: commentId, body, mentions });
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    let allSent = true;
    for (const f of newFiles) {
      try {
        await uploadOne(f, commentId);
      } catch (e) {
        allSent = false;
        toast.error((e as Error).message);
      }
    }
    await load();
    if (!allSent) return false;
    setEditing(null);
    return true;
  }

  async function removeCommentFile(file: { id: string; file_name: string }) {
    if (!(await confirm(`Remove ${file.file_name}?`, { body: "It's taken off this comment and deleted. The comment stays.", confirmLabel: "Remove" }))) return false;
    const res = await deleteAttachment(file.id);
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    await load();
    return true;
  }

  /** Uploads the files; resolves with the ones that didn't go (so trying again never sends one twice). */
  async function upload(files: File[]): Promise<File[]> {
    const failed: File[] = [];
    if (!files.length) return failed;
    for (const file of files) {
      if (file.size > ATTACHMENT_MAX_BYTES) {
        toast.error(`${file.name} is larger than 25 MB.`);
        continue;
      }
      setUploading(file.name);
      try {
        const ticket = await createAttachmentUpload({ taskId: task.id, fileName: file.name, size: file.size, contentType: file.type });
        if (!ticket.ok || !ticket.data) throw new Error(ticket.ok ? "Upload failed" : ticket.error);
        const { error: upErr } = await createClient()
          .storage.from("project-files")
          .uploadToSignedUrl(ticket.data.path, ticket.data.token, file, { contentType: file.type || "application/octet-stream" });
        if (upErr) throw new Error("Upload failed. Check your connection and try again.");
        const saved = await saveAttachment({ taskId: task.id, path: ticket.data.path, fileName: file.name, size: file.size, contentType: file.type });
        if (!saved.ok) throw new Error(saved.error);
      } catch (e) {
        failed.push(file);
        toast.error((e as Error).message);
      }
    }
    setUploading(null);
    await load();
    return failed;
  }

  const group = board.groups.find((g) => g.id === task.group_id);
  const otherTasks = board.tasks.filter((t) => t.id !== task.id && !task.blocked_by.includes(t.id));
  const lookup = {
    status: (id: string) => labelsById.get(id)?.name,
    group: (id: string) => board.groups.find((g) => g.id === id)?.name,
  };

  // The next action: Start → Done (→ Reopen) — the same status change as the board. Only people who can
  // change the project's tasks (managers; the database decides, as on My Tasks). Technicians comment.
  const statusLabel = task.status_id ? labelsById.get(task.status_id) : null;
  const isDone = !!task.completed_at || !!statusLabel?.is_done;
  const sortedLabels = [...board.labels].sort((a, b) => a.position - b.position);
  const doneLabel = sortedLabels.find((l) => l.is_done);
  const openLabel = sortedLabels.find((l) => !l.is_done);
  // "In progress" / "Working on it" / "Started" — never "Not started".
  const startLabel = sortedLabels.find((l) => !l.is_done && !/\bnot\b/i.test(l.name) && /progress|started|working|doing|on it/i.test(l.name));
  const canAct = realPerms.canEdit;
  const started = !!startLabel && task.status_id === startLabel.id;
  const setStatus = (id: string, extra?: Partial<BoardTask>) => void patchTask(task.id, { status_id: id, ...extra });
  const doneButton = doneLabel && (
    <Button key="done" variant={started || !startLabel ? "default" : "outline"} onClick={() => setStatus(doneLabel.id)} data-primary-action={started || !startLabel ? "" : undefined}>
      <Check aria-hidden /> Done
    </Button>
  );
  const primaryButton = !canAct ? null : isDone ? (
    openLabel && (
      <Button variant="outline" onClick={() => setStatus(openLabel.id, { progress: 0 })}>
        <RotateCcw aria-hidden /> Reopen
      </Button>
    )
  ) : startLabel && !started ? (
    <Button onClick={() => setStatus(startLabel.id)} data-primary-action>
      <Play aria-hidden /> Start
    </Button>
  ) : (
    doneButton
  );
  // Next to Start, Done is the second choice (a task can be finished straight away).
  const secondaryButton = canAct && !isDone && startLabel && !started ? doneButton : null;
  const editToggle = editMode ? (
    <Button size="sm" onClick={() => setEditMode(false)}>
      <Check aria-hidden /> Finish editing
    </Button>
  ) : (
    <Button variant="outline" size="sm" onClick={() => setEditMode(true)}>
      <Pencil aria-hidden /> Edit
    </Button>
  );
  const goComment = () => {
    const box = document.getElementById(`task-comments-${task.id}`);
    box?.scrollIntoView({ behavior: "smooth", block: "start" });
    box?.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
  };
  const reassign = () => {
    setEditMode(true);
    // The owner picker opens once Edit is on (next frame).
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLButtonElement>("[role=dialog] [data-detail-header] [data-owner-picker]")?.click()));
  };
  const siblingIndex = groupTasks.findIndex((t) => t.id === task.id);
  const asTemplate = useSaveAsTemplate();
  const overflow: OverflowItem[] = [
    { key: "above", label: "Insert task above", icon: ArrowUpToLine, onSelect: () => setInsert("above"), hidden: !realPerms.canEdit },
    { key: "below", label: "Insert task below", icon: ArrowDownToLine, onSelect: () => setInsert("below"), hidden: !realPerms.canEdit },
    { key: "up", label: "Move up", icon: ArrowUp, onSelect: () => void moveTask(task.id, task.group_id, groupTasks[siblingIndex - 1].id), hidden: !realPerms.canEdit || siblingIndex <= 0 },
    {
      key: "down",
      label: "Move down",
      icon: ArrowDown,
      onSelect: () => void moveTask(task.id, task.group_id, groupTasks[siblingIndex + 2]?.id ?? null),
      hidden: !realPerms.canEdit || siblingIndex === -1 || siblingIndex >= groupTasks.length - 1,
    },
    { key: "variation", label: "Client change → Variation", icon: FileDiff, onSelect: () => setVariationOpen(true), hidden: !realPerms.canManage },
    { key: "duplicate", label: "Duplicate", icon: CopyPlus, onSelect: () => setDuplicateOpen(true), hidden: !realPerms.canEdit },
    { key: "copy", label: "Copy to other projects", icon: Copy, onSelect: () => setCopyOpen(true), hidden: !realPerms.canEdit },
    { key: "template", label: "Save as template", icon: LayoutTemplate, onSelect: () => void asTemplate.open("task", task.id), hidden: !realPerms.canEdit },
    {
      key: "delete",
      label: "Delete task…",
      icon: Trash2,
      destructive: true,
      hidden: !realPerms.canManage,
      onSelect: async () => {
        if (
          !(await confirm(`Delete “${task.title}”?`, {
            body: "Its checklist, comments and files go too. An administrator can restore it from the Recycle bin for 30 days.",
          }))
        )
          return;
        const res = await deleteTask(task.id);
        if (!res.ok) toast.error(res.error);
        else {
          toast.success("Task deleted");
          openTask(null);
        }
      },
    },
  ];

  return (
    <BoardPermsOverride perms={perms}>
    <div className="flex-1 overflow-y-auto px-5 pb-10 pt-4 md:pt-6">
      <DetailHeader
        className="mb-5 pr-10 md:pr-12"
        toolbarClassName="md:mr-10 bg-card"
        stickyTop="md:-top-6"
        titleAs="h2"
        reference={
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: board.project.color }} aria-hidden />
            <span className="truncate">
              {board.project.name}
              {group ? ` · ${group.name}` : ""}
            </span>
          </span>
        }
        title={
          perms.canEdit ? (
            <AutoSaveText
              label="Task name"
              value={task.title}
              onSave={async (v) => {
                if (v.trim()) await patchTask(task.id, { title: v.trim() });
              }}
              className="h-auto border-transparent px-0 py-1 text-xl font-bold shadow-none hover:border-input focus-visible:px-2 md:text-xl"
            />
          ) : (
            <span className="text-xl">{task.title}</span>
          )
        }
        status={
          <>
            {/* Status changes don't need Edit. */}
            <BoardPermsOverride perms={realPerms}>
              <StatusPicker task={task} />
            </BoardPermsOverride>
            {editMode && <span className="text-xs text-muted-foreground">Editing — changes save as you go</span>}
          </>
        }
        meta={[
          { key: "owner", icon: UserRound, label: "Owners", value: <OwnerPicker task={task} withNames /> },
          { key: "due", icon: CalendarDays, label: "Due", value: <DateCell task={task} field="due_date" /> },
        ]}
        sections={[
          { id: `task-checklist-${task.id}`, label: "Checklist", count: detail?.checklist.length ?? null },
          { id: `task-files-${task.id}`, label: "Files", count: detail ? detail.attachments.filter((a) => !a.comment_id).length : null },
          { id: `task-comments-${task.id}`, label: "Comments", count: detail?.comments.length ?? null },
          { id: `task-history-${task.id}`, label: "History" },
        ]}
        actions={
          <>
            {primaryButton}
            {secondaryButton}
            {realPerms.canEdit && editToggle}
            <OverflowMenu items={overflow} />
          </>
        }
        mobileActions={realPerms.canEdit ? editToggle : undefined}
      />

      <div className="grid gap-7">
        {/* The rest of the fields (status, owners and due are in the header). */}
        <div className="grid gap-1.5">
          {perms.canEdit && (
            <Field label="Group">
              <select
                aria-label="Group"
                value={task.group_id}
                onChange={(e) => void patchTask(task.id, { group_id: e.target.value })}
                className="h-9 max-w-full cursor-pointer rounded-md bg-transparent pr-1 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={{ borderLeft: `4px solid ${group?.color ?? "transparent"}`, paddingLeft: 8 }}
              >
                {board.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Priority">
            <PriorityPicker task={task} />
          </Field>
          <Field label="Start">
            <DateCell task={task} field="start_date" />
          </Field>
          <Field label="Progress">
            <div className="w-48">
              <ProgressCell task={task} />
            </div>
          </Field>
          <Field label="Repeat">
            <RepeatPicker task={task} />
          </Field>
          <Field label="Who sees it">
            <InternalSwitch task={task} />
          </Field>
        </div>

        {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        {!detail && !error && (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Loading details…
          </p>
        )}

        {detail && (
          <>
            <VariationSection task={task} />

            <Section title="Description">
              {perms.canEdit ? (
                <AutoSaveText
                  multiline
                  label="Description"
                  value={detail.task.description ?? ""}
                  placeholder="Add details, measurements, instructions…"
                  onSave={(v) => saveField({ description: v || null })}
                  className="min-h-28"
                />
              ) : (
                <p className="whitespace-pre-wrap text-sm">{detail.task.description || <span className="text-muted-foreground">No description.</span>}</p>
              )}
            </Section>

            {/* Dependencies */}
            <Section title="Waiting for">
              {detail.blocked_by.length === 0 && <p className="text-sm text-muted-foreground">This task doesn&apos;t wait for any other task.</p>}
              <ul className="grid gap-1">
                {detail.blocked_by.map((d) => (
                  <li key={d.id} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                    {d.completed_at ? <Link2 className="size-4 text-success" aria-hidden /> : <Lock className={cn("size-4", WAITING_CLASS[waitingTone([d])])} aria-hidden />}
                    <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => openTask(d.id)}>
                      {d.title}
                    </button>
                    <span className="text-xs text-muted-foreground">{d.completed_at ? "Done" : d.due_date ? `Due ${shortDate(d.due_date)}` : "Open"}</span>
                    {perms.canManage && (
                      <Button variant="ghost" size="icon" aria-label={`Stop waiting for ${d.title}`}
                        onClick={async () => {
                          if (await confirm(`Stop waiting for “${d.title}”?`, { body: "The link between the two tasks is removed (the tasks stay).", confirmLabel: "Remove link" }))
                            run(() => setDependency(task.id, d.id, false));
                        }}
                      >
                        <X />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {perms.canManage && otherTasks.length > 0 && (
                <NativeSelect
                  aria-label="Add a task this one waits for"
                  value=""
                  onChange={(e) => e.target.value && run(() => setDependency(task.id, e.target.value, true))}
                >
                  <option value="">+ Add a task this one waits for…</option>
                  {otherTasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </NativeSelect>
              )}
              {detail.blocking.length > 0 && (
                <p className="text-sm text-muted-foreground">
                  Other tasks waiting for this one: {detail.blocking.map((b) => byId.get(b.id)?.title ?? b.title).join(", ")}
                </p>
              )}
            </Section>

            {/* Checklist */}
            <Section id={`task-checklist-${task.id}`} title={`Checklist${detail.checklist.length ? ` (${detail.checklist.filter((c) => c.is_done).length}/${detail.checklist.length})` : ""}`}>
              {detail.checklist.length === 0 && !perms.canEdit && <p className="text-sm text-muted-foreground">No checklist items.</p>}
              <ul className="grid gap-1">
                {detail.checklist.map((c) => (
                  <li key={c.id} className="group flex items-center gap-1">
                    <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-accent">
                      <input
                        type="checkbox"
                        checked={c.is_done}
                        disabled={!realPerms.canEdit || pending}
                        onChange={(e) => run(() => updateChecklistItem(c.id, { is_done: e.target.checked }))}
                        className="size-5 accent-[var(--primary)]"
                      />
                      <span className={cn("text-sm", c.is_done && "text-muted-foreground line-through")}>{c.title}</span>
                    </label>
                    {perms.canEdit && (
                      <Button variant="ghost" size="icon" aria-label={`Remove ${c.title}`} onClick={async () => {
                          if (await confirm(`Remove the step “${c.title}”?`, { confirmLabel: "Remove" })) run(() => deleteChecklistItem(c.id));
                        }}
                      >
                        <X />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {perms.canEdit && (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (checkItem.trim()) run(() => addChecklistItem({ task_id: task.id, title: checkItem }), () => setCheckItem(""));
                  }}
                >
                  <Input value={checkItem} onChange={(e) => setCheckItem(e.target.value)} placeholder="Add an item" aria-label="New checklist item" maxLength={300} />
                  <Button type="submit" variant="outline" size="icon" aria-label="Add item" disabled={!checkItem.trim() || pending}>
                    <Plus />
                  </Button>
                </form>
              )}
            </Section>

            {/* Files */}
            <Section
              id={`task-files-${task.id}`}
              title="Files"
              action={
                perms.canEdit && (
                  <>
                    <input
                      ref={fileInput}
                      type="file"
                      multiple
                      className="sr-only"
                      tabIndex={-1}
                      aria-label="Choose files to attach"
                      id={`files-${task.id}`}
                      onChange={(e) => {
                        // Shown first, so a photo can be marked up before it's added (Prompt 17).
                        const picked = Array.from(e.target.files ?? []);
                        e.target.value = "";
                        setPendingFiles((fs) => [...fs, ...picked].slice(0, 20));
                      }}
                    />
                    <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={!!uploading}>
                      {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <Paperclip aria-hidden />}
                      {uploading ? "Uploading…" : "Add files"}
                    </Button>
                  </>
                )
              }
            >
              {perms.canEdit && (
                <PendingTray
                  files={pendingFiles}
                  onChange={setPendingFiles}
                  sending={!!uploading}
                  max={20}
                  onSend={async () => {
                    const left = await upload(pendingFiles);
                    setPendingFiles(left);
                  }}
                />
              )}
              {detail.attachments.filter((a) => !a.comment_id).length === 0 && !pendingFiles.length && <p className="text-sm text-muted-foreground">No files yet.</p>}
              <ul className="grid gap-1">
                {detail.attachments.filter((a) => !a.comment_id).map((a) => (
                  <li key={a.id} className="flex items-center gap-2 rounded-lg border px-3 py-1">
                    <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <a href={`/api/attachments/${a.id}`} target="_blank" rel="noopener" className="min-w-0 flex-1 truncate py-2 text-sm text-primary hover:underline">
                      {a.file_name}
                    </a>
                    {isMarkedName(a.file_name) && <MarkedBadge className="shrink-0" />}
                    {/* A new marked copy on this task; the original stays. */}
                    {perms.canEdit && canMarkUp(a.mime_type, a.file_name) && (
                      <MarkUpButton
                        source={{ url: `/api/attachments/${a.id}`, name: a.file_name }}
                        className="shrink-0"
                        onMarked={async (m) => {
                          if (!(await upload([m])).length) toast.success("Marked copy added — the original is kept.");
                        }}
                      />
                    )}
                    <span className="hidden text-xs text-muted-foreground sm:inline">{a.size_bytes ? `${Math.max(1, Math.round(a.size_bytes / 1024))} KB` : ""}</span>
                    {/* A real link, opened straight from the tap: iPhones block windows opened after a wait. */}
                    <Button asChild variant="ghost" size="icon">
                      <a href={`/api/attachments/${a.id}?download=1`} target="_blank" rel="noopener" aria-label={`Download ${a.file_name}`}>
                        <Download />
                      </a>
                    </Button>
                    {(perms.canManage || a.uploaded_by === perms.meId) && (editMode || !realPerms.canEdit) && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${a.file_name}`}
                        onClick={async () => {
                          if (await confirm(`Delete ${a.file_name}?`)) run(() => deleteAttachment(a.id));
                        }}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Section>

            {/* Internal notes */}
            {!perms.canEdit && detail.task.internal_notes?.trim() && (
              <Section title="Internal notes">
                <p className="whitespace-pre-wrap break-words text-sm">{detail.task.internal_notes}</p>
              </Section>
            )}
            {perms.canEdit && (
              <Section title="Internal notes">
                <AutoSaveText
                  multiline
                  label="Internal notes"
                  value={detail.task.internal_notes ?? ""}
                  placeholder="Notes for the team. Hidden from client exports."
                  onSave={(v) => saveField({ internal_notes: v || null })}
                  className="min-h-20"
                />
              </Section>
            )}

            {/* Comments */}
            <Section id={`task-comments-${task.id}`} title={`Comments${detail.comments.length ? ` (${detail.comments.length})` : ""}`}>
              <ul className="grid gap-3">
                {detail.comments.map((c) => {
                  const files = detail.attachments.filter((a) => a.comment_id === c.id);
                  const canNudge = nudgeable?.id === c.id && editing !== c.id;
                  return (
                  <li key={c.id} className="flex gap-3">
                    <UserAvatar person={c.author} src={board.members.find((m) => m.user_id === c.author_id)?.avatar_src} size={32} />
                    <div className="min-w-0 flex-1 rounded-xl bg-muted/60 px-3 py-2">
                      <p className="flex items-center gap-2 text-sm">
                        <span className="font-semibold">{fullName(c.author)}</span>
                        <span className="text-xs text-muted-foreground">{timeAgo(c.created_at)}</span>
                        {c.edited_at && <span className="text-xs text-muted-foreground">· edited</span>}
                        {editing !== c.id && (
                          <span className="ml-auto flex items-center">
                            {c.author_id === perms.meId && (
                              <button
                                type="button"
                                aria-label="Edit comment"
                                className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                                onClick={() => setEditing(c.id)}
                              >
                                <Pencil className="size-4" aria-hidden />
                              </button>
                            )}
                            {(c.author_id === perms.meId || perms.role === "admin") && (
                              <button
                                type="button"
                                aria-label="Delete comment"
                                className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-destructive"
                                onClick={async () => {
                                  const ok = await confirm(
                                    "Delete this comment?",
                                    files.length ? { body: `Its ${files.length === 1 ? "attached file is" : `${files.length} attached files are`} deleted too.`, confirmLabel: "Delete" } : undefined,
                                  );
                                  if (ok) run(() => deleteComment(c.id));
                                }}
                              >
                                <Trash2 className="size-4" aria-hidden />
                              </button>
                            )}
                          </span>
                        )}
                      </p>
                      {editing === c.id ? (
                        <CommentEditForm
                          body={c.body}
                          mentions={c.mentions ?? []}
                          people={people}
                          files={files}
                          href={(id) => `/api/attachments/${id}`}
                          maxLength={8000}
                          onRemoveFile={removeCommentFile}
                          onSave={(body, mentions, added) => saveEdit(c.id, body, mentions, added)}
                          onCancel={() => setEditing(null)}
                        />
                      ) : (
                        <>
                          {c.body !== FILES_ONLY && <MentionText text={c.body} people={people} />}
                          <CommentFileList
                            files={files}
                            href={(id) => `/api/attachments/${id}`}
                            onMarked={perms.canComment ?? perms.canEdit ? (m) => (setCommentFiles((fs) => [...fs, m].slice(0, 10)), toast.success("Marked copy added to your comment — send it to save.")) : undefined}
                          />
                        </>
                      )}
                      {editing === c.id && progress && <p className="mt-1 text-xs text-muted-foreground">Uploading… {progress}</p>}
                      {editing !== c.id && (
                        <CommentReactions
                          commentId={c.id}
                          kind="task"
                          reactions={reactions[c.id]}
                          meId={perms.meId}
                          canReact={!!(perms.canComment ?? perms.canEdit)}
                          onChanged={() => void load()}
                        />
                      )}
                      <CommentNudge commentId={c.id} followup={followups[c.id]} canNudge={canNudge} nowMs={nowMs} onChanged={() => void load()} />
                    </div>
                  </li>
                  );
                })}
              </ul>
              {perms.canComment ?? perms.canEdit ? (
                <form
                  className="grid gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendComment();
                  }}
                >
                  <PendingFiles files={commentFiles} onRemove={(i) => setCommentFiles((fs) => fs.filter((_, j) => j !== i))} onChange={setCommentFiles} />
                  <div className="flex items-end gap-2">
                    <input
                      ref={commentFileInput}
                      type="file"
                      multiple
                      accept={COMMENT_FILE_TYPES}
                      className="sr-only"
                      tabIndex={-1}
                      aria-label="Choose photos or files to attach"
                      onChange={(e) => {
                        // Read the files now: clearing the box below empties the list.
                        const picked = Array.from(e.target.files ?? []);
                        setCommentFiles((fs) => [...fs, ...picked].slice(0, 10));
                        e.target.value = "";
                      }}
                    />
                    <Button type="button" variant="outline" size="icon" aria-label="Attach photos or files" disabled={sendingComment} onClick={() => commentFileInput.current?.click()}>
                      <Paperclip />
                    </Button>
                    <MentionBox
                      value={comment}
                      onValueChange={setComment}
                      people={people}
                      onPick={(p) => setTagged((t) => (t.some((x) => x.id === p.id) ? t : [...t, p]))}
                      placement="above"
                      placeholder={people.length ? "Write a comment… type @ to tag someone" : "Write a comment"}
                      aria-label="Write a comment"
                      className="min-h-11"
                      rows={2}
                      maxLength={8000}
                    />
                    <Button type="submit" size={progress ? "default" : "icon"} aria-label="Send comment" disabled={(!comment.trim() && !commentFiles.length) || sendingComment}>
                      {sendingComment ? <Loader2 className="animate-spin" /> : <Send />}
                      {progress}
                    </Button>
                  </div>
                  {(comment.trim() || remindDays > 0) && <RemindPicker value={remindDays} onChange={setRemindDays} disabled={sendingComment} />}
                </form>
              ) : (
                detail.comments.length === 0 && <p className="text-sm text-muted-foreground">No comments.</p>
              )}
            </Section>

            {/* History: who changed what (kept even if the task is deleted and restored) */}
            <Section id={`task-history-${task.id}`} title="History">
              <ul className="grid gap-2 text-sm">
                {detail.activity.map((a) => (
                  <li key={a.id} className="text-muted-foreground">
                    <span className="font-medium text-foreground">{a.actor_id ? fullName(a.actor) : "System"}</span>{" "}
                    {a.action === "task.created"
                      ? "created this task"
                      : a.action === "task.restored"
                        ? "restored this task from the recycle bin"
                        : a.action === "task.variation"
                          ? `created variation ${String((a.changes as Record<string, unknown>).variation ?? "")} (client change)`
                        : a.action === "task.assigned"
                          ? `assigned ${String((a.changes as Record<string, unknown>).person ?? "someone")}`
                          : a.action === "task.unassigned"
                            ? `removed ${String((a.changes as Record<string, unknown>).person ?? "someone")}`
                            : Object.entries(a.changes)
                                .filter(([, change]) => Array.isArray(change))
                                .map(([field, change]) => describeChange(field, change, lookup))
                                .join(", ")}{" "}
                    · {timeAgo(a.created_at)}
                  </li>
                ))}
                {detail.activity.length === 0 && <li className="text-muted-foreground">No changes yet.</li>}
              </ul>
            </Section>

          </>
        )}
      </div>
      {/* Phones: the next actions stay at the bottom of the panel. */}
      <StickyActions inSheet label="Task actions" className="-bottom-10">
        {primaryButton}
        {(realPerms.canComment ?? realPerms.canEdit) && (
          <Button variant={canAct ? "outline" : "default"} onClick={goComment} data-primary-action={canAct ? undefined : ""}>
            <MessageSquare aria-hidden /> Comment
          </Button>
        )}
        {realPerms.canEdit && (
          <Button variant="outline" onClick={reassign}>
            <UserRound aria-hidden /> Reassign
          </Button>
        )}
      </StickyActions>
      {insert && <InsertTaskDialog anchor={task} where={insert} onClose={() => setInsert(null)} />}
      {perms.canManage && variationOpen && <VariationDialog source={task} onClose={() => setVariationOpen(false)} />}
      {perms.canEdit && duplicateOpen && <DuplicateTaskDialog task={task} open onClose={() => setDuplicateOpen(false)} />}
      {perms.canEdit && (
        <CopyTaskDialog task={task} groupName={board.groups.find((g) => g.id === task.group_id)?.name ?? ""} open={copyOpen} onClose={() => setCopyOpen(false)} />
      )}
      {dialog}
      {asTemplate.element}
    </div>
    </BoardPermsOverride>
  );
}

export function TaskDrawer() {
  const { openTaskId, byId, openTask } = useBoard();
  const task = openTaskId ? byId.get(openTaskId) : undefined;
  return (
    <Sheet open={!!task} onOpenChange={(o) => !o && openTask(null)}>
      {task && (
        <SheetContent
          title={task.title}
          description="Task details"
          onOpenAutoFocus={(e) => {
            // Keep focus on the panel itself rather than jumping into the first field.
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
        >
          <DrawerBody key={task.id} task={task} />
        </SheetContent>
      )}
    </Sheet>
  );
}
