"use client";

import { CheckCircle2, ChevronRight, ClipboardSignature, Loader2, Plus, Timer } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { createVisit } from "@/app/(app)/aftersales/visit-actions";
import { Button } from "@/components/ui/button";
import { hm } from "@/lib/attendance";
import type { VisitSummary } from "@/lib/data/visits";
import { cn } from "@/lib/utils";

const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Malta" }).format(new Date(iso));

/** Job visits on a ticket: each one timed, written up and signed on the phone. */
export function VisitsSection({ ticketId, ticketNumber, visits, canWork }: { ticketId: string; ticketNumber: number; visits: VisitSummary[]; canWork: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (!canWork && !visits.length) return null;
  return (
    <section className="grid gap-2 rounded-xl border bg-card p-3" aria-label="Job visits">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ClipboardSignature className="size-4 text-primary" aria-hidden /> Job visits ({visits.length})
        </h2>
        {canWork && (
          <Button
            size="sm"
            disabled={busy}
            onClick={async () => {
              if (!navigator.onLine) return void toast.error("Starting a visit needs signal — once it's open, the timer and notes work without it.");
              setBusy(true);
              const res = await createVisit({ id: crypto.randomUUID(), ticket_id: ticketId });
              setBusy(false);
              if (!res.ok) return void toast.error(res.error);
              router.push(`/aftersales/tickets/${ticketNumber}/visits/${res.data!.id}`);
            }}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />} New visit
          </Button>
        )}
      </div>
      {visits.length === 0 ? (
        <p className="text-sm text-muted-foreground">Going on site? Tap New visit to time it, list the work and materials, and get it signed.</p>
      ) : (
        <ul className="grid divide-y rounded-lg border">
          {visits.map((v) => (
            <li key={v.id}>
              <Link href={`/aftersales/tickets/${ticketNumber}/visits/${v.id}`} className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-accent">
                {v.status === "signed" ? (
                  <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />
                ) : (
                  <Timer className={cn("size-5 shrink-0", v.running ? "text-primary" : "text-muted-foreground")} aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    Visit {v.number} · {day(v.created_at)}
                    {v.version > 1 ? ` · v${v.version}` : ""}
                  </span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {[v.people.join(", "), v.onsiteMin ? `on site ${hm(v.onsiteMin)}` : null, v.running ? "running now" : null].filter(Boolean).join(" · ") || "Not started"}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {v.status === "signed"
                      ? `Signed${v.customer_name ? ` by ${v.customer_name}` : " (customer not available)"}${v.emailed_at ? ` · emailed to ${v.email_to}` : v.email_error ? " · not emailed" : ""}`
                      : "Open — not signed yet"}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
