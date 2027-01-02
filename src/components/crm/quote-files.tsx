"use client";

import { Download, Loader2, Paperclip, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { addAttachment, attachmentUploadTicket, removeAttachment, updateAttachment } from "@/app/(app)/crm/quotes/send-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import type { QuoteFile } from "@/lib/data/quotes";
import { ATTACHMENT_KIND_LABEL, ATTACHMENT_KINDS, MAX_ATTACHMENT_BYTES } from "@/lib/quote-send";
import { createClient } from "@/lib/supabase/client";

const size = (b: number | null) => (b === null ? "" : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const guessKind = (name: string) => (/\.(dwg|dxf)$/i.test(name) || /drawing|layout|plan/i.test(name) ? "drawing" : /datasheet|data sheet/i.test(name) ? "datasheet" : /spec/i.test(name) ? "spec" : "other");

/**
 * A revision's files (25B): drawings, specifications, datasheets. "Customer can see" files are listed on the
 * PDF and downloadable from the client's link; the rest stay internal. Every download is logged.
 */
export function QuoteFiles({ revisionId, files, canEdit, ready }: { revisionId: string; files: QuoteFile[]; canEdit: boolean; ready: boolean }) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (!ready) return <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Files come with database update 0081.</p>;

  async function upload(list: FileList) {
    setBusy("upload");
    let added = 0;
    for (const file of Array.from(list)) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        toast.error(`${file.name} is over 25 MB`);
        continue;
      }
      const t = await attachmentUploadTicket({ revision_id: revisionId, name: file.name, size: file.size });
      if (!t.ok || !t.data) {
        toast.error(t.ok ? "Couldn't start the upload" : t.error);
        continue;
      }
      const up = await createClient().storage.from("quotes").uploadToSignedUrl(t.data.path, t.data.token, file, { contentType: file.type || "application/octet-stream" });
      if (up.error) {
        toast.error(`${file.name}: ${up.error.message}`);
        continue;
      }
      const r = await addAttachment({ revision_id: revisionId, path: t.data.path, name: file.name, kind: guessKind(file.name), size: file.size, visible: true });
      if (!r.ok) toast.error(`${file.name}: ${r.error}`);
      else added++;
    }
    setBusy(null);
    if (input.current) input.current.value = "";
    if (added) toast.success(added === 1 ? "File added" : `${added} files added`);
    router.refresh();
  }

  async function update(f: QuoteFile, patch: { visible?: boolean; kind?: string }) {
    setBusy(f.id);
    const r = await updateAttachment({ id: f.id, visible: patch.visible ?? f.include_in_pack, kind: patch.kind ?? f.kind });
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    router.refresh();
  }

  return (
    <div className="grid gap-3 pb-24 md:pb-4" data-files>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <input ref={input} type="file" multiple className="sr-only" id="quote-files" onChange={(e) => e.target.files?.length && upload(e.target.files)} />
          <Button className="h-11" disabled={!!busy} onClick={() => input.current?.click()}>
            {busy === "upload" ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />} Add files
          </Button>
          <span className="text-sm text-muted-foreground">Up to 25 MB each. New files are visible to the client — turn it off for internal ones.</span>
        </div>
      )}
      {files.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">No files on this revision.</CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="divide-y p-0">
            {files.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-3 p-3">
                <Paperclip className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <a href={`/api/quotes/files/${f.id}`} className="block truncate font-medium text-primary hover:underline">
                    {f.name}
                  </a>
                  <span className="text-xs text-muted-foreground">
                    {ATTACHMENT_KIND_LABEL[f.kind as keyof typeof ATTACHMENT_KIND_LABEL] ?? f.kind} {size(f.size_bytes)}
                  </span>
                </div>
                {canEdit ? (
                  <NativeSelect aria-label={`Kind of ${f.name}`} value={f.kind} disabled={busy === f.id} onChange={(e) => update(f, { kind: e.target.value })} className="h-11 w-36 text-base md:text-sm">
                    {ATTACHMENT_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {ATTACHMENT_KIND_LABEL[k]}
                      </option>
                    ))}
                  </NativeSelect>
                ) : null}
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <Switch checked={f.include_in_pack} disabled={!canEdit || busy === f.id} onCheckedChange={(v) => update(f, { visible: v })} aria-label={`Customer can see ${f.name}`} />
                  Customer can see
                </label>
                <Button asChild variant="ghost" size="icon" className="size-11" aria-label={`Download ${f.name}`}>
                  <a href={`/api/quotes/files/${f.id}`}>
                    <Download aria-hidden />
                  </a>
                </Button>
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11 text-destructive"
                    aria-label={`Remove ${f.name}`}
                    disabled={!!busy}
                    onClick={async () => {
                      if (!(await confirm(`Remove ${f.name}?`, { body: "It's taken off this revision. Earlier revisions keep their copy.", confirmLabel: "Remove" }))) return;
                      setBusy(f.id);
                      const r = await removeAttachment({ id: f.id });
                      setBusy(null);
                      if (!r.ok) return void toast.error(r.error);
                      router.refresh();
                    }}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      {dialog}
    </div>
  );
}
