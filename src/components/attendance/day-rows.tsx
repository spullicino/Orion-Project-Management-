"use client";

import { ChevronDown, ExternalLink, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { addPunch, deletePunch, editPunch } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { hm, isoToMaltaLocal, maltaTime, mapLink, placeLabel, projectPlaceLabel, type DayRow, type Punch } from "@/lib/attendance";
import { dayLabel } from "@/lib/calendar";
import { cn } from "@/lib/utils";

function Chip({ tone = "muted", children }: { tone?: "muted" | "warn" | "bad"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        tone === "bad" ? "bg-destructive/10 text-destructive" : tone === "warn" ? "bg-warning/20 text-amber-800 dark:text-amber-200" : "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

export function DayFlags({ row }: { row: DayRow }) {
  const f = row.flags;
  return (
    <>
      {row.ongoing && <Chip>Still in</Chip>}
      {f.missingOut && <Chip tone="bad">No punch-out</Chip>}
      {f.missingIn && <Chip tone="bad">No punch-in</Chip>}
      {f.away > 0 && <Chip tone="warn">Away from site{f.away > 1 ? ` ×${f.away}` : ""}</Chip>}
      {f.offProject > 0 && <Chip tone="warn">Not at the project site{f.offProject > 1 ? ` ×${f.offProject}` : ""}</Chip>}
      {f.noLocation > 0 && <Chip tone="warn">No location{f.noLocation > 1 ? ` ×${f.noLocation}` : ""}</Chip>}
      {f.edited > 0 && <Chip>Corrected by a manager</Chip>}
      {f.offline > 0 && <Chip>Sent later (no signal)</Chip>}
    </>
  );
}

/** Days of punches, newest first. Managers can correct, delete and add punches. */
export function DayRows({
  rows,
  names,
  canEdit = false,
  showPerson = false,
  empty = "No punches in this period.",
  projectNames = {},
  approved = [],
}: {
  rows: DayRow[];
  names?: Record<string, string>;
  /** Project id → name, for "Project · at the site". */
  projectNames?: Record<string, string>;
  /** "userId|YYYY-MM-DD" of days a manager has approved. */
  approved?: string[];
  canEdit?: boolean;
  showPerson?: boolean;
  empty?: string;
}) {
  const [editing, setEditing] = useState<Punch | null>(null);
  const [adding, setAdding] = useState<{ userId: string; date: string } | null>(null);
  if (!rows.length) return <p className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">{empty}</p>;
  return (
    <>
      <ul className="grid gap-2">
        {rows.map((r) => (
          <li key={`${r.date}|${r.userId}`} className="rounded-xl border bg-card">
            <details className="group">
              <summary className="flex min-h-14 cursor-pointer list-none items-start gap-3 p-3 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {showPerson && names ? `${names[r.userId] ?? "Someone"} · ` : ""}
                    {dayLabel(r.date)}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    In {r.firstIn ? maltaTime(r.firstIn) : "—"} · {r.ongoing && (!r.lastOut || (r.firstIn ?? "") > r.lastOut) ? "still in" : `Out ${r.lastOut ? maltaTime(r.lastOut) : "—"}`}
                    {r.breakMin > 0 && ` · Breaks ${hm(r.breakMin)}`}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1">
                    {approved.includes(`${r.userId}|${r.date}`) && (
                      <span className="inline-flex items-center rounded-full bg-success/15 px-2 py-0.5 text-xs font-medium text-success">Approved</span>
                    )}
                    <DayFlags row={r} />
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-semibold tabular-nums">{hm(r.workedMin)}</span>
                  <ChevronDown className="ml-auto mt-1 size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
                </span>
              </summary>
              <ol className="grid gap-1 border-t p-3 text-sm">
                {r.punches.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className={cn("w-10 font-semibold", p.kind === "in" ? "text-success" : "text-destructive")}>{p.kind === "in" ? "In" : "Out"}</span>
                    <span className="w-12 tabular-nums">{maltaTime(p.at)}</span>
                    <span className={cn("min-w-0 flex-1", p.place !== "on_site" && "text-amber-700 dark:text-amber-300")}>
                      {placeLabel(p)}
                      {p.accuracy_m != null && <span className="text-muted-foreground"> · ±{Math.round(p.accuracy_m)} m</span>}
                      {p.project_id && (
                        <span
                          className={cn(
                            "block text-xs",
                            p.project_place === "away_from_project" ? "font-medium text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                          )}
                        >
                          {projectNames[p.project_id] ?? "Project"}
                          {projectPlaceLabel(p) ? ` · ${projectPlaceLabel(p)}` : ""}
                        </span>
                      )}
                      {p.edit_reason && (
                        <span className="block text-xs text-muted-foreground">
                          {p.source === "manager" ? "Added" : "Changed"} by a manager{p.original_at ? ` (was ${maltaTime(p.original_at)})` : ""}: {p.edit_reason}
                        </span>
                      )}
                      {p.source === "offline" && <span className="block text-xs text-muted-foreground">Tapped with no signal, sent later</span>}
                    </span>
                    {p.lat != null && p.lng != null && (
                      <a href={mapLink(p.lat, p.lng)} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-1 text-primary hover:underline">
                        Map <ExternalLink className="size-3.5" aria-hidden />
                      </a>
                    )}
                    {canEdit && (
                      <Button variant="ghost" size="icon" aria-label={`Correct punch ${p.kind} at ${maltaTime(p.at)}`} onClick={() => setEditing(p)}>
                        <Pencil aria-hidden />
                      </Button>
                    )}
                  </li>
                ))}
                {canEdit && (
                  <li>
                    <Button variant="ghost" size="sm" className="h-11" onClick={() => setAdding({ userId: r.userId, date: r.date })}>
                      <Plus aria-hidden /> Add a missed punch
                    </Button>
                  </li>
                )}
              </ol>
            </details>
          </li>
        ))}
      </ul>
      {editing && <EditPunchDialog punch={editing} onClose={() => setEditing(null)} />}
      {adding && <AddPunchDialog userId={adding.userId} people={null} defaultLocal={`${adding.date}T17:00`} onClose={() => setAdding(null)} />}
    </>
  );
}

function EditPunchDialog({ punch, onClose }: { punch: Punch; onClose: () => void }) {
  const router = useRouter();
  const [kind, setKind] = useState(punch.kind);
  const [local, setLocal] = useState(isoToMaltaLocal(punch.at));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<null | "save" | "delete">(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Correct a punch" description="The change and your reason are kept in the audit log.">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy("save");
            const res = await editPunch({ id: punch.id, kind, local, reason });
            setBusy(null);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Punch corrected");
            onClose();
            router.refresh();
          }}
        >
          <FormField id="ta-kind" label="In or out">
            <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as "in" | "out")}>
              <option value="in">Punch in</option>
              <option value="out">Punch out</option>
            </NativeSelect>
          </FormField>
          <FormField id="ta-time" label="Date and time (Malta)">
            <Input type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} required />
          </FormField>
          <FormField id="ta-reason" label="Why?">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Forgot to punch out, left at 17:00" required />
          </FormField>
          <div className="flex flex-wrap justify-between gap-2">
            {confirmDelete ? (
              <Button
                type="button"
                variant="destructive"
                disabled={!!busy}
                onClick={async () => {
                  setBusy("delete");
                  const res = await deletePunch(punch.id);
                  setBusy(null);
                  if (!res.ok) return void toast.error(res.error);
                  toast.success("Punch deleted");
                  onClose();
                  router.refresh();
                }}
              >
                {busy === "delete" && <Loader2 className="animate-spin" aria-hidden />} Yes, delete it
              </Button>
            ) : (
              <Button type="button" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}>
                <Trash2 aria-hidden /> Delete
              </Button>
            )}
            <Button type="submit" disabled={!!busy}>
              {busy === "save" && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Managers: add a punch someone forgot. `people` given = choose the person. */
export function AddPunchDialog({
  userId,
  people,
  defaultLocal,
  onClose,
}: {
  userId: string | null;
  people: { id: string; name: string }[] | null;
  defaultLocal: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [who, setWho] = useState(userId ?? "");
  const [kind, setKind] = useState<"in" | "out">("out");
  const [local, setLocal] = useState(defaultLocal);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Add a missed punch" description="Marked as added by a manager, with your reason, in the audit log.">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await addPunch({ user_id: who, kind, local, reason });
            setBusy(false);
            if (!res.ok) return void toast.error(res.error);
            toast.success("Punch added");
            onClose();
            router.refresh();
          }}
        >
          {people && (
            <FormField id="ta-who" label="Person">
              <NativeSelect value={who} onChange={(e) => setWho(e.target.value)} required>
                <option value="" disabled>
                  Choose…
                </option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          )}
          <FormField id="ta-add-kind" label="In or out">
            <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as "in" | "out")}>
              <option value="in">Punch in</option>
              <option value="out">Punch out</option>
            </NativeSelect>
          </FormField>
          <FormField id="ta-add-time" label="Date and time (Malta)">
            <Input type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} required />
          </FormField>
          <FormField id="ta-add-reason" label="Why?">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Phone was flat" required />
          </FormField>
          <Button type="submit" disabled={busy || !who}>
            {busy && <Loader2 className="animate-spin" aria-hidden />} Add punch
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
