"use client";

import { Check, Loader2, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { setFollowUpDone } from "@/app/(app)/crm/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FilterChips } from "@/components/ui/filter-chips";
import { NativeSelect } from "@/components/ui/native-select";
import { FOLLOW_UP_GROUPS, FOLLOW_UP_SCOPES, groupFollowUps, maltaWhen, type FollowUp, type FollowUpScope } from "@/lib/crm";
import { cn } from "@/lib/utils";

/** Follow-ups: grouped Overdue · Today · This week · Later (Malta time), each opening its client. */
export function FollowUpsView({ items, scope, nowMs, canEdit, clients, openNew }: { items: FollowUp[]; scope: FollowUpScope; nowMs: number; canEdit: boolean; clients: { id: string; name: string }[]; openNew: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [picking, setPicking] = useState(openNew && canEdit);
  const [client, setClient] = useState("");
  const groups = groupFollowUps(items, nowMs);
  useEffect(() => {
    if (!openNew) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("new");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [openNew]);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FilterChips
          label="Whose follow-ups"
          options={FOLLOW_UP_SCOPES.map((s) => ({ value: s.key, label: s.label }))}
          value={scope}
          onChange={(v) => router.push(v && v !== "mine" ? `/crm/follow-ups?scope=${v}` : "/crm/follow-ups")}
        />
        {canEdit && (
          <Button onClick={() => setPicking(true)}>
            <Plus aria-hidden /> New follow-up
          </Button>
        )}
      </div>
      {items.length === 0 && (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {scope === "mine" ? "Nothing to follow up. Add one from a client's page, or press New follow-up." : "No open follow-ups here."}
        </p>
      )}
      {FOLLOW_UP_GROUPS.map((g) =>
        groups[g.key].length ? (
          <section key={g.key} className="grid gap-2" data-follow-up-group={g.key}>
            <h2 className={cn("text-sm font-semibold", g.key === "overdue" && "text-destructive")}>
              {g.label} ({groups[g.key].length})
            </h2>
            <ul className="grid divide-y overflow-hidden rounded-xl border bg-card">
              {groups[g.key].map((f) => (
                <li key={f.id} className="flex items-center gap-2 p-3 md:px-4" data-follow-up={f.id}>
                  <Link href={`/clients/${f.customer_id}#a-${f.id}`} className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{f.subject}</span>
                    <span className="block text-sm text-muted-foreground">
                      {f.customer}
                      {f.contact ? ` · ${f.contact}` : ""} · <span className={cn(g.key === "overdue" && "font-medium text-destructive")}>{maltaWhen(f.due_at)}</span>
                      {scope !== "mine" && f.assignee ? ` · for ${f.assignee}` : ""}
                    </span>
                  </Link>
                  {canEdit && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === f.id}
                      aria-label={`Done: ${f.subject}`}
                      onClick={async () => {
                        setBusy(f.id);
                        const res = await setFollowUpDone({ id: f.id, done: true });
                        setBusy(null);
                        if (!res.ok) return void toast.error(res.error);
                        toast.success("Done");
                        router.refresh();
                      }}
                    >
                      {busy === f.id ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} Done
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
      {picking && (
        <Dialog open onOpenChange={(o) => !o && setPicking(false)}>
          <DialogContent title="New follow-up" description="Which client is it for? It's added on their page, with the rest of their timeline.">
            <form
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (client) router.push(`/clients/${client}?log=follow_up#timeline`);
              }}
            >
              <label className="grid gap-1 text-sm font-medium">
                Client
                <NativeSelect value={client} onChange={(e) => setClient(e.target.value)} autoFocus>
                  <option value="">Choose a client…</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setPicking(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!client}>
                  Next
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
