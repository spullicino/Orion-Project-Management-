"use client";

import { Loader2, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { saveCrmCategory } from "@/app/(app)/crm/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

type Category = { id: string; name: string; owner_id: string | null; team_id: string | null; backup_id: string | null; approver_id: string | null; archived_at: string | null };
type Named = { id: string; name: string };

/** Work categories and who owns each (used to route tenders and opportunities; later steps). Administrators edit. */
export function CategoriesView({ categories, people, teams, canEdit }: { categories: Category[]; people: Named[]; teams: Named[]; canEdit: boolean }) {
  const [editing, setEditing] = useState<Category | null>(null);
  const who = (id: string | null) => (id ? (people.find((p) => p.id === id)?.name ?? "—") : "—");
  const team = (id: string | null) => (id ? (teams.find((t) => t.id === id)?.name ?? "—") : "—");
  return (
    <>
      <ul className="grid divide-y overflow-hidden rounded-xl border bg-card">
        {categories.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 md:px-4" data-category={c.id}>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 font-medium">
                {c.name} {c.archived_at && <Badge variant="outline">Archived</Badge>}
              </span>
              <span className="block text-sm text-muted-foreground">
                Owner {who(c.owner_id)} · Backup {who(c.backup_id)} · Approver {who(c.approver_id)} · Team {team(c.team_id)}
              </span>
            </span>
            {canEdit && (
              <Button size="sm" variant="outline" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                <Pencil aria-hidden /> Edit
              </Button>
            )}
          </li>
        ))}
      </ul>
      {editing && <CategoryDialog category={editing} people={people} teams={teams} onClose={() => setEditing(null)} />}
    </>
  );
}

function CategoryDialog({ category, people, teams, onClose }: { category: Category; people: Named[]; teams: Named[]; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    name: category.name,
    owner_id: category.owner_id ?? "",
    backup_id: category.backup_id ?? "",
    approver_id: category.approver_id ?? "",
    team_id: category.team_id ?? "",
    archived: !!category.archived_at,
  });
  const [busy, setBusy] = useState(false);
  const person = (k: "owner_id" | "backup_id" | "approver_id", text: string) => (
    <label className="grid gap-1 text-sm font-medium">
      {text}
      <NativeSelect value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>
        <option value="">Nobody</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={`Category: ${category.name}`} description="Who looks after this kind of work. Only staff can be chosen.">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveCrmCategory({ id: category.id, ...f });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Saved");
            router.refresh();
            onClose();
          }}
        >
          <label className="grid gap-1 text-sm font-medium">
            Name
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {person("owner_id", "Owner")}
            {person("backup_id", "Backup")}
            {person("approver_id", "Approver")}
            <label className="grid gap-1 text-sm font-medium">
              Team
              <NativeSelect value={f.team_id} onChange={(e) => setF({ ...f, team_id: e.target.value })}>
                <option value="">No team</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          </div>
          <label className="flex min-h-11 items-center gap-3 rounded-xl border p-3 text-sm">
            <input type="checkbox" className="size-5 accent-primary" checked={f.archived} onChange={(e) => setF({ ...f, archived: e.target.checked })} />
            <span>
              <span className="block font-medium">Archived</span>
              <span className="block text-muted-foreground">No longer offered. Access already given for it stays until it ends.</span>
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !f.name.trim()}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
