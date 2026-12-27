"use client";

import { Check, Link2Off, Loader2, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { combineClient, uncombineClient } from "@/app/(app)/clients/actions";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { suggestCustomers } from "@/lib/customer-match";
import { cn } from "@/lib/utils";
import type { Client } from "@/types/board";

export type CombineCustomer = { id: string; name: string; kind: string; phone: string | null; client_id: string | null; sites: number; tickets: number; plans: number };

type Tab = "check" | "several" | "done";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
function what(c: CombineCustomer) {
  const bits = [c.sites && plural(c.sites, "site"), c.tickets && plural(c.tickets, "ticket"), c.plans && plural(c.plans, "maintenance plan")].filter(Boolean);
  return bits.length ? bits.join(" · ") : "nothing yet";
}

function CustomerLine({ c, score }: { c: CombineCustomer; score?: number }) {
  return (
    <span className="grid min-w-0 flex-1 gap-0.5 text-left">
      <span className="font-medium break-words">
        {c.name}
        {score === 1 && <span className="ml-2 inline-block rounded bg-emerald-500/15 px-1.5 py-0.5 align-middle text-xs font-medium whitespace-nowrap text-emerald-700 dark:text-emerald-300">same name</span>}
      </span>
      <span className="text-sm text-muted-foreground">
        {c.kind === "person" ? "Person" : "Company"} · {what(c)}
        {c.client_id && " · linked to another client"}
      </span>
    </span>
  );
}

function ClientCard({ client, customers, linked }: { client: Client; customers: CombineCustomer[]; linked: CombineCustomer[] }) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [addContact, setAddContact] = useState(false);
  const { confirm, dialog } = useConfirm();
  const suggestions = useMemo(() => suggestCustomers(client.name, customers.filter((c) => !linked.some((l) => l.id === c.id))), [client.name, customers, linked]);
  const contact = [client.contact_name, client.contact_email, client.contact_phone].filter(Boolean).join(" · ");

  function run(key: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) {
    setBusy(key);
    start(async () => {
      const res = await fn();
      setBusy(null);
      if (res.ok) toast.success(res.message ?? "Saved");
      else toast.error(res.error ?? "Something went wrong");
    });
  }
  const combine = (customer: CombineCustomer | null) =>
    run(customer?.id ?? "new", () => combineClient({ client: client.id, customer: customer?.id ?? null, addContact }));
  const spin = (key: string) => (pending && busy === key ? <Loader2 className="animate-spin" aria-hidden /> : null);

  return (
    <li className="grid gap-3 rounded-xl border bg-card p-4">
      <div className="min-w-0">
        <p className="font-semibold">{client.name}</p>
        {contact && <p className="truncate text-sm text-muted-foreground">{contact}</p>}
      </div>

      {linked.length === 1 ? (
        <div className="flex flex-wrap items-start gap-3 rounded-lg bg-emerald-500/10 p-3">
          <Check className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />
          <span className="min-w-[14rem] flex-1">
            <span className="block text-sm text-muted-foreground">Same as Aftersales customer</span>
            <Link href={`/aftersales/customers/${linked[0].id}`} className="block font-medium break-words underline-offset-2 hover:underline">
              {linked[0].name}
            </Link>
            <span className="block text-sm text-muted-foreground">{what(linked[0])}</span>
          </span>
          <Button
            variant="ghost"
            className="ml-auto"
            disabled={pending}
            onClick={async () => {
              if (!(await confirm(`Separate ${client.name}?`, { body: `${client.name} and ${linked[0].name} are both kept, just no longer combined.`, confirmLabel: "Separate" }))) return;
              run("undo", () => uncombineClient(client.id));
            }}
          >
            {spin("undo") ?? <Link2Off aria-hidden />} Separate
          </Button>
        </div>
      ) : (
        <>
          {linked.length > 1 && (
            <p className="rounded-lg bg-amber-500/15 p-3 text-sm text-amber-900 dark:text-amber-200">
              Linked to {linked.length} Aftersales customers. Pick the one that&apos;s the same company — the others are kept, just unlinked.
            </p>
          )}
          {contact && (
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={addContact} onChange={(e) => setAddContact(e.target.checked)} />
              <span>
                Also add {client.contact_name || client.contact_email} as a contact of the customer
                <span className="block text-muted-foreground">{client.contact_email ? "With an email, they can sign in to the customer portal and see their own tickets." : "For calls and visit reports."}</span>
              </span>
            </label>
          )}
          <div className="grid gap-2">
            <p className="text-sm font-medium">{linked.length > 1 ? "Which one is it?" : suggestions.length ? "Is it one of these?" : "No Aftersales customer with a similar name."}</p>
            {(linked.length > 1 ? linked : suggestions).map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={pending}
                onClick={() => combine(c)}
                className="flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 hover:bg-muted disabled:opacity-60"
              >
                <CustomerLine c={c} score={"score" in c ? (c.score as number) : undefined} />
                <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-primary">{spin(c.id) ?? <Check className="size-4" aria-hidden />} Same</span>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <NativeSelect value={other} onChange={(e) => setOther(e.target.value)} aria-label={`Another Aftersales customer for ${client.name}`}>
              <option value="">Another customer…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
            <Button variant="outline" disabled={!other || pending} onClick={() => combine(customers.find((c) => c.id === other) ?? null)}>
              {spin(other)} Same
            </Button>
          </div>
          <Button variant="outline" disabled={pending} onClick={() => combine(null)}>
            {spin("new") ?? <Plus aria-hidden />} Not in Aftersales — make a new customer
          </Button>
        </>
      )}
      {dialog}
    </li>
  );
}

export function CombineView({ clients, customers }: { clients: Client[]; customers: CombineCustomer[] }) {
  const linkedTo = useMemo(() => {
    const m = new Map<string, CombineCustomer[]>();
    customers.forEach((c) => c.client_id && m.set(c.client_id, [...(m.get(c.client_id) ?? []), c]));
    return m;
  }, [customers]);
  const stateOf = (c: Client): Tab => {
    const n = linkedTo.get(c.id)?.length ?? 0;
    return n === 1 ? "done" : n > 1 ? "several" : "check";
  };
  const counts = { check: 0, several: 0, done: 0 };
  clients.forEach((c) => counts[stateOf(c)]++);
  const [tab, setTab] = useState<Tab>(counts.check ? "check" : counts.several ? "several" : "done");
  const [q, setQ] = useState("");
  const shown = clients.filter((c) => stateOf(c) === tab && (!q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase())));
  const tabs: { value: Tab; label: string }[] = [
    { value: "check", label: "To check" },
    ...(counts.several ? [{ value: "several" as const, label: "Linked twice" }] : []),
    { value: "done", label: "Combined" },
  ];

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        {counts.done} of {plural(clients.length, "client")} combined.{counts.check + counts.several === 0 && clients.length > 0 ? " All done — the next step moves projects onto the one list." : ""}
      </p>
      <div role="tablist" aria-label="Show" className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {tabs.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={cn("h-11 shrink-0 rounded-full border px-4 text-sm font-medium", tab === t.value ? "border-primary bg-primary text-primary-foreground" : "bg-card")}
          >
            {t.label} <span className="ml-1 opacity-70">{counts[t.value]}</span>
          </button>
        ))}
      </div>
      {clients.length > 8 && <Input type="search" placeholder="Find a client" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a client" />}
      <ul className="grid gap-3">
        {shown.map((c) => (
          <ClientCard key={c.id} client={c} customers={customers} linked={linkedTo.get(c.id) ?? []} />
        ))}
        {!shown.length && (
          <li className="rounded-xl border p-6 text-center text-muted-foreground">{tab === "check" ? "Nothing left to check." : "None yet."}</li>
        )}
      </ul>
    </div>
  );
}
