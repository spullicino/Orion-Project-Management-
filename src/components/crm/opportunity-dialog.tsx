"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { clientPickers, saveOpportunity } from "@/app/(app)/crm/opportunities/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { isoToMaltaLocal } from "@/lib/crm";
import { SOURCES, type Opportunity } from "@/lib/opportunities";

type Named = { id: string; name: string };
export type OpportunityFormLists = { customers: Named[]; categories: Named[]; teams: Named[]; people: Named[] };

/** New or edit: who it's for (a client, or a prospect's details), the work, owner and team, close date, next action. */
export function OpportunityDialog({
  opp,
  lists,
  me,
  onClose,
  initialClient,
  initialSites = [],
  initialContacts = [],
}: {
  opp: Opportunity | null;
  lists: OpportunityFormLists;
  me: string;
  onClose: () => void;
  initialClient?: string | null;
  initialSites?: Named[];
  initialContacts?: Named[];
}) {
  const router = useRouter();
  const [f, setF] = useState({
    title: opp?.title ?? "",
    category_id: opp?.category_id ?? "",
    source: opp?.source ?? "",
    customer_id: opp?.customer_id ?? initialClient ?? "",
    site_id: opp?.site_id ?? "",
    contact_id: opp?.contact_id ?? "",
    prospect_name: opp?.prospect_name ?? "",
    prospect_contact: opp?.prospect_contact ?? "",
    prospect_phone: opp?.prospect_phone ?? "",
    prospect_email: opp?.prospect_email ?? "",
    owner_id: opp?.owner_id ?? me,
    team_id: opp?.team_id ?? "",
    probability: opp ? String(opp.probability) : "",
    expected_close: opp?.expected_close ?? "",
    next_action: opp?.next_action ?? "",
    next_action_at: isoToMaltaLocal(opp?.next_action_at),
    published_estimate: opp?.published_estimate != null ? String(opp.published_estimate) : "",
    notes: opp?.notes ?? "",
  });
  const [prospect, setProspect] = useState(!f.customer_id);
  const [sites, setSites] = useState<Named[]>(initialSites);
  const [contacts, setContacts] = useState<Named[]>(initialContacts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  // A client chosen: its sites and contacts.
  const [loadedFor, setLoadedFor] = useState(opp?.customer_id ?? initialClient ?? "");
  useEffect(() => {
    if (!f.customer_id || f.customer_id === loadedFor) return;
    let live = true;
    clientPickers(f.customer_id).then((r) => {
      if (!live || !r.ok || !r.data) return;
      setSites(r.data.sites);
      setContacts(r.data.contacts);
      setLoadedFor(f.customer_id);
    });
    return () => {
      live = false;
    };
  }, [f.customer_id, loadedFor]);

  const field = (label: string, el: React.ReactNode, hint?: string) => (
    <label className="grid gap-1 text-sm font-medium">
      {label}
      {el}
      {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
    </label>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={opp ? `Edit OPP-${opp.number}` : "New opportunity"} description="Values and costs go in Pricing (only people with a pricing grant see them).">
        <form
          className="grid gap-3"
          data-opportunity-form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const res = await saveOpportunity({
              ...(opp ? { id: opp.id } : {}),
              ...f,
              customer_id: prospect ? "" : f.customer_id,
              site_id: prospect ? "" : f.site_id,
              contact_id: prospect ? "" : f.contact_id,
              probability: f.probability === "" ? undefined : f.probability,
            });
            setBusy(false);
            if (!res.ok) return setError(res.error);
            toast.success(res.message ?? "Saved");
            onClose();
            if (!opp && res.data) router.push(`/crm/opportunities/${res.data.id}`);
            else router.refresh();
          }}
        >
          {field("What's the work?", <Input value={f.title} onChange={set("title")} maxLength={200} placeholder="e.g. CCTV for the new hotel, 40 cameras" autoFocus={!opp} />)}
          <div className="grid gap-3 sm:grid-cols-2">
            {field(
              "Category",
              <NativeSelect value={f.category_id} onChange={set("category_id")}>
                <option value="">—</option>
                {lists.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>,
            )}
            {field(
              "Came from",
              <NativeSelect value={f.source} onChange={set("source")}>
                <option value="">—</option>
                {SOURCES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </NativeSelect>,
            )}
          </div>

          <fieldset className="grid gap-3 rounded-xl border p-3">
            <legend className="px-1 text-sm font-medium">Who it&apos;s for</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Who it's for">
              {[
                { v: false, label: "A client" },
                { v: true, label: "New prospect" },
              ].map((o) => (
                <Button key={o.label} type="button" size="sm" variant={prospect === o.v ? "default" : "outline"} role="radio" aria-checked={prospect === o.v} onClick={() => setProspect(o.v)}>
                  {o.label}
                </Button>
              ))}
            </div>
            {prospect ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {field("Company or person", <Input value={f.prospect_name} onChange={set("prospect_name")} maxLength={160} />, "Becomes a client when you convert it.")}
                {field("Contact name", <Input value={f.prospect_contact} onChange={set("prospect_contact")} maxLength={160} />)}
                {field("Phone", <Input type="tel" inputMode="tel" value={f.prospect_phone} onChange={set("prospect_phone")} maxLength={40} />)}
                {field("Email", <Input type="email" inputMode="email" value={f.prospect_email} onChange={set("prospect_email")} maxLength={254} />)}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {field(
                  "Client",
                  <NativeSelect value={f.customer_id} onChange={(e) => setF((x) => ({ ...x, customer_id: e.target.value, site_id: "", contact_id: "" }))}>
                    <option value="">Choose…</option>
                    {lists.customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>,
                )}
                {field(
                  "Site (optional)",
                  <NativeSelect value={f.site_id} onChange={set("site_id")} disabled={!f.customer_id}>
                    <option value="">—</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>,
                )}
                {field(
                  "Contact (optional)",
                  <NativeSelect value={f.contact_id} onChange={set("contact_id")} disabled={!f.customer_id}>
                    <option value="">—</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>,
                )}
              </div>
            )}
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            {field(
              "Owner",
              <NativeSelect value={f.owner_id} onChange={set("owner_id")}>
                {lists.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === me ? `${p.name} (you)` : p.name}
                  </option>
                ))}
              </NativeSelect>,
            )}
            {field(
              "Team (optional)",
              <NativeSelect value={f.team_id} onChange={set("team_id")}>
                <option value="">—</option>
                {lists.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>,
              "The team's members see and work on it.",
            )}
            {field("Expected close", <Input type="date" value={f.expected_close} onChange={set("expected_close")} />)}
            {opp && field("Probability %", <Input type="number" inputMode="numeric" min={0} max={100} value={f.probability} onChange={set("probability")} />, "Set by the stage; change it if you know better.")}
            {field(
              "Published estimate (€, optional)",
              <Input inputMode="decimal" value={f.published_estimate} onChange={set("published_estimate")} maxLength={20} placeholder="From the tender notice" />,
              "The public figure in a tender — not our price.",
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {field("Next action", <Input value={f.next_action} onChange={set("next_action")} maxLength={200} placeholder="e.g. Book the site survey" />)}
            {field("When (Malta time)", <Input type="datetime-local" value={f.next_action_at} onChange={set("next_action_at")} disabled={!f.next_action.trim()} />)}
          </div>
          {field("Notes", <Textarea value={f.notes} onChange={set("notes")} maxLength={8000} rows={3} />)}
          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !f.title.trim()}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} {opp ? "Save" : "Add opportunity"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
