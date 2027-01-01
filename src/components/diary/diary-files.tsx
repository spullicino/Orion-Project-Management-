"use client";

import { Download, FileText, Loader2, Paperclip, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { createDailyFileUploads, deleteDailyFile, registerDailyFiles } from "@/app/(app)/daily-update/actions";
import { MarkedBadge, MarkUpButton } from "@/components/markup/markup";
import { PendingTray } from "@/components/markup/pending-tray";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { fileSize } from "@/lib/files";
import { canMarkUp, isMarkedName } from "@/lib/markup";
import { uploadWithProgress } from "@/lib/offline/upload";
import { DAILY_FILE_MAX_BYTES, DAILY_FILE_TYPES, MAX_FILES_PER_UPDATE } from "@/lib/validation/diary";
import type { DiaryFile } from "@/types/diary";

export const dailyFileHref = (id: string, download = false) => `/api/daily-files/${id}${download ? "?download=1" : ""}`;

/** One file: tap the name to open it (PDFs open in the phone's viewer), ⬇ to save it. */
export function DailyFileRow({
  file,
  onRemove,
  meta,
  onMarked,
}: {
  file: Pick<DiaryFile, "id" | "file_name" | "size_bytes"> & { mime_type?: string | null };
  onRemove?: () => void;
  meta?: React.ReactNode;
  /** Photos: Mark up makes a new marked copy (Prompt 17); the original stays. */
  onMarked?: (marked: File) => void | Promise<void>;
}) {
  return (
    <li className="flex items-center gap-2 rounded-lg border bg-card px-3 py-1">
      <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1 py-1.5">
        {/* A real link, opened straight from the tap: iPhones block windows opened after a wait. */}
        <a href={dailyFileHref(file.id)} target="_blank" rel="noopener" className="line-clamp-2 break-words text-sm font-medium text-primary hover:underline [overflow-wrap:anywhere]">
          {file.file_name}
        </a>
        <span className="block text-xs text-muted-foreground">
          {fileSize(file.size_bytes)}
          {meta}
        </span>
      </div>
      {isMarkedName(file.file_name) && <MarkedBadge className="shrink-0" />}
      {onMarked && canMarkUp(file.mime_type ?? null, file.file_name) && (
        <MarkUpButton className="shrink-0" source={{ url: dailyFileHref(file.id), name: file.file_name }} onMarked={onMarked} />
      )}
      <Button asChild variant="ghost" size="icon">
        <a href={dailyFileHref(file.id, true)} target="_blank" rel="noopener" aria-label={`Download ${file.file_name}`}>
          <Download />
        </a>
      </Button>
      {onRemove && (
        <Button variant="ghost" size="icon" aria-label={`Remove ${file.file_name}`} onClick={onRemove}>
          <Trash2 />
        </Button>
      )}
    </li>
  );
}

/** Files on a daily update, with "Add files" for the writer (24 hours) and managers. */
export function DiaryFiles({ updateId, files, canAdd, canRemove }: { updateId: string; files: DiaryFile[]; canAdd: boolean; canRemove: (f: DiaryFile) => boolean }) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();

  const [pending, setPending] = useState<File[]>([]);

  /** Picked files wait in the tray first, so a photo can be marked up before it's added (Prompt 17). */
  function pick(list: FileList | null) {
    if (!list?.length) return;
    // Read the files now: the picker is cleared straight after, which empties the list.
    const picked = Array.from(list);
    setPending((p) => [...p, ...picked]);
  }

  /** Uploads; resolves with the files that didn't go (so trying again never adds one twice). */
  async function add(chosen: File[]): Promise<File[]> {
    const tooBig = chosen.filter((f) => f.size > DAILY_FILE_MAX_BYTES);
    if (tooBig.length) toast.error(`${tooBig.map((f) => f.name).join(", ")} ${tooBig.length === 1 ? "is" : "are"} larger than 50 MB.`);
    const room = MAX_FILES_PER_UPDATE - files.length;
    const ok = chosen.filter((f) => f.size > 0 && f.size <= DAILY_FILE_MAX_BYTES).slice(0, Math.max(0, room));
    if (!ok.length) {
      if (room <= 0) toast.warning(`An update can have up to ${MAX_FILES_PER_UPDATE} files.`);
      return [];
    }
    let added = 0;
    try {
      for (const f of ok) {
        setUploading(`Uploading ${f.name}…`);
        const meta = { id: crypto.randomUUID(), name: f.name.slice(0, 255), type: f.type || null, size: f.size };
        const t = await createDailyFileUploads({ update_id: updateId, files: [meta] });
        if (!t.ok) throw new Error(t.error);
        await uploadWithProgress(t.data![0].url, f, (n) => setUploading(`Uploading ${f.name}… ${Math.round((n / f.size) * 100)}%`), f.type || "application/octet-stream", 10 * 60_000);
        const r = await registerDailyFiles({ update_id: updateId, files: [meta] });
        if (!r.ok) throw new Error(r.error);
        added++;
      }
      toast.success(added === 1 ? "File added" : `${added} files added`);
    } catch (e) {
      toast.error((e as Error).message || "The file couldn't be uploaded. Check the connection and try again.");
    } finally {
      setUploading(null);
      if (added) router.refresh();
    }
    return ok.slice(added);
  }

  if (!files.length && !canAdd) return null;
  return (
    <div className="mt-3 grid gap-2">
      {files.length > 0 && (
        <ul className="grid gap-1" aria-label="Files">
          {files.map((f) => (
            <DailyFileRow
              key={f.id}
              file={f}
              onMarked={
                canAdd
                  ? async (m) => {
                      if (!(await add([m])).length) router.refresh();
                    }
                  : undefined
              }
              onRemove={
                canRemove(f)
                  ? async () => {
                      if (!(await confirm(`Remove ${f.file_name}?`, { confirmLabel: "Remove" }))) return;
                      const res = await deleteDailyFile(f.id);
                      if (!res.ok) return void toast.error(res.error);
                      toast.success("File removed");
                      router.refresh();
                    }
                  : undefined
              }
            />
          ))}
        </ul>
      )}
      {canAdd && (
        <>
          <input ref={picker} type="file" accept={DAILY_FILE_TYPES} multiple className="sr-only" tabIndex={-1} aria-label="Choose files to attach" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
          <PendingTray files={pending} onChange={setPending} sending={!!uploading} max={MAX_FILES_PER_UPDATE} onSend={async () => setPending(await add(pending))} />
          <Button type="button" variant="outline" size="sm" className="justify-self-start" disabled={!!uploading} onClick={() => picker.current?.click()}>
            {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <Paperclip aria-hidden />}
            {uploading ?? "Add files"}
          </Button>
        </>
      )}
      {dialog}
    </div>
  );
}
