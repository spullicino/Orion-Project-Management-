"use client";

import { Archive, ArchiveRestore, Check, ChevronRight, History, KeyRound, Plus, UserMinus, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { addTeamMember, archiveTeam, createTeam, decideRequest, removeTeamMember } from "@/app/(app)/admin/access/actions";
import { AccessForm, type Option } from "@/components/access/access-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ACCOUNT_KIND_LABEL } from "@/lib/access/account";
import { ENDING_SOON_DAYS, grantState, isLive, nextEnd, PERMISSION_LABEL, scopeText, valueLimitText, type Grant } from "@/lib/access/model";
import { ROLE_LABEL } from "@/lib/auth/roles";
import type { AccessData, AccessRequest } from "@/lib/data/access";
import { cn } from "@/lib/utils";

export type AccessTab = "people" | "teams" | "requests" | "expiring";
export const ACCESS_TABS: { key: AccessTab; label: string }[] = [
  { key: "people", label: "People" },
  { key: "teams", label: "Teams" },
  { key: "requests", label: "Requests" },
  { key: "expiring", label: "Ending soon" },
];

const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Malta" }).format(new Date(iso)) : "No end");

export function KindBadge({ kind }: { kind: keyof typeof ACCOUNT_KIND_LABEL }) {
  return (
    <Badge variant={kind === "staff" ? "secondary" : "outline"} className={cn(kind !== "staff" && "border-amber-500 text-amber-700 dark:text-amber-400")} data-kind={kind}>
      {ACCOUNT_KIND_LABEL[kind]}
    </Badge>
  );
}

/** The tabs row (links, so Back and sharing a link work). */
export function AccessTabs({ tab, pending }: { tab: AccessTab; pending: number }) {
  return (
    <nav aria-label="Access rights" className="-mx-1 mb-5 flex gap-1 overflow-x-auto px-1">
      {ACCESS_TABS.map((t) => (
        <Link
          key={t.key}
          href={`/admin/access?tab=${t.key}`}
          aria-current={tab === t.key ? "page" : undefined}
          className={cn("flex h-11 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-medium", tab === t.key ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-accent")}
        >
          {t.label}
          {t.key === "requests" && pending > 0 && <span className="rounded-full bg-destructive px-1.5 text-xs leading-5 text-white">{pending}</span>}
        </Link>
      ))}
      <Link href="/admin/audit?filter=access" className="flex h-11 shrink-0 items-center gap-2 rounded-lg bg-card px-4 text-sm font-medium text-muted-foreground hover:bg-accent" data-access-audit-link>
        <History className="size-4" aria-hidden /> Audit
      </Link>
    </nav>
  );
}

function useOptions(data: AccessData) {
  return useMemo(() => {
    const people: Option[] = data.people.filter((p) => p.status === "active").map((p) => ({ id: p.id, name: p.name, kind: p.kind }));
    const teams: Option[] = data.teams.filter((t) => !t.archived_at).map((t) => ({ id: t.id, name: t.name }));
    return { people, teams, clients: data.clients, projects: data.projects, categories: data.categories ?? [], tenders: data.tenders ?? [] };
  }, [data]);
}

/** Grants that reach a person: their own, plus their live team memberships'. */
export function grantsFor(userId: string, data: Pick<AccessData, "grants" | "members" | "teams">, now = Date.now()) {
  const teamIds = data.members
    .filter((m) => m.user_id === userId && (!m.expires_at || Date.parse(m.expires_at) > now) && !data.teams.find((t) => t.id === m.team_id)?.archived_at)
    .map((m) => m.team_id);
  return data.grants.filter((g) => g.user_id === userId || (g.team_id && teamIds.includes(g.team_id)));
}

export function PeopleTab({ data }: { data: AccessData }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [giving, setGiving] = useState(false);
  const opts = useOptions(data);
  const rows = data.people
    .filter((p) => p.status !== "declined")
    .filter((p) => !kind || p.kind === kind)
    .filter((p) => !q || `${p.name} ${p.email}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <section className="grid gap-3" data-access-people>
      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Find a person" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a person" />
        <NativeSelect className="w-auto" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Account type">
          <option value="">Every account type</option>
          <option value="staff">Staff</option>
          <option value="tender_only">Tender-only</option>
          <option value="external">External / JV</option>
        </NativeSelect>
        <Button className="ml-auto" onClick={() => setGiving(true)} data-access-give>
          <KeyRound aria-hidden /> Give access
        </Button>
      </div>
      <ul className="grid gap-2">
        {rows.map((p) => {
          const gs = grantsFor(p.id, data).filter((g) => isLive(g));
          const teams = data.members.filter((m) => m.user_id === p.id).map((m) => data.names[m.team_id]).filter(Boolean);
          const end = nextEnd(gs);
          return (
            <li key={p.id}>
              <Link href={`/admin/access/${p.id}`} className="flex min-h-14 items-center gap-3 rounded-xl border bg-card p-3 hover:bg-accent" data-access-person={p.id}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-words font-medium">{p.name}</span>
                    <KindBadge kind={p.kind} />
                    {p.kind === "staff" && <span className="text-xs text-muted-foreground">{ROLE_LABEL[p.role]}</span>}
                    {p.status !== "active" && <Badge variant="outline">{p.status}</Badge>}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {p.role === "admin" && p.kind === "staff" ? "Administrator: sees every tender" : gs.length ? `${gs.length} access ${gs.length === 1 ? "right" : "rights"}` : "No tender access"}
                    {teams.length > 0 && ` · ${teams.join(", ")}`}
                    {end && ` · next end ${day(end)}`}
                  </p>
                </div>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          );
        })}
        {!rows.length && <li className="rounded-xl border bg-card p-6 text-center text-muted-foreground">Nobody matches.</li>}
      </ul>
      {giving && <AccessForm mode="give" onClose={() => setGiving(false)} {...opts} />}
    </section>
  );
}

export function TeamsTab({ data }: { data: AccessData }) {
  const router = useRouter();
  const opts = useOptions(data);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [giveTo, setGiveTo] = useState<string | null>(null);
  const [adding, setAdding] = useState<Record<string, { userId: string; endDate: string }>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [now] = useState(() => Date.now());
  async function run(p: Promise<{ ok: boolean; error?: string }>, done: string) {
    setBusy(true);
    const r = await p;
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(done);
    router.refresh();
  }
  const teams = data.teams.filter((t) => showArchived || !t.archived_at);
  return (
    <section className="grid gap-4" data-access-teams>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          await run(createTeam({ name }), "Team added");
          setName("");
        }}
      >
        <Input className="max-w-xs" placeholder="New team name, e.g. Estimating" value={name} onChange={(e) => setName(e.target.value)} aria-label="New team name" maxLength={80} />
        <Button type="submit" disabled={busy || !name.trim()}>
          <Plus aria-hidden /> Add team
        </Button>
        <label className="ml-auto flex h-11 items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" className="size-5" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived
        </label>
      </form>
      {!teams.length && <p className="rounded-xl border bg-card p-6 text-center text-muted-foreground">No teams yet. A team lets you give the same access to several people at once.</p>}
      {teams.map((t) => {
        const members = data.members.filter((m) => m.team_id === t.id);
        const gs = data.grants.filter((g) => g.team_id === t.id && isLive(g));
        const add = adding[t.id] ?? { userId: "", endDate: "" };
        return (
          <article key={t.id} className={cn("grid gap-3 rounded-xl border bg-card p-4", t.archived_at && "opacity-70")} data-access-team={t.id}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-semibold">{t.name}</h3>
              {t.archived_at && <Badge variant="outline">Archived — gives nothing</Badge>}
              <div className="ml-auto flex gap-2">
                {!t.archived_at && (
                  <Button variant="outline" onClick={() => setGiveTo(t.id)}>
                    <KeyRound aria-hidden /> Give access
                  </Button>
                )}
                <Button variant="outline" disabled={busy} onClick={() => run(archiveTeam(t.id, !t.archived_at), t.archived_at ? "Team brought back" : "Team archived")}>
                  {t.archived_at ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />} {t.archived_at ? "Bring back" : "Archive"}
                </Button>
              </div>
            </div>
            <div className="grid gap-1 text-sm">
              <span className="font-medium">Access</span>
              {gs.length ? (
                <ul className="grid gap-1">
                  {gs.map((g) => (
                    <li key={g.id} className="text-muted-foreground">
                      {PERMISSION_LABEL[g.permission]} · {scopeText(g.scope_type, g.scope_id, data.names)}
                      {valueLimitText(g.max_value) && ` · ${valueLimitText(g.max_value)}`} · {g.expires_at ? `ends ${day(g.expires_at)}` : "no end"}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-muted-foreground">None yet.</span>
              )}
            </div>
            <div className="grid gap-2 text-sm">
              <span className="font-medium">People ({members.length})</span>
              <ul className="grid gap-1">
                {members.map((m) => {
                  const p = data.people.find((x) => x.id === m.user_id);
                  const ended = m.expires_at && Date.parse(m.expires_at) <= now;
                  return (
                    <li key={m.user_id} className="flex flex-wrap items-center gap-2">
                      <Link href={`/admin/access/${m.user_id}`} className="font-medium underline-offset-2 hover:underline">
                        {p?.name ?? "Someone"}
                      </Link>
                      {p && p.kind !== "staff" && <KindBadge kind={p.kind} />}
                      <span className={cn("text-muted-foreground", ended && "text-destructive")}>{m.expires_at ? `${ended ? "ended" : "until"} ${day(m.expires_at)}` : "no end"}</span>
                      {!t.archived_at && (
                        <Button size="sm" variant="ghost" className="ml-auto h-11" disabled={busy} onClick={() => run(removeTeamMember({ teamId: t.id, userId: m.user_id }), "Taken out of the team")} aria-label={`Take ${p?.name ?? "them"} out of ${t.name}`}>
                          <UserMinus aria-hidden />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {!t.archived_at && (
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!add.userId) return;
                    await run(addTeamMember({ teamId: t.id, userId: add.userId, endDate: add.endDate || null }), "Added to the team");
                    setAdding((a) => ({ ...a, [t.id]: { userId: "", endDate: "" } }));
                  }}
                >
                  <NativeSelect className="w-auto min-w-48" value={add.userId} onChange={(e) => setAdding((a) => ({ ...a, [t.id]: { ...add, userId: e.target.value } }))} aria-label={`Add someone to ${t.name}`}>
                    <option value="">Add someone…</option>
                    {opts.people
                      .filter((p) => !members.some((m) => m.user_id === p.id))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.kind !== "staff" ? ` (${ACCOUNT_KIND_LABEL[p.kind!]})` : ""}
                        </option>
                      ))}
                  </NativeSelect>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Until (optional — 90 days for tender-only / external)
                    <Input type="date" className="w-auto" value={add.endDate} onChange={(e) => setAdding((a) => ({ ...a, [t.id]: { ...add, endDate: e.target.value } }))} />
                  </label>
                  <Button type="submit" variant="outline" disabled={busy || !add.userId}>
                    <UserPlus aria-hidden /> Add
                  </Button>
                </form>
              )}
            </div>
          </article>
        );
      })}
      {giveTo && <AccessForm mode="give" onClose={() => setGiveTo(null)} {...opts} fixed={{ type: "team", id: giveTo }} />}
    </section>
  );
}

export function requestText(r: Pick<AccessRequest, "permissions" | "scope_type" | "scope_id" | "max_value" | "expires_at">, names: Record<string, string>) {
  const what = r.permissions.map((p) => PERMISSION_LABEL[p] ?? p).join(", ");
  const limit = valueLimitText(r.max_value);
  return `${what} · ${scopeText(r.scope_type, r.scope_id, names)}${limit ? ` · ${limit}` : ""} · ${r.expires_at ? `until ${day(r.expires_at)}` : "no end"}`;
}

const STATUS: Record<AccessRequest["status"], string> = { pending: "Waiting", approved: "Approved", rejected: "Not approved", withdrawn: "Withdrawn" };

export function RequestsTab({ data }: { data: AccessData }) {
  const router = useRouter();
  const [deciding, setDeciding] = useState<{ r: AccessRequest; approve: boolean } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const pending = data.requests.filter((r) => r.status === "pending");
  const rows = showAll ? data.requests : pending;
  async function decide() {
    if (!deciding) return;
    setBusy(true);
    const res = await decideRequest({ requestId: deciding.r.id, approve: deciding.approve, note: note.trim() || undefined });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success(deciding.approve ? "Approved — the access is made and they've been told" : "Not approved — they've been told");
    setDeciding(null);
    setNote("");
    router.refresh();
  }
  return (
    <section className="grid gap-3" data-access-requests>
      <div className="flex items-center gap-2">
        <p className="text-sm text-muted-foreground">{pending.length ? `${pending.length} waiting for you.` : "Nothing waiting."} Managers ask here; only administrators decide.</p>
        <label className="ml-auto flex h-11 items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" className="size-5" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show decided
        </label>
      </div>
      <ul className="grid gap-2">
        {rows.map((r) => (
          <li key={r.id} className="grid gap-2 rounded-xl border bg-card p-4" data-access-request={r.id}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">For {data.names[(r.for_user ?? r.for_team)!] ?? "someone"}</span>
              {r.for_team && <Badge variant="outline">Team</Badge>}
              <Badge variant={r.status === "pending" ? "default" : "secondary"}>{STATUS[r.status]}</Badge>
              <span className="ml-auto text-xs text-muted-foreground">
                asked by {data.names[r.requested_by] ?? "someone"}, {day(r.created_at)}
              </span>
            </div>
            <p className="text-sm">{requestText(r, data.names)}</p>
            <p className="text-sm text-muted-foreground">“{r.reason}”</p>
            {r.decision_note && <p className="text-sm text-muted-foreground">Note: {r.decision_note}</p>}
            {r.status === "pending" && (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setDeciding({ r, approve: true })} data-access-approve>
                  <Check aria-hidden /> Approve
                </Button>
                <Button variant="outline" onClick={() => setDeciding({ r, approve: false })} data-access-reject>
                  <X aria-hidden /> Don&apos;t approve
                </Button>
              </div>
            )}
          </li>
        ))}
        {!rows.length && <li className="rounded-xl border bg-card p-6 text-center text-muted-foreground">No requests.</li>}
      </ul>
      <Dialog open={!!deciding} onOpenChange={(o) => !o && !busy && setDeciding(null)}>
        {deciding && (
          <DialogContent title={deciding.approve ? "Approve this request?" : "Don't approve this request?"} description={deciding.approve ? "The access is made now, as asked, and written to the audit log." : "Nothing is given."}>
            <p className="text-sm">{requestText(deciding.r, data.names)}</p>
            <label className="grid gap-1 text-sm">
              Note to {data.names[deciding.r.requested_by] ?? "them"} {deciding.approve ? "(optional)" : "(why — optional)"}
              <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDeciding(null)} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={decide} disabled={busy} variant={deciding.approve ? "default" : "destructive"} data-access-decide>
                {deciding.approve ? "Approve" : "Don't approve"}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}

export function ExpiringTab({ data }: { data: AccessData }) {
  const [now] = useState(() => Date.now());
  const soon = data.grants
    .filter((g) => grantState(g, now) === "ending")
    .sort((a, b) => a.expires_at!.localeCompare(b.expires_at!));
  const members = data.members.filter((m) => m.expires_at && Date.parse(m.expires_at) > now && Date.parse(m.expires_at) - now <= ENDING_SOON_DAYS * 86_400_000);
  const who = (g: Grant) => data.names[(g.user_id ?? g.team_id)!] ?? "Someone";
  return (
    <section className="grid gap-3" data-access-expiring>
      <p className="text-sm text-muted-foreground">Access ending in the next {ENDING_SOON_DAYS} days. The person and administrators are told 7 days before, and when it ends. Open a person to change the end date.</p>
      <ul className="grid gap-2">
        {soon.map((g) => (
          <li key={g.id}>
            <Link href={g.user_id ? `/admin/access/${g.user_id}` : `/admin/access?tab=teams`} className="flex min-h-14 items-center gap-3 rounded-xl border bg-card p-3 hover:bg-accent">
              <div className="min-w-0 flex-1">
                <span className="font-medium">{who(g)}</span>
                <p className="text-sm text-muted-foreground">
                  {PERMISSION_LABEL[g.permission]} · {scopeText(g.scope_type, g.scope_id, data.names)}
                </p>
              </div>
              <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
                Ends {day(g.expires_at)}
              </Badge>
            </Link>
          </li>
        ))}
        {members.map((m) => (
          <li key={`${m.team_id}:${m.user_id}`} className="flex min-h-14 items-center gap-3 rounded-xl border bg-card p-3">
            <div className="min-w-0 flex-1">
              <span className="font-medium">{data.names[m.user_id] ?? "Someone"}</span>
              <p className="text-sm text-muted-foreground">In team {data.names[m.team_id]}</p>
            </div>
            <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
              Ends {day(m.expires_at)}
            </Badge>
          </li>
        ))}
        {!soon.length && !members.length && <li className="rounded-xl border bg-card p-6 text-center text-muted-foreground">Nothing ends in the next {ENDING_SOON_DAYS} days.</li>}
      </ul>
    </section>
  );
}
