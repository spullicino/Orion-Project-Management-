"use client";

import { Download, FileText, Loader2, Paperclip, X } from "lucide-react";
import { useRef, useState } from "react";
import { MarkedBadge, MarkUpButton, originalOfFile, PendingFileMarkup } from "@/components/markup/markup";
import { Button } from "@/components/ui/button";
import { canMarkUp, isMarkedName, withoutOriginal } from "@/lib/markup";
import { MentionBox, keptMentions, type MentionPerson } from "@/components/ui/mention-box";

export type CommentFile = { id: string; file_name: string; mime_type: string | null };

/** Files are only stored with a comment, so a comment of files alone has this as its text. */
export const FILES_ONLY = "📎";

export const COMMENT_FILE_TYPES = "image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.dwg,.txt,.csv,.zip";

/**
 * Photos, videos and files under a comment. With `onRemove`, each has a ✕ to take it off. With `onMarked`,
 * photos get Mark up: the new marked copy goes to the caller (e.g. into the comment box) — the original stays.
 */
export function CommentFileList({
  files,
  href,
  onRemove,
  onMarked,
}: {
  files: CommentFile[];
  href: (id: string) => string;
  onRemove?: (file: CommentFile) => void;
  onMarked?: (marked: File, original: CommentFile) => void;
}) {
  if (!files.length) return null;
  const remove = (f: CommentFile) =>
    onRemove && (
      <button
        type="button"
        aria-label={`Remove ${f.file_name}`}
        className="absolute -right-2 -top-2 flex size-8 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm hover:text-destructive"
        onClick={() => onRemove(f)}
      >
        <X className="size-4" aria-hidden />
      </button>
    );
  return (
    <ul className="mt-2 flex flex-wrap gap-3">
      {files.map((f) =>
        f.mime_type?.startsWith("video/") ? (
          <li key={f.id} className="relative w-full max-w-xs">
            {/* Plays in the app; the link gives a fresh, short-lived address to the file. */}
            <video controls preload="metadata" playsInline src={href(f.id)} className="w-full rounded-lg border bg-black" aria-label={f.file_name} />
            <a href={`${href(f.id)}?download=1`} className="mt-1 inline-flex h-9 items-center gap-1 text-xs text-primary hover:underline">
              <Download className="size-3.5" aria-hidden /> {f.file_name}
            </a>
            {remove(f)}
          </li>
        ) : f.mime_type?.startsWith("image/") ? (
          <li key={f.id} className="relative">
            <a href={href(f.id)} target="_blank" rel="noopener" aria-label={`Open ${f.file_name}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- private file through our own link */}
              <img src={href(f.id)} alt={f.file_name} loading="lazy" className="size-20 rounded-lg border object-cover" />
            </a>
            {isMarkedName(f.file_name) && <MarkedBadge className="absolute bottom-1 left-1" />}
            {onMarked && canMarkUp(f.mime_type, f.file_name) && (
              <MarkUpButton overlay className="absolute -bottom-2 -right-2 size-11" source={{ url: href(f.id), name: f.file_name }} onMarked={(m) => onMarked(m, f)} />
            )}
            {remove(f)}
          </li>
        ) : (
          <li key={f.id} className="inline-flex h-11 max-w-64 items-center rounded-lg border bg-card">
            <a href={href(f.id)} target="_blank" rel="noopener" className="inline-flex h-full min-w-0 items-center gap-1.5 px-2 text-sm text-primary hover:underline">
              <FileText className="size-4 shrink-0" aria-hidden /> <span className="truncate">{f.file_name}</span>
            </a>
            {onRemove && (
              <button
                type="button"
                aria-label={`Remove ${f.file_name}`}
                className="flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-destructive"
                onClick={() => onRemove(f)}
              >
                <X className="size-4" aria-hidden />
              </button>
            )}
          </li>
        ),
      )}
    </ul>
  );
}

/**
 * Files chosen but not sent yet, each with a ✕. With `onChange`, photos can be marked up first (Prompt 17):
 * the marked copy sits next to its original and both are sent; ✕ on an original removes its copy too.
 */
export function PendingFiles({ files, onRemove, onChange, max = 10 }: { files: File[]; onRemove: (index: number) => void; onChange?: (next: File[]) => void; max?: number }) {
  if (!files.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {files.map((f, i) => (
        <li key={`${f.name}-${i}`} className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border bg-card py-1 pl-2 text-sm" data-pending-file={f.name}>
          <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="max-w-44 truncate">{f.name}</span>
          {onChange && <PendingFileMarkup file={f} files={files} onChange={onChange} max={max} />}
          <button
            type="button"
            aria-label={`Remove ${f.name}`}
            className="hit-44 flex size-9 shrink-0 items-center justify-center rounded-md hover:bg-accent"
            onClick={() => (onChange ? onChange(withoutOriginal(files, f, originalOfFile)) : onRemove(i))}
          >
            <X className="size-4" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Edit your own comment in place: the text (with @tags), remove files (✕, after a
 * confirm) and add new ones (📎). Replace a file = remove it and add the new one.
 */
export function CommentEditForm({
  body,
  mentions,
  people,
  files,
  href,
  maxLength,
  onRemoveFile,
  onSave,
  onCancel,
}: {
  body: string;
  mentions: string[];
  people: MentionPerson[];
  files: CommentFile[];
  href: (id: string) => string;
  maxLength: number;
  /** Resolves true once the file is gone. */
  onRemoveFile: (file: CommentFile) => Promise<boolean>;
  /** Saves the text and uploads the new files; resolves true when done. */
  onSave: (body: string, mentions: string[], newFiles: File[]) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [text, setText] = useState(body === FILES_ONLY ? "" : body);
  const [tagged, setTagged] = useState<MentionPerson[]>(() => people.filter((p) => mentions.includes(p.id)));
  const [added, setAdded] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const empty = !text.trim() && !files.length && !added.length;

  async function save() {
    if (empty) return;
    setSaving(true);
    const ok = await onSave(text.trim() || FILES_ONLY, keptMentions(text, tagged), added);
    setSaving(false);
    if (ok) setAdded([]);
  }

  return (
    <form
      className="mt-1 grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <MentionBox
        value={text}
        onValueChange={setText}
        people={people}
        onPick={(p) => setTagged((t) => (t.some((x) => x.id === p.id) ? t : [...t, p]))}
        placeholder={files.length || added.length ? "Text (optional)" : "Write a comment"}
        aria-label="Edit comment"
        className="min-h-11 bg-background"
        rows={3}
        maxLength={maxLength}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
        }}
      />
      <CommentFileList files={files} href={href} onRemove={(f) => void onRemoveFile(f)} onMarked={(m) => setAdded((fs) => [...fs, m].slice(0, 10))} />
      <PendingFiles files={added} onRemove={(i) => setAdded((fs) => fs.filter((_, j) => j !== i))} onChange={setAdded} />
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={picker}
          type="file"
          multiple
          accept={COMMENT_FILE_TYPES}
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose photos or files to add"
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            setAdded((fs) => [...fs, ...picked].slice(0, 10));
            e.target.value = "";
          }}
        />
        <Button type="button" variant="outline" size="sm" className="h-11" disabled={saving} onClick={() => picker.current?.click()}>
          <Paperclip /> Add files
        </Button>
        <span className="flex-1" />
        <Button type="button" variant="ghost" className="h-11" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="h-11" disabled={saving || empty}>
          {saving && <Loader2 className="animate-spin" />} Save
        </Button>
      </div>
    </form>
  );
}
