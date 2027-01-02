"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { clientPickers } from "@/app/(app)/crm/opportunities/actions";
import { createQuote, createQuoteForClient } from "@/app/(app)/crm/quotes/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { oppRef } from "@/lib/opportunities";

type Named = { id: string; name: string };
type Opp = { id: string; number: number; title: string; who: string | null };

/** New quote: for an open opportunity (the usual way), or for a client — then the opportunity is made too. */
export function NewQuoteForm({
  opportunities,
  customers,
  categories,
  initial,
}: {
  opportunities: Opp[];
  customers: Named[];
  categories: Named[];
  initial: { opportunity: string | null; client: string | null; tender: string | null; ticket: string | null };
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"opportunity" | "client">(initial.client && !initial.opportunity ? "client" : "opportunity");
  const [opp, setOpp] = useState(initial.opportunity ?? "");
  const [title, setTitle] = useState("");
  const [client, setClient] = useState(initial.client ?? "");
  const [site, setSite] = useState("");
  const [category, setCategory] = useState("");
  const [pickers, setPickers] = useState<{ sites: Named[] }>({ sites: [] });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!client) return;
    let live = true;
    clientPickers(client).then((r) => live && r.ok && r.data && setPickers({ sites: r.data.sites }));
    return () => {
      live = false;
    };
  }, [client]);

  const chosen = opportunities.find((o) => o.id === opp);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r =
      mode === "opportunity"
        ? await createQuote({ opportunity_id: opp, title: title || undefined, tender_id: initial.tender, ticket_id: initial.ticket })
        : await createQuoteForClient({ customer_id: client, title, site_id: site || null, category_id: category || null, ticket_id: initial.ticket });
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success("Quote started — add its lines");
    router.push(`/crm/quotes/${r.data!.id}`);
  }

  return (
    <Card className="max-w-2xl">
      <CardContent className="pt-5">
        <form onSubmit={submit} className="grid gap-4" data-new-quote>
          <div role="radiogroup" aria-label="What is the quote for" className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ["opportunity", "An opportunity", "One already in the pipeline"],
                ["client", "A client", "Makes the opportunity too, at stage Quoted"],
              ] as const
            ).map(([v, label, hint]) => (
              <label key={v} className="flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="mt-1 size-4" />
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="block text-sm text-muted-foreground">{hint}</span>
                </span>
              </label>
            ))}
          </div>

          {mode === "opportunity" ? (
            <>
              <FormField id="q-opp" label="Opportunity" hint={opportunities.length ? undefined : "No open opportunities you can see — choose “A client” instead."}>
                <NativeSelect value={opp} onChange={(e) => setOpp(e.target.value)} required className="h-11 text-base md:text-sm">
                  <option value="">Choose…</option>
                  {opportunities.map((o) => (
                    <option key={o.id} value={o.id}>
                      {oppRef(o.number)} · {o.title}
                      {o.who ? ` · ${o.who}` : ""}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField id="q-title" label="Quote title (optional)" hint={chosen ? `Leave empty to use “${chosen.title}”.` : undefined}>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className="h-11 text-base md:text-sm" />
              </FormField>
            </>
          ) : (
            <>
              <FormField id="q-client" label="Client">
                <NativeSelect
                  value={client}
                  onChange={(e) => {
                    setClient(e.target.value);
                    setSite("");
                    setPickers({ sites: [] });
                  }}
                  required
                  className="h-11 text-base md:text-sm"
                >
                  <option value="">Choose…</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField id="q-ctitle" label="What the quote is for">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} placeholder="e.g. CCTV upgrade, 40 cameras" className="h-11 text-base md:text-sm" />
              </FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="q-site" label="Site (optional)">
                  <NativeSelect value={site} onChange={(e) => setSite(e.target.value)} disabled={!client} className="h-11 text-base md:text-sm">
                    <option value="">—</option>
                    {pickers.sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                <FormField id="q-cat" label="Work category (optional)">
                  <NativeSelect value={category} onChange={(e) => setCategory(e.target.value)} className="h-11 text-base md:text-sm">
                    <option value="">—</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
              </div>
            </>
          )}

          <div className="flex justify-end">
            <Button type="submit" className="h-11" disabled={busy || (mode === "opportunity" ? !opp : !client || !title.trim())}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} Start quote
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
