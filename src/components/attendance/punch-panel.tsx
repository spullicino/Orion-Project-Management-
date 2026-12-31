"use client";

import { CloudOff, Loader2, LogIn, LogOut, MapPin, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { getLocation, locationHelp } from "@/lib/geo";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { acknowledgeAttendanceNotice, punch } from "@/app/(app)/attendance/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { hm, maltaTime, placeLabel, projectPlaceLabel, type Punch } from "@/lib/attendance";
import { cn } from "@/lib/utils";
import type { PunchInput } from "@/lib/validation/attendance";

type Project = { id: string; name: string };
type Queued = PunchInput & { client_time: string };
type Pos = { lat: number; lng: number; accuracy: number } | null;

const outboxKey = (user: string) => `orion:ta-outbox:${user}`;
const LAST_PROJECT = "orion:ta-last-project";

function store<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
const readQueue = (user: string): Queued[] => store(() => JSON.parse(localStorage.getItem(outboxKey(user)) ?? "[]") as Queued[], []);
const writeQueue = (user: string, q: Queued[]) =>
  store(() => (q.length ? localStorage.setItem(outboxKey(user), JSON.stringify(q)) : localStorage.removeItem(outboxKey(user))), undefined);


/** Big Punch in / Punch out button. Takes the location only when tapped. */
export function PunchPanel({
  userId,
  last,
  nowMs,
  noticeSeen,
  projects = [],
  compact = false,
  strip = false,
}: {
  userId: string;
  last: Pick<Punch, "kind" | "at"> | null;
  nowMs: number;
  noticeSeen: boolean;
  projects?: Project[];
  compact?: boolean;
  /** One slim row (Today's Crew and Company views): status and a one-tap button. */
  strip?: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<{ kind: "in" | "out"; at: string } | null>(last ? { kind: last.kind, at: last.at } : null);
  const [now, setNow] = useState(nowMs);
  const [busy, setBusy] = useState<null | "locating" | "saving">(null);
  const [queued, setQueued] = useState(0);
  const [project, setProject] = useState("");
  const [askNotice, setAskNotice] = useState(false);
  const [seen, setSeen] = useState(noticeSeen);

  const isIn = state?.kind === "in";

  // The clock on the button, and the last project chosen on this phone.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    const saved = store(() => localStorage.getItem(LAST_PROJECT), null);
    const id = setTimeout(() => {
      setNow(Date.now());
      if (saved && projects.some((p) => p.id === saved)) setProject(saved);
    }, 0);
    return () => {
      clearInterval(t);
      clearTimeout(id);
    };
  }, [projects]);

  // Punches made with no signal: send them (oldest first) when back online.
  const flush = useCallback(async () => {
    const q = readQueue(userId);
    setQueued(q.length);
    if (!q.length || !navigator.onLine) return;
    const left = [...q];
    while (left.length) {
      try {
        const res = await punch(left[0]);
        if (!res.ok) toast.error(`A punch saved on your phone couldn't be sent: ${res.error}`);
      } catch {
        break; // still offline
      }
      left.shift();
      writeQueue(userId, left);
    }
    setQueued(left.length);
    if (left.length < q.length) router.refresh();
  }, [userId, router]);

  useEffect(() => {
    const id = setTimeout(() => void flush(), 0);
    window.addEventListener("online", flush);
    return () => {
      clearTimeout(id);
      window.removeEventListener("online", flush);
    };
  }, [flush]);

  // `acknowledged`: called straight from "I understand", so the first punch still takes one press.
  const go = async (acknowledged?: unknown) => {
    if (!seen && acknowledged !== true) return setAskNotice(true);
    const kind = isIn ? "out" : "in";
    setBusy("locating");
    const loc = await getLocation();
    const pos: Pos = loc.ok ? loc.fix : null;
    const noLocationWhy = loc.ok ? null : locationHelp(loc.reason);
    setBusy("saving");
    const input: Queued = {
      kind,
      lat: pos?.lat ?? null,
      lng: pos?.lng ?? null,
      accuracy: pos?.accuracy ?? null,
      project_id: kind === "in" && project ? project : null,
      note: null,
      client_time: new Date().toISOString(),
      client_ref: crypto.randomUUID(),
    };
    if (kind === "in") store(() => (project ? localStorage.setItem(LAST_PROJECT, project) : localStorage.removeItem(LAST_PROJECT)), undefined);
    const saveOffline = () => {
      writeQueue(userId, [...readQueue(userId), input]);
      setQueued(readQueue(userId).length);
      setState({ kind, at: input.client_time });
      toast.warning(`No signal — your punch ${kind} is saved on this phone with the time you tapped, and sends by itself when you're back online.`);
    };
    try {
      if (!navigator.onLine) return saveOffline();
      const res = await punch(input);
      if (!res.ok) return void toast.error(res.error);
      const p = res.data!;
      setState({ kind: p.kind, at: p.at });
      // With a project: checked against that project's site. Without: against any work location.
      const where = (p.place !== "no_location" && projectPlaceLabel(p)) || placeLabel(p);
      const msg = `Punched ${p.kind} at ${maltaTime(p.at)} · ${where}`;
      const good = p.place !== "no_location" && (p.project_place ? p.project_place !== "away_from_project" : p.place === "on_site");
      if (good) toast.success(msg);
      else
        toast.warning(msg, {
          description:
            p.place === "no_location"
              ? (noLocationWhy ?? "Your location wasn't available.")
              : p.project_place === "away_from_project"
                ? "Your manager will see you weren't at the project's site."
                : "Your manager will see it was away from a work location.",
        });
      router.refresh();
    } catch {
      saveOffline();
    } finally {
      setBusy(null);
    }
  };

  const since = state && isIn ? hm((now - Date.parse(state.at)) / 60000) : null;
  const notice = (
    <Dialog open={askNotice} onOpenChange={setAskNotice}>
      <DialogContent title="Before your first punch" description="How Time & Attendance uses your location">
        <ul className="grid list-disc gap-2 pl-5 text-sm">
          <li>When you press <b>Punch in</b> or <b>Punch out</b>, the app records the time and where your phone is at that moment.</li>
          <li>It is <b>never</b> taken in the background or between punches.</li>
          <li>It&apos;s used to check you punched at a work location. Only you, your Time &amp; Attendance managers and administrators can see it.</li>
          <li>If you don&apos;t allow location, your punch is still saved, marked “no location”.</li>
        </ul>
        <Button
          className="h-11"
          onClick={async () => {
            setSeen(true);
            setAskNotice(false);
            const res = await acknowledgeAttendanceNotice();
            if (!res.ok) toast.error(res.error);
            // Carry on with the punch they pressed (Prompt 16) — not "press Punch in again".
            void go(true);
          }}
        >
          <ShieldCheck aria-hidden /> I understand
        </Button>
      </DialogContent>
    </Dialog>
  );

  if (strip)
    return (
      <div className="flex flex-wrap items-center gap-3" data-punch="strip">
        <span className={cn("size-3 shrink-0 rounded-full", isIn ? "bg-success" : "bg-muted-foreground/40")} aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          {isIn ? (
            <>
              <span className="font-semibold">Punched in</span> since {maltaTime(state!.at)} · {since}
            </>
          ) : state ? (
            <>
              <span className="font-semibold">Punched out</span> at {maltaTime(state.at)}
            </>
          ) : (
            <span className="font-semibold">Not punched in yet</span>
          )}
          {queued > 0 && <span className="block text-xs text-amber-800 dark:text-amber-300">{queued} waiting for signal on this phone</span>}
        </p>
        <Button
          type="button"
          onClick={go}
          disabled={!!busy}
          className={cn("h-11 px-5 font-semibold", isIn ? "bg-destructive text-white hover:bg-destructive/90" : "bg-success text-white hover:bg-success/90")}
        >
          {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : isIn ? <LogOut className="size-5" aria-hidden /> : <LogIn className="size-5" aria-hidden />}
          {busy === "locating" ? "Locating…" : busy === "saving" ? "Saving…" : isIn ? "Punch out" : "Punch in"}
        </Button>
        {notice}
      </div>
    );

  return (
    <div className={cn("grid gap-3", compact ? "" : "gap-4")}>
      <div className="flex items-center gap-3">
        <span className={cn("size-3 shrink-0 rounded-full", isIn ? "bg-success" : "bg-muted-foreground/40")} aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          {isIn ? (
            <>
              <span className="font-semibold">Punched in</span> since {maltaTime(state!.at)} · {since}
            </>
          ) : state ? (
            <>
              <span className="font-semibold">Punched out</span> at {maltaTime(state.at)}
            </>
          ) : (
            <span className="font-semibold">Not punched in yet</span>
          )}
        </p>
      </div>

      {!isIn && projects.length > 0 && !compact && (
        <label className="grid gap-1.5 text-sm font-medium">
          Project (optional)
          <NativeSelect value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">— Not for a project / office —</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </label>
      )}

      <Button
        type="button"
        onClick={go}
        disabled={!!busy}
        className={cn("h-16 w-full text-lg font-semibold", isIn ? "bg-destructive text-white hover:bg-destructive/90" : "bg-success text-white hover:bg-success/90")}
      >
        {busy ? <Loader2 className="size-6 animate-spin" aria-hidden /> : isIn ? <LogOut className="size-6" aria-hidden /> : <LogIn className="size-6" aria-hidden />}
        {busy === "locating" ? "Finding your location…" : busy === "saving" ? "Saving…" : isIn ? "Punch out" : "Punch in"}
      </Button>

      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        Your location is taken only when you press the button — never in the background.
      </p>
      {queued > 0 && (
        <p className="flex items-center gap-2 rounded-lg bg-warning/15 px-3 py-2 text-sm">
          <CloudOff className="size-4 shrink-0" aria-hidden /> {queued} {queued === 1 ? "punch is" : "punches are"} waiting for signal on this phone.
        </p>
      )}

      {notice}
    </div>
  );
}
