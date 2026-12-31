"use client";

import { Car, CheckCircle2, ChevronRight, ClipboardSignature, Loader2, Monitor, Plus, Timer } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { createVisit } from "@/app/(app)/aftersales/visit-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { hm } from "@/lib/attendance";
import type { VisitSummary } from "@/lib/data/visits";
import { cn } from "@/lib/utils";
import { REMOTE_METHOD } from "@/lib/visits";

const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Malta" }).format(new Date(iso));

/** Job visits on a ticket: each one timed, written up and signed on the phone. */
export function VisitsSection({ ticketId, ticketNumber, visits, canWork, embedded = false }: { ticketId: string; ticketNumber: number; visits: VisitSummary[]; canWork: boolean; /** Inside the ticket's Visits card: no border of its own. */ embedded?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"onsite" | "remote" | null>(null);
  const [choosing, setChoosing] = useState(false);
  if (!canWork && !visits.length) return null;
  const start = async (mode: "onsite" | "remote") => {
    if (!navigator.onLine) return void toast.error("Starting a visit needs signal — once it's open, the timer and notes work without it.");
    setBusy(mode);
    const res = await createVisit({ id: crypto.randomUUID(), ticket_id: ticketId, mode });
    setBusy(null);
    if (!res.ok) return void toast.error(res.error);
    setChoosing(false);
    router.push(`/aftersales/tickets/${ticketNumber}/visits/${res.data!.id}`);
  };
  return (
    <section className={cn("grid gap-2", embedded ? "border-t pt-3" : "rounded-xl border bg-card p-3")} aria-label="Visits done and in progress">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ClipboardSignature className="size-4 text-primary" aria-hidden /> Done &amp; in progress ({visits.length})
        </h2>
        {canWork && (
          <Button size="sm" variant="outline" disabled={!!busy} onClick={() => setChoosing(true)} data-start-visit>
            <Plus aria-hidden /> Start a visit now
          </Button>
        )}
      </div>
      {visits.length === 0 ? (
        <p className="text-sm text-muted-foreground">On site now, or helping remotely? Press Start a visit now to time it and write up the work — on-site visits are signed by the customer.</p>
      ) : (
        <ul className="grid divide-y rounded-lg border">
          {visits.map((v) => (
            <li key={v.id}>
              <Link href={`/aftersales/tickets/${ticketNumber}/visits/${v.id}`} className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-accent">
                {v.mode === "remote" && v.status !== "signed" ? (
                  <Monitor className={cn("size-5 shrink-0", v.running ? "text-primary" : "text-muted-foreground")} aria-hidden />
                ) : v.status === "signed" ? (
                  <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />
                ) : (
                  <Timer className={cn("size-5 shrink-0", v.running ? "text-primary" : "text-muted-foreground")} aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {v.mode === "remote" ? "Remote" : "Visit"} {v.number} · {day(v.created_at)}
                    {v.version > 1 ? ` · v${v.version}` : ""}
                  </span>
                  <span className="block break-words text-sm text-muted-foreground">
                    {[v.people.join(", "), v.mode === "remote" ? (v.remote_method ? REMOTE_METHOD[v.remote_method].label : null) : null, v.remoteMin ? `remote ${hm(v.remoteMin)}` : null, v.onsiteMin ? `on site ${hm(v.onsiteMin)}` : null, v.running ? "running now" : null].filter(Boolean).join(" · ") || "Not started"}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {v.status === "signed" && v.mode === "remote"
                      ? `Finished${v.customer_name ? ` · confirmed with ${v.customer_name}` : ""}${v.emailed_at ? ` · emailed to ${v.email_to}` : v.email_error ? " · not emailed" : ""}`
                      : v.status === "signed"
                      ? `Signed${v.customer_name ? ` by ${v.customer_name}` : " (customer not available)"}${v.emailed_at ? ` · emailed to ${v.email_to}` : v.email_error ? " · not emailed" : ""}`
                      : v.mode === "remote"
                        ? "Open — not finished yet"
                        : "Open — not signed yet"}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {choosing && (
        <Dialog open onOpenChange={(o) => !o && !busy && setChoosing(false)}>
          <DialogContent title="New visit" description="Where is the work being done?">
            <div className="grid gap-2">
              <Button variant="outline" className="h-auto justify-start gap-3 whitespace-normal py-3 text-left" disabled={!!busy} onClick={() => start("onsite")}>
                {busy === "onsite" ? <Loader2 className="size-6 shrink-0 animate-spin" aria-hidden /> : <Car className="size-6 shrink-0 text-primary" aria-hidden />}
                <span className="grid">
                  <span className="font-semibold">On site</span>
                  <span className="text-sm font-normal text-muted-foreground">Travel and on-site time, photos, and the customer signs.</span>
                </span>
              </Button>
              <Button variant="outline" className="h-auto justify-start gap-3 whitespace-normal py-3 text-left" disabled={!!busy} onClick={() => start("remote")}>
                {busy === "remote" ? <Loader2 className="size-6 shrink-0 animate-spin" aria-hidden /> : <Monitor className="size-6 shrink-0 text-primary" aria-hidden />}
                <span className="grid">
                  <span className="font-semibold">Remote support</span>
                  <span className="text-sm font-normal text-muted-foreground">Phone, remote desktop or email. Time it or add it afterwards — no signature.</span>
                </span>
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
