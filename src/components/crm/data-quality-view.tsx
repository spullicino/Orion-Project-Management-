"use client";

import { ArrowRight, Loader2, RotateCcw, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { markNotDuplicate, mergeClients, unmergeClients } from "@/app/(app)/crm/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { ACCOUNT_TYPES, groupQuality, maltaWhen, type QualityItem } from "@/lib/crm";
import { cn } from "@/lib/utils";

type Side = {
  id: string;
  name: string;
  kind: string;
  phone: string | null;
  address: string | null;
  account_type: string | null;
  vat_no: string | null;
  email: string | null;
  owner_id: string | null;
  client_id: string | null;
  counts: { contacts: number; sites: number; tickets: number; notes: number };
};
type Merge = { id: string; keep_id: string; merged_id: string; reason: string; moved: Record<string, unknown>; merged_at: string; undone_at: string | null; keep: string; merged: string; by: string | null };

/** The queue: each gap with a link to fix it; duplicates open the side-by-side compare. */
export function QualityQueue({ items }: { items: QualityItem[] }) {
  const groups = groupQuality(items);
  if (!groups.length) return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Nothing to fix. Every client has a contact, an owner and a type, and no duplicates were found.</p>;
  return (
    <div className="grid gap-4">
      {groups.map((g) => (
        <section key={g.key} className="grid gap-2" data-quality-group={g.key}>
          <h2 className="text-sm font-semibold">
            {g.label} ({g.items.length})
          </h2>
          <ul className="grid divide-y overflow-hidden rounded-xl border bg-card">
            {g.items.slice(0, 50).map((i) => (
              <li key={`${i.kind}:${i.ref}:${i.link}`}>
                <Link href={i.link} className="flex min-h-14 items-center gap-3 p-3 hover:bg-accent/50 md:px-4">
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{i.title}</span>
                    {i.detail && <span className="block text-sm text-muted-foreground">{i.detail}</span>}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary">
                    {g.fix} <ArrowRight className="size-4" aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {g.items.length > 50 && <p className="text-sm text-muted-foreground">Showing 50 of {g.items.length}. Fix these and the rest move up.</p>}
        </section>
      ))}
    </div>
  );
}

const ROWS: { key: keyof Side | "contacts" | "sites" | "tickets" | "notes"; label: string }[] = [
  { key: "kind", label: "Company or person" },
  { key: "account_type", label: "Type" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email" },
  { key: "vat_no", label: "VAT number" },
  { key: "address", label: "Address" },
  { key: "contacts", label: "Contacts" },
  { key: "sites", label: "Sites" },
  { key: "tickets", label: "Tickets" },
  { key: "notes", label: "Notes & follow-ups" },
];
const show = (s: Side, k: (typeof ROWS)[number]["key"]) => {
  if (k === "contacts" || k === "sites" || k === "tickets" || k === "notes") return String(s.counts[k]);
  if (k === "account_type") return ACCOUNT_TYPES.find((t) => t.value === s.account_type)?.label ?? "—";
  if (k === "kind") return s.kind === "person" ? "Private person" : "Company";
  return (s[k] as string | null) || "—";
};

/** Two clients side by side: keep one, merge the other into it — or say they're different. */
export function MergeCompare({ pair }: { pair: [Side, Side] }) {
  const router = useRouter();
  const [keep, setKeep] = useState<string>(() => {
    const total = (s: Side) => s.counts.contacts + s.counts.sites + s.counts.tickets + s.counts.notes;
    return total(pair[1]) > total(pair[0]) ? pair[1].id : pair[0].id;
  });
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const kept = pair.find((s) => s.id === keep)!;
  const gone = pair.find((s) => s.id !== keep)!;
  return (
    <Card data-merge-compare>
      <CardHeader>
        <CardTitle className="text-base">Same client?</CardTitle>
        <p className="text-sm text-muted-foreground">Choose the one to keep. Everything of the other — contacts, sites, tickets, maintenance, notes and projects — moves to it. Nothing is deleted, and it can be undone.</p>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {pair.map((s) => (
            <label key={s.id} className={cn("grid cursor-pointer gap-2 rounded-xl border p-3", keep === s.id && "border-primary ring-2 ring-primary/30")} data-merge-side={s.id}>
              <span className="flex min-h-11 items-center gap-3">
                <input type="radio" name="keep" className="size-5 accent-primary" checked={keep === s.id} onChange={() => setKeep(s.id)} />
                <span className="min-w-0">
                  <span className="block break-words font-semibold">{s.name}</span>
                  <span className="block text-xs text-muted-foreground">{keep === s.id ? "Keep this one" : "Merge into the other"}</span>
                </span>
              </span>
              <dl className="grid grid-cols-[8.5rem_1fr] gap-x-2 gap-y-1 text-sm">
                {ROWS.map((r) => (
                  <div key={r.key} className="contents">
                    <dt className="text-muted-foreground">{r.label}</dt>
                    <dd className="min-w-0 break-words">{show(s, r.key)}</dd>
                  </div>
                ))}
              </dl>
              <Link href={`/clients/${s.id}`} className="inline-flex min-h-9 items-center text-sm text-primary hover:underline">
                Open {s.name}
              </Link>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const res = await markNotDuplicate({ a: pair[0].id, b: pair[1].id });
              setBusy(false);
              if (!res.ok) return void toast.error(res.error);
              toast.success(res.message ?? "Saved");
              router.push("/crm/data-quality");
            }}
          >
            Not the same
          </Button>
          <Button onClick={() => setConfirming(true)} disabled={busy}>
            Merge into {kept.name}
          </Button>
        </div>
      </CardContent>
      {confirming && (
        <Dialog open onOpenChange={(o) => !o && !busy && setConfirming(false)}>
          <DialogContent title={`Merge “${gone.name}” into “${kept.name}”?`} description={`${plural(gone.counts.contacts, "contact")}, ${plural(gone.counts.sites, "site")}, ${plural(gone.counts.tickets, "ticket")} and ${plural(gone.counts.notes, "note")} move to ${kept.name}. Empty details are filled in from ${gone.name}. ${gone.name} is kept, hidden, and can be brought back with Undo.`}>
            <form
              className="grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const res = await mergeClients({ keep: kept.id, merge: gone.id, reason });
                setBusy(false);
                if (!res.ok) return void toast.error(res.error);
                toast.success(res.message ?? "Merged");
                router.push(`/clients/${kept.id}`);
              }}
            >
              <label className="grid gap-1 text-sm font-medium">
                Why are they the same client?
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} placeholder="e.g. Typed twice — same VAT number" autoFocus />
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setConfirming(false)} disabled={busy}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy || reason.trim().length < 3}>
                  {busy && <Loader2 className="animate-spin" aria-hidden />} Merge
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

const movedText = (m: Record<string, unknown>) => {
  const n = (k: string) => (Array.isArray(m[k]) ? (m[k] as unknown[]).length : 0);
  const say = (k: string, one: string, many: string) => n(k) && `${n(k)} ${n(k) === 1 ? one : many}`;
  return [
    say("contacts", "contact", "contacts"),
    say("sites", "site", "sites"),
    say("tickets", "ticket", "tickets"),
    say("maint_plans", "maintenance plan", "maintenance plans"),
    say("activities", "note", "notes"),
    say("projects", "project", "projects"),
  ]
    .filter(Boolean)
    .join(", ");
};

/** Merges done, newest first, each with Undo (until it's undone). */
export function MergeHistory({ merges }: { merges: Merge[] }) {
  const router = useRouter();
  const [undoing, setUndoing] = useState<Merge | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (!merges.length) return <p className="text-sm text-muted-foreground">No merges yet.</p>;
  return (
    <>
      <ul className="grid divide-y overflow-hidden rounded-xl border bg-card">
        {merges.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-2 p-3 md:px-4" data-merge={m.id}>
            <span className="min-w-0 flex-1">
              <span className="block break-words font-medium">
                {m.merged} → {m.keep}
              </span>
              <span className="block text-sm text-muted-foreground">
                {maltaWhen(m.merged_at)}
                {m.by ? ` · ${m.by}` : ""} · {m.reason}
                {movedText(m.moved) ? ` · moved ${movedText(m.moved)}` : ""}
              </span>
            </span>
            {m.undone_at ? (
              <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                <RotateCcw className="size-4" aria-hidden /> Undone {maltaWhen(m.undone_at)}
              </span>
            ) : (
              <Button size="sm" variant="outline" onClick={() => (setUndoing(m), setReason(""))}>
                <Undo2 aria-hidden /> Undo
              </Button>
            )}
          </li>
        ))}
      </ul>
      {undoing && (
        <Dialog open onOpenChange={(o) => !o && !busy && setUndoing(null)}>
          <DialogContent title={`Undo: ${undoing.merged} → ${undoing.keep}?`} description={`${undoing.merged} comes back with what it had. Anything added to ${undoing.keep} since stays there.`}>
            <form
              className="grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const res = await unmergeClients({ mergeId: undoing.id, reason });
                setBusy(false);
                if (!res.ok) return void toast.error(res.error);
                toast.success(res.message ?? "Undone");
                setUndoing(null);
                router.refresh();
              }}
            >
              <label className="grid gap-1 text-sm font-medium">
                Why?
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} placeholder="e.g. They are two different companies" autoFocus />
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setUndoing(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy || reason.trim().length < 3}>
                  {busy && <Loader2 className="animate-spin" aria-hidden />} Undo merge
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
