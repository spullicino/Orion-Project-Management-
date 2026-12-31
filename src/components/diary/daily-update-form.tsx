"use client";

import { AlertCircle, Briefcase, Camera, ChevronDown, FileText, FolderKanban, ImagePlus, Loader2, Paperclip, Send, Ticket, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { StickyActions } from "@/components/detail/detail-shell";
import { afterClick, Field, useValidation } from "@/components/forms/field";
import { SearchPicker } from "@/components/forms/search-picker";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { todayISO } from "@/lib/board";
import { processPhoto, type ProcessedPhoto } from "@/lib/images/compress";
import { pushRecent } from "@/lib/recents";
import { cn } from "@/lib/utils";
import { DAILY_FILE_MAX_BYTES, DAILY_FILE_TYPES, MAX_FILES_PER_UPDATE, MAX_PHOTOS_PER_UPDATE } from "@/lib/validation/diary";
import { fileSize } from "@/lib/files";
import { useOutbox } from "./outbox-provider";

type Project = { id: string; name: string; color: string };
/** Open Aftersales tickets an other job can be linked to (people with Aftersales only). */
export type TicketChoice = { id: string; ref: string; subject: string };
const LAST_PROJECT = "orion:last-daily-project";
/** "Other job (not a project)" in the project list. */
const OTHER = "__other__";
const DRAFT = "orion:daily-draft";

function safeStorage<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export function DailyUpdateForm({ projects, initialProject, tickets = [] }: { projects: Project[]; initialProject?: string | null; tickets?: TicketChoice[] }) {
  const { enqueue } = useOutbox();
  const today = todayISO();
  const [projectId, setProjectId] = useState(initialProject ?? "");
  const [date, setDate] = useState(today);
  const [workDone, setWorkDone] = useState("");
  const [hours, setHours] = useState("");
  const [issues, setIssues] = useState("");
  const [jobName, setJobName] = useState("");
  const [jobLocation, setJobLocation] = useState("");
  const [ticketId, setTicketId] = useState("");
  const [showIssues, setShowIssues] = useState(false);
  const [photos, setPhotos] = useState<ProcessedPhoto[]>([]);
  const [processing, setProcessing] = useState(0);
  /** PDFs, drawings, documents — sent as they are. */
  const [docs, setDocs] = useState<{ id: string; file: File }[]>([]);
  const docPicker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  // Remember the last project and any unsent text (in case the app is closed mid-way).
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- restoring saved state from this phone */
    if (!initialProject) {
      const last = safeStorage(() => localStorage.getItem(LAST_PROJECT), null);
      if (last && (last === OTHER || projects.some((p) => p.id === last))) setProjectId(last);
      else if (projects.length === 1) setProjectId(projects[0].id);
    }
    const draft = safeStorage(() => JSON.parse(localStorage.getItem(DRAFT) ?? "null") as { workDone: string; hours: string; issues: string } | null, null);
    if (draft) {
      setWorkDone(draft.workDone ?? "");
      setHours(draft.hours ?? "");
      setIssues(draft.issues ?? "");
      if (draft.issues) setShowIssues(true);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [initialProject, projects]);

  useEffect(() => {
    safeStorage(() => localStorage.setItem(DRAFT, JSON.stringify({ workDone, hours, issues })), undefined);
  }, [workDone, hours, issues]);

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    const room = MAX_PHOTOS_PER_UPDATE - photos.length - processing;
    if (list.length > room) toast.warning(`You can add up to ${MAX_PHOTOS_PER_UPDATE} photos per update.`);
    const accepted = list.slice(0, Math.max(0, room));
    setProcessing((n) => n + accepted.length);
    for (const f of accepted) {
      try {
        const p = await processPhoto(f);
        setPhotos((ps) => [...ps, p]);
      } catch {
        toast.error(`Couldn't read ${f.name}. Try another photo.`);
      } finally {
        setProcessing((n) => n - 1);
      }
    }
  }

  function addDocs(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files);
    const tooBig = list.filter((f) => f.size > DAILY_FILE_MAX_BYTES);
    if (tooBig.length) toast.error(`${tooBig.map((f) => f.name).join(", ")} ${tooBig.length === 1 ? "is" : "are"} larger than 50 MB.`);
    const ok = list.filter((f) => f.size <= DAILY_FILE_MAX_BYTES && f.size > 0);
    const room = MAX_FILES_PER_UPDATE - docs.length;
    if (ok.length > room) toast.warning(`You can add up to ${MAX_FILES_PER_UPDATE} files per update.`);
    setDocs((d) => [...d, ...ok.slice(0, Math.max(0, room)).map((file) => ({ id: crypto.randomUUID(), file }))]);
  }

  function removePhoto(id: string) {
    setPhotos((ps) => {
      const p = ps.find((x) => x.id === id);
      if (p) URL.revokeObjectURL(p.previewUrl);
      return ps.filter((x) => x.id !== id);
    });
  }

  // Each field's message, beside it: shown once Post update was tapped, or after typing in a field and leaving it.
  const other = projectId === OTHER;
  const project = other ? null : projects.find((p) => p.id === projectId);
  const h = hours.trim() === "" ? null : Number(hours);
  const errors: Record<string, string> = {};
  if (!other && !project) errors.project = "Choose the project — or “Other job” if it isn't a project";
  if (other && !jobName.trim()) errors.job = "Write which job it was, e.g. Call-out – Mr Borg, leaking pipe";
  if (!workDone.trim()) errors.work = "Write what you did today";
  if (h !== null && (!Number.isFinite(h) || h < 0 || h > 24)) errors.hours = "Hours must be between 0 and 24";
  if (date > today) errors.date = "The date can't be in the future";
  const v = useValidation(errors);

  async function submit() {
    setError(null);
    if (!v.check(document)) return;
    if (processing) return setError("Please wait — photos are still being prepared.");
    setSaving(true);
    try {
      await enqueue({
        client_ref: crypto.randomUUID(),
        project_id: project?.id ?? null,
        project_name: project?.name ?? `Other job · ${jobName.trim()}`,
        job_name: other ? jobName.trim() : null,
        job_location: other ? jobLocation.trim() || null : null,
        ticket_id: other ? ticketId || null : null,
        work_date: date,
        work_done: workDone.trim(),
        hours: h,
        issues: issues.trim() || null,
        photos: photos.map((p) => ({ id: p.id, full: p.full, thumb: p.thumb, width: p.width, height: p.height, uploaded: false })),
        files: docs.map((d) => ({ id: d.id, blob: d.file, name: d.file.name.slice(0, 255), type: d.file.type, uploaded: false })),
      });
      safeStorage(() => localStorage.setItem(LAST_PROJECT, projectId), undefined);
      if (project) pushRecent("projects", project.id);
      v.reset();
      safeStorage(() => localStorage.removeItem(DRAFT), undefined);
      photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      setPhotos([]);
      setDocs([]);
      setWorkDone("");
      setHours("");
      setIssues("");
      setShowIssues(false);
      setJobName("");
      setJobLocation("");
      setTicketId("");
      setDate(today);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setError("This phone couldn't save the update. Check that the browser isn't in private mode and try again.");
    } finally {
      setSaving(false);
    }
  }


  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      noValidate
    >
      <p className="-mb-3 text-xs text-muted-foreground">
        <span className="text-destructive" aria-hidden>
          *
        </span>{" "}
        Required
      </p>
      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="grid gap-5 sm:grid-cols-[1fr_200px]">
        <Field id="d-project" label="Project" required error={v.error("project")} onTouched={() => v.touch("project")}>
          <SearchPicker
            items={projects.map((p) => ({ id: p.id, label: p.name, icon: FolderKanban }))}
            pinned={[{ id: OTHER, label: "Other job (not a project)", sub: "A call-out, visit or small job", icon: Briefcase }]}
            value={projectId || null}
            onChange={(id) => setProjectId(id ?? "")}
            placeholder="Choose a project"
            title="Which project?"
            searchPlaceholder="Find a project"
            recentKey="projects"
            icon={FolderKanban}
            clearable={false}
            onDismiss={() => afterClick(() => v.touch("project"))}
          />
        </Field>
        <Field id="d-date" label="Date" required error={v.error("date")}>
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} />
        </Field>
      </div>

      {!projects.length && projectId !== OTHER && (
        <p className="-mt-2 text-sm text-muted-foreground">You&apos;re not on any active project yet — for a call-out or visit, choose “Other job (not a project)”.</p>
      )}

      {projectId === OTHER && (
        <div className="grid gap-4 rounded-xl border border-dashed p-4">
          <p className="text-sm text-muted-foreground">For a call-out, visit or small job that isn&apos;t a project. Managers see it with everyone&apos;s updates.</p>
          {tickets.length > 0 && (
            <Field id="d-ticket" label="Aftersales ticket" hint="Optional.">
              <SearchPicker
                items={tickets.map((t) => ({ id: t.id, label: `${t.ref} – ${t.subject}`, icon: Ticket }))}
                value={ticketId || null}
                onChange={(id) => {
                  setTicketId(id ?? "");
                  const t = tickets.find((x) => x.id === id);
                  if (t && !jobName.trim()) setJobName(`${t.ref} – ${t.subject}`.slice(0, 200));
                }}
                placeholder="Not an Aftersales ticket"
                noneLabel="Not an Aftersales ticket"
                title="Which ticket?"
                searchPlaceholder="Number or subject"
                icon={Ticket}
              />
            </Field>
          )}
          <Field id="d-job" label="Job / customer" required error={v.error("job")} onTouched={() => v.touch("job")}>
            <Input value={jobName} onChange={(e) => setJobName(e.target.value)} maxLength={200} placeholder="e.g. Call-out – Mr Borg, leaking pipe" />
          </Field>
          <FormField id="d-where" label="Location (optional)">
            <Input value={jobLocation} onChange={(e) => setJobLocation(e.target.value)} maxLength={200} placeholder="e.g. Sliema" />
          </FormField>
        </div>
      )}

      <Field id="d-work" label="What did you do today?" required error={v.error("work")} onTouched={() => v.touch("work")}>
        <Textarea value={workDone} onChange={(e) => setWorkDone(e.target.value)} maxLength={8000} className="min-h-32" placeholder="e.g. Finished boarding meeting room 2, started electrical containment on level 3." />
      </Field>

      <div className="grid gap-2" data-invalid={v.error("hours") ? "" : undefined} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && hours && afterClick(() => v.touch("hours"))}>
        <span className="text-sm font-medium">Hours (optional)</span>
        <div className="flex flex-wrap items-center gap-2">
          {["4", "8", "9", "10"].map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => setHours(hours === h ? "" : h)}
              aria-pressed={hours === h}
              className={cn("h-11 min-w-14 rounded-lg border px-3 text-sm font-medium", hours === h ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}
            >
              {h} h
            </button>
          ))}
          <Input
            aria-label="Other number of hours"
            type="number"
            inputMode="decimal"
            min={0}
            max={24}
            step={0.5}
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            placeholder="Other"
            aria-invalid={v.error("hours") ? true : undefined}
            className="w-24"
          />
        </div>
        {v.error("hours") && (
          <p className="flex items-start gap-1.5 text-sm text-destructive" data-field-error>
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {v.error("hours")}
          </p>
        )}
      </div>

      {showIssues ? (
        <FormField id="d-issues" label="Issues or delays">
          <Textarea value={issues} onChange={(e) => setIssues(e.target.value)} maxLength={4000} placeholder="e.g. Waiting for the landlord's permit; materials arrived late." />
        </FormField>
      ) : (
        <Button type="button" variant="ghost" className="justify-self-start" onClick={() => setShowIssues(true)}>
          <ChevronDown aria-hidden /> Add issues or delays
        </Button>
      )}

      <div className="grid gap-2">
        <span className="text-sm font-medium">Photos {photos.length > 0 && `(${photos.length})`}</span>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label="Take a photo" onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
          <input ref={gallery} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-label="Choose photos" onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
          <Button type="button" variant="outline" size="lg" onClick={() => camera.current?.click()}>
            <Camera aria-hidden /> Take photo
          </Button>
          <Button type="button" variant="outline" size="lg" onClick={() => gallery.current?.click()}>
            <ImagePlus aria-hidden /> From gallery
          </Button>
        </div>
        {(photos.length > 0 || processing > 0) && (
          <ul className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {photos.map((p) => (
              <li key={p.id} className="relative aspect-square overflow-hidden rounded-lg bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                <img src={p.previewUrl} alt="" className="size-full object-cover" />
                <button
                  type="button"
                  onClick={() => removePhoto(p.id)}
                  aria-label="Remove this photo"
                  className="absolute right-1 top-1 flex size-9 items-center justify-center rounded-full bg-black/60 text-white"
                >
                  <X className="size-4" />
                </button>
              </li>
            ))}
            {Array.from({ length: processing }).map((_, i) => (
              <li key={`p${i}`} className="flex aspect-square items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Loader2 className="size-6 animate-spin" aria-label="Preparing photo" />
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">Photos are made smaller on your phone before sending, to save data.</p>
      </div>

      <div className="grid gap-2">
        <span className="text-sm font-medium">Files {docs.length > 0 && `(${docs.length})`}</span>
        <input ref={docPicker} type="file" accept={DAILY_FILE_TYPES} multiple className="sr-only" tabIndex={-1} aria-label="Choose files to attach" onChange={(e) => { addDocs(e.target.files); e.target.value = ""; }} />
        <Button type="button" variant="outline" size="lg" className="sm:justify-self-start" onClick={() => docPicker.current?.click()}>
          <Paperclip aria-hidden /> Add files
        </Button>
        {docs.length > 0 && (
          <ul className="grid gap-1">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center gap-2 rounded-lg border px-3 py-1">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate py-2 text-sm">{d.file.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{fileSize(d.file.size)}</span>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${d.file.name}`} onClick={() => setDocs((x) => x.filter((y) => y.id !== d.id))}>
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">PDFs, drawings and documents are sent as they are (up to 50 MB each) — e.g. a drawing you got on WhatsApp.</p>
      </div>

      <Button type="submit" size="lg" disabled={saving || processing > 0} className="hidden md:inline-flex md:justify-self-start">
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
        Post update
      </Button>
      {/* Phones: Post update stays at the bottom while you fill it in (hidden while typing). */}
      <StickyActions label="Post the update">
        <Button type="submit" size="lg" disabled={saving || processing > 0} data-primary-action>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
          Post update
        </Button>
      </StickyActions>
    </form>
  );
}
