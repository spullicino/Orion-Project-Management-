"use client";

import { ClipboardList, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { closeMaterialDraft } from "@/app/(app)/crm/quotes/contract-actions";
import { Button } from "@/components/ui/button";
import type { MaterialDraft } from "@/lib/quote-contract";

/**
 * Material lines from a won quote (Prompt 25D), waiting on the project: review them in the usual request
 * form (change quantities, add or remove items) and send — or discard. Names and quantities only.
 */
export function QuoteMaterialDrafts({ drafts, onReview }: { drafts: MaterialDraft[]; onReview: (d: MaterialDraft) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <section aria-label="Materials from won quotes" className="grid gap-2" data-material-drafts>
      {drafts.map((d) => (
        <div key={d.id} className="grid gap-2 rounded-2xl border border-primary/30 bg-primary/5 p-4 text-sm" data-material-draft={d.id}>
          <p className="flex items-start gap-2 font-semibold">
            <ClipboardList className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <span>
              Draft from {d.quote} · {d.items.length} {d.items.length === 1 ? "item" : "items"} to request
              <span className="block font-normal text-muted-foreground">{d.title}</span>
            </span>
          </p>
          <ul className="grid gap-0.5 pl-6 text-muted-foreground">
            {d.items.slice(0, 5).map((it, i) => (
              <li key={i}>
                {it.quantity} {it.unit} · {it.name}
              </li>
            ))}
            {d.items.length > 5 && <li>+ {d.items.length - 5} more</li>}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button className="h-11" onClick={() => onReview(d)} data-review-draft>
              Review and request
            </Button>
            <Button
              variant="ghost"
              className="h-11"
              disabled={busy === d.id}
              onClick={async () => {
                setBusy(d.id);
                const res = await closeMaterialDraft({ id: d.id });
                setBusy(null);
                if (!res.ok) return toast.error(res.error);
                toast.success("Draft discarded");
                router.refresh();
              }}
              data-discard-draft
            >
              {busy === d.id ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />} Discard
            </Button>
          </div>
        </div>
      ))}
    </section>
  );
}
