"use client";

import { Check, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { approveDrafted } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/avatar";
import { hm } from "@/lib/attendance";
import type { DayLine } from "@/lib/day-plan";
import { cn } from "@/lib/utils";

export type DayRowView = {
  user: { id: string; name: string; first_name: string; last_name: string; email: string; avatar_src: string | null };
  punchedMin: number;
  approvedMin: number | null;
  approved: boolean;
  status: "working" | "absent" | "holiday" | null;
  complete: boolean;
  hasPunches: boolean;
  leave: string | null;
  draft: DayLine[];
};

/** One date: everyone's hours, what's approved, and "Approve all ready". */
export function DaysList({ date, today, label, prev, next, rows, canApprove }: { date: string; today: string; label: string; prev: string; next: string; rows: DayRowView[]; canApprove: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const ready = rows.filter((r) => !r.approved && r.complete && !r.leave);
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-2">
        <Button asChild variant="outline" size="icon" aria-label="Previous day">
          <Link href={`/attendance/days?date=${prev}`}>
            <ChevronLeft />
          </Link>
        </Button>
        <h2 className="min-w-0 flex-1 text-center text-lg font-semibold sm:flex-none sm:px-4">{label}</h2>
        <Button asChild variant="outline" size="icon" aria-label="Next day" className={cn(date >= today && "pointer-events-none opacity-40")}>
          <Link href={`/attendance/days?date=${next}`} aria-disabled={date >= today}>
            <ChevronRight />
          </Link>
        </Button>
      </div>

      {canApprove && ready.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/40 bg-success/5 p-3">
          <p className="text-sm">
            <b>{ready.length}</b> {ready.length === 1 ? "person has" : "people have"} complete punches, not approved yet.
          </p>
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const res = await approveDrafted(ready.map((r) => ({ user_id: r.user.id, day: date, status: "working", lines: r.draft, note: null, reason: null })));
              setBusy(false);
              if (!res.ok) return void toast.error(res.error);
              toast.success(`Approved ${res.data!.approved} ${res.data!.approved === 1 ? "day" : "days"}${res.data!.failed.length ? ` · ${res.data!.failed.length} need checking` : ""}`);
              router.refresh();
            }}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} Approve all as punched
          </Button>
        </div>
      )}

      <ul className="grid divide-y rounded-xl border bg-card">
        {rows.map((r) => (
          <li key={r.user.id}>
            <Link href={`/attendance/days/${r.user.id}/${date}`} className="flex min-h-16 items-center gap-3 p-3 hover:bg-accent">
              <UserAvatar person={r.user} src={r.user.avatar_src} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.user.name}</span>
                <span className="block truncate text-sm text-muted-foreground">
                  {r.leave
                    ? `On leave · ${r.leave}`
                    : r.approved
                      ? r.status === "working"
                        ? `Approved · ${hm(r.approvedMin ?? 0)}`
                        : r.status === "absent"
                          ? "Approved · absent"
                          : "Approved · public holiday"
                      : !r.hasPunches
                        ? "No punches"
                        : r.complete
                          ? `${hm(r.punchedMin)} punched · ready to approve`
                          : `${hm(r.punchedMin)} punched · a punch is missing`}
                </span>
              </span>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                  r.approved ? "bg-success/15 text-success" : r.leave ? "bg-muted text-muted-foreground" : !r.hasPunches || !r.complete ? "bg-warning/20 text-amber-800 dark:text-amber-200" : "bg-primary/10 text-primary",
                )}
              >
                {r.approved ? "Approved" : r.leave ? "Leave" : !r.hasPunches ? "Check" : r.complete ? "To approve" : "Missing punch"}
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
