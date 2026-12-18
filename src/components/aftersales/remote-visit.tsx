"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { addRemoteTime, finishRemoteVisit, removeRemoteTime, saveRemoteDetails } from "@/app/(app)/aftersales/visit-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hm } from "@/lib/attendance";
import type { VisitLog } from "@/lib/data/visits";
import { cn } from "@/lib/utils";
import { manualRange, REMOTE_METHOD, REMOTE_METHODS } from "@/lib/visits";
import type { RemoteMethod } from "@/types/database";

const offline = () => {
  if (navigator.onLine) return false;
  toast.error("This needs signal — try again when you're back online.");
  return true;
};

/** Remote support: how it was given (phone, remote desktop…) and a reference. */
export function RemoteDetails({
  visitId,
  method,
  reference,
  editable,
  onMethod,
}: {
  visitId: string;
  method: RemoteMethod | null;
  reference: string | null;
  editable: boolean;
  onMethod: (m: RemoteMethod) => void;
}) {
  const [ref, setRef] = useState(reference ?? "");
  const [saved, setSaved] = useState(reference ?? "");

  const save = async (m: RemoteMethod | null, r: string) => {
    if (offline()) return false;
    const res = await saveRemoteDetails({ visit_id: visitId, remote_method: m, remote_ref: r.trim() || null });
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    setSaved(r);
    return true;
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">How was it done?</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {editable ? (
          <>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="How the support was given">
              {REMOTE_METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={method === m}
                  className={cn(
                    "flex h-12 items-center justify-center gap-2 rounded-lg border px-2 text-sm font-medium",
                    method === m ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent",
                  )}
                  onClick={async () => {
                    if (method === m) return;
                    if (await save(m, ref)) onMethod(m);
                  }}
                >
                  <span aria-hidden>{REMOTE_METHOD[m].emoji}</span> {REMOTE_METHOD[m].label}
                </button>
              ))}
            </div>
            <label className="grid gap-1.5 text-sm font-medium">
              Reference (optional)
              <Input
                value={ref}
                onChange={(e) => setRef(e.target.value)}
                onBlur={() => ref !== saved && void save(method, ref)}
                maxLength={120}
                placeholder={method ? REMOTE_METHOD[method].refHint : "e.g. AnyDesk ID, number called"}
              />
            </label>
          </>
        ) : (
          <p className="text-sm">
            {method ? `${REMOTE_METHOD[method].emoji} ${REMOTE_METHOD[method].label}` : "—"}
            {reference ? ` · ${reference}` : ""}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/** Take back time added afterwards. */
export async function removeAddedTime(logId: string) {
  if (offline()) return false;
  const res = await removeRemoteTime(logId);
  if (!res.ok) {
    toast.error(res.error);
    return false;
  }
  toast.success("Time removed");
  return true;
}

const maltaNow = () => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { day: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour")}:${g("minute")}` };
};
const DURATIONS = [15, 30, 45, 60, 90];

/** Remote time added after the call: a day, a start time, and an end time or how long. */
export function RemoteTimeDialog({ visitId, onClose, onAdded }: { visitId: string; onClose: () => void; onAdded: (log: Omit<VisitLog, "user_id" | "who">) => void }) {
  const now = maltaNow();
  const [day, setDay] = useState(now.day);
  const [start, setStart] = useState("");
  const [byDuration, setByDuration] = useState(true);
  const [duration, setDuration] = useState<string>("30");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const mins = Number(duration);
  const range = start ? manualRange(day, start, byDuration ? null : end, byDuration ? mins : null) : null;
  const length = range ? Math.round((Date.parse(range.end) - Date.parse(range.start)) / 60000) : 0;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title="Add time afterwards" description="For a call or remote session that's already done.">
        <div className="grid grid-cols-2 gap-2">
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">
            Day
            <DateInput value={day} max={now.day} onChange={(e) => setDay(e.target.value)} aria-label="Day" />
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-medium">
            Started at
            <Input type="time" value={start} onChange={(e) => setStart(e.target.value)} aria-label="Started at" />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-lg border p-1" role="tablist" aria-label="End or duration">
          {[true, false].map((d) => (
            <button
              key={String(d)}
              type="button"
              role="tab"
              aria-selected={byDuration === d}
              className={cn("h-10 rounded-md text-sm font-medium", byDuration === d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent")}
              onClick={() => setByDuration(d)}
            >
              {d ? "How long" : "End time"}
            </button>
          ))}
        </div>
        {byDuration ? (
          <div className="grid gap-2">
            <div className="flex flex-wrap gap-2">
              {DURATIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={cn("h-11 min-w-16 rounded-lg border px-3 text-sm font-medium", Number(duration) === m ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent")}
                  onClick={() => setDuration(String(m))}
                >
                  {m < 60 ? `${m} min` : hm(m)}
                </button>
              ))}
            </div>
            <label className="grid gap-1.5 text-sm font-medium">
              Minutes
              <Input inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value.replace(/\D/g, "").slice(0, 3))} aria-label="Minutes" />
            </label>
          </div>
        ) : (
          <label className="grid gap-1.5 text-sm font-medium">
            Ended at
            <Input type="time" value={end} onChange={(e) => setEnd(e.target.value)} aria-label="Ended at" />
          </label>
        )}
        <p className="text-sm text-muted-foreground">{range ? `Remote work: ${hm(length)}` : "Choose when it started, and how long it took."}</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            disabled={busy || !range}
            onClick={async () => {
              if (!range || offline()) return;
              if (Date.parse(range.end) > Date.now() + 5 * 60000) return void toast.error("That time is in the future");
              setBusy(true);
              const res = await addRemoteTime({ visit_id: visitId, start: range.start, end: range.end, client_ref: crypto.randomUUID() });
              setBusy(false);
              if (!res.ok) return void toast.error(res.error);
              toast.success(`Added ${hm(length)} of remote work`);
              onAdded({ id: res.data!.id, kind: "remote", started_at: range.start, ended_at: range.end, manual: true });
            }}
          >
            {busy && <Loader2 className="animate-spin" aria-hidden />} Add time
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Confirm & finish: locks the remote visit, makes the report and (by default) emails it. */
export function RemoteFinishDialog({
  visitId,
  summary,
  onClose,
  onDone,
}: {
  visitId: string;
  summary: { minutes: number; method: string | null; work: string; materials: number };
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title="Confirm & finish" description="No signature is needed for remote support. Once finished it's locked." className="max-w-lg">
        <div className="grid gap-1 rounded-lg bg-muted p-3 text-sm">
          <p>
            <b>Remote work:</b> {hm(summary.minutes)}
            {summary.method ? ` · ${summary.method}` : ""}
          </p>
          <p className="whitespace-pre-wrap break-words">
            <b>Work done:</b> {summary.work}
          </p>
          {summary.materials > 0 && (
            <p>
              <b>Materials:</b> {summary.materials} item{summary.materials === 1 ? "" : "s"}
            </p>
          )}
        </div>
        <label className="grid gap-1.5 text-sm font-medium">
          Confirmed with (optional)
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Ms Camilleri, on the phone" />
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="size-5 accent-primary" checked={email} onChange={(e) => setEmail(e.target.checked)} />
          Email the report to the customer
        </label>
        <Button
          className="h-12"
          disabled={busy}
          onClick={async () => {
            if (offline()) return;
            setBusy(true);
            const res = await finishRemoteVisit({ visit_id: visitId, confirmed_by: name.trim() || null, email });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            const d = res.data!;
            if (!d.emailed) toast.success("Finished — the report is on the ticket");
            else if (d.emailedTo) toast.success(`Finished — report emailed to ${d.emailedTo}`);
            else toast.warning(`Finished and the report is saved — but it wasn't emailed: ${d.emailError}`);
            onDone();
          }}
        >
          {busy && <Loader2 className="animate-spin" aria-hidden />} Finish and lock
        </Button>
      </DialogContent>
    </Dialog>
  );
}
