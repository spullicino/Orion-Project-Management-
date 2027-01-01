"use client";

import { Briefcase, Building2, CalendarDays, CalendarPlus, Check, Flag, FolderKanban, Loader2, MessageSquare, Paperclip, Pencil, Play, Plus, RotateCcw, Search, Send, Trash2, UserRound, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  addGeneralTaskComment,
  createGeneralFileUpload,
  createGeneralTask,
  createProjectTaskQuick,
  deleteGeneralFile,
  deleteGeneralTask,
  deleteGeneralTaskComment,
  editGeneralTaskComment,
  saveGeneralFile,
  loadGeneralTaskComments,
  generalTaskCommentPeople,
  setGeneralTaskAssignees,
  updateGeneralTask,
} from "@/app/(app)/my-tasks/general-actions";
import { CommentEditForm, CommentFileList, COMMENT_FILE_TYPES, FILES_ONLY, PendingFiles } from "@/components/comments/comment-files";
import { CommentNudge, RemindPicker, saveReminderAfterPost } from "@/components/comments/comment-nudge";
import { CommentReactions } from "@/components/comments/comment-reactions";
import { loadCommentFollowups, loadCommentReactions } from "@/app/(app)/my-tasks/nudge-actions";
import { nudgeableComment, type CommentFollowup, type CommentReaction } from "@/lib/nudges";
import { DetailHeader, OverflowMenu, PersonChip, StickyActions, type OverflowItem } from "@/components/detail/detail-shell";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { MentionBox, MentionText, keptMentions, type MentionPerson } from "@/components/ui/mention-box";
import { Textarea } from "@/components/ui/textarea";
import { ROLE_LABEL } from "@/lib/auth/roles";
import { prepareUpload } from "@/lib/offline/prepare-file";
import { uploadWithProgress } from "@/lib/offline/upload";
import { PRIORITIES } from "@/lib/board";
import { cn, formatDate, fullName, readableTextOn } from "@/lib/utils";
import type { Priority } from "@/types/board";
import type { AppRole } from "@/types/database";
import { GENERAL_STATUSES, type ChecklistItem, type GeneralStatus, type GeneralTask, type GeneralTaskComment } from "@/types/general-tasks";

export type PickPerson = { id: string; name: string; role: AppRole };
export type PickClient = { id: string; name: string };
export type PickProject = { id: string; name: string; groups: { id: string; name: string }[]; memberIds: string[] };

const timeOf = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(iso));

function PeoplePicker({ people, value, onChange }: { people: PickPerson[]; value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const w = q.trim().toLowerCase();
    return w ? people.filter((p) => p.name.toLowerCase().includes(w)) : people;
  }, [people, q]);
  return (
    <div className="grid gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a colleague" aria-label="Find a colleague" className="pl-9" />
      </div>
      <ul className="grid max-h-56 gap-1 overflow-y-auto rounded-xl border p-1">
        {shown.map((p) => (
          <li key={p.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-accent">
              <input
                type="checkbox"
                className="size-5 accent-[var(--primary)]"
                checked={value.includes(p.id)}
                onChange={() => onChange(value.includes(p.id) ? value.filter((x) => x !== p.id) : [...value, p.id])}
              />
              <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{ROLE_LABEL[p.role]}</span>
            </label>
          </li>
        ))}
        {!shown.length && <li className="p-3 text-sm text-muted-foreground">Nobody matches.</li>}
      </ul>
    </div>
  );
}

/** Create (task = null) or open a general task — not linked to any project. */
export function GeneralTaskSheet({
  task,
  open,
  onClose,
  onChanged,
  me,
  people,
  clients,
  projects = [],
}: {
  task: GeneralTask | null;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
  me: { id: string; role: AppRole };
  people: PickPerson[];
  clients: PickClient[];
  projects?: PickProject[];
}) {
  const router = useRouter();
  const creating = !task;
  const isManagerPlus = me.role === "admin" || me.role === "manager";
  const canManage = creating ? isManagerPlus : me.role === "admin" || (task.created_by === me.id && isManagerPlus);
  const { confirm, dialog } = useConfirm();
  // An existing task opens as a view; managers tap Edit to change its details.
  const [editMode, setEditMode] = useState(false);
  const editable = canManage && (creating || editMode);
  // Adding or removing steps is an edit for managers; assignees can still add their own steps.
  const stepsEditable = editable || !canManage;

  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [clientId, setClientId] = useState(task?.client?.id ?? "");
  const [due, setDue] = useState(task?.due_date ?? "");
  const [priority, setPriority] = useState<Priority>(task?.priority ?? "medium");
  const [assignees, setAssignees] = useState<string[]>(task?.assignees.map((a) => a.id) ?? []);
  const [status, setStatus] = useState<GeneralStatus>(task?.status ?? "not_started");
  const [checklist, setChecklist] = useState<ChecklistItem[]>(task?.checklist ?? []);
  const [newItem, setNewItem] = useState("");
  const [comments, setComments] = useState<GeneralTaskComment[] | null>(null);
  const [followups, setFollowups] = useState<Record<string, CommentFollowup>>({});
  const [reactions, setReactions] = useState<Record<string, CommentReaction[]>>({});
  const [followupsTick, setFollowupsTick] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [remindDays, setRemindDays] = useState(0);
  const [comment, setComment] = useState("");
  const [tagPeople, setTagPeople] = useState<MentionPerson[]>([]);
  const [tagged, setTagged] = useState<MentionPerson[]>([]);
  const [commentFiles, setCommentFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [editingPeople, setEditingPeople] = useState(creating);
  // New task only: put it in a project (a normal project task) or keep it General.
  const [projectId, setProjectId] = useState("");
  const [groupId, setGroupId] = useState("");
  const project = projects.find((p) => p.id === projectId) ?? null;
  const pickable = project ? people.filter((p) => project.memberIds.includes(p.id)) : people;
  const chooseProject = (id: string) => {
    const next = projects.find((p) => p.id === id) ?? null;
    setProjectId(id);
    setGroupId(next?.groups[0]?.id ?? "");
    if (next) setAssignees((a) => a.filter((x) => next.memberIds.includes(x)));
  };

  useEffect(() => {
    if (!task || !open) return;
    let alive = true;
    void loadGeneralTaskComments(task.id).then((res) => alive && res.ok && setComments(res.data ?? []));
    generalTaskCommentPeople(task.id)
      .then((list) => alive && setTagPeople(list))
      .catch(() => {
        /* offline or before database update 0052: no tagging */
      });
    return () => {
      alive = false;
    };
  }, [task, open]);

  // Nudges and reminders on the comments (database update 0060; none before it).
  useEffect(() => {
    const ids = (comments ?? []).map((c) => c.id);
    if (!ids.length) return;
    let alive = true;
    void Promise.all([loadCommentFollowups(ids), loadCommentReactions(ids)]).then(([f, r]) => {
      if (!alive) return;
      setFollowups(f.ok ? (f.data ?? {}) : {});
      setReactions(r.ok ? (r.data ?? {}) : {});
      setNowMs(Date.now());
    });
    return () => {
      alive = false;
    };
  }, [comments, followupsTick]);
  const nudgeable = comments ? nudgeableComment(comments, me.id, reactions) : null;

  const reloadComments = async () => {
    if (!task) return;
    const list = await loadGeneralTaskComments(task.id);
    if (list.ok) setComments(list.data ?? []);
  };

  /** Uploads files to one of my comments; false if any didn't make it. */
  async function attachFiles(commentId: string, files: File[]) {
    if (!task) return true;
    let allSent = true;
    for (const file of files) {
      try {
        const { blob, name, type } = await prepareUpload(file);
        const ticket = await createGeneralFileUpload({ taskId: task.id, commentId, fileName: name, size: blob.size, contentType: type });
        if (!ticket.ok || !ticket.data) throw new Error(ticket.ok ? "Upload failed" : ticket.error);
        try {
          await uploadWithProgress(ticket.data.signedUrl, blob, (loaded) => setProgress(`${Math.min(99, Math.round((loaded / blob.size) * 100))}%`), type, type.startsWith("video/") ? 30 * 60_000 : 120_000);
        } catch (e) {
          throw new Error((e as Error).message.startsWith("The file") ? (e as Error).message : "Upload failed. Check your connection and try again.");
        } finally {
          setProgress(null);
        }
        const saved = await saveGeneralFile({ taskId: task.id, commentId, path: ticket.data.path, fileName: name, size: blob.size, contentType: type });
        if (!saved.ok) throw new Error(saved.error);
      } catch (e) {
        allSent = false;
        toast.error((e as Error).message);
      }
    }
    return allSent;
  }

  async function sendComment() {
    if (!task || (!comment.trim() && !commentFiles.length)) return;
    setSending(true);
    const mentions = keptMentions(comment, tagged);
    const res = await addGeneralTaskComment({ task_id: task.id, body: comment.trim() || FILES_ONLY, ...(mentions.length ? { mentions } : {}) });
    if (!res.ok) {
      setSending(false);
      return void toast.error(res.error);
    }
    const allSent = await attachFiles(res.data!.id, commentFiles);
    await saveReminderAfterPost(res.data!.id, remindDays);
    setSending(false);
    setComment("");
    setTagged([]);
    setCommentFiles([]);
    setRemindDays(0);
    if (!allSent) toast.error("Some files didn't attach — edit the comment (pencil) and add them again with a better signal.");
    await reloadComments();
    onChanged();
  }

  async function saveEdit(commentId: string, body: string, mentions: string[], added: File[]) {
    const res = await editGeneralTaskComment({ id: commentId, body, mentions });
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    const allSent = await attachFiles(commentId, added);
    await reloadComments();
    if (allSent) setEditing(null);
    return allSent;
  }

  async function removeFile(file: { id: string; file_name: string }) {
    if (!(await confirm(`Remove ${file.file_name}?`, { body: "It's taken off this comment and deleted. The comment stays.", confirmLabel: "Remove" }))) return false;
    const res = await deleteGeneralFile(file.id);
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    await reloadComments();
    return true;
  }

  const detailsChanged =
    !!task &&
    (title !== task.title ||
      description !== (task.description ?? "") ||
      clientId !== (task.client?.id ?? "") ||
      due !== (task.due_date ?? "") ||
      priority !== task.priority ||
      assignees.slice().sort().join() !== task.assignees.map((a) => a.id).sort().join());

  const saveStatus = async (s: GeneralStatus) => {
    if (!task) return setStatus(s);
    const prev = status;
    setStatus(s);
    const res = await updateGeneralTask(task.id, { status: s });
    if (!res.ok) {
      setStatus(prev);
      return void toast.error(res.error);
    }
    if (s === "done") toast.success("Nice work! Task marked as done.");
    onChanged();
  };
  const saveChecklist = async (next: ChecklistItem[]) => {
    const prev = checklist;
    setChecklist(next);
    if (!task) return;
    const res = await updateGeneralTask(task.id, { checklist: next });
    if (!res.ok) {
      setChecklist(prev);
      toast.error(res.error);
    }
  };

  const submit = async () => {
    setBusy(true);
    try {
      if (creating && project) {
        const res = await createProjectTaskQuick({ project_id: project.id, group_id: groupId, title, description: description || null, due_date: due || null, priority, assignee_ids: assignees });
        if (!res.ok) return void toast.error(res.error);
        const opened = res.data!;
        toast.success(`Task added to ${project.name}`, { action: { label: "Open", onClick: () => router.push(`/projects/${opened.project_id}/board?task=${opened.id}`) } });
      } else if (creating) {
        const res = await createGeneralTask({ title, description: description || null, client_id: clientId || null, due_date: due || null, priority, assignee_ids: assignees });
        if (!res.ok) return void toast.error(res.error);
        toast.success(`Task given to ${assignees.length} ${assignees.length === 1 ? "person" : "people"}`);
      } else {
        const res = await updateGeneralTask(task.id, { title, description: description || null, client_id: clientId || null, due_date: due || null, priority });
        if (!res.ok) return void toast.error(res.error);
        if (assignees.slice().sort().join() !== task.assignees.map((a) => a.id).sort().join()) {
          const r2 = await setGeneralTaskAssignees(task.id, assignees);
          if (!r2.ok) return void toast.error(r2.error);
        }
        toast.success("Task saved");
        setEditingPeople(false);
        setEditMode(false);
      }
      onChanged();
      if (creating) onClose();
    } finally {
      setBusy(false);
    }
  };

  const resetDetails = () => {
    if (!task) return;
    setTitle(task.title);
    setDescription(task.description ?? "");
    setClientId(task.client?.id ?? "");
    setDue(task.due_date ?? "");
    setPriority(task.priority);
    setAssignees(task.assignees.map((a) => a.id));
    setEditingPeople(false);
    setEditMode(false);
  };

  const nameOf = (id: string) => {
    const a = task?.assignees.find((x) => x.id === id);
    return people.find((p) => p.id === id)?.name ?? (a ? fullName(a) : "");
  };

  // Status: one row of buttons in the header (it's the control and the display).
  const statusButtons = (
    <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Status">
      {GENERAL_STATUSES.map((st) => (
        <button
          key={st.value}
          type="button"
          aria-pressed={status === st.value}
          onClick={() => void saveStatus(st.value)}
          className={cn("flex h-11 items-center justify-center gap-1 rounded-lg border px-2 text-sm font-semibold", status !== st.value && "bg-card hover:bg-accent")}
          style={status === st.value ? { background: st.color, borderColor: st.color, color: readableTextOn(st.color) } : undefined}
        >
          {status === st.value && <Check className="size-4" aria-hidden />}
          {st.label}
        </button>
      ))}
    </div>
  );
  // The next action: Start → Done (→ Reopen).
  const doneBtn = (
    <Button key="done" variant={status === "not_started" ? "outline" : "default"} onClick={() => void saveStatus("done")} data-primary-action={status === "not_started" ? undefined : ""}>
      <Check aria-hidden /> Done
    </Button>
  );
  const primaryButton =
    status === "done" ? (
      <Button variant="outline" onClick={() => void saveStatus("working")}>
        <RotateCcw aria-hidden /> Reopen
      </Button>
    ) : status === "not_started" ? (
      <Button onClick={() => void saveStatus("working")} data-primary-action>
        <Play aria-hidden /> Start
      </Button>
    ) : (
      doneBtn
    );
  const secondaryButton = status === "not_started" ? doneBtn : null;
  const editToggle = editMode ? (
    <Button size="sm" variant={detailsChanged ? "outline" : "default"} onClick={() => (detailsChanged ? resetDetails() : setEditMode(false))}>
      {detailsChanged ? <X aria-hidden /> : <Check aria-hidden />} {detailsChanged ? "Cancel changes" : "Finish editing"}
    </Button>
  ) : (
    <Button variant="outline" size="sm" onClick={() => setEditMode(true)}>
      <Pencil aria-hidden /> Edit
    </Button>
  );
  const goComment = () => {
    const box = document.getElementById("gt-comments");
    box?.scrollIntoView({ behavior: "smooth", block: "start" });
    box?.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
  };
  const reassign = () => {
    setEditMode(true);
    setEditingPeople(true);
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("gt-people")?.scrollIntoView({ behavior: "smooth", block: "start" })));
  };
  const overflow: OverflowItem[] = task
    ? [
        {
          key: "delete",
          label: "Delete task…",
          icon: Trash2,
          destructive: true,
          hidden: !canManage,
          onSelect: async () => {
            if (!(await confirm("Delete this task?", { body: "It disappears for everyone it was given to." }))) return;
            const res = await deleteGeneralTask(task.id);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Task deleted");
            onChanged();
            onClose();
          },
        },
      ]
    : [];

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent title={creating ? "New task" : task.title} description={creating ? "Add a task to a project, or a general task not linked to one" : "A task not linked to any project"}>
        {dialog}
        <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto px-5 pb-6 pt-4 md:pt-6">
          {creating ? (
            <div className="flex flex-wrap items-center gap-2 pr-10 text-xs font-semibold">
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1">
                {project ? <FolderKanban className="size-3.5" aria-hidden /> : <Briefcase className="size-3.5" aria-hidden />} {project ? "New project task" : "New general task"}
              </span>
            </div>
          ) : (
            <DetailHeader
              className="pr-10 md:pr-12"
              toolbarClassName="md:mr-10 bg-card"
        stickyTop="md:-top-6"
              titleAs="h2"
              reference={
                <span className="inline-flex items-center gap-1">
                  <Briefcase className="size-3.5" aria-hidden /> General task
                </span>
              }
              title={<span className="text-xl font-semibold leading-snug">{task.title}</span>}
              status={statusButtons}
              meta={[
                {
                  key: "owner",
                  icon: UserRound,
                  label: "Assigned to",
                  value: assignees.length ? (
                    <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
                      {assignees.map((id) => (
                        <PersonChip key={id} name={nameOf(id)} />
                      ))}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Nobody yet</span>
                  ),
                },
                { key: "due", icon: CalendarDays, label: "Due", value: task.due_date ? `Due ${formatDate(task.due_date)}` : <span className="text-muted-foreground">No due date</span> },
                { key: "priority", icon: Flag, label: "Priority", value: `${PRIORITIES.find((p) => p.value === task.priority)?.label ?? task.priority} priority` },
                { key: "client", icon: Building2, label: "Client", value: task.client ? `Client: ${task.client.name}` : null },
                { key: "by", icon: CalendarPlus, label: "Given by", value: `Given by ${task.creator_name} · ${formatDate(task.created_at)}` },
              ]}
              sections={[
                { id: "gt-checklist", label: "Checklist", count: checklist.length },
                { id: "gt-comments", label: "Comments", count: comments?.length ?? null },
              ]}
              actions={
                <>
                  {primaryButton}
                  {secondaryButton}
                  {canManage && editToggle}
                  <OverflowMenu items={overflow} />
                </>
              }
              mobileActions={canManage ? editToggle : undefined}
            />
          )}

          {editable && (
            <label className="grid gap-1 text-sm font-medium">
              What needs doing?
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder="e.g. Chase ABC Ltd for an update on the tender" autoFocus={creating} />
            </label>
          )}

          {creating && projects.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid min-w-0 gap-1 text-sm font-medium">
                Project
                <NativeSelect value={projectId} onChange={(e) => chooseProject(e.target.value)}>
                  <option value="">No project — general task</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              {project && (
                <label className="grid min-w-0 gap-1 text-sm font-medium">
                  Group
                  <NativeSelect value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                    {project.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              )}
            </div>
          )}

          {editable && (
          <>
          <div id="gt-people" className="grid scroll-mt-16 gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">Assigned to</span>
              {editable && !creating && (
                <Button variant="ghost" size="sm" onClick={() => setEditingPeople((v) => !v)}>
                  {editingPeople ? "Done choosing" : "Change"}
                </Button>
              )}
            </div>
            {editingPeople && editable ? (
              <>
                {project && <p className="text-xs text-muted-foreground">Only people on {project.name} are listed{assignees.length ? "" : " — you can also leave it unassigned"}. Add people in the project&apos;s Settings.</p>}
                <PeoplePicker people={pickable} value={assignees} onChange={setAssignees} />
              </>
            ) : (
              <p className="text-sm">{assignees.map(nameOf).filter(Boolean).join(", ") || "Nobody yet"}</p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Due date
              {editable ? <Input type="date" value={due} placeholder="No due date" onChange={(e) => setDue(e.target.value)} /> : <span className="font-normal">{due ? formatDate(due) : "No due date"}</span>}
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              Priority
              {editable ? (
                <NativeSelect value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                  {PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </NativeSelect>
              ) : (
                <span className="font-normal">{PRIORITIES.find((p) => p.value === priority)?.label}</span>
              )}
            </label>
          </div>

          </>
          )}

          {editable && !project ? (
            <label className="grid gap-1 text-sm font-medium">
              Client (optional)
              <NativeSelect value={clientId} onChange={(e) => setClientId(e.target.value)}>
                <option value="">No client</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ) : null}

          {editable ? (
            <label className="grid gap-1 text-sm font-medium">
              Details (optional)
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={8000} placeholder="e.g. Call Mr Borg, ask if they reviewed our revised price." />
            </label>
          ) : (
            task?.description && <p className="whitespace-pre-wrap break-words rounded-lg bg-muted/50 p-3 text-sm">{task.description}</p>
          )}

          {editable && (creating || detailsChanged) && (
            <Button size="lg" disabled={busy || !title.trim() || (project ? !groupId : !assignees.length)} onClick={() => void submit()}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : creating ? <Send aria-hidden /> : <Check aria-hidden />}{" "}
              {creating ? (project ? "Add to project" : "Create and assign") : "Save changes"}
            </Button>
          )}

          {!creating && (
            <>
              <section id="gt-checklist" className="grid scroll-mt-16 gap-2" aria-labelledby="gt-checklist-h">
                <h3 id="gt-checklist-h" className="text-sm font-medium">
                  Checklist {checklist.length > 0 && <span className="font-normal text-muted-foreground">({checklist.filter((c) => c.done).length}/{checklist.length})</span>}
                </h3>
                {checklist.length === 0 && !stepsEditable && <p className="text-sm text-muted-foreground">No steps yet.</p>}
                <ul className="grid gap-1">
                  {checklist.map((c, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-accent">
                        <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={c.done} onChange={() => void saveChecklist(checklist.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))} />
                        <span className={cn("min-w-0 break-words text-sm", c.done && "text-muted-foreground line-through")}>{c.text}</span>
                      </label>
{stepsEditable && (
                      <Button variant="ghost" size="icon" aria-label={`Remove “${c.text}”`} onClick={async () => {
                          if (await confirm(`Remove the step “${c.text}”?`, { confirmLabel: "Remove" })) void saveChecklist(checklist.filter((_, j) => j !== i));
                        }}
                      >
                        <X />
                      </Button>
                      )}
                    </li>
                  ))}
                </ul>
{stepsEditable && (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newItem.trim()) return;
                    void saveChecklist([...checklist, { text: newItem.trim(), done: false }]);
                    setNewItem("");
                  }}
                >
                  <Input value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="Add a step" aria-label="Add a checklist step" maxLength={300} />
                  <Button type="submit" variant="outline" size="icon" aria-label="Add step" disabled={!newItem.trim()}>
                    <Plus />
                  </Button>
                </form>
                )}
              </section>

              <section id="gt-comments" className="grid scroll-mt-16 gap-2" aria-labelledby="gt-comments-h">
                <h3 id="gt-comments-h" className="flex items-center gap-1.5 text-sm font-medium">
                  <MessageSquare className="size-4" aria-hidden /> Comments
                </h3>
                {comments === null ? (
                  <p className="text-sm text-muted-foreground">Loading…</p>
                ) : comments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No comments yet — e.g. “Called them, reply on Monday”.</p>
                ) : (
                  <ul className="grid gap-2">
                    {comments.map((c) => (
                      <li key={c.id} className="rounded-lg bg-muted/50 p-3 text-sm">
                        <div className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
                          <span>
                            <span className="font-semibold text-foreground">{c.author_name}</span> · {timeOf(c.created_at)}
                            {c.edited_at && " · edited"}
                          </span>
                          {editing !== c.id && (
                            <span className="-my-2 ml-auto flex items-center">
                              {c.author_id === me.id && (
                                <button
                                  type="button"
                                  aria-label="Edit comment"
                                  className="flex size-9 items-center justify-center rounded-md hover:bg-accent hover:text-foreground"
                                  onClick={() => setEditing(c.id)}
                                >
                                  <Pencil className="size-4" aria-hidden />
                                </button>
                              )}
                              {(c.author_id === me.id || me.role === "admin") && (
                                <button
                                  type="button"
                                  aria-label="Delete comment"
                                  className="flex size-9 items-center justify-center rounded-md hover:bg-accent hover:text-destructive"
                                  onClick={async () => {
                                    const n = c.files.length;
                                    if (!(await confirm("Delete this comment?", n ? { body: `Its ${n === 1 ? "attached file is" : `${n} attached files are`} deleted too.`, confirmLabel: "Delete" } : undefined))) return;
                                    const res = await deleteGeneralTaskComment(c.id);
                                    if (!res.ok) return void toast.error(res.error);
                                    await reloadComments();
                                    onChanged();
                                  }}
                                >
                                  <Trash2 className="size-4" aria-hidden />
                                </button>
                              )}
                            </span>
                          )}
                        </div>
                        {editing === c.id ? (
                          <>
                            <CommentEditForm
                              body={c.body}
                              mentions={c.mentions ?? []}
                              people={tagPeople}
                              files={c.files}
                              href={(id) => `/api/general-files/${id}`}
                              maxLength={4000}
                              onRemoveFile={removeFile}
                              onSave={(body, mentions, added) => saveEdit(c.id, body, mentions, added)}
                              onCancel={() => setEditing(null)}
                            />
                            {progress && <p className="mt-1 text-xs text-muted-foreground">Uploading… {progress}</p>}
                          </>
                        ) : (
                          <>
                            {c.body !== FILES_ONLY && <MentionText text={c.body} people={tagPeople} />}
                            <CommentFileList
                              files={c.files}
                              href={(id) => `/api/general-files/${id}`}
                              onMarked={(m) => (setCommentFiles((fs) => [...fs, m].slice(0, 10)), toast.success("Marked copy added to your comment — send it to save."))}
                            />
                          </>
                        )}
                        {editing !== c.id && (
                          <CommentReactions
                            commentId={c.id}
                            kind="general"
                            reactions={reactions[c.id]}
                            meId={me.id}
                            canReact
                            onChanged={() => setFollowupsTick((t) => t + 1)}
                          />
                        )}
                        <CommentNudge
                          commentId={c.id}
                          followup={followups[c.id]}
                          canNudge={nudgeable?.id === c.id && editing !== c.id}
                          nowMs={nowMs}
                          onChanged={() => setFollowupsTick((t) => t + 1)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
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
                      ref={filePicker}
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
                    <Button type="button" variant="outline" size="icon" aria-label="Attach photos or files" disabled={sending} onClick={() => filePicker.current?.click()}>
                      <Paperclip />
                    </Button>
                    <MentionBox
                      value={comment}
                      onValueChange={setComment}
                      people={tagPeople}
                      onPick={(p) => setTagged((t) => (t.some((x) => x.id === p.id) ? t : [...t, p]))}
                      placement="above"
                      rows={2}
                      maxLength={4000}
                      placeholder={tagPeople.length ? "Write a comment… type @ to tag someone" : "Write a comment"}
                      aria-label="Write a comment"
                      className="min-h-11"
                    />
                    <Button type="submit" size={progress && !editing ? "default" : "icon"} aria-label="Send comment" disabled={(!comment.trim() && !commentFiles.length) || sending}>
                      {sending ? <Loader2 className="animate-spin" /> : <Send />}
                      {!editing && progress}
                    </Button>
                  </div>
                  {(comment.trim() || remindDays > 0) && <RemindPicker value={remindDays} onChange={setRemindDays} disabled={sending} />}
                </form>
              </section>

            </>
          )}

          {/* Phones: the next actions stay at the bottom of the panel. */}
          {!creating && (
            <StickyActions inSheet label="Task actions" className="-bottom-6">
              {primaryButton}
              <Button variant="outline" onClick={goComment}>
                <MessageSquare aria-hidden /> Comment
              </Button>
              {canManage ? (
                <Button variant="outline" onClick={reassign}>
                  <UserRound aria-hidden /> Reassign
                </Button>
              ) : (
                secondaryButton
              )}
            </StickyActions>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
