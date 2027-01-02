"use client";

import { Check, CircleCheck, CircleX, Loader2, Lock, Pencil, RotateCcw, Trash2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { convertOpportunity, decideDiscount, deleteOpportunity, moveStage, savePricing, setNextAction } from "@/app/(app)/crm/opportunities/actions";
import { OpportunityDialog, type OpportunityFormLists } from "@/components/crm/opportunity-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { isoToMaltaLocal, maltaWhen } from "@/lib/crm";
import {
  APPROVAL_LABEL,
  LOST_REASONS,
  OPEN_STAGES,
  OUTCOME_LABEL,
  SOURCES,
  STAGE_LABEL,
  WON_REASONS,
  euro,
  isOpen,
  marginPct,
  nextActionState,
  oppRef,
  type Opportunity,
  type Pricing,
  type Stage,
} from "@/lib/opportunities";
import { cn } from "@/lib/utils";

type Rights = { edit: boolean; pricing_view: boolean; pricing_edit: boolean; approve: boolean; export: boolean };
type Event = { id: string; kind: string; from_stage: string | null; to_stage: string | null; note: string | null; detail: Record<string, unknown>; created_by: string | null; created_at: string };

export function OpportunityView({
  opp,
  pricing,
  rights,
  events,
  customerName,
  sites,
  contacts,
  lists,
  project,
  ticket,
  me,
  isAdmin,
  nowMs,
  openClose,
}: {
  opp: Opportunity;
  pricing: Pricing | null;
  rights: Rights;
  events: Event[];
  customerName: string | null;
  sites: { id: string; name: string; address: string | null }[];
  contacts: { id: string; name: string | null; email: string | null; phone: string | null }[];
  lists: OpportunityFormLists & { categoryNames: Record<string, string> };
  project: { id: string; name: string; code: string | null } | null;
  ticket: { id: string; number: number; subject: string } | null;
  me: string;
  isAdmin: boolean;
  nowMs: number;
  /** Opened from a link: the close dialog starts on Won ("1" / true) or on Lost (a declined quote). */
  openClose: boolean | "lost";
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState<"won" | "lost" | null>(openClose && rights.edit && isOpen(opp.stage) ? (openClose === "lost" ? "lost" : "won") : null);
  const [busy, setBusy] = useState<string | null>(null);
  const names = Object.fromEntries(lists.people.map((p) => [p.id, p.name]));
  const who = (id: string | null) => (id ? (names[id] ?? "Someone") : "—");
  const site = sites.find((s) => s.id === opp.site_id);
  const contact = contacts.find((c) => c.id === opp.contact_id);
  const open = isOpen(opp.stage);

  useEffect(() => {
    if (!openClose) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("close");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [openClose]);

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) => {
    setBusy(key);
    const res = await fn();
    setBusy(null);
    if (!res.ok) return void toast.error(res.error);
    toast.success(res.message ?? "Saved");
    router.refresh();
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* Stage */}
      <Card className="lg:col-span-2" data-stage-card>
        <CardContent className="grid gap-3 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={opp.stage === "won" ? "default" : opp.stage === "lost" ? "destructive" : "secondary"} data-stage={opp.stage}>
              {STAGE_LABEL[opp.stage]}
            </Badge>
            <span className="text-sm text-muted-foreground">{opp.probability}% likely</span>
            {!open && opp.outcome_reason && (
              <span className="text-sm text-muted-foreground">
                · {OUTCOME_LABEL[opp.outcome_reason] ?? opp.outcome_reason}
                {opp.outcome_note ? ` — “${opp.outcome_note}”` : ""}
              </span>
            )}
            <span className="ml-auto flex flex-wrap gap-2">
              {rights.edit && (
                <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden /> Edit
                </Button>
              )}
              {isAdmin && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Delete opportunity"
                  onClick={async () => {
                    if (!confirm(`Delete ${oppRef(opp.number)}? Mark it lost instead, unless it was added by mistake. It stays in the audit log.`)) return;
                    const res = await deleteOpportunity(opp.id);
                    if (!res.ok) return void toast.error(res.error);
                    toast.success("Deleted");
                    router.push("/crm");
                  }}
                >
                  <Trash2 aria-hidden />
                </Button>
              )}
            </span>
          </div>
          {rights.edit && open && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Move to stage" data-stage-buttons>
              {OPEN_STAGES.map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant={opp.stage === s ? "default" : "outline"}
                  aria-pressed={opp.stage === s}
                  disabled={opp.stage === s || busy === "stage"}
                  onClick={() => run("stage", () => moveStage({ id: opp.id, stage: s }))}
                >
                  {STAGE_LABEL[s]}
                </Button>
              ))}
              <Button size="sm" variant="outline" className="border-green-600/40 text-green-700" onClick={() => setClosing("won")}>
                <CircleCheck aria-hidden /> Won
              </Button>
              <Button size="sm" variant="outline" className="border-destructive/40 text-destructive" onClick={() => setClosing("lost")}>
                <CircleX aria-hidden /> Lost
              </Button>
            </div>
          )}
          {rights.edit && !open && !opp.converted_at && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Reopen at:</span>
              {OPEN_STAGES.map((s) => (
                <Button key={s} size="sm" variant="outline" disabled={busy === "stage"} onClick={() => run("stage", () => moveStage({ id: opp.id, stage: s }))}>
                  <RotateCcw aria-hidden /> {STAGE_LABEL[s]}
                </Button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Details */}
      <Card data-opportunity-details>
        <CardHeader>
          <CardTitle className="text-base">Details</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <Item label="Client">
              {opp.customer_id ? (
                <Link href={`/clients/${opp.customer_id}`} className="text-primary underline-offset-2 hover:underline">
                  {customerName ?? "Client"}
                </Link>
              ) : (
                <span>
                  {opp.prospect_name} <span className="text-muted-foreground">(prospect)</span>
                </span>
              )}
            </Item>
            <Item label="Contact">
              {contact ? [contact.name || contact.email, contact.phone].filter(Boolean).join(" · ") : opp.prospect_contact || opp.prospect_email || opp.prospect_phone ? [opp.prospect_contact, opp.prospect_phone, opp.prospect_email].filter(Boolean).join(" · ") : "—"}
            </Item>
            <Item label="Site">{site ? site.name : "—"}</Item>
            <Item label="Category">{opp.category_id ? (lists.categoryNames[opp.category_id] ?? opp.category_id) : "—"}</Item>
            <Item label="Owner">{who(opp.owner_id)}</Item>
            <Item label="Team">{opp.team_id ? (lists.teams.find((t) => t.id === opp.team_id)?.name ?? "—") : "—"}</Item>
            <Item label="Expected close">{opp.expected_close ? new Date(`${opp.expected_close}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"}</Item>
            <Item label="Came from">{SOURCES.find((s) => s.value === opp.source)?.label ?? "—"}</Item>
            <Item label="Published estimate">
              {opp.published_estimate != null ? (
                <span title="The public figure in the tender notice — not Orion's price">{euro(opp.published_estimate)} (public)</span>
              ) : (
                "—"
              )}
            </Item>
            <Item label="Added">
              {who(opp.created_by)} · {maltaWhen(opp.created_at)}
            </Item>
          </dl>
          {opp.notes && <p className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-muted/50 p-3 text-sm">{opp.notes}</p>}
        </CardContent>
      </Card>

      <div className="grid content-start gap-4">
        <NextActionCard opp={opp} canEdit={rights.edit && open} nowMs={nowMs} busy={busy} run={run} />
        <PricingCard opp={opp} pricing={pricing} rights={rights} who={who} busy={busy} run={run} />
      </div>

      {opp.stage === "won" && <ConvertCard opp={opp} customerName={customerName} hasSite={!!opp.site_id} project={project} ticket={ticket} site={site ?? null} canEdit={rights.edit} />}

      {/* History */}
      <Card className="lg:col-span-2" data-history>
        <CardHeader>
          <CardTitle className="text-base">History</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-2 text-sm">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-2 border-l-2 pl-3" data-event={e.kind}>
                <span className="font-medium">{eventText(e, names)}</span>
                <span className="text-muted-foreground">
                  {who(e.created_by)} · {maltaWhen(e.created_at)}
                </span>
                {e.note && <span className="w-full text-muted-foreground">“{e.note}”</span>}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      {editing && (
        <OpportunityDialog
          opp={opp}
          lists={lists}
          me={me}
          onClose={() => setEditing(false)}
          initialSites={sites.map((s) => ({ id: s.id, name: s.name }))}
          initialContacts={contacts.map((c) => ({ id: c.id, name: c.name || c.email || "—" }))}
        />
      )}
      {closing && <CloseDialog opp={opp} initial={closing} onClose={() => setClosing(null)} />}
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

function eventText(e: Event, names: Record<string, string>) {
  const d = e.detail ?? {};
  switch (e.kind) {
    case "created":
      return `Added as ${STAGE_LABEL[(e.to_stage ?? "lead") as Stage]}`;
    case "stage":
      return `${STAGE_LABEL[e.from_stage as Stage] ?? e.from_stage} → ${STAGE_LABEL[e.to_stage as Stage] ?? e.to_stage}`;
    case "won":
      return `Won${d.reason ? ` · ${OUTCOME_LABEL[String(d.reason)] ?? d.reason}` : ""}`;
    case "lost":
      return `Lost${d.reason ? ` · ${OUTCOME_LABEL[String(d.reason)] ?? d.reason}` : ""}`;
    case "reopened":
      return `Reopened at ${STAGE_LABEL[e.to_stage as Stage] ?? e.to_stage}`;
    case "owner":
      return `Owner: ${d.from ?? "nobody"} → ${d.to ?? "nobody"}`;
    case "converted": {
      const made = Object.keys(d);
      return made.length ? `Converted: made ${made.join(", ")}` : "Converted";
    }
    default:
      return names[e.kind] ?? e.kind;
  }
}

type Run = (key: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) => Promise<void>;

function NextActionCard({ opp, canEdit, nowMs, busy, run }: { opp: Opportunity; canEdit: boolean; nowMs: number; busy: string | null; run: Run }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(opp.next_action ?? "");
  const [when, setWhen] = useState(isoToMaltaLocal(opp.next_action_at));
  const state = nextActionState(opp.next_action_at, nowMs);
  return (
    <Card data-next-action className={cn(state === "overdue" && "border-destructive/40")}>
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">Next action</CardTitle>
        {canEdit && !editing && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            <Pencil aria-hidden /> {opp.next_action ? "Change" : "Set"}
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-2">
        {editing ? (
          <form
            className="grid gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              await run("next", () => setNextAction({ id: opp.id, next_action: text, next_action_at: when }));
              setEditing(false);
            }}
          >
            <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="e.g. Call to confirm the survey date" aria-label="Next action" autoFocus />
            <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="When (Malta time)" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy === "next"}>
                Save
              </Button>
            </div>
          </form>
        ) : opp.next_action ? (
          <div className="flex items-start gap-2 rounded-xl border p-3">
            <span className="min-w-0 flex-1">
              <span className="block break-words font-medium">{opp.next_action}</span>
              <span className={cn("block text-sm", state === "overdue" ? "font-medium text-destructive" : "text-muted-foreground")}>
                {state === "overdue" ? "Overdue · " : state === "today" ? "Today · " : ""}
                {opp.next_action_at ? maltaWhen(opp.next_action_at) : "No time set"}
              </span>
            </span>
            {canEdit && (
              <Button size="sm" variant="outline" disabled={busy === "next"} onClick={() => run("next", () => setNextAction({ id: opp.id, next_action: "", next_action_at: "" }))} aria-label={`Done: ${opp.next_action}`}>
                <Check aria-hidden /> Done
              </Button>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{isOpen(opp.stage) ? "Nothing planned. Set the next step so it shows on Today and My Work." : "Closed."}</p>
        )}
      </CardContent>
    </Card>
  );
}

function PricingCard({ opp, pricing, rights, who, busy, run }: { opp: Opportunity; pricing: Pricing | null; rights: Rights; who: (id: string | null) => string; busy: string | null; run: Run }) {
  const [editing, setEditing] = useState(false);
  const [deciding, setDeciding] = useState<boolean | null>(null);
  const [note, setNote] = useState("");
  if (!rights.pricing_view && !rights.pricing_edit) {
    return (
      <Card data-pricing="hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="size-4" aria-hidden /> Pricing
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Value, cost and margin are only shown to people with a pricing grant. Ask an administrator in Access requests if you need it.</p>
        </CardContent>
      </Card>
    );
  }
  const m = marginPct(pricing?.value, pricing?.cost);
  return (
    <Card data-pricing="shown">
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">Pricing</CardTitle>
        {rights.pricing_edit && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            <Pencil aria-hidden /> {pricing ? "Edit" : "Add"}
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-3">
        {pricing ? (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <Item label="Value (excl. VAT)">
              <span className="text-base font-semibold" data-value>
                {euro(pricing.value)}
              </span>
            </Item>
            <Item label="Weighted">{pricing.value != null ? euro((Number(pricing.value) * opp.probability) / 100) : "—"}</Item>
            <Item label="Cost">{euro(pricing.cost)}</Item>
            <Item label="Margin">{pricing.margin != null ? `${euro(pricing.margin)}${m !== null ? ` (${m}%)` : ""}` : "—"}</Item>
            <Item label="Discount">{Number(pricing.discount_pct) ? `${Number(pricing.discount_pct)}%` : "None"}</Item>
            <Item label="Approval">
              <span data-approval={pricing.approval}>{APPROVAL_LABEL[pricing.approval]}</span>
              {pricing.approved_by && <span className="block text-xs text-muted-foreground">{who(pricing.approved_by)}</span>}
            </Item>
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">No value yet.</p>
        )}
        {pricing?.approval === "requested" && rights.approve && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setDeciding(true)}>
              <CircleCheck aria-hidden /> Approve discount
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDeciding(false)}>
              <CircleX aria-hidden /> Reject
            </Button>
          </div>
        )}
      </CardContent>
      {editing && <PricingDialog opp={opp} pricing={pricing} onClose={() => setEditing(false)} />}
      {deciding !== null && (
        <Dialog open onOpenChange={(o) => !o && setDeciding(null)}>
          <DialogContent title={deciding ? "Approve the discount?" : "Reject the discount?"} description={`${oppRef(opp.number)} · ${Number(pricing?.discount_pct ?? 0)}% off ${euro(pricing?.value)}`}>
            <form
              className="grid gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                await run("decide", () => decideDiscount({ opportunity_id: opp.id, approve: deciding, note }));
                setDeciding(null);
              }}
            >
              <label className="grid gap-1 text-sm font-medium">
                Note (optional)
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} />
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setDeciding(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant={deciding ? "default" : "destructive"} disabled={busy === "decide"}>
                  {deciding ? "Approve" : "Reject"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}

function PricingDialog({ opp, pricing, onClose }: { opp: Opportunity; pricing: Pricing | null; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    value: pricing?.value != null ? String(pricing.value) : "",
    cost: pricing?.cost != null ? String(pricing.cost) : "",
    discount_pct: pricing ? String(Number(pricing.discount_pct)) : "0",
  });
  const [ask, setAsk] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const m = marginPct(f.value.replace(/[€,\s]/g, "") || null, f.cost.replace(/[€,\s]/g, "") || null);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={`Pricing · ${oppRef(opp.number)}`} description="Euro, excluding VAT. Only people with a pricing grant see this.">
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const res = await savePricing({ opportunity_id: opp.id, ...f, ask_approval: ask });
            setBusy(false);
            if (!res.ok) return setError(res.error);
            toast.success(res.message ?? "Saved");
            onClose();
            router.refresh();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1 text-sm font-medium">
              Value (€)
              <Input inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} placeholder="e.g. 48500" autoFocus />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Cost (€, optional)
              <Input inputMode="decimal" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Discount %
              <Input type="number" inputMode="decimal" min={0} max={100} step="0.5" value={f.discount_pct} onChange={(e) => setF({ ...f, discount_pct: e.target.value })} />
            </label>
          </div>
          {m !== null && <p className="text-sm text-muted-foreground">Margin {m}%</p>}
          {Number(f.discount_pct) > 0 && (
            <label className="flex min-h-11 items-center gap-3 rounded-xl border p-3 text-sm">
              <input type="checkbox" className="size-5 accent-primary" checked={ask} onChange={(e) => setAsk(e.target.checked)} />
              Ask for the discount to be approved (the category&apos;s approver is told)
            </label>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CloseDialog({ opp, initial, onClose }: { opp: Opportunity; initial: "won" | "lost"; onClose: () => void }) {
  const router = useRouter();
  const [stage, setStage] = useState<"won" | "lost">(initial);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reasons = stage === "won" ? WON_REASONS : LOST_REASONS;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={`${oppRef(opp.number)}: won or lost?`} description="The reason helps see why we win and lose. It can be reopened later (unless converted).">
        <form
          className="grid gap-3"
          data-close-form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const res = await moveStage({ id: opp.id, stage, reason, note });
            setBusy(false);
            if (!res.ok) return setError(res.error);
            toast.success(res.message ?? "Saved");
            onClose();
            router.refresh();
          }}
        >
          <div className="flex gap-2" role="radiogroup" aria-label="Outcome">
            {(["won", "lost"] as const).map((s) => (
              <Button
                key={s}
                type="button"
                variant={stage === s ? (s === "won" ? "default" : "destructive") : "outline"}
                role="radio"
                aria-checked={stage === s}
                onClick={() => {
                  setStage(s);
                  setReason("");
                }}
              >
                {s === "won" ? "Won" : "Lost"}
              </Button>
            ))}
          </div>
          <label className="grid gap-1 text-sm font-medium">
            Why?
            <NativeSelect value={reason} onChange={(e) => setReason(e.target.value)} required>
              <option value="">Choose…</option>
              {reasons.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Note (optional)
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} placeholder={stage === "lost" ? "e.g. Went with a cheaper bid by 8%" : "e.g. They liked the survey"} />
          </label>
          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !reason}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Mark {stage}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConvertCard({
  opp,
  customerName,
  hasSite,
  site,
  project,
  ticket,
  canEdit,
}: {
  opp: Opportunity;
  customerName: string | null;
  hasSite: boolean;
  site: { id: string; name: string } | null;
  project: { id: string; name: string; code: string | null } | null;
  ticket: { id: string; number: number; subject: string } | null;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [make, setMake] = useState({ site: !hasSite, project: !opp.project_id, ticket: false });
  const [f, setF] = useState({ siteName: opp.title, siteAddress: "", projectName: opp.title, projectCode: "", start: "", subject: `Install: ${opp.title}` });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestKey] = useState(() => Math.random().toString(36).slice(2));
  const all = hasSite && !!opp.project_id && !!opp.ticket_id;
  const box = (k: keyof typeof make, label: string, disabled: boolean, children?: React.ReactNode) => (
    <div className={cn("grid gap-2 rounded-xl border p-3", disabled && "opacity-60")}>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" className="size-5 accent-primary" checked={make[k] && !disabled} disabled={disabled} onChange={(e) => setMake({ ...make, [k]: e.target.checked })} />
        {label}
      </label>
      {make[k] && !disabled && children}
    </div>
  );
  return (
    <Card className="lg:col-span-2" data-convert>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Wand2 className="size-5 text-primary" aria-hidden /> Won — make the work
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <ul className="grid gap-1 text-sm" data-converted-links>
          <li>
            Client:{" "}
            {opp.customer_id ? (
              <Link className="text-primary underline-offset-2 hover:underline" href={`/clients/${opp.customer_id}`}>
                {customerName ?? "Client"}
              </Link>
            ) : (
              <span className="text-muted-foreground">made from “{opp.prospect_name}” when you convert</span>
            )}
          </li>
          <li>Site: {site ? site.name : <span className="text-muted-foreground">none yet</span>}</li>
          <li>
            Project:{" "}
            {project ? (
              <Link className="text-primary underline-offset-2 hover:underline" href={`/projects/${project.id}`}>
                {project.code ? `${project.code} – ${project.name}` : project.name}
              </Link>
            ) : opp.project_id ? (
              "made (you can't open it)"
            ) : (
              <span className="text-muted-foreground">none yet</span>
            )}
          </li>
          <li>
            Ticket:{" "}
            {ticket ? (
              <Link className="text-primary underline-offset-2 hover:underline" href={`/aftersales/tickets/${ticket.number}`}>
                OGT-{ticket.number} · {ticket.subject}
              </Link>
            ) : opp.ticket_id ? (
              "made (you can't open it)"
            ) : (
              <span className="text-muted-foreground">none yet</span>
            )}
          </li>
        </ul>
        {canEdit && !all && (
          <form
            className="grid gap-3"
            data-convert-form
            data-request={requestKey}
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              setError(null);
              const res = await convertOpportunity({
                id: opp.id,
                site: make.site && !hasSite ? { name: f.siteName, address: f.siteAddress } : null,
                project: make.project && !opp.project_id ? { name: f.projectName, code: f.projectCode, start_date: f.start } : null,
                ticket: make.ticket && !opp.ticket_id ? { subject: f.subject } : null,
              });
              setBusy(false);
              if (!res.ok) return setError(res.error);
              toast.success(res.message ?? "Done");
              router.refresh();
            }}
          >
            <div className="grid gap-2 md:grid-cols-3">
              {box("site", "A site", hasSite, (
                <>
                  <Input value={f.siteName} onChange={(e) => setF({ ...f, siteName: e.target.value })} aria-label="Site name" maxLength={160} />
                  <Input value={f.siteAddress} onChange={(e) => setF({ ...f, siteAddress: e.target.value })} aria-label="Site address" placeholder="Address (optional)" maxLength={300} />
                </>
              ))}
              {box("project", "A project (managers)", !!opp.project_id, (
                <>
                  <Input value={f.projectName} onChange={(e) => setF({ ...f, projectName: e.target.value })} aria-label="Project name" maxLength={200} />
                  <Input value={f.projectCode} onChange={(e) => setF({ ...f, projectCode: e.target.value })} aria-label="Project code" placeholder="Code (optional)" maxLength={40} />
                  <Input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} aria-label="Start date" />
                </>
              ))}
              {box("ticket", "A ticket (Aftersales)", !!opp.ticket_id, <Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} aria-label="Ticket subject" maxLength={300} />)}
            </div>
            {error && (
              <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="text-sm text-muted-foreground">Each is made once and linked here — nothing is typed twice.</span>
              <Button type="submit" disabled={busy || (!make.site && !make.project && !make.ticket && !!opp.customer_id)}>
                {busy && <Loader2 className="animate-spin" aria-hidden />} Convert
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
