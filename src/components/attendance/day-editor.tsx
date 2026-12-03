"use client";

import { Check, Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { approveDay, reopenDay } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { hm } from "@/lib/attendance";
import { lineMinutes, type DayLine, type DayStatus } from "@/lib/day-plan";
import { cn } from "@/lib/utils";

type Option = { id: string; label: string };

/** A person's day split across projects, Aftersales tickets and other jobs; managers approve it. */
export function DayEditor({
  userId,
  day,
  initialStatus,
  initialLines,
  initialNote,
  approved,
  canEdit,
  punchedMin,
  projects,
  tickets,
  onLeave,
  suggestions = [],
}: {
  userId: string;
  day: string;
  initialStatus: DayStatus;
  initialLines: DayLine[];
  initialNote: string | null;
  approved: { by: string; at: string } | null;
  canEdit: boolean;
  punchedMin: number;
  projects: Option[];
  tickets: Option[];
  onLeave: string | null;
  /** Job visits (Aftersales) this person did that day, to add as ticket lines. */
  suggestions?: (DayLine & { title: string })[];
}) {
  const router = useRouter();
  const [status, setStatus] = useState<DayStatus>(initialStatus);
  const [lines, setLines] = useState<DayLine[]>(initialLines);
  const [note, setNote] = useState(initialNote ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<null | "save" | "reopen">(null);
  const total = status === "working" ? lines.reduce((n, l) => n + Math.max(0, lineMinutes(l)), 0) : 0;
  const set = (i: number, patch: Partial<DayLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const last = lines.at(-1);

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Status</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Day status">
            {(
              [
                ["working", "Working"],
                ["absent", "Absent"],
                ["holiday", "Public holiday"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={status === v}
                disabled={!canEdit}
                onClick={() => setStatus(v)}
                className={cn("h-11 rounded-lg border px-4 text-sm font-medium", status === v ? "border-primary bg-primary text-primary-foreground" : "bg-card")}
              >
                {label}
              </button>
            ))}
          </div>
          {onLeave && <p className="text-sm text-muted-foreground">On approved leave this day: {onLeave}.</p>}
        </CardContent>
      </Card>

      {status === "working" && canEdit && suggestions.length > 0 && (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="grid gap-2 p-4">
            <p className="text-sm font-semibold">Job visits this day</p>
            {suggestions.map((s, i) => {
              const added = lines.some((l) => l.kind === "ticket" && l.ticket_id === s.ticket_id && l.start === s.start);
              return (
                <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1">
                    {s.title} · {s.start}–{s.end}
                    {s.break_min ? ` · ${s.break_min} min paused` : ""} · {hm(lineMinutes(s))}
                  </span>
                  <Button size="sm" variant="outline" disabled={added} onClick={() => setLines((ls) => [...ls, { kind: "ticket", project_id: null, ticket_id: s.ticket_id, label: null, start: s.start, end: s.end, break_min: s.break_min }])}>
                    {added ? "Added" : "Add as ticket line"}
                  </Button>
                </div>
              );
            })}
            <p className="text-xs text-muted-foreground">Remember to shorten or remove the line it overlaps (e.g. Office / general work).</p>
          </CardContent>
        </Card>
      )}

      {status === "working" && (
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-base">Hours</CardTitle>
            <span className={cn("text-sm tabular-nums", Math.abs(total - punchedMin) > 15 && punchedMin > 0 ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
              {hm(total)} allocated · {hm(punchedMin)} punched
            </span>
          </CardHeader>
          <CardContent className="grid gap-3">
            {lines.length === 0 && <p className="text-sm text-muted-foreground">No punches this day. Add the hours worked below.</p>}
            {lines.map((l, i) => (
              <div key={i} className="grid gap-2 rounded-xl border p-3">
                <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
                  <NativeSelect
                    aria-label="Kind of work"
                    value={l.kind}
                    disabled={!canEdit}
                    onChange={(e) => set(i, { kind: e.target.value as DayLine["kind"], project_id: null, ticket_id: null })}
                    className="w-32"
                  >
                    <option value="project">Project</option>
                    {tickets.length > 0 && <option value="ticket">Ticket</option>}
                    <option value="other">Other job</option>
                  </NativeSelect>
                  {l.kind === "project" ? (
                    <NativeSelect aria-label="Project" value={l.project_id ?? ""} disabled={!canEdit} onChange={(e) => set(i, { project_id: e.target.value || null })}>
                      <option value="">Choose the project…</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : l.kind === "ticket" ? (
                    <NativeSelect aria-label="Ticket" value={l.ticket_id ?? ""} disabled={!canEdit} onChange={(e) => set(i, { ticket_id: e.target.value || null })}>
                      <option value="">Choose the ticket…</option>
                      {tickets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <Input aria-label="What job" value={l.label ?? ""} disabled={!canEdit} maxLength={200} onChange={(e) => set(i, { label: e.target.value })} placeholder="e.g. Service call – Mosta" />
                  )}
                  {canEdit && (
                    <Button variant="ghost" size="icon" aria-label="Remove this line" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Start
                    <Input type="time" value={l.start} disabled={!canEdit} onChange={(e) => set(i, { start: e.target.value })} />
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Finish
                    <Input type="time" value={l.end} disabled={!canEdit} onChange={(e) => set(i, { end: e.target.value })} />
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Break (min)
                    <Input inputMode="numeric" value={String(l.break_min)} disabled={!canEdit} onChange={(e) => set(i, { break_min: Math.max(0, Math.min(600, Number(e.target.value.replace(/\D/g, "")) || 0)) })} />
                  </label>
                </div>
                <p className={cn("text-right text-sm tabular-nums", lineMinutes(l) <= 0 ? "text-destructive" : "text-muted-foreground")}>{lineMinutes(l) > 0 ? hm(lineMinutes(l)) : "Check the times"}</p>
              </div>
            ))}
            {canEdit && (
              <Button
                variant="outline"
                className="justify-self-start"
                onClick={() =>
                  setLines((ls) => [...ls, { kind: "project", project_id: null, ticket_id: null, label: null, start: last?.end ?? "07:30", end: last ? last.end : "16:00", break_min: 0 }])
                }
              >
                <Plus aria-hidden /> Add a project, ticket or job
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="grid gap-3 p-4">
          <label className="grid gap-1.5 text-sm font-medium">
            Note (optional)
            <Input value={note} disabled={!canEdit} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="e.g. Waited for materials 1 hour" />
          </label>
          {approved && canEdit && (
            <label className="grid gap-1.5 text-sm font-medium">
              Why are you changing an approved day?
              <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Kept in the audit log" />
            </label>
          )}
          {canEdit ? (
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={!!busy}
                onClick={async () => {
                  setBusy("save");
                  const res = await approveDay({ user_id: userId, day, status, lines: status === "working" ? lines : [], note: note || null, reason: reason || null });
                  setBusy(null);
                  if (!res.ok) return void toast.error(res.error);
                  toast.success(`Approved · ${hm(res.data!.minutes)}`);
                  router.refresh();
                }}
              >
                {busy === "save" ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} {approved ? "Save changes" : "Approve day"}
              </Button>
              {approved && (
                <Button
                  variant="ghost"
                  disabled={!!busy}
                  onClick={async () => {
                    if (!reason.trim()) return void toast.error("Write why first");
                    setBusy("reopen");
                    const res = await reopenDay(userId, day, reason);
                    setBusy(null);
                    if (!res.ok) return void toast.error(res.error);
                    toast.success("No longer approved");
                    router.refresh();
                  }}
                >
                  <RotateCcw aria-hidden /> Un-approve
                </Button>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Only Time &amp; Attendance managers and administrators approve hours.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
