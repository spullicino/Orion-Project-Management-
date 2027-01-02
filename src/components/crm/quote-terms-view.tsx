"use client";

import { Archive, ArchiveRestore, Loader2, Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { saveTerms } from "@/app/(app)/crm/quotes/terms/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { TermKind, TermsEntry } from "@/lib/data/quotes";
import { TERM_KIND_LABEL } from "@/lib/quote-terms";

const KINDS = Object.keys(TERM_KIND_LABEL) as TermKind[];
type Editing = { id: string | null; kind: TermKind; title: string; body: string; archived: boolean };

/** CRM → Quote terms: standard wording people insert into a quote's texts (Terms tab → Insert from library). */
export function QuoteTermsView({ entries, canEdit }: { entries: TermsEntry[]; canEdit: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const shown = entries.filter((e) => showArchived || !e.archived_at);

  async function save(e: Editing) {
    setBusy(true);
    const r = await saveTerms(e);
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    toast.success(e.archived ? "Archived" : "Saved");
    setEditing(null);
    router.refresh();
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && (
          <Button className="h-11" onClick={() => setEditing({ id: null, kind: "terms", title: "", body: "", archived: false })}>
            <Plus aria-hidden /> Add wording
          </Button>
        )}
        {entries.some((e) => e.archived_at) && (
          <Button variant="ghost" className="h-11" onClick={() => setShowArchived((x) => !x)}>
            {showArchived ? "Hide archived" : "Show archived"}
          </Button>
        )}
      </div>
      {shown.length === 0 && (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            No standard wording yet.{canEdit ? " Add your usual terms, exclusions and payment terms once, then insert them into any quote." : " A CRM manager can add it."}
          </CardContent>
        </Card>
      )}
      {KINDS.map((k) => {
        const list = shown.filter((e) => e.kind === k);
        if (!list.length) return null;
        return (
          <section key={k} className="grid gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{TERM_KIND_LABEL[k]}</h2>
            {list.map((e) => (
              <Card key={e.id} className={e.archived_at ? "opacity-60" : undefined}>
                <CardContent className="flex items-start gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {e.title}
                      {e.archived_at && <span className="ml-2 text-xs text-muted-foreground">(archived)</span>}
                    </p>
                    <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-muted-foreground">{e.body}</p>
                  </div>
                  {canEdit && (
                    <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label={`Edit ${e.title}`} onClick={() => setEditing({ id: e.id, kind: e.kind, title: e.title, body: e.body, archived: !!e.archived_at })}>
                      <Pencil aria-hidden />
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </section>
        );
      })}
      {editing && (
        <Dialog open onOpenChange={(o) => !o && !busy && setEditing(null)}>
          <DialogContent title={editing.id ? "Edit wording" : "Add wording"} description="Used when someone inserts it into a quote. Changing it here doesn't change quotes already written." className="max-w-xl">
            <FormField id="terms-kind" label="Goes in">
              <NativeSelect value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as TermKind })} className="h-11 text-base md:text-sm">
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {TERM_KIND_LABEL[k]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="terms-title" label="Name" hint="e.g. Standard CCTV exclusions">
              <Input value={editing.title} maxLength={120} onChange={(e) => setEditing({ ...editing, title: e.target.value })} className="h-11 text-base md:text-sm" />
            </FormField>
            <FormField id="terms-body" label="Wording">
              <Textarea rows={8} value={editing.body} maxLength={8000} onChange={(e) => setEditing({ ...editing, body: e.target.value })} className="text-base md:text-sm" />
            </FormField>
            <div className="flex flex-wrap justify-between gap-2">
              {editing.id ? (
                <Button variant="outline" className="h-11" disabled={busy} onClick={() => save({ ...editing, archived: !editing.archived })}>
                  {editing.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />} {editing.archived ? "Bring back" : "Archive"}
                </Button>
              ) : (
                <span />
              )}
              <Button className="h-11" disabled={busy} onClick={() => save(editing)}>
                {busy && <Loader2 className="animate-spin" aria-hidden />} Save
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
