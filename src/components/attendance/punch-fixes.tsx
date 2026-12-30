"use client";

import { Check, Loader2, Wrench, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { cancelPunchFix, decidePunchFix, requestPunchFix } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { maltaDate, maltaTime } from "@/lib/attendance";
import type { PunchFixRequest } from "@/lib/data/attendance";
import { cn } from "@/lib/utils";

const when = (iso: string) => `${maltaTime(iso)} on ${new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${maltaDate(iso)}T12:00:00Z`))}`;
const STATUS: Record<PunchFixRequest["status"], string> = { pending: "Waiting", approved: "Approved", rejected: "Not approved", cancelled: "Cancelled" };

/** Employees: "Ask for a correction" and their requests. */
export function AskForFix({ requests, nowLocal }: { requests: PunchFixRequest[]; nowLocal: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"in" | "out">("out");
  const [local, setLocal] = useState(nowLocal.slice(0, 11) + "17:00");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <section className="grid gap-2">
      <Button variant="outline" className="justify-self-start" onClick={() => setOpen(true)}>
        <Wrench aria-hidden /> Forgot to punch? Ask for a correction
      </Button>
      {requests.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {requests.slice(0, 5).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2">
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", r.status === "pending" ? "bg-warning/20" : r.status === "approved" ? "bg-success/15 text-success" : "bg-muted text-muted-foreground")}>
                {STATUS[r.status]}
              </span>
              <span>
                Punch {r.kind} at {when(r.at)}
              </span>
              {r.decision_note && <span className="text-muted-foreground">· “{r.decision_note}”</span>}
              {r.status === "pending" && (
                <button
                  type="button"
                  className="ml-auto h-11 text-sm text-destructive hover:underline"
                  onClick={async () => {
                    const res = await cancelPunchFix(r.id);
                    if (!res.ok) return void toast.error(res.error);
                    router.refresh();
                  }}
                >
                  Cancel
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        {open && (
          <DialogContent title="Ask for a correction" description="A manager checks it and adds the punch. You'll get a notification.">
            <form
              className="grid gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const res = await requestPunchFix({ kind, local, reason });
                setBusy(false);
                if (!res.ok) return void toast.error(res.error);
                toast.success("Sent to your manager");
                setOpen(false);
                setReason("");
                router.refresh();
              }}
            >
              <FormField id="fix-kind" label="Missing punch">
                <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as "in" | "out")}>
                  <option value="in">Punch in</option>
                  <option value="out">Punch out</option>
                </NativeSelect>
              </FormField>
              <FormField id="fix-time" label="When (Malta time)">
                <Input type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} required />
              </FormField>
              <FormField id="fix-reason" label="What happened">
                <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Forgot to punch out, left at 17:00" required />
              </FormField>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden />} Send
              </Button>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}

/** Managers: correction requests waiting for a decision. */
export function FixRequests({ requests, names, canDecide, highlight }: { requests: PunchFixRequest[]; names: Record<string, string>; canDecide: boolean; highlight?: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (!requests.length) return null;
  return (
    <section className="mb-6">
      <h2 id="corrections" className="mb-2 scroll-mt-20 text-lg font-semibold">Correction requests ({requests.length})</h2>
      <ul className="grid gap-2">
        {requests.map((r) => (
          <li key={r.id} className={cn("grid gap-2 rounded-xl border bg-card p-3", highlight === r.id && "ring-2 ring-primary")}>
            <p>
              <b>{names[r.user_id] ?? "Someone"}</b> forgot to punch <b>{r.kind}</b> at <b>{when(r.at)}</b>
            </p>
            <p className="text-sm text-muted-foreground">“{r.reason}”</p>
            {canDecide && (
              <div className="flex flex-wrap gap-2">
                <Input
                  value={notes[r.id] ?? ""}
                  onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                  maxLength={300}
                  placeholder="Comment (optional)"
                  aria-label="Comment"
                  className="min-w-40 flex-1"
                />
                {([true, false] as const).map((ok) => (
                  <Button
                    key={String(ok)}
                    variant={ok ? "default" : "outline"}
                    className={ok ? "" : "text-destructive"}
                    disabled={!!busy}
                    onClick={async () => {
                      setBusy(r.id + ok);
                      const res = await decidePunchFix(r.id, ok, notes[r.id] || null);
                      setBusy(null);
                      if (!res.ok) return void toast.error(res.error);
                      toast.success(ok ? "Punch added — they've been told" : "Not approved — they've been told");
                      router.refresh();
                    }}
                  >
                    {busy === r.id + ok ? <Loader2 className="animate-spin" aria-hidden /> : ok ? <Check aria-hidden /> : <X aria-hidden />}
                    {ok ? "Add the punch" : "Don't approve"}
                  </Button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
