"use client";

import { FileText, Loader2, Upload, X } from "lucide-react";
import { useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { canMarkUp, withoutOriginal } from "@/lib/markup";
import { originalOfFile, PendingFileMarkup } from "./markup";

/**
 * Picked files waiting to be sent (Prompt 17): for screens that used to upload the moment a file was picked.
 * Each photo can be marked up first (the marked copy sits next to its original; both are sent), or removed.
 * Nothing is uploaded until `Add` is pressed; Cancel drops them all.
 */
export function PendingTray({
  files,
  onChange,
  onSend,
  sending = false,
  sendLabel,
  max,
}: {
  files: File[];
  onChange: (next: File[]) => void;
  onSend: () => void;
  sending?: boolean;
  sendLabel?: string;
  max?: number;
}) {
  const urls = useMemo(() => files.map((f) => (canMarkUp(f.type, f.name) ? URL.createObjectURL(f) : null)), [files]);
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls]);
  if (!files.length) return null;
  const label = sendLabel ?? `Add ${files.length} ${files.length === 1 ? "file" : "files"}`;
  return (
    <div className="grid gap-2 rounded-xl border border-dashed bg-muted/30 p-2" data-pending-tray data-count={files.length}>
      <p className="px-1 text-xs text-muted-foreground">Ready to add — mark up a photo first if it helps (the original is kept too).</p>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {files.map((f, i) => (
          <li key={`${f.name}-${f.lastModified}-${i}`} className="relative aspect-square overflow-hidden rounded-lg border bg-background" data-pending-file={f.name}>
            {urls[i] ? (
              // eslint-disable-next-line @next/next/no-img-element -- local preview of a picked file
              <img src={urls[i]!} alt={f.name} className="size-full object-cover" />
            ) : (
              <span className="flex size-full flex-col items-center justify-center gap-1 p-1 text-center text-xs text-muted-foreground">
                <FileText className="size-6" aria-hidden />
                <span className="line-clamp-2 break-all">{f.name}</span>
              </span>
            )}
            <PendingFileMarkup file={f} files={files} onChange={onChange} overlay max={max} />
            <button
              type="button"
              onClick={() => onChange(withoutOriginal(files, f, originalOfFile))}
              aria-label={`Remove ${f.name}`}
              disabled={sending}
              className="absolute right-1 top-1 flex size-11 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black/80"
            >
              <X className="size-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => onChange([])} disabled={sending}>
          Cancel
        </Button>
        <Button type="button" onClick={onSend} disabled={sending} data-pending-send>
          {sending ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />} {label}
        </Button>
      </div>
    </div>
  );
}
