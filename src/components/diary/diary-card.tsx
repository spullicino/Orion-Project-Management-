"use client";

import { AlertTriangle, Camera, Clock, FolderInput, Loader2, MoreHorizontal, Package, Paperclip, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteDailyUpdate, moveDailyUpdateToProject, updateDailyUpdate } from "@/app/(app)/daily-update/actions";
import { listSwitchableProjects, type SwitchProject } from "@/app/(app)/projects/switcher-actions";
import { NativeSelect } from "@/components/ui/native-select";
import { getDailyCommentCounts } from "@/app/(app)/daily-update/comment-actions";
import { UserAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, fullName } from "@/lib/utils";
import { MATERIAL_STATUS } from "@/types/materials";
import type { DailyUpdate, LinkedMaterial } from "@/types/diary";
import { DiaryComments } from "./diary-comments";
import { DiaryFiles } from "./diary-files";
import { PhotoGrid } from "./lightbox";
import { addMarkedDailyPhoto } from "@/components/markup/upload-marked";
import { LayoutTemplate } from "lucide-react";
import { useSaveAsTemplate } from "@/components/templates/save-as-template";

const timeOf = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(iso));

/** Author within 24 hours, or a manager. The database enforces the same rule. */
export function canModify(u: DailyUpdate, me: { id: string; isManager: boolean }) {
  return me.isManager || (u.author_id === me.id && Date.now() - new Date(u.created_at).getTime() < 24 * 3600 * 1000);
}

export function DiaryCard({
  update,
  me,
  showProject,
  commentCount = 0,
  openComments = false,
}: {
  update: DailyUpdate;
  me: { id: string; isManager: boolean };
  showProject?: boolean;
  commentCount?: number;
  /** Opened from a notification about a comment. */
  openComments?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState(false);
  /** Keeps only the text — never the project, date, photos or files (Prompt 21). */
  const asTemplate = useSaveAsTemplate();
  const [addingFiles, setAddingFiles] = useState(false);
  const [pending, start] = useTransition();
  const { confirm, dialog } = useConfirm();
  const editable = canModify(update, me);
  const router = useRouter();
  const name = fullName(update.author);

  return (
    <article id={`update-${update.id}`} className="scroll-mt-20 rounded-xl border bg-card p-4">
      <header className="mb-3 flex items-start gap-3">
        <UserAvatar person={update.author} src={update.author_avatar_src} size={40} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">{name}</p>
          {update.project_id === null ? (
            // Other job (not a project): the job, where, and its Aftersales ticket.
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm font-medium">
              <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-muted px-2 text-xs font-semibold text-muted-foreground">Other job</span>
              <span className="min-w-0 break-words">{update.job_name}</span>
              {update.job_location && <span className="font-normal text-muted-foreground">· {update.job_location}</span>}
              {update.ticket && (
                <Link href={`/aftersales/tickets/${update.ticket.number}`} className="font-semibold text-primary hover:underline">
                  · {update.ticket.ref}
                </Link>
              )}
            </span>
          ) : (
            showProject && (
              <Link href={`/projects/${update.project_id}/diary`} className="flex min-w-0 items-center gap-1.5 text-sm font-medium hover:underline">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: update.project.color }} aria-hidden />
                <span className="truncate">{update.project.name}</span>
              </Link>
            )
          )}
          <p className="text-sm text-muted-foreground">
            {formatDate(update.work_date)} · posted {timeOf(update.created_at)}
            {update.hours !== null && <span className="font-semibold text-foreground sm:hidden"> · {Number(update.hours)} h</span>}
          </p>
        </div>
        {update.hours !== null && (
          <span className="hidden shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold sm:inline-flex">
            <Clock className="size-3.5" aria-hidden /> {Number(update.hours)} h
          </span>
        )}
        {editable && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Options for this update" className="-mr-2 -mt-2">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setEditing(true)}>
                <Pencil /> Edit text
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setAddingFiles(true)}>
                <Paperclip /> Add files
              </DropdownMenuItem>
              {update.author_id === me.id && (
                <DropdownMenuItem onSelect={() => void asTemplate.open("daily_update", update.id)}>
                  <LayoutTemplate /> Save as template
                </DropdownMenuItem>
              )}
              {update.project_id === null && me.isManager && (
                <DropdownMenuItem onSelect={() => setMoving(true)}>
                  <FolderInput /> Move to a project
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                destructive
                onSelect={async () => {
                  if (!(await confirm("Delete this daily update?", { body: "Its photos and files are deleted too. This can't be undone." }))) return;
                  const res = await deleteDailyUpdate(update.id);
                  if (res.ok) toast.success("Update deleted");
                  else toast.error(res.error);
                }}
              >
                <Trash2 /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      <p className="whitespace-pre-wrap break-words">{update.work_done}</p>
      {update.issues && (
        <div className="mt-3 flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
          <p className="whitespace-pre-wrap break-words">
            <span className="font-semibold">Issues / delays: </span>
            {update.issues}
          </p>
        </div>
      )}
      {(update.materials?.length ?? 0) > 0 && <LinkedMaterials materials={update.materials!} />}
      {update.photos.length > 0 && (
        <div className="mt-3" data-diary-photos>
          <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <Camera className="size-3.5" aria-hidden /> Photos ({update.photos.length})
          </p>
          <PhotoGrid
            photos={update.photos}
            meta={`${name} · ${formatDate(update.work_date)}`}
            max={8}
            // Author (first 24 hours) or a manager: a marked copy is added to this update; the original stays.
            markup={
              editable
                ? {
                    onMarked: async (f) => {
                      const err = await addMarkedDailyPhoto(update.id, f);
                      if (err) return void toast.error(err);
                      toast.success("Marked copy added — the original is kept.");
                      router.refresh();
                    },
                  }
                : undefined
            }
          />
        </div>
      )}

      <DiaryFiles
        updateId={update.id}
        files={update.files ?? []}
        canAdd={editable && (addingFiles || (update.files?.length ?? 0) > 0)}
        canRemove={(f) => editable || f.uploaded_by === me.id}
      />

      {moving && <MoveToProjectDialog updateId={update.id} jobName={update.job_name ?? ""} onClose={() => setMoving(false)} />}
      <DiaryComments updateId={update.id} count={commentCount} me={me} startOpen={openComments} />

      <Dialog open={editing} onOpenChange={setEditing}>
        {editing && (
          <DialogContent title="Edit daily update" description="You can edit your own update for 24 hours after posting.">
            <form
              className="grid gap-4"
              action={(f) =>
                start(async () => {
                  const res = await updateDailyUpdate(update.id, { work_done: f.get("work_done"), hours: f.get("hours"), issues: f.get("issues") });
                  if (!res.ok) return void toast.error(res.error);
                  toast.success("Update saved");
                  setEditing(false);
                })
              }
            >
              <FormField id="e-work" label="Work done">
                <Textarea name="work_done" defaultValue={update.work_done} required maxLength={8000} className="min-h-32" />
              </FormField>
              <FormField id="e-hours" label="Hours (optional)">
                <Input name="hours" type="number" inputMode="decimal" min={0} max={24} step={0.5} defaultValue={update.hours ?? ""} />
              </FormField>
              <FormField id="e-issues" label="Issues / delays (optional)">
                <Textarea name="issues" defaultValue={update.issues ?? ""} maxLength={4000} />
              </FormField>
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant="outline" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={pending}>
                  Save
                </Button>
              </div>
            </form>
          </DialogContent>
        )}
      </Dialog>
      {dialog}
      {asTemplate.element}
    </article>
  );
}

/** Managers: put an "other job" update into a project (e.g. when the job becomes one). */
function MoveToProjectDialog({ updateId, jobName, onClose }: { updateId: string; jobName: string; onClose: () => void }) {
  const [projects, setProjects] = useState<SwitchProject[] | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    listSwitchableProjects()
      .then((p) => alive && setProjects(p.filter((x) => x.status === "active")))
      .catch(() => alive && setProjects([]));
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title="Move to a project" description={`“${jobName}” becomes a daily update of the project you choose — with its photos and comments. Its people will see it.`}>
        <div className="grid gap-3">
          <NativeSelect value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Project" disabled={!projects}>
            <option value="">{projects ? "Choose a project" : "Loading…"}</option>
            {(projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button
              disabled={!choice || busy}
              onClick={async () => {
                setBusy(true);
                const res = await moveDailyUpdateToProject(updateId, choice);
                setBusy(false);
                if (!res.ok) return void toast.error(res.error);
                toast.success("Moved to the project");
                onClose();
              }}
            >
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <FolderInput aria-hidden />} Move
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Updates grouped under day headings. */
export function DiaryDays({ updates, me, showProject }: { updates: DailyUpdate[]; me: { id: string; isManager: boolean }; showProject?: boolean }) {
  // Comment counts for the "Comments (2)" buttons, and the update a notification opened.
  const [counts, setCounts] = useState<Record<string, number>>({});
  const idsKey = updates.map((u) => u.id).join(",");
  useEffect(() => {
    if (!idsKey) return;
    let alive = true;
    getDailyCommentCounts(idsKey.split(","))
      .then((c) => alive && setCounts(c))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [idsKey]);
  const openFor = useSearchParams().get("comments");
  const days: { date: string; items: DailyUpdate[] }[] = [];
  for (const u of updates) {
    const last = days[days.length - 1];
    if (last?.date === u.work_date) last.items.push(u);
    else days.push({ date: u.work_date, items: [u] });
  }
  const label = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
  return (
    <div className="grid gap-6">
      {days.map((d) => (
        <section key={d.date} aria-label={label(d.date)}>
          <h2 className="sticky top-14 z-10 -mx-1 mb-2 bg-background px-1 py-1.5 text-sm font-semibold text-muted-foreground md:top-0">
            {label(d.date)} <span className="font-normal">· {d.items.length} {d.items.length === 1 ? "update" : "updates"}</span>
          </h2>
          <div className="grid gap-3">
            {d.items.map((u) => (
              <DiaryCard key={u.id} update={u} me={me} showProject={showProject} commentCount={counts[u.id] ?? 0} openComments={openFor === u.id} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Material requests made from this update's "Materials needed" — each opens in Materials. */
function LinkedMaterials({ materials }: { materials: LinkedMaterial[] }) {
  return (
    <div className="mt-3 grid gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm" data-diary-materials>
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
        <Package className="size-3.5" aria-hidden /> Materials needed
      </p>
      {materials.map((m) => {
        const status = MATERIAL_STATUS[m.status as keyof typeof MATERIAL_STATUS];
        return (
          <Link key={m.id} href={`/materials?request=${m.id}`} className="grid min-h-11 gap-0.5 rounded-md bg-card px-3 py-2 hover:bg-accent" data-linked-request={m.number}>
            <span className="flex flex-wrap items-center gap-x-2 font-semibold">
              Material request #{m.number}
              <span className="text-xs font-medium text-muted-foreground">
                {status?.label ?? m.status}
                {m.needed_by ? ` · needed by ${formatDate(m.needed_by)}` : ""}
              </span>
            </span>
            <span className="text-muted-foreground">{m.items.map((i) => `${i.name} ×${Number(i.quantity)} ${i.unit}`).join(", ")}</span>
          </Link>
        );
      })}
    </div>
  );
}
