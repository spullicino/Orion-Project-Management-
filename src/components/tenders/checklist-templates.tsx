"use client";

import { ArrowDown, ArrowUp, Archive, ArchiveRestore, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { archiveTemplate, saveTemplate } from "@/app/(app)/tenders/workflow-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";

type Item = { title: string; kind: "document" | "step"; required: boolean; hint: string };
export type TemplateRow = { id: string; name: string; category_id: string | null; archived_at: string | null; items: Item[] };

/** List and change the checklist templates. Changing one affects tenders accepted from now on, not existing checklists. */
export function ChecklistTemplates({ templates, categories }: { templates: TemplateRow[]; categories: { id: string; name: string }[] }) {
  const [editing, setEditing] = useState<TemplateRow | "new" | null>(null);
  const router = useRouter();
  const catName = (id: string | null) => (id ? (categories.find((c) => c.id === id)?.name ?? id) : "General — any category");
  if (editing) return <Editor template={editing === "new" ? null : editing} categories={categories} onDone={() => setEditing(null)} />;
  return (
    <div className="grid gap-3">
      <Button className="justify-self-start" onClick={() => setEditing("new")} data-template-add>
        <Plus aria-hidden /> New checklist
      </Button>
      <ul className="grid gap-3 md:grid-cols-2">
        {templates.map((t) => (
          <li key={t.id} className={cn("grid content-start gap-2 rounded-xl border bg-card p-4", t.archived_at && "opacity-60")} data-template={t.id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{t.name}</p>
                <p className="text-sm text-muted-foreground">
                  {catName(t.category_id)} · {t.items.length} items, {t.items.filter((i) => i.required).length} required{t.archived_at ? " · archived" : ""}
                </p>
              </div>
              <div className="flex gap-1">
                <Button variant="outline" size="sm" onClick={() => setEditing(t)} aria-label={`Change ${t.name}`}>
                  <Pencil aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t.archived_at ? `Use ${t.name} again` : `Archive ${t.name}`}
                  onClick={async () => {
                    const res = await archiveTemplate(t.id, !t.archived_at);
                    if (!res.ok) return void toast.error(res.error);
                    toast.success(res.message ?? "Saved");
                    router.refresh();
                  }}
                >
                  {t.archived_at ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
                </Button>
              </div>
            </div>
            <ol className="grid list-decimal gap-0.5 pl-5 text-sm">
              {t.items.map((i, n) => (
                <li key={n}>
                  {i.title}
                  <span className="text-xs text-muted-foreground">
                    {" "}
                    · {i.kind === "document" ? "document" : "step"}
                    {i.required ? "" : " · optional"}
                  </span>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Editor({ template, categories, onDone }: { template: TemplateRow | null; categories: { id: string; name: string }[]; onDone: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(template?.name ?? "");
  const [category, setCategory] = useState(template?.category_id ?? "");
  const [items, setItems] = useState<Item[]>(template?.items.length ? template.items : [{ title: "", kind: "document", required: true, hint: "" }]);
  const [busy, setBusy] = useState(false);
  const setItem = (n: number, v: Partial<Item>) => setItems((x) => x.map((i, j) => (j === n ? { ...i, ...v } : i)));
  const move = (n: number, d: -1 | 1) =>
    setItems((x) => {
      const y = [...x];
      [y[n], y[n + d]] = [y[n + d], y[n]];
      return y;
    });
  const save = async () => {
    setBusy(true);
    const res = await saveTemplate({ id: template?.id, name, category_id: category, items });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message ?? "Saved");
    onDone();
    router.refresh();
  };
  return (
    <form
      className="grid gap-3 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      data-template-editor
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium">
          Name *
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Fire alarm submission" />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          For
          <NativeSelect value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">General — any category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>
      <ol className="grid gap-2">
        {items.map((i, n) => (
          <li key={n} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_auto]">
            <div className="grid gap-2">
              <Input value={i.title} onChange={(e) => setItem(n, { title: e.target.value })} maxLength={200} aria-label={`Item ${n + 1}`} placeholder="What's needed" />
              <Input value={i.hint} onChange={(e) => setItem(n, { hint: e.target.value })} maxLength={500} aria-label={`Hint for item ${n + 1}`} placeholder="Hint (optional)" />
              <div className="flex flex-wrap gap-3 text-sm">
                <NativeSelect value={i.kind} onChange={(e) => setItem(n, { kind: e.target.value as Item["kind"] })} aria-label={`Kind of item ${n + 1}`} className="w-40">
                  <option value="document">Document</option>
                  <option value="step">Step</option>
                </NativeSelect>
                <label className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" className="size-5" checked={i.required} onChange={(e) => setItem(n, { required: e.target.checked })} /> Required
                </label>
              </div>
            </div>
            <div className="flex gap-1 sm:flex-col">
              <Button type="button" variant="ghost" size="sm" disabled={n === 0} onClick={() => move(n, -1)} aria-label={`Move item ${n + 1} up`}>
                <ArrowUp aria-hidden />
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={n === items.length - 1} onClick={() => move(n, 1)} aria-label={`Move item ${n + 1} down`}>
                <ArrowDown aria-hidden />
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={items.length === 1} onClick={() => setItems((x) => x.filter((_, j) => j !== n))} aria-label={`Remove item ${n + 1}`}>
                <Trash2 aria-hidden />
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <Button type="button" variant="outline" className="justify-self-start" onClick={() => setItems((x) => [...x, { title: "", kind: "document", required: true, hint: "" }])}>
        <Plus aria-hidden /> Item
      </Button>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} data-template-save>
          Save checklist
        </Button>
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
