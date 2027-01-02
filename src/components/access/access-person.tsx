"use client";

import { CalendarClock, KeyRound, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { changeEndDate, revokeAccess, setAccountKind } from "@/app/(app)/admin/access/actions";
import { grantsFor, KindBadge } from "@/components/access/access-admin";
import { AccessForm } from "@/components/access/access-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ACCOUNT_KINDS, type AccountKind } from "@/lib/access/account";
import { grantState, permissionGrid, PERMISSION_LABEL, scopeText, STATE_LABEL, valueLimitText, type Grant, type GrantState } from "@/lib/access/model";
import { ROLE_LABEL } from "@/lib/auth/roles";
import type { AccessData, AccessPerson as Person } from "@/lib/data/access";
import { cn } from "@/lib/utils";

const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Malta" }).format(new Date(iso)) : "no end");
const STATE_CLASS: Record<GrantState, string> = {
  active: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  ending: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  ended: "bg-muted text-muted-foreground line-through",
  revoked: "bg-muted text-muted-foreground line-through",
};

/** Administrators: one person's account type, permission grid (what × where) and full history. */
export function AccessPerson({ person, data, isMe }: { person: Person; data: AccessData; isMe: boolean }) {
  const router = useRouter();
  const [giving, setGiving] = useState(false);
  const [open, setOpen] = useState<Grant | null>(null);
  const [reason, setReason] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<AccountKind>(person.kind);
  const all = grantsFor(person.id, data);
  const live = all.filter((g) => ["active", "ending"].includes(grantState(g)));
  const grid = permissionGrid(live);
  const history = [...all].sort((a, b) => (b.revoked_at ?? b.granted_at).localeCompare(a.revoked_at ?? a.granted_at));
  const teams = data.members.filter((m) => m.user_id === person.id);
  const people = data.people.filter((p) => p.status === "active").map((p) => ({ id: p.id, name: p.name, kind: p.kind }));
  const adminSeesAll = person.role === "admin" && person.kind === "staff";

  async function run(p: Promise<{ ok: boolean; error?: string }>, done: string) {
    setBusy(true);
    const r = await p;
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(done);
    setOpen(null);
    setReason("");
    router.refresh();
  }

  return (
    <div className="grid gap-5" data-access-person-page>
      <section className="grid gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">Account type</h2>
          <KindBadge kind={person.kind} />
          {person.kind === "staff" && <span className="text-sm text-muted-foreground">Level: {ROLE_LABEL[person.role]}</span>}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm">
            Change to
            <NativeSelect className="w-auto" value={kind} onChange={(e) => setKind(e.target.value as AccountKind)} disabled={isMe} data-access-kind>
              {ACCOUNT_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </NativeSelect>
          </label>
          <Button variant="outline" disabled={busy || isMe || kind === person.kind} onClick={() => run(setAccountKind({ userId: person.id, kind }), "Account type changed")} data-access-kind-save>
            Save
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          {isMe
            ? "You can't change your own account type."
            : kind !== "staff"
              ? "Tender-only and external people see only Tenders, Notifications, Profile and Help — nothing else of Orion (projects, chats, staff, clients). Their level becomes Basic, and they can't be added to projects, tasks, visits or chats."
              : ACCOUNT_KINDS[0].description}
        </p>
      </section>

      <section className="grid gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">Tender access</h2>
          <Button className="ml-auto" onClick={() => setGiving(true)} data-access-give>
            <KeyRound aria-hidden /> Give access
          </Button>
        </div>
        {adminSeesAll && <p className="rounded-lg bg-primary/10 p-3 text-sm">Administrators see and do everything in tenders automatically — no access needed.</p>}
        {teams.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Teams: {teams.map((m) => `${data.names[m.team_id]}${m.expires_at ? ` (until ${day(m.expires_at)})` : ""}`).join(", ")} — their team access is included below.
          </p>
        )}
        {grid.cols.length === 0 ? (
          <p className="text-sm text-muted-foreground">{adminSeesAll ? "" : "No tender access. Pricing is only ever seen with access given here."}</p>
        ) : (
          <div className="overflow-x-auto" data-access-grid>
            <table className="w-full min-w-[520px] border-separate border-spacing-1 text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 bg-card p-2 text-left font-medium">Permission</th>
                  {grid.cols.map((c) => (
                    <th key={c.key} className="p-2 text-left font-medium" scope="col">
                      {scopeText(c.type, c.id, data.names)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.rows.map((r) => (
                  <tr key={r.permission}>
                    <th scope="row" className="sticky left-0 bg-card p-2 text-left font-normal">
                      {r.label}
                    </th>
                    {r.cells.map((gs, i) => (
                      <td key={grid.cols[i].key} className="p-0">
                        {gs.length ? (
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(gs[0]);
                              setEnd(gs[0].expires_at?.slice(0, 10) ?? "");
                            }}
                            className={cn("flex min-h-11 w-full flex-col justify-center rounded-lg px-2 text-left text-xs", STATE_CLASS[grantState(gs[0])])}
                            data-access-cell={`${r.permission}|${grid.cols[i].key}`}
                          >
                            <span className="font-medium">
                              {STATE_LABEL[grantState(gs[0])]}
                              {gs[0].team_id && ` · via ${data.names[gs[0].team_id]}`}
                            </span>
                            <span>
                              {gs[0].expires_at ? `until ${day(gs[0].expires_at)}` : "no end"}
                              {valueLimitText(gs[0].max_value) && ` · ${valueLimitText(gs[0].max_value)}`}
                            </span>
                          </button>
                        ) : (
                          <span className="flex min-h-11 items-center justify-center rounded-lg text-muted-foreground" aria-label="No">
                            —
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid gap-2 rounded-xl border bg-card p-4">
        <h2 className="text-lg font-semibold">History</h2>
        <p className="text-sm text-muted-foreground">Nothing is deleted: everything given, taken away or ended stays here and in the audit log.</p>
        <ul className="grid gap-2" data-access-history>
          {history.map((g) => {
            const st = grantState(g);
            return (
              <li key={g.id} className="grid gap-1 rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{PERMISSION_LABEL[g.permission]}</span>
                  <span className="text-muted-foreground">{scopeText(g.scope_type, g.scope_id, data.names)}</span>
                  <Badge variant="outline" className={cn(STATE_CLASS[st], "no-underline")}>
                    {STATE_LABEL[st]}
                  </Badge>
                  {g.team_id && <Badge variant="outline">via {data.names[g.team_id]}</Badge>}
                </div>
                <span className="text-muted-foreground">
                  Given {day(g.granted_at)} by {data.names[g.granted_by ?? ""] ?? "an administrator"} — “{g.reason}”{g.expires_at && ` · ${st === "ended" ? "ended" : "ends"} ${day(g.expires_at)}`}
                  {valueLimitText(g.max_value) && ` · ${valueLimitText(g.max_value)}`}
                </span>
                {g.revoked_at && (
                  <span className="text-muted-foreground">
                    Taken away {day(g.revoked_at)} by {data.names[g.revoked_by ?? ""] ?? "an administrator"} — “{g.revoke_reason}”
                  </span>
                )}
              </li>
            );
          })}
          {!history.length && <li className="text-sm text-muted-foreground">Nothing yet.</li>}
        </ul>
      </section>

      {giving && <AccessForm mode="give" onClose={() => setGiving(false)} people={people} teams={data.teams.filter((t) => !t.archived_at)} clients={data.clients} projects={data.projects} categories={data.categories ?? []} tenders={data.tenders ?? []} fixed={{ type: "user", id: person.id }} />}

      <Dialog open={!!open} onOpenChange={(o) => !o && !busy && setOpen(null)}>
        {open && (
          <DialogContent title={`${PERMISSION_LABEL[open.permission]} — ${scopeText(open.scope_type, open.scope_id, data.names)}`} description={open.team_id ? `Given to the team ${data.names[open.team_id]}: change it for the whole team, or take them out of the team (Teams).` : `Given ${day(open.granted_at)} — “${open.reason}”`}>
            <div className="grid gap-2">
              <label className="grid gap-1 text-sm">
                Ends
                <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
              </label>
              <Button variant="outline" disabled={busy || end === (open.expires_at?.slice(0, 10) ?? "") || (person.kind !== "staff" && !end)} onClick={() => run(changeEndDate({ grantId: open.id, endDate: end || null }), "End date changed")} data-access-extend>
                <CalendarClock aria-hidden /> Change end date
              </Button>
            </div>
            <div className="grid gap-2 border-t pt-3">
              <label className="grid gap-1 text-sm">
                Why take it away? (kept in the history)
                <Textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} data-access-revoke-reason />
              </label>
              <Button variant="destructive" disabled={busy || reason.trim().length < 3} onClick={() => run(revokeAccess({ grantId: open.id, reason }), "Access taken away — it stops now")} data-access-revoke>
                <Undo2 aria-hidden /> Take away now
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
