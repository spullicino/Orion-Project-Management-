"use client";

import { ArrowRight, Loader2, RotateCcw, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { bulkSetAccount, markNotDuplicate, mergeClients, unmergeClients } from "@/app/(app)/crm/actions";
import { NativeSelect } from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { ACCOUNT_TYPES, maltaWhen, QUALITY_KINDS, QUALITY_SHORT, qualityByClient, type QualityClient, type QualityItem } from "@/lib/crm";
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

const HIDDEN_KEY = "orion-dq-hidden";
const hiddenNow = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
};
/** A client's issues as one key: hiding lasts until something new turns up for it. */
const hideKey = (c: QualityClient) => `${c.id}:${c.issues.map((i) => `${i.kind}${i.other ? `-${i.other.id}` : ""}`).join(",")}`;

/**
 * The queue by client (24E): one card per client with every issue (duplicates, then missing contacts,
 * owner, type) and what was found; Compare / Not the same for duplicates; tick clients to set an owner or
 * a type at once; hide one for now (on this device). Tickets and projects with no client are listed after.
 */
export function QualityQueue({ items, people = [] }: { items: QualityItem[]; people?: { id: string; name: string }[] }) {
  const router = useRouter();
  const { clients, orphans } = useMemo(() => qualityByClient(items), [items]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<string[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [owner, setOwner] = useState("");
  const [type, setType] = useState("");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after mount
  useEffect(() => setHidden(hiddenNow()), []);
  const isHidden = (c: QualityClient) => hidden.includes(hideKey(c));
  const visible = clients.filter((c) => !isHidden(c));
  const hiddenCount = clients.length - visible.length;
  const shown = showHidden ? clients : visible;
  const hide = (c: QualityClient, on: boolean) => {
    const next = on ? [...hiddenNow().filter((k) => !k.startsWith(`${c.id}:`)), hideKey(c)] : hiddenNow().filter((k) => k !== hideKey(c));
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(next.slice(-500)));
    setHidden(next);
  };
  const bulk = async (field: "owner_id" | "account_type", value: string) => {
    setBusy(true);
    const res = await bulkSetAccount({ field, ids: [...picked], value });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message ?? "Saved");
    setPicked(new Set());
    router.refresh();
  };
  const notSame = async (a: string, b: string) => {
    setBusy(true);
    const res = await markNotDuplicate({ a, b });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message ?? "Saved");
    router.refresh();
  };

  if (!clients.length && !orphans.length)
    return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Nothing to fix. Every client has a contact, an owner and a type, and no duplicates were found.</p>;
  return (
    <div className="grid gap-4" data-quality-queue>
      <p className="text-sm" data-quality-progress data-clients={visible.length}>
        <b>{visible.length === 1 ? "1 client" : `${visible.length} clients`} to fix</b>
        {orphans.length ? ` · ${orphans.length} ${orphans.length === 1 ? "ticket or project" : "tickets and projects"} with no client` : ""}
        {hiddenCount > 0 && (
          <>
            {" · "}
            <button type="button" className="min-h-11 text-primary underline-offset-2 hover:underline" onClick={() => setShowHidden((v) => !v)} data-quality-show-hidden>
              {showHidden ? "Hide the hidden ones" : `${hiddenCount} hidden on this device — show`}
            </button>
          </>
        )}
      </p>

      {picked.size > 0 && (
        <div className="sticky top-14 z-20 grid gap-2 rounded-xl border bg-card p-3 shadow-sm md:top-2 md:flex md:flex-wrap md:items-center" data-quality-bulk>
          <span className="text-sm font-medium">{picked.size === 1 ? "1 client chosen" : `${picked.size} clients chosen`}</span>
          <div className="flex gap-2">
            <NativeSelect aria-label="Owner for the chosen clients" value={owner} onChange={(e) => setOwner(e.target.value)} className="min-w-0 flex-1">
              <option value="">Set owner…</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
            <Button variant="outline" disabled={busy || !owner} onClick={() => bulk("owner_id", owner)} data-quality-bulk-owner>
              Set owner
            </Button>
          </div>
          <div className="flex gap-2">
            <NativeSelect aria-label="Type for the chosen clients" value={type} onChange={(e) => setType(e.target.value)} className="min-w-0 flex-1">
              <option value="">Set type…</option>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </NativeSelect>
            <Button variant="outline" disabled={busy || !type} onClick={() => bulk("account_type", type)} data-quality-bulk-type>
              Set type
            </Button>
          </div>
          <Button variant="ghost" onClick={() => setPicked(new Set())}>
            Clear
          </Button>
        </div>
      )}

      <ul className="grid gap-2">
        {shown.map((c) => (
          <li key={c.id} className={cn("grid gap-2 rounded-xl border bg-card p-3 md:px-4", isHidden(c) && "opacity-60")} data-quality-client={c.id} data-first={c.issues[0].kind}>
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-0.5 size-5 shrink-0 accent-primary"
                aria-label={`Choose ${c.name}`}
                checked={picked.has(c.id)}
                onChange={(e) => {
                  const next = new Set(picked);
                  if (e.target.checked) next.add(c.id);
                  else next.delete(c.id);
                  setPicked(next);
                }}
              />
              <div className="grid min-w-0 flex-1 gap-1">
                <Link href={`/clients/${c.id}`} className="break-words font-medium text-primary underline-offset-2 hover:underline">
                  {c.name}
                </Link>
                <ul className="grid gap-1.5">
                  {c.issues.map((i) => (
                    <li key={`${i.kind}:${i.other?.id ?? i.evidence}`} className="grid gap-1 text-sm sm:flex sm:flex-wrap sm:items-center sm:gap-2" data-issue={i.kind}>
                      <span className={cn("w-fit rounded-full px-2 py-0.5 text-xs font-medium", i.kind === "duplicate" || i.kind === "site_duplicate" ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" : "bg-muted")}>{QUALITY_SHORT[i.kind]}</span>
                      <span className="min-w-0 break-words text-muted-foreground">
                        {i.other ? <>{i.kind === "duplicate" ? `${i.other.name} — ` : ""}{i.evidence}</> : /^no (owner|account type|type|contact)s?$/i.test(i.evidence.trim()) ? null : i.evidence}
                      </span>
                      {i.other && (
                        <span className="flex gap-2">
                          <Button size="sm" variant="outline" asChild>
                            <Link href={i.link}>
                              Compare <ArrowRight aria-hidden />
                            </Link>
                          </Button>
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => notSame(c.id, i.other!.id)} data-quality-not-same>
                            Not the same
                          </Button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
              <Button size="sm" variant="ghost" onClick={() => hide(c, !isHidden(c))} className="shrink-0" data-quality-hide>
                {isHidden(c) ? "Unhide" : "Hide"}
              </Button>
            </div>
          </li>
        ))}
      </ul>

      {orphans.length > 0 && (
        <section className="grid gap-2" data-quality-group="orphans">
          <h2 className="text-sm font-semibold">Tickets and projects with no client ({orphans.length})</h2>
          <ul className="grid divide-y overflow-hidden rounded-xl border bg-card">
            {orphans.slice(0, 50).map((i) => (
              <li key={`${i.kind}:${i.ref}`}>
                <Link href={i.link} className="flex min-h-14 items-center gap-3 p-3 hover:bg-accent/50 md:px-4">
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{i.title}</span>
                    <span className="block text-sm text-muted-foreground">{i.detail}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary">
                    {QUALITY_KINDS.find((k) => k.key === i.kind)?.fix} <ArrowRight className="size-4" aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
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
