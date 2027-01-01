"use client";

import { Archive, ArchiveRestore, Building2, Copy, Eye, LayoutTemplate, MoreHorizontal, Pencil, Plus, Search, Type, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useState } from "react";
import { toast } from "sonner";
import { archiveTemplate, duplicateTemplate, renameTemplate } from "@/app/(app)/templates/actions";
import { TemplateEditor, type EditorStart } from "@/components/templates/template-editor";
import { TemplateSummary } from "@/components/templates/template-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/ui/filter-chips";
import { Input } from "@/components/ui/input";
import { newId } from "@/lib/templates/client";
import { KIND_LABEL, TEMPLATE_KINDS, blankBody, oneLine, summarize, type TemplateKind, type TemplateRow, type TemplateScope } from "@/lib/templates/model";
import { cn } from "@/lib/utils";

type Rights = Record<TemplateKind, { use: boolean; company: boolean }>;

/** Where a template is used: the normal create form, opened with it filled in for review. */
export function templateUseHref(kind: TemplateKind, id: string, role: string): string | null {
  const manager = role === "admin" || role === "manager";
  switch (kind) {
    case "project":
      return `/projects/new?template=${id}`;
    case "task":
      return manager ? `/my-tasks?general=new&template=${id}` : null; // technicians: on a project's board
    case "ticket":
      return `/aftersales?new=1&template=${id}`;
    case "daily_update":
      return `/daily-update?template=${id}`;
    case "material_request":
      return `/materials?new=1&template=${id}`;
  }
}

export function TemplatesLibrary({ templates, rights, meId, role, people, categories }: { templates: TemplateRow[]; rights: Rights; meId: string; role: string; people: { id: string; name: string }[]; categories: { id: string; name: string }[] }) {
  const router = useRouter();
  const kinds = TEMPLATE_KINDS.filter((k) => rights[k].use);
  const [kind, setKind] = useState<TemplateKind | null>(null);
  const [q, setQ] = useState("");
  const [editor, setEditor] = useState<EditorStart | null>(null);
  const [preview, setPreview] = useState<TemplateRow | null>(null);
  const [rename, setRename] = useState<{ t: TemplateRow; name: string } | null>(null);
  const [dup, setDup] = useState<{ t: TemplateRow; name: string; scope: TemplateScope } | null>(null);
  const [newKind, setNewKind] = useState(false);
  const [busy, setBusy] = useState(false);
  const known = useMemo(() => ({ people: new Map(people.map((p) => [p.id, p.name])), categories: new Map(categories.map((c) => [c.id, c.name])) }), [people, categories]);

  const canManage = (t: TemplateRow) => (t.scope === "personal" ? t.owner_id === meId : rights[t.kind].company);
  const shown = templates.filter((t) => (!kind || t.kind === kind) && (!q.trim() || `${t.name} ${t.note ?? ""} ${oneLine(t.kind, t.body)}`.toLowerCase().includes(q.trim().toLowerCase())));
  const live = shown.filter((t) => !t.archived_at);
  const archived = shown.filter((t) => t.archived_at);
  const refresh = () => router.refresh();

  const run = async (p: Promise<{ ok: boolean; error?: string; message?: string }>) => {
    setBusy(true);
    const r: { ok: boolean; error?: string; message?: string } = await p.catch(() => ({ ok: false, error: "Couldn't reach the server — check your signal." }));
    setBusy(false);
    if (!r.ok) toast.error(r.error);
    else {
      if (r.message) toast.success(r.message);
      refresh();
    }
    return r.ok;
  };

  const card = (t: TemplateRow) => {
    const href = templateUseHref(t.kind, t.id, role);
    const mine = canManage(t);
    return (
      <li className={cn("flex items-start gap-3 rounded-2xl border bg-card p-3 md:p-4", t.archived_at && "opacity-75")} data-template-card={t.name}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">{t.name}</p>
            <Badge variant="secondary" className="gap-1">
              {t.scope === "company" ? <Building2 className="size-3" aria-hidden /> : <UserRound className="size-3" aria-hidden />}
              {t.scope === "company" ? "Company" : "Mine"}
            </Badge>
            {t.archived_at && <Badge variant="outline">Archived</Badge>}
          </div>
          <p className="mt-0.5 truncate text-sm text-muted-foreground">{t.note || oneLine(t.kind, t.body)}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => setPreview(t)} data-template-preview>
              <Eye aria-hidden /> Preview
            </Button>
            {!t.archived_at && href && (
              <Button asChild className="h-11">
                <Link href={href} data-template-use>
                  Use
                </Link>
              </Button>
            )}
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label={`More for ${t.name}`} data-template-menu>
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {mine && !t.archived_at && (
              <DropdownMenuItem onSelect={() => setEditor({ id: t.id, kind: t.kind, scope: t.scope, name: t.name, note: t.note, body: t.body })}>
                <Pencil aria-hidden /> Edit
              </DropdownMenuItem>
            )}
            {mine && (
              <DropdownMenuItem onSelect={() => setRename({ t, name: t.name })}>
                <Type aria-hidden /> Rename
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => setDup({ t, name: `${t.name} (copy)`.slice(0, 120), scope: rights[t.kind].company && t.scope === "company" ? "company" : "personal" })}>
              <Copy aria-hidden /> Duplicate
            </DropdownMenuItem>
            {mine && (
              <DropdownMenuItem onSelect={() => void run(archiveTemplate(t.id, !t.archived_at))} data-template-archive>
                {t.archived_at ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />} {t.archived_at ? "Bring back" : "Archive"}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
    );
  };

  return (
    <div className="grid gap-4" data-templates-library>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search templates" aria-label="Search templates" className="pl-9" />
        </div>
        <Button className="h-11" onClick={() => setNewKind(true)} data-new-template>
          <Plus aria-hidden /> New template
        </Button>
      </div>
      <FilterChips label="Type" value={kind} onChange={setKind} clearable options={kinds.map((k) => ({ value: k, label: KIND_LABEL[k].many, count: templates.filter((t) => t.kind === k && !t.archived_at).length }))} />

      {!live.length && !archived.length ? (
        <EmptyState
          icon={LayoutTemplate}
          title={templates.length ? "No template matches" : "No templates yet"}
          description={templates.length ? "Try another word or type." : "Make one here, or use “Save as template” on a task, ticket, update, request or project you've already made."}
        />
      ) : (
        (kind ? [kind] : kinds).map((k) => {
          const items = live.filter((t) => t.kind === k);
          if (!items.length) return null;
          return (
            <section key={k} className="grid gap-2" aria-labelledby={`tpl-${k}`} data-template-group={k}>
              <h2 id={`tpl-${k}`} className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                {KIND_LABEL[k].many} · {items.length}
              </h2>
              <ul className="grid gap-2 md:grid-cols-2">
                {items.map((t) => (
                  <Fragment key={t.id}>{card(t)}</Fragment>
                ))}
              </ul>
            </section>
          );
        })
      )}
      {archived.length > 0 && (
        <details className="rounded-2xl border bg-muted/30 p-3" data-template-archived>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">Archived · {archived.length} (not offered when creating)</summary>
          <ul className="mt-2 grid gap-2 md:grid-cols-2">
            {archived.map((t) => (
              <Fragment key={t.id}>{card(t)}</Fragment>
            ))}
          </ul>
        </details>
      )}
      {!rights.task.use && !rights.ticket.use && <p className="text-sm text-muted-foreground">Your role can&apos;t create records that use templates.</p>}

      {/* Choose the type of a new template. */}
      <Dialog open={newKind} onOpenChange={setNewKind}>
        <DialogContent title="New template" description="What is it for?">
          <ul className="grid gap-2">
            {kinds.map((k) => (
              <li key={k}>
                <button
                  type="button"
                  className="flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left hover:bg-accent"
                  onClick={() => {
                    setNewKind(false);
                    setEditor({ kind: k, name: "", body: blankBody(k), scope: rights[k].company ? "company" : "personal" });
                  }}
                  data-new-template-kind={k}
                >
                  <LayoutTemplate className="size-4 text-primary" aria-hidden /> {KIND_LABEL[k].one}
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      {/* Preview: exactly what it fills and what's still chosen each time. */}
      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        {preview && (
          <DialogContent title={preview.name} description={`${KIND_LABEL[preview.kind].one} template · ${preview.scope === "company" ? "Company" : "Only you"}`} className="max-w-lg" data-template-preview-dialog>
            {preview.note && <p className="text-sm">{preview.note}</p>}
            <TemplateSummary summary={summarize(preview.kind, preview.body, known)} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" className="h-11" onClick={() => setPreview(null)}>
                Close
              </Button>
              {!preview.archived_at && templateUseHref(preview.kind, preview.id, role) && (
                <Button asChild className="h-11">
                  <Link href={templateUseHref(preview.kind, preview.id, role)!}>Use it</Link>
                </Button>
              )}
            </div>
            {preview.kind === "task" && !templateUseHref("task", preview.id, role) && <p className="text-sm text-muted-foreground">Use it on a project&apos;s board: Add task → Use template.</p>}
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={!!rename} onOpenChange={(o) => !o && setRename(null)}>
        {rename && (
          <DialogContent title="Rename template">
            <form
              className="grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await run(renameTemplate(rename.t.id, rename.name))) setRename(null);
              }}
            >
              <Input value={rename.name} onChange={(e) => setRename({ ...rename, name: e.target.value })} maxLength={120} aria-label="Template name" autoFocus />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" className="h-11" onClick={() => setRename(null)}>
                  Cancel
                </Button>
                <Button type="submit" className="h-11" disabled={busy || !rename.name.trim()}>
                  Rename
                </Button>
              </div>
            </form>
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={!!dup} onOpenChange={(o) => !o && setDup(null)}>
        {dup && (
          <DialogContent title="Duplicate template" description="Make a copy to change without touching the original.">
            <form
              className="grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                if (await run(duplicateTemplate({ from: dup.t.id, id: newId(), scope: dup.scope, name: dup.name }))) setDup(null);
              }}
            >
              <Input value={dup.name} onChange={(e) => setDup({ ...dup, name: e.target.value })} maxLength={120} aria-label="Name of the copy" autoFocus />
              {rights[dup.t.kind].company && (
                <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Who can use the copy">
                  {(["personal", "company"] as const).map((s) => (
                    <label key={s} className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3", dup.scope === s && "border-primary bg-primary/5")}>
                      <input type="radio" name="dup-scope" className="size-5 accent-[var(--primary)]" checked={dup.scope === s} onChange={() => setDup({ ...dup, scope: s })} />
                      <span className="text-sm">{s === "personal" ? "Just me" : "Everyone (company)"}</span>
                    </label>
                  ))}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" className="h-11" onClick={() => setDup(null)}>
                  Cancel
                </Button>
                <Button type="submit" className="h-11" disabled={busy || !dup.name.trim()} data-duplicate-save>
                  Duplicate
                </Button>
              </div>
            </form>
          </DialogContent>
        )}
      </Dialog>

      {editor && <TemplateEditor start={editor} onClose={() => setEditor(null)} onSaved={refresh} />}
    </div>
  );
}
