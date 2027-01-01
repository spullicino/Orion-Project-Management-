"use client";

import { originalOfFile, PendingFileMarkup, PhotoTileMarkup } from "@/components/markup/markup";
import { withoutOriginal } from "@/lib/markup";
import { AlertCircle, Briefcase, Camera, FileText, FolderKanban, ImagePlus, Loader2, Package, Paperclip, Plus, Send, Ticket, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { StickyActions } from "@/components/detail/detail-shell";
import { afterClick, Field, useValidation } from "@/components/forms/field";
import { SearchPicker } from "@/components/forms/search-picker";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ProductPicker } from "@/components/materials/product-picker";
import { cachedProducts, rememberProducts } from "@/components/materials/material-form";
import { Textarea } from "@/components/ui/textarea";
import { todayISO } from "@/lib/board";
import { processPhoto, type ProcessedPhoto } from "@/lib/images/compress";
import { pushRecent } from "@/lib/recents";
import { cn } from "@/lib/utils";
import { DAILY_FILE_MAX_BYTES, DAILY_FILE_TYPES, MAX_FILES_PER_UPDATE, MAX_PHOTOS_PER_UPDATE } from "@/lib/validation/diary";
import { fileSize } from "@/lib/files";
import { blankNeed, duplicateOf, groupNeeds, isBlankNeed, MAX_NEED_ROWS, mergeDuplicate, needErrors, needSummary, withName, type NeedRow } from "@/lib/diary/materials-needed";
import { clearDraft, draftHasContent, draftParts, listJoin, loadDraft, parseHours, postStatus, saveDraft } from "@/lib/diary/daily-draft";
import { useConfirm } from "@/components/ui/confirm";
import { mergeProducts } from "@/lib/product-search";
import { COMMON_UNITS, type Product } from "@/types/materials";
import { useOutbox } from "./outbox-provider";
import { AppliedTemplateNote, UseTemplateButton, useTemplateLink } from "@/components/templates/template-picker";
import { parseBody, summarize, type DailyBody, type Summary, type TemplateRow } from "@/lib/templates/model";

type Project = { id: string; name: string; color: string };
/** Open Aftersales tickets an other job can be linked to (people with Aftersales only). */
export type TicketChoice = { id: string; ref: string; subject: string };
const LAST_PROJECT = "orion:last-daily-project";
/** "Other job (not a project)" in the project list. */
const OTHER = "__other__";

function safeStorage<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** A numbered part of the form (Work done, Issues & delays, Materials needed, Photos & files). */
function Section({ id, title, hint, children, className }: { id: string; title: string; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section aria-labelledby={`${id}-title`} data-daily-section={id} className={cn("grid gap-3 border-t pt-5", className)}>
      <div className="grid gap-0.5">
        <h2 id={`${id}-title`} className="text-base font-semibold">
          {title}
        </h2>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

let needKey = 0;
const newNeed = () => blankNeed(`n${Date.now().toString(36)}${needKey++}`);

export function DailyUpdateForm({
  projects,
  initialProject,
  tickets = [],
  products: productList,
  photoFirst = false,
}: {
  projects: Project[];
  initialProject?: string | null;
  tickets?: TicketChoice[];
  /** The product catalogue for "Materials needed" (the item box also searches the server). */
  products?: Product[];
  /** Opened with "Photo update": photos come first. */
  photoFirst?: boolean;
}) {
  const { enqueue } = useOutbox();
  const { confirm, dialog } = useConfirm();
  const today = todayISO();
  const [projectId, setProjectId] = useState(initialProject ?? "");
  const [date, setDate] = useState(today);
  const [workDone, setWorkDone] = useState("");
  const [hours, setHours] = useState("");
  const [issues, setIssues] = useState("");
  const [jobName, setJobName] = useState("");
  const [jobLocation, setJobLocation] = useState("");
  const [ticketId, setTicketId] = useState("");
  const [needs, setNeeds] = useState<NeedRow[]>(() => [newNeed()]);
  const [catalogue, setCatalogue] = useState<Product[]>(productList ?? []);
  const keepFound = useCallback((found: Product[]) => rememberProducts(mergeProducts(cachedProducts(), found)), []);
  const [photos, setPhotos] = useState<ProcessedPhoto[]>([]);
  const [processing, setProcessing] = useState(0);
  /** PDFs, drawings, documents — sent as they are. */
  const [docs, setDocs] = useState<{ id: string; file: File }[]>([]);
  const docPicker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  /** Until the saved project and its draft are restored, nothing is saved over them. */
  const [restored, setRestored] = useState(false);
  /** The template that filled the form (Prompt 21) — shown until the update is posted. */
  const [applied, setApplied] = useState<{ name: string; summary: Summary } | null>(null);

  /**
   * Photos and files of the other projects' drafts while this page is open (they can't go in the phone's
   * text storage). Switching back to a project brings its photos back.
   */
  const attachments = useRef(new Map<string, { photos: ProcessedPhoto[]; docs: { id: string; file: File }[] }>());

  /** Puts a project's saved draft into the form (or empties it). Exactly its rows: no extra blank one. */
  const showDraft = useCallback((id: string) => {
    const d = safeStorage(() => loadDraft(localStorage, id), null);
    setWorkDone(d?.workDone ?? "");
    setHours(d?.hours ?? "");
    setIssues(d?.issues ?? "");
    setJobName(d?.jobName ?? "");
    setJobLocation(d?.jobLocation ?? "");
    setTicketId(d?.ticketId ?? "");
    const saved = (d?.needs ?? []).filter((r) => !isBlankNeed(r)).slice(0, MAX_NEED_ROWS);
    setNeeds(saved.length ? saved : [newNeed()]);
    const att = attachments.current.get(id);
    attachments.current.delete(id);
    setPhotos(att?.photos ?? []);
    setDocs(att?.docs ?? []);
  }, []);

  // The project chosen last time on this phone (unless the link names one), and that project's unsent draft.
  const didRestore = useRef(false);
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- restoring saved state from this phone */
    // No catalogue from the server (offline page): the one saved on this phone.
    if (!productList?.length) setCatalogue(cachedProducts());
    else setCatalogue(productList);
    // Once only: a later refresh from the server (e.g. after another update is sent) never resets what's being typed.
    if (didRestore.current) return;
    didRestore.current = true;
    let id = initialProject ?? "";
    if (!initialProject) {
      const last = safeStorage(() => localStorage.getItem(LAST_PROJECT), null);
      if (last && (last === OTHER || projects.some((p) => p.id === last))) id = last;
      else if (projects.length === 1) id = projects[0].id;
    }
    setProjectId(id);
    showDraft(id);
    setRestored(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [initialProject, projects, productList, showDraft]);

  // Unsent text and materials are kept for this project (in case the app is closed mid-way).
  useEffect(() => {
    if (!restored) return;
    safeStorage(() => saveDraft(localStorage, projectId, { workDone, hours, issues, needs, jobName, jobLocation, ticketId }), undefined);
  }, [restored, projectId, workDone, hours, issues, needs, jobName, jobLocation, ticketId]);

  /**
   * A Daily Update template only fills the text and the materials rows. The project, date, hours,
   * photos and files always come from this update, never from the template. Nothing is posted.
   */
  async function applyTemplate(t: TemplateRow) {
    const p = parseBody("daily_update", t.body);
    if (!p.ok) return void toast.error(p.error);
    const b = p.body as DailyBody;
    const hasText = !!(workDone.trim() || issues.trim() || needs.some((r) => !isBlankNeed(r)));
    if (hasText && !(await confirm("Replace what you've typed?", { body: `“${t.name}” fills Work done, Issues & delays and Materials needed. Your project, date, hours and photos stay as they are.`, confirmLabel: "Replace", tone: "safe", cancelLabel: "Keep mine" }))) return;
    setWorkDone(b.work_done);
    setIssues(b.issues);
    const rows = b.materials.slice(0, MAX_NEED_ROWS).map((m) => ({ ...newNeed(), name: m.name, product_id: m.product_id, quantity: String(m.quantity), unit: m.unit }));
    setNeeds(rows.length ? rows : [newNeed()]);
    setApplied({ name: t.name, summary: summarize("daily_update", t.body) });
  }
  useTemplateLink("daily_update", (t) => void applyTemplate(t));

  const setNeed = (i: number, patch: Partial<NeedRow>) => setNeeds((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const current = { workDone, hours, issues, needs, jobName, jobLocation, ticketId };
  const typed = draftHasContent(current);
  const nameOf = (id: string) => (id === OTHER ? "Other job" : (projects.find((p) => p.id === id)?.name ?? "No project"));

  /**
   * Another project: each project keeps its own draft. What's here is kept for this project (text and
   * materials on the phone; photos and files while the page is open) and the other project's own draft is
   * shown. If either has something in it, this is said first. Nothing is posted. The choice is remembered.
   */
  async function changeProject(id: string) {
    if (id === projectId) return;
    const mine = draftParts(current, photos.length, docs.length);
    const theirsDraft = safeStorage(() => loadDraft(localStorage, id), null);
    const theirAtt = attachments.current.get(id);
    const theirs = draftParts(theirsDraft ?? {}, theirAtt?.photos.length ?? 0, theirAtt?.docs.length ?? 0);
    if (mine.length || theirs.length) {
      const from = nameOf(projectId);
      const to = nameOf(id);
      const ok = await confirm(`Switch to ${to}?`, {
        body: [
          mine.length ? `Your draft for ${from} (${listJoin(mine)}) is kept for ${from} — switch back to carry on with it.` : "",
          theirs.length ? `${to}'s own draft (${listJoin(theirs)}) is shown.` : `${to} starts empty.`,
          "Nothing is posted.",
        ]
          .filter(Boolean)
          .join(" "),
        confirmLabel: "Switch project",
        cancelLabel: `Stay on ${from}`,
        tone: "safe",
      });
      if (!ok) return;
    }
    safeStorage(() => saveDraft(localStorage, projectId, current), undefined);
    if (photos.length || docs.length) attachments.current.set(projectId, { photos, docs });
    v.reset();
    setProjectId(id);
    safeStorage(() => localStorage.setItem(LAST_PROJECT, id), undefined);
    showDraft(id);
  }

  /** Picked or typed an item: a product already listed (same unit and date) is added to that row instead. */
  function nameItem(i: number, name: string, product: Product | null) {
    const next = needs.map((x, j) => (j === i ? (product ? withName(x, name, product.id, product.unit) : withName(x, name, null)) : x));
    const merged = product ? mergeDuplicate(next, i) : null;
    if (!merged) return setNeeds(next);
    setNeeds(merged.rows);
    toast.info(`${name} is already in material ${merged.into + 1} — added there (now ${merged.total} ${next[i].unit}).`);
  }

  /** "Merge" on a typed repeat: the same as picking it. */
  function mergeRow(i: number) {
    const merged = mergeDuplicate(needs, i);
    if (!merged) return;
    setNeeds(merged.rows);
    toast.info(`Added to material ${merged.into + 1} (now ${merged.total} ${needs[i].unit}).`);
  }

  function resetForm() {
    setApplied(null);
    v.reset();
    photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setPhotos([]);
    setDocs([]);
    setWorkDone("");
    setHours("");
    setIssues("");
    setNeeds([newNeed()]);
    setJobName("");
    setJobLocation("");
    setTicketId("");
    setDate(today);
    setError(null);
  }

  /** Discard: throws away what's typed, the materials and the photos — after asking. */
  async function discard() {
    const ok = await confirm("Discard this update?", {
      body: "What you've typed, the materials and any photos or files are removed from this phone. Nothing has been sent.",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
    });
    if (!ok) return;
    safeStorage(() => clearDraft(localStorage, projectId), undefined);
    resetForm();
    toast.success("Draft discarded");
  }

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

  /** The files as a list of Files (for Mark up / Use original), keeping each one's id. */
  const setDocFiles = (files: File[]) => setDocs((d) => files.map((file) => d.find((x) => x.file === file) ?? { id: crypto.randomUUID(), file }));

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

  /** Removing a photo also removes its marked copy. */
  function removePhoto(id: string) {
    setPhotos((ps) => {
      ps.filter((x) => x.id === id || x.markedOf === id).forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return ps.filter((x) => x.id !== id && x.markedOf !== id);
    });
  }

  // Each field's message, beside it: shown once Post update was tapped, or after typing in a field and leaving it.
  const other = projectId === OTHER;
  const project = other ? null : projects.find((p) => p.id === projectId);
  const h = parseHours(hours);
  const errors: Record<string, string> = {};
  if (!other && !project) errors.project = "Choose the project — or “Other job” if it isn't a project";
  if (other && !jobName.trim()) errors.job = "Write which job it was, e.g. Call-out – Mr Borg, leaking pipe";
  if (!workDone.trim()) errors.work = "Write what you did today";
  if (h !== null && !Number.isFinite(h)) errors.hours = "Hours must be a number from 0 to 24, e.g. 7.5";
  if (date > today) errors.date = "The date can't be in the future";
  // Materials needed: only for a project (a request belongs to one); a started row must be finished.
  const canNeed = !!project;
  if (canNeed) Object.assign(errors, needErrors(needs, today));
  const groups = canNeed ? groupNeeds(needs) : [];
  const v = useValidation(errors);

  // The Post bar: what's still needed, or ready with what's going (live as the form is filled in).
  const missing = [errors.project || errors.job ? (other ? "the job" : "the project") : "", errors.work ? "work done" : ""].filter(Boolean);
  const problems = Object.keys(errors).filter((k) => !["project", "job", "work"].includes(k)).length;
  const status = postStatus({ missing: problems ? [...missing, `${problems} ${problems === 1 ? "thing" : "things"} to fix`] : missing, photos: photos.length, files: docs.length, requests: groups.length, preparing: processing });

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
        materials: groups.map((g) => ({ id: crypto.randomUUID(), needed_by: g.needed_by, items: g.items })),
        photos: photos.map((p) => ({ id: p.id, full: p.full, thumb: p.thumb, width: p.width, height: p.height, uploaded: false, ...(p.markedOf ? { marked: true } : {}) })),
        files: docs.map((d) => ({ id: d.id, blob: d.file, name: d.file.name.slice(0, 255), type: d.file.type, uploaded: false })),
      });
      safeStorage(() => localStorage.setItem(LAST_PROJECT, projectId), undefined);
      if (project) pushRecent("projects", project.id);
      safeStorage(() => clearDraft(localStorage, projectId), undefined);
      resetForm();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setError("This phone couldn't save the update. Check that the browser isn't in private mode and try again.");
    } finally {
      setSaving(false);
    }
  }


  return (
    <>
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
      <div className="-mb-2 flex flex-wrap items-center gap-2">
        <UseTemplateButton kind="daily_update" onApply={(t) => void applyTemplate(t)} />
        <span className="text-sm text-muted-foreground">Starter text and materials you use often.</span>
      </div>
      {applied && <AppliedTemplateNote name={applied.name} summary={applied.summary} onClear={() => setApplied(null)} />}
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
            onChange={(id) => void changeProject(id ?? "")}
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

      {photoFirst && (
        <>
      <Section id="photos" title={`Photos${photos.length ? ` (${photos.length})` : ""}`} hint={photoFirst ? "Take the photos first — then say what they show." : "Optional."} className={photoFirst ? "rounded-xl border-primary/40 bg-primary/5 px-3 pb-3" : undefined}>
        <div className="grid gap-2">
          <span className="sr-only">Photos {photos.length > 0 && `(${photos.length})`}</span>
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
                <li key={p.id} className="relative aspect-square overflow-hidden rounded-lg bg-muted" data-pending-photo={p.markedOf ? "marked" : "original"}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                  <img src={p.previewUrl} alt={p.markedOf ? "Marked copy" : "Photo"} className="size-full object-cover" />
                  <button
                    type="button"
                    onClick={() => removePhoto(p.id)}
                    aria-label={p.markedOf ? "Remove this marked copy" : "Remove this photo"}
                    className="absolute right-0 top-0 flex size-11 items-center justify-center text-white"
                  >
                    <span className="flex size-9 items-center justify-center rounded-full bg-black/60">
                      <X className="size-4" />
                    </span>
                  </button>
                  <PhotoTileMarkup photo={p} photos={photos} onChange={setPhotos} max={MAX_PHOTOS_PER_UPDATE} />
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
          <span className="text-sm font-medium">Files (PDF, drawings) {docs.length > 0 && `(${docs.length})`}</span>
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
                  <PendingFileMarkup file={d.file} files={docs.map((x) => x.file)} onChange={setDocFiles} max={MAX_FILES_PER_UPDATE} />
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${d.file.name}`} onClick={() => setDocFiles(withoutOriginal(docs.map((x) => x.file), d.file, originalOfFile))}>
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">PDFs, drawings and documents are sent as they are (up to 50 MB each) — e.g. a drawing you got on WhatsApp.</p>
        </div>
  
        </Section>
          </>
      )}
      <Section id="work" title="Work done">
      <Field id="d-work" label="What did you do?" required error={v.error("work")} onTouched={() => v.touch("work")}>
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
            inputMode="decimal"
            value={hours}
            maxLength={5}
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

      </Section>
      <Section id="issues" title="Issues & delays" hint="Optional — anything that held the work up.">
        <FormField id="d-issues" label="Issues or delays">
          <Textarea value={issues} onChange={(e) => setIssues(e.target.value)} maxLength={4000} placeholder="e.g. Waiting for the landlord's permit; materials arrived late." />
        </FormField>
      </Section>
      <Section
        id="materials"
        title="Materials needed"
        hint={canNeed ? "Optional. Each item is sent as a material request for this project — the office sees it in Materials." : "Choose a project first — a material request belongs to a project."}
      >
        {canNeed && (
          <>
            <ul className="grid gap-3">
              {needs.map((r, i) => {
                const unitIsCommon = COMMON_UNITS.includes(r.unit);
                return (
                  <li key={r.key} data-need-row={i} className="grid gap-2 rounded-xl border p-3">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <ProductPicker
                          products={catalogue}
                          onFound={keepFound}
                          value={r.name}
                          productId={r.product_id}
                          label={`Material ${i + 1}`}
                          onChange={({ name, product }) => nameItem(i, name, product)}
                          inline
                          invalid={!!v.error(`needs.${i}.name`)}
                        />
                      </div>
                      {(needs.length > 1 || !isBlankNeed(r)) && (
                        <Button type="button" variant="ghost" size="icon" aria-label={`Remove material ${i + 1}`} onClick={() => setNeeds((rs) => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [newNeed()]))}>
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                    {duplicateOf(needs, i) >= 0 ? (
                      // A repeat is said straight away (not only on Post), with a one-tap fix.
                      <div className="flex flex-wrap items-center gap-2 text-sm text-destructive" data-field-error data-need-duplicate={duplicateOf(needs, i) + 1}>
                        <AlertCircle className="size-4 shrink-0" aria-hidden />
                        <span className="min-w-0 flex-1">Already in material {duplicateOf(needs, i) + 1} — the same item can&apos;t be listed twice.</span>
                        <Button type="button" variant="outline" className="h-11" onClick={() => mergeRow(i)} data-need-merge>
                          Add to material {duplicateOf(needs, i) + 1}
                        </Button>
                      </div>
                    ) : (
                      v.error(`needs.${i}.name`) && (
                        <p className="flex items-start gap-1.5 text-sm text-destructive" data-field-error>
                          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {v.error(`needs.${i}.name`)}
                        </p>
                      )
                    )}
                    <div className="grid grid-cols-[5.5rem_1fr] gap-2 sm:grid-cols-[6rem_9rem_1fr]">
                      <label className="grid gap-1 text-xs text-muted-foreground">
                        Qty
                        <Input
                          inputMode="decimal"
                          value={r.quantity}
                          onChange={(e) => setNeed(i, { quantity: e.target.value })}
                          onBlur={() => r.name.trim() && afterClick(() => v.touch(`needs.${i}.quantity`))}
                          aria-label={`Quantity for material ${i + 1}`}
                          aria-invalid={v.error(`needs.${i}.quantity`) ? true : undefined}
                          placeholder="1"
                          data-need-qty
                        />
                      </label>
                      <label className="grid gap-1 text-xs text-muted-foreground">
                        Unit
                        <div className="flex gap-2">
                          <NativeSelect value={unitIsCommon ? r.unit : "other"} onChange={(e) => setNeed(i, { unit: e.target.value === "other" ? "" : e.target.value })} aria-label={`Unit for material ${i + 1}`}>
                            {COMMON_UNITS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                            <option value="other">Other…</option>
                          </NativeSelect>
                          {!unitIsCommon && <Input value={r.unit} onChange={(e) => setNeed(i, { unit: e.target.value })} aria-label={`Custom unit for material ${i + 1}`} placeholder="Unit" maxLength={20} className="w-24" />}
                        </div>
                      </label>
                      <label className="col-span-2 grid gap-1 text-xs text-muted-foreground sm:col-span-1">
                        Needed by (optional)
                        <Input type="date" min={today} value={r.needed_by} onChange={(e) => setNeed(i, { needed_by: e.target.value })} aria-label={`Needed by for material ${i + 1}`} aria-invalid={v.error(`needs.${i}.needed_by`) ? true : undefined} />
                      </label>
                    </div>
                    {(v.error(`needs.${i}.quantity`) || v.error(`needs.${i}.needed_by`)) && (
                      <p className="flex items-start gap-1.5 text-sm text-destructive" data-field-error>
                        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {v.error(`needs.${i}.quantity`) ?? v.error(`needs.${i}.needed_by`)}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            {needs.length < MAX_NEED_ROWS && (
              <Button type="button" variant="outline" className="justify-self-start" onClick={() => setNeeds((rs) => [...rs, newNeed()])}>
                <Plus aria-hidden /> Add another material
              </Button>
            )}
            {groups.length > 0 && (
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground" data-need-summary>
                <Package className="size-4" aria-hidden /> {needSummary(groups)} — sent with the update.
              </p>
            )}
          </>
        )}
      </Section>
      {!photoFirst && (
        <>
      <Section id="photos" title={`Photos${photos.length ? ` (${photos.length})` : ""}`} hint={photoFirst ? "Take the photos first — then say what they show." : "Optional."} className={photoFirst ? "rounded-xl border-primary/40 bg-primary/5 px-3 pb-3" : undefined}>
        <div className="grid gap-2">
          <span className="sr-only">Photos {photos.length > 0 && `(${photos.length})`}</span>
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
                <li key={p.id} className="relative aspect-square overflow-hidden rounded-lg bg-muted" data-pending-photo={p.markedOf ? "marked" : "original"}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                  <img src={p.previewUrl} alt={p.markedOf ? "Marked copy" : "Photo"} className="size-full object-cover" />
                  <button
                    type="button"
                    onClick={() => removePhoto(p.id)}
                    aria-label={p.markedOf ? "Remove this marked copy" : "Remove this photo"}
                    className="absolute right-0 top-0 flex size-11 items-center justify-center text-white"
                  >
                    <span className="flex size-9 items-center justify-center rounded-full bg-black/60">
                      <X className="size-4" />
                    </span>
                  </button>
                  <PhotoTileMarkup photo={p} photos={photos} onChange={setPhotos} max={MAX_PHOTOS_PER_UPDATE} />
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
          <span className="text-sm font-medium">Files (PDF, drawings) {docs.length > 0 && `(${docs.length})`}</span>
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
                  <PendingFileMarkup file={d.file} files={docs.map((x) => x.file)} onChange={setDocFiles} max={MAX_FILES_PER_UPDATE} />
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${d.file.name}`} onClick={() => setDocFiles(withoutOriginal(docs.map((x) => x.file), d.file, originalOfFile))}>
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">PDFs, drawings and documents are sent as they are (up to 50 MB each) — e.g. a drawing you got on WhatsApp.</p>
        </div>
  
        </Section>
          </>
      )}
      {/* Post stays in view while you fill it in: at the bottom of the screen on phones (hidden while typing),
          and at the bottom of the form on bigger screens. */}
      <div data-post-bar className="sticky bottom-0 z-20 -mx-6 -mb-6 hidden items-center gap-3 rounded-b-xl border-t bg-card/95 px-6 py-3 backdrop-blur md:flex">
        <Button type="submit" size="lg" disabled={saving || processing > 0} data-post-update>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
          Post update
        </Button>
        <span className={cn("min-w-0 flex-1 text-sm", status.ready ? "font-medium text-success" : "text-muted-foreground")} data-post-summary data-ready={status.ready || undefined} aria-live="polite">
          {status.text}
        </span>
        {(typed || photos.length > 0 || docs.length > 0) && (
          <Button type="button" variant="ghost" onClick={() => void discard()} data-discard>
            <Trash2 aria-hidden /> Discard
          </Button>
        )}
      </div>
      <StickyActions label="Post the update">
        <div className="grid w-full min-w-0 gap-1.5" data-post-stack>
        <p className={cn("text-center text-xs", status.ready ? "font-medium text-success" : "text-muted-foreground")} data-post-summary data-ready={status.ready || undefined} aria-live="polite">
          {status.text}
        </p>
        <div className="flex gap-2">
          {(typed || photos.length > 0 || docs.length > 0) && (
            <Button type="button" variant="outline" size="lg" onClick={() => void discard()} aria-label="Discard this update" data-discard>
              <Trash2 aria-hidden />
            </Button>
          )}
          <Button type="submit" size="lg" disabled={saving || processing > 0} data-primary-action className="flex-1">
            {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
            Post update
          </Button>
        </div>
        </div>
      </StickyActions>
    </form>
    {/* Outside the form: its buttons must never send the update. */}
    {dialog}
    </>
  );
}
