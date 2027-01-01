"use client";

import { Camera, Paperclip, X } from "lucide-react";
import { useRef } from "react";
import { originalOfFile, PendingFileMarkup } from "@/components/markup/markup";
import { withoutOriginal } from "@/lib/markup";
import { Button } from "@/components/ui/button";

/** Take a photo or choose files (up to 10), shown as removable chips. Photos can be marked up (Prompt 17). */
export function AttachFiles({ files, onChange, disabled }: { files: File[]; onChange: (f: File[]) => void; disabled?: boolean }) {
  const camera = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const add = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange([...files, ...Array.from(e.target.files ?? [])].slice(0, 10));
    e.target.value = "";
  };
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={add} />
        <input ref={pick} type="file" multiple className="hidden" onChange={add} />
        <Button type="button" variant="outline" onClick={() => camera.current?.click()} disabled={disabled}>
          <Camera aria-hidden /> Take photo
        </Button>
        <Button type="button" variant="outline" onClick={() => pick.current?.click()} disabled={disabled}>
          <Paperclip aria-hidden /> Add files
        </Button>
      </div>
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="inline-flex min-h-9 max-w-full flex-wrap items-center gap-1 rounded-full border bg-muted/50 pl-3 text-sm" data-pending-file={f.name}>
              <span className="truncate">{f.name}</span>
              <PendingFileMarkup file={f} files={files} onChange={onChange} max={10} />
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onChange(withoutOriginal(files, f, originalOfFile))} className="hit-44 flex size-9 items-center justify-center">
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
