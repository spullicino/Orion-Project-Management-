"use client";

import { Ban, FileDown, Loader2, PackageCheck, Pencil, RotateCcw, ShoppingCart, Split, Store, Truck } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { splitMaterialRequest, updateMaterialDelivery } from "@/app/(app)/materials/actions";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { buildMaterialPdf } from "@/lib/materials/pdf";
import { shortDate } from "@/lib/board";
import { cn } from "@/lib/utils";
import { DELIVERY_STATUS, sourceLabel, type DeliveryStatus, type MaterialDelivery, type MaterialRequestDetail } from "@/types/materials";
import { buildGroups, startingChoice, type Choice } from "@/lib/materials/deliveries";
import { useSuppliers } from "./material-form";

const qty = (n: number) => Number(n).toLocaleString("en-GB", { maximumFractionDigits: 2 });
const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(iso));
const OPEN: DeliveryStatus[] = ["waiting", "ordered", "picked", "partly_delivered"];

export function DeliveryPill({ status, className }: { status: DeliveryStatus; className?: string }) {
  return <span className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold", DELIVERY_STATUS[status].tone, className)}>{DELIVERY_STATUS[status].label}</span>;
}

/** The request's items for one delivery. */
export const itemsOf = (r: MaterialRequestDetail, d: MaterialDelivery) => r.items.filter((i) => i.delivery_id === d.id);

/** One card per delivery: where it comes from, its status, and the buttons to move it on. */
export function DeliveriesSection({
  r,
  canManage,
  canReceive,
  onReceive,
  onChanged,
}: {
  r: MaterialRequestDetail;
  canManage: boolean;
  canReceive: boolean;
  onReceive: (d: MaterialDelivery) => void;
  onChanged: () => void;
}) {
  const [step, setStep] = useState<{ d: MaterialDelivery; status: "ordered" | "picked" } | null>(null);
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirm();
  const closed = ["rejected", "cancelled"].includes(r.status);

  const move = async (d: MaterialDelivery, status: "waiting" | "cancelled", done: string) => {
    setBusy(true);
    const res = await updateMaterialDelivery(d.id, { status });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success(done);
    onChanged();
  };

  return (
    <section className="grid gap-2">
      {dialog}
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Deliveries ({(r.deliveries ?? []).filter((d) => d.status !== "cancelled").length})</h3>
      <ul className="grid gap-2">
        {(r.deliveries ?? []).map((d) => {
          const items = itemsOf(r, d);
          const open = OPEN.includes(d.status) && !closed;
          return (
            <li key={d.id} className={cn("grid gap-2 rounded-xl border p-3", d.status === "cancelled" && "opacity-60")}>
              <div className="flex flex-wrap items-center gap-2">
                {d.source === "stores" ? <Store className="size-4 text-muted-foreground" aria-hidden /> : <Truck className="size-4 text-muted-foreground" aria-hidden />}
                <span className="min-w-0 flex-1 font-semibold">
                  {sourceLabel(d)} <span className="font-normal text-muted-foreground">· delivery {d.number}</span>
                </span>
                <DeliveryPill status={d.status} />
              </div>
              <ul className="grid gap-0.5 text-sm">
                {items.map((i) => (
                  <li key={i.id} className="flex gap-2">
                    <span className="min-w-0 flex-1 truncate">{i.name}</span>
                    <span className="shrink-0 tabular-nums">
                      {qty(i.quantity)} {i.unit}
                      {Number(i.delivered_qty) > 0 && (
                        <span className={cn("ml-1 text-xs", Number(i.delivered_qty) >= Number(i.quantity) ? "text-success" : "text-amber-700 dark:text-amber-400")}>({qty(i.delivered_qty)} in)</span>
                      )}
                    </span>
                  </li>
                ))}
                {!items.length && <li className="text-muted-foreground">No items</li>}
              </ul>
              {(d.po_number || d.expected_date || d.received_at) && (
                <p className="text-xs text-muted-foreground">
                  {[d.po_number && `PO ${d.po_number}`, d.expected_date && `Expected ${shortDate(d.expected_date)}`, d.received_at && `Received by ${d.received_by_name ?? "someone"} · ${when(d.received_at)}`]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {canManage && open && d.source === "supplier" && (d.status === "waiting" || d.status === "ordered") && (
                  <Button size="sm" variant={d.status === "waiting" ? "default" : "outline"} className="h-11 md:h-9" disabled={busy} onClick={() => setStep({ d, status: "ordered" })}>
                    {d.status === "waiting" ? <ShoppingCart aria-hidden /> : <Pencil aria-hidden />} {d.status === "waiting" ? "Mark ordered" : "Order details"}
                  </Button>
                )}
                {canManage && open && d.source === "stores" && (d.status === "waiting" || d.status === "picked") && (
                  <Button size="sm" variant={d.status === "waiting" ? "default" : "outline"} className="h-11 md:h-9" disabled={busy} onClick={() => setStep({ d, status: "picked" })}>
                    {d.status === "waiting" ? <Store aria-hidden /> : <Pencil aria-hidden />} {d.status === "waiting" ? "Mark picked" : "Picking details"}
                  </Button>
                )}
                {canReceive && open && items.length > 0 && (
                  <Button size="sm" variant={d.status === "waiting" ? "outline" : "default"} className="h-11 md:h-9" disabled={busy} onClick={() => onReceive(d)}>
                    <PackageCheck aria-hidden /> Received on site
                  </Button>
                )}
                {d.source === "supplier" && d.status !== "cancelled" && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-11 md:h-9"
                    onClick={() =>
                      void buildMaterialPdf({ ...r, items, supplier: d.supplier, po_number: d.po_number, expected_date: d.expected_date }).catch(() => toast.error("Couldn't make the PDF."))
                    }
                  >
                    <FileDown aria-hidden /> PDF
                  </Button>
                )}
                {canManage && open && d.status !== "partly_delivered" && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-11 text-destructive md:h-9"
                    disabled={busy}
                    onClick={async () => {
                      if (await confirm(`Cancel the delivery from ${sourceLabel(d)}?`, { body: "Its items won't come from here. Use “Change sources” to get them somewhere else.", confirmLabel: "Cancel delivery", cancelLabel: "Keep it" }))
                        await move(d, "cancelled", "Delivery cancelled");
                    }}
                  >
                    <Ban aria-hidden /> Cancel
                  </Button>
                )}
                {canManage && !closed && d.status === "cancelled" && (
                  <Button size="sm" variant="outline" className="h-11 md:h-9" disabled={busy} onClick={() => void move(d, "waiting", "Delivery restored")}>
                    <RotateCcw aria-hidden /> Restore
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {step && <StepDialog d={step.d} status={step.status} neededBy={r.needed_by} onClose={() => setStep(null)} onDone={onChanged} />}
    </section>
  );
}

/** Ordered (PO + expected date) or picked from our stores (when it reaches site). */
function StepDialog({ d, status, neededBy, onClose, onDone }: { d: MaterialDelivery; status: "ordered" | "picked"; neededBy: string | null; onClose: () => void; onDone: () => void }) {
  const [po, setPo] = useState(d.po_number ?? "");
  const [expected, setExpected] = useState(d.expected_date ?? neededBy ?? "");
  const [busy, setBusy] = useState(false);
  const first = d.status === "waiting";
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        title={status === "ordered" ? (first ? `Ordered from ${sourceLabel(d)}` : "Order details") : first ? "Picked from our stores" : "Picking details"}
        description={status === "ordered" ? "The person who asked is told it's ordered and when to expect it." : "The person who asked is told it's been picked and when it reaches site."}
      >
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await updateMaterialDelivery(d.id, { status, po_number: status === "ordered" ? po : null, expected_date: expected || null });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success(status === "ordered" ? (first ? "Marked ordered" : "Order details saved") : first ? "Marked picked" : "Saved");
            onDone();
            onClose();
          }}
        >
          {status === "ordered" && (
            <label className="grid gap-1 text-sm font-medium">
              PO number (optional)
              <Input value={po} onChange={(e) => setPo(e.target.value)} maxLength={100} />
            </label>
          )}
          <label className="grid gap-1 text-sm font-medium">
            {status === "ordered" ? "Expected delivery (optional)" : "Reaches site on (optional)"}
            <Input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
          </label>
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

/** Managers and admins: choose our stores or a supplier for every item. */
export function SplitDialog({ r, onClose, onDone }: { r: MaterialRequestDetail; onClose: () => void; onDone: () => void }) {
  const suppliers = useSuppliers(true);
  const [choices, setChoices] = useState<Record<string, Choice>>(() => Object.fromEntries(r.items.map((i) => [i.id, startingChoice(r, i)])));
  const [busy, setBusy] = useState(false);
  const groups = useMemo(() => buildGroups(r, choices), [r, choices]);
  const set = (id: string, patch: Partial<Choice>) => setChoices((c) => ({ ...c, [id]: { ...c[id], ...patch } }));
  const setAll = (c: Choice) => setChoices(Object.fromEntries(r.items.map((i) => [i.id, c])));
  const resplit = (r.deliveries ?? []).length > 0;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        title={resplit ? "Change sources" : "Split by source"}
        description="Choose where each item comes from. Items from the same place become one delivery, tracked on its own."
        className="max-w-xl"
      >
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!groups) return void toast.error("Choose a source for every item (and the supplier's name).");
            setBusy(true);
            const res = await splitMaterialRequest(r.id, groups);
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success(groups.length === 1 ? "Source saved" : `Split into ${groups.length} deliveries`);
            onDone();
            onClose();
          }}
        >
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" className="h-11 md:h-9" onClick={() => setAll({ source: "stores", supplier: "" })}>
              <Store aria-hidden /> All from our stores
            </Button>
          </div>
          <datalist id="split-suppliers">
            {suppliers.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <ul className="grid gap-2">
            {r.items.map((i) => {
              const c = choices[i.id];
              const suggested = i.suggested_source ? (i.suggested_source === "stores" ? "Our stores" : i.suggested_supplier || "a supplier") : null;
              return (
                <li key={i.id} className="grid gap-2 rounded-lg border p-2">
                  <span className="text-sm">
                    <span className="font-medium">{i.name}</span>{" "}
                    <span className="text-muted-foreground">
                      · {qty(i.quantity)} {i.unit}
                    </span>
                    {suggested && <span className="block text-xs text-muted-foreground">Worker suggested: {suggested}</span>}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <div className="w-40">
                      <NativeSelect value={c.source} onChange={(e) => set(i.id, { source: e.target.value as Choice["source"] })} aria-label={`Where ${i.name} comes from`}>
                        <option value="">Choose…</option>
                        <option value="stores">Our stores</option>
                        <option value="supplier">Supplier</option>
                      </NativeSelect>
                    </div>
                    {c.source === "supplier" && (
                      <Input
                        value={c.supplier}
                        onChange={(e) => set(i.id, { supplier: e.target.value })}
                        list="split-suppliers"
                        placeholder="Supplier's name"
                        aria-label={`Supplier for ${i.name}`}
                        maxLength={200}
                        className="min-w-40 flex-1"
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {groups
              ? `${groups.length} ${groups.length === 1 ? "delivery" : "deliveries"}: ${groups.map((g) => `${g.source === "stores" ? "Our stores" : g.supplier} (${g.items.length})`).join(", ")}`
              : "Choose a source for every item."}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !groups}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Split aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
