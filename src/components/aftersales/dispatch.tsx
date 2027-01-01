"use client";

/**
 * Drag-and-drop dispatch (Prompt 22) — the Schedule's Day and Week boards on a time grid.
 *
 * - Drag to move (mouse): a visit to another person, day or time (snapped to 15 minutes; its length kept);
 *   an unassigned task to a person or day; maintenance due or a ticket with no visit onto a slot, which
 *   opens Book a visit filled in for review. A preview shows who, when, how long and any clash first.
 * - Keyboard: Space picks up, arrows move (left/right: column, up/down: 15 minutes), Enter drops,
 *   Escape puts it back; M opens Move / Assign. Everything is announced.
 * - Phones and keyboards: Move / Assign (person, date, time pickers) does the same without dragging.
 *
 * Every move goes through the same checked server actions as the forms (saveBooking — which re-checks
 * permission, refuses a visit someone else changed, never makes a removed one again, and asks before a
 * clash — and the task actions). A failed save puts the card back and says why. Undo restores the
 * previous person, date and time through the same path, for a short time after.
 */
import { CalendarClock, Loader2, Move } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { saveBooking } from "@/app/(app)/aftersales/schedule-actions";
import { setGeneralTaskAssignees, updateGeneralTask } from "@/app/(app)/my-tasks/general-actions";
import { setTaskAssignee, updateTask } from "@/app/(app)/projects/actions";
import { Field } from "@/components/forms/field";
import { FormSheet, SheetCancel, SheetSubmit } from "@/components/forms/form-sheet";
import { QuickDate } from "@/components/forms/quick-date";
import { MultiSearchPicker, type PickItem } from "@/components/forms/search-picker";
import { useConfirm } from "@/components/ui/confirm";
import { NativeSelect } from "@/components/ui/native-select";
import type { BoardItem } from "@/lib/dispatch";
import {
  DAY_END,
  DAY_START,
  SNAP_MIN,
  bookingState,
  movedText,
  pickUpBlock,
  planDrop,
  planTimes,
  previewOf,
  snapStart,
  toHHMM,
  toMin,
  type DropTarget,
  type Dragged,
  type MoveContext,
  type Plan,
  type Preview,
  MOVE_HINT,
  cardLines,
  gridHours,
} from "@/lib/dispatch-move";
import { bookingClashes, bookingTimes, durationLabel } from "@/lib/schedule";
import { quarterHours } from "@/lib/time-options";
import { cn } from "@/lib/utils";
import type { AsPerson, Booking, LeaveMark } from "@/types/aftersales";

/** Pixels per minute on the time grid (an hour is 60px — time, title and client / site; a quarter hour 15px). */
export const PX = 1;
const TIMES = quarterHours(6, 22);


/** Shown in place of the real thing until the board reloads (so nothing jumps back while saving). */
export type Overrides = { bookings: Record<string, Pick<Booking, "starts_at" | "ends_at" | "people">>; tasks: Record<string, { day: string; people: string[] }> };

export type BookRequest = { dragged: Dragged; date: string; time: string | null; person: string | null };

// ---------------------------------------------------------------------------------------------------------
// Saving a move (drag, keyboard, Move / Assign, Undo) — one path
// ---------------------------------------------------------------------------------------------------------

export function useMoves({ ctx, leave, names, onBook }: { ctx: MoveContext; leave: LeaveMark[]; names: (id: string) => string; onBook: (r: BookRequest) => void }) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  // Kept only until new data comes from the server (a new list replaces what was shown while saving).
  const [shown, setShown] = useState<{ of: Booking[]; v: Overrides }>({ of: ctx.bookings, v: { bookings: {}, tasks: {} } });
  const overrides: Overrides = shown.of === ctx.bookings ? shown.v : { bookings: {}, tasks: {} };
  const setOverrides = (f: (o: Overrides) => Overrides) => setShown((st) => ({ of: ctx.bookings, v: f(st.of === ctx.bookings ? st.v : { bookings: {}, tasks: {} }) }));
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [said, setSaid] = useState("");
  const say = useCallback((t: string) => setSaid((s) => (s === t ? `${t}\u00a0` : t)), []);
  const inFlight = useRef(new Set<string>());


  const mark = (key: string, on: boolean) => {
    if (on) inFlight.current.add(key);
    else inFlight.current.delete(key);
    setSaving(new Set(inFlight.current));
  };
  const showBooking = (id: string, v: Overrides["bookings"][string] | null) =>
    setOverrides((o) => {
      const bookings = { ...o.bookings };
      if (v) bookings[id] = v;
      else delete bookings[id];
      return { ...o, bookings };
    });
  const showTask = (key: string, v: Overrides["tasks"][string] | null) =>
    setOverrides((o) => {
      const tasks = { ...o.tasks };
      if (v) tasks[key] = v;
      else delete tasks[key];
      return { ...o, tasks };
    });

  /** Carry out a plan. true once saved. */
  /** seen: warnings the user already accepted (Move / Assign's "Move anyway") — not asked twice. */
  async function run(plan: Plan, dragged: Dragged | null, opts: { undo?: boolean; seen?: string[] } = {}): Promise<boolean> {
    if (plan.kind === "blocked") {
      toast.error(plan.reason);
      say(`Can't drop here. ${plan.reason}`);
      return false;
    }
    if (plan.kind === "none") {
      say("Not moved — it's already there.");
      return false;
    }
    if (plan.kind === "book") {
      if (dragged) onBook({ dragged, date: plan.date, time: plan.time, person: plan.person });
      say("Book a visit opened — check the details and press Book visit.");
      return false;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      toast.error("Moving needs signal — nothing was changed.");
      say("Not moved: no signal.");
      return false;
    }
    return plan.kind === "booking" ? moveBooking(plan, opts) : moveTask(plan, opts);
  }

  async function moveBooking(plan: Extract<Plan, { kind: "booking" }>, opts: { undo?: boolean; seen?: string[] }) {
    const b = plan.booking;
    const key = `b:${b.id}`;
    if (inFlight.current.has(key)) return false; // a second drop while the first saves
    const times = planTimes(plan);
    // Clashes it already had where it was: putting it back (Undo) doesn't ask about those again.
    const before = bookingClashes(b, ctx.bookings, leave, names);
    const payload = {
      id: b.id,
      ticket_id: b.ticket_id,
      plan_id: b.plan_id,
      date: plan.date,
      time: plan.time,
      minutes: plan.minutes,
      people: plan.people,
      mode: b.mode,
      note: b.note ?? "",
      email: false,
      expect: { starts_at: b.starts_at, ends_at: b.ends_at, people: b.people },
      ask: true,
    };
    mark(key, true);
    showBooking(b.id, { ...times, people: plan.people });
    const back = (why: string) => {
      showBooking(b.id, null);
      mark(key, false);
      const text = opts.undo && /changed this visit/.test(why) ? "Can't undo — this visit was changed again since, so it was left as it is now." : why;
      toast.error(text);
      say(`${opts.undo ? "Not undone" : "Not moved"}: ${text}`);
      return false;
    };
    let res = await saveBooking(payload);
    let confirmed = false;
    if (res.ok && res.data?.held?.length && res.data.held.every((h) => opts.seen?.includes(h))) {
      confirmed = true;
      res = await saveBooking({ ...payload, ask: false });
    } else if (res.ok && res.data?.held?.length) {
      say(`Clash: ${res.data.held.join(". ")}`);
      const ok = await confirm(res.data.held.some((h) => /booked/.test(h)) ? "Double-book this visit?" : "Book during leave?", {
        body: `${res.data.held.join(" · ")}. It's allowed, but check with them first.`,
        confirmLabel: opts.undo ? "Undo anyway" : "Move anyway",
        cancelLabel: "Leave it where it was",
      });
      if (!ok) {
        showBooking(b.id, null);
        mark(key, false);
        say("Not moved — it's back where it was.");
        return false;
      }
      confirmed = true;
      res = await saveBooking({ ...payload, ask: false });
    }
    if (!res.ok) {
      back(res.error);
      router.refresh();
      return false;
    }
    mark(key, false);
    router.refresh();
    const text = opts.undo ? "Undone — the visit is back where it was" : movedText(plan, names);
    say(text + (opts.undo ? "." : ". Undo is available for 10 seconds."));
    const moved = bookingTimes(b).day !== plan.date || bookingTimes(b).start !== plan.time;
    toast.success(text, {
      description: moved && b.customer_email ? "The customer wasn't emailed — use Change / move to email them the new time." : undefined,
      duration: 10000,
      action: opts.undo
        ? undefined
        : {
            label: "Undo",
            onClick: () => {
              const was = bookingState(b);
              void run({ kind: "booking", booking: { ...b, ...times, people: plan.people }, ...was }, null, { undo: true, seen: before });
            },
          },
    });
    if (!confirmed) for (const w of res.data?.warnings ?? []) toast.warning(w);
    return true;
  }

  async function moveTask(plan: Extract<Plan, { kind: "task" }>, opts: { undo?: boolean; unassign?: string; seen?: string[] }) {
    const i = plan.item;
    if (inFlight.current.has(i.key)) return false;
    const general = i.key.startsWith("t:g");
    const id = general ? i.key.slice(3) : i.key.slice(2);
    if (plan.assign && !opts.undo) {
      const off = (previewOf(plan, ctx, leave, names)?.warnings ?? []).filter((w) => !opts.seen?.includes(w));
      if (off.length && !(await confirm("Give it to someone who is off?", { body: `${off.join(" · ")}.`, confirmLabel: "Give it anyway", cancelLabel: "Don't" }))) {
        say("Not moved.");
        return false;
      }
    }
    mark(i.key, true);
    showTask(i.key, { day: plan.due, people: plan.assign ? [plan.assign] : opts.unassign ? [] : i.people });
    const fail = (why: string) => {
      showTask(i.key, null);
      mark(i.key, false);
      toast.error(why);
      say(`Not moved: ${why}`);
      router.refresh();
      return false;
    };
    if (plan.due !== i.day) {
      const r = general ? await updateGeneralTask(id, { due_date: plan.due }) : await updateTask(id, { due_date: plan.due });
      if (!r.ok) return fail(r.error);
    }
    if (plan.assign) {
      const r = general ? await setGeneralTaskAssignees(id, [plan.assign]) : await setTaskAssignee(id, plan.assign, true);
      if (!r.ok) {
        if (plan.due !== i.day) await (general ? updateGeneralTask(id, { due_date: i.day }) : updateTask(id, { due_date: i.day }));
        return fail(r.error);
      }
    }
    if (opts.unassign) {
      const r = await setTaskAssignee(id, opts.unassign, false);
      if (!r.ok) return fail(r.error);
    }
    mark(i.key, false);
    router.refresh();
    const text = opts.undo ? "Undone — the task is back as it was" : movedText(plan, names);
    say(text + (opts.undo ? "." : ". Undo is available for 10 seconds."));
    toast.success(text, {
      duration: 10000,
      action: opts.undo
        ? undefined
        : {
            label: "Undo",
            onClick: () => {
              if (plan.assign && general) {
                const why = "Undo isn't possible here — a general task always needs someone. Open the task to change who.";
                toast.info(why);
                return say(why);
              }
              const now = { ...i, day: plan.due, people: plan.assign ? [plan.assign] : i.people };
              void moveTask({ kind: "task", item: now, due: i.day, assign: null }, { undo: true, unassign: plan.assign ?? undefined });
            },
          },
    });
    return true;
  }

  const live = (
    <p className="sr-only" aria-live="assertive" data-dispatch-live>
      {said}
    </p>
  );
  return { run, overrides, saving, say, dialog, live };
}

// ---------------------------------------------------------------------------------------------------------
// Dragging (mouse) and moving by keyboard
// ---------------------------------------------------------------------------------------------------------

export type GridColumn = {
  key: string;
  day: string;
  person: string | null;
  label: React.ReactNode;
  aria: string;
  tone?: "today" | "past" | "nobody";
  allDay: BoardItem[];
  timed: BoardItem[];
};

type DragState = {
  dragged: Dragged;
  key: string;
  /** Minutes between the visit's start and where it was grabbed. */
  grab: number;
  minutes: number;
  x: number;
  y: number;
  target: DropTarget | null;
  plan: Plan | null;
  preview: Preview | null;
  keyboard: boolean;
};

export function useBoardDrag({
  ctx,
  names,
  leave,
  columns,
  columnKind,
  onDrop,
  say,
}: {
  ctx: MoveContext;
  names: (id: string) => string;
  leave: LeaveMark[];
  columns: GridColumn[];
  columnKind: "person" | "day";
  onDrop: (plan: Plan, dragged: Dragged) => void;
  say: (t: string) => void;
}) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const justDragged = useRef(false);
  const set = (d: DragState | null) => {
    dragRef.current = d;
    setDrag(d);
  };
  const keyOf = (d: Dragged) => ("ticket" in d ? d.ticket.key : d.item.key);
  const lengthOf = (d: Dragged) => {
    if ("ticket" in d || d.item.kind !== "visit") return 60;
    const b = ctx.bookings.find((x) => x.id === d.item.bookingId);
    return b ? bookingTimes(b).minutes : 60;
  };
  const withPlan = (d: DragState, target: DropTarget | null): DragState => {
    if (!target) return { ...d, target: null, plan: null, preview: null };
    const plan = planDrop(d.dragged, target, ctx, names);
    return { ...d, target, plan, preview: previewOf(plan, ctx, leave, names) };
  };

  const targetAt = (x: number, y: number, grab: number): DropTarget | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop-zone]");
    if (!el) return null;
    const day = el.dataset.dropDay!;
    const person = el.dataset.dropPerson || null;
    if (el.dataset.dropZone === "allday") return { day, person, time: null, columns: columnKind };
    const top = el.getBoundingClientRect().top;
    const from = Number(el.dataset.dropStart ?? DAY_START); // where this grid's hours begin
    return { day, person, time: toHHMM(snapStart(from + (y - top) / PX - grab)), columns: columnKind };
  };

  useEffect(() => {
    if (!drag || drag.keyboard) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      // Near the top or bottom of the window: scroll a little so any time can be reached.
      if (e.clientY < 48) window.scrollBy(0, -16);
      else if (e.clientY > window.innerHeight - 48) window.scrollBy(0, 16);
      const t = targetAt(e.clientX, e.clientY, d.grab);
      const same = t && d.target && t.day === d.target.day && t.person === d.target.person && t.time === d.target.time;
      set({ ...(same ? d : withPlan(d, t)), x: e.clientX, y: e.clientY });
    };
    const up = () => {
      const d = dragRef.current;
      set(null);
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 0);
      if (d?.plan) onDrop(d.plan, d.dragged);
      else say("Not moved — dropped outside the board.");
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      set(null);
      say("Move cancelled — it's back where it was.");
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.key, drag?.keyboard]);

  /** Spread on anything that can be dragged (board cards and "Needs a slot" rows). */
  function dragProps(d: Dragged, opts: { start?: string | null; column?: { day: string; person: string | null }; onMove?: () => void } = {}) {
    const block = pickUpBlock(d, ctx);
    return {
      "data-draggable": block ? undefined : "",
      "data-drag-block": block ?? undefined,
      onPointerDown: (e: React.PointerEvent) => {
        if (block || e.button !== 0 || e.pointerType !== "mouse") return; // phones and pens: Move / Assign
        const sx = e.clientX;
        const sy = e.clientY;
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const grab = opts.start ? Math.max(0, Math.min(lengthOf(d) - SNAP_MIN, (sy - rect.top) / PX)) : 0;
        const startDrag = (ev: PointerEvent) => {
          if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 6) return;
          window.removeEventListener("pointermove", startDrag);
          const base: DragState = { dragged: d, key: keyOf(d), grab, minutes: lengthOf(d), x: ev.clientX, y: ev.clientY, target: null, plan: null, preview: null, keyboard: false };
          set(withPlan(base, targetAt(ev.clientX, ev.clientY, grab)));
          say(`Picked up ${"ticket" in d ? d.ticket.title : d.item.title}. Drop it on a person, day or time. Escape puts it back.`);
        };
        window.addEventListener("pointermove", startDrag);
        window.addEventListener("pointerup", () => window.removeEventListener("pointermove", startDrag), { once: true });
      },
      // Links inside (a ticket in Needs a slot) mustn't start the browser's own link drag.
      onDragStart: (e: React.DragEvent) => e.preventDefault(),
      onClickCapture: (e: React.MouseEvent) => {
        // A drop never opens the card.
        if (justDragged.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      onKeyDown: (e: React.KeyboardEvent) => keyboardMove(e, d, opts),
      onKeyUp: (e: React.KeyboardEvent) => {
        if (e.key === " " && (dragRef.current?.keyboard || !block)) e.preventDefault();
      },
    };
  }

  function keyboardMove(e: React.KeyboardEvent, d: Dragged, opts: { start?: string | null; column?: { day: string; person: string | null }; onMove?: () => void }) {
    const cur = dragRef.current;
    if (!cur?.keyboard && (e.key === "m" || e.key === "M") && opts.onMove && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (pickUpBlock(d, ctx)) return say(pickUpBlock(d, ctx)!);
      return opts.onMove();
    }
    if (!cur?.keyboard) {
      if (e.key !== " " || !opts.column) return;
      e.preventDefault();
      const block = pickUpBlock(d, ctx);
      if (block) return say(block);
      const base: DragState = { dragged: d, key: keyOf(d), grab: 0, minutes: lengthOf(d), x: 0, y: 0, target: null, plan: null, preview: null, keyboard: true };
      const start: DropTarget = { day: opts.column.day, person: opts.column.person, time: opts.start ?? null, columns: columnKind };
      const next = withPlan(base, start);
      set(next);
      say(`Picked up ${"ticket" in d ? d.ticket.title : d.item.title}. Left and right arrows choose the ${columnKind === "person" ? "person" : "day"}${opts.start ? ", up and down the time" : ""}. Enter drops it, Escape puts it back.`);
      return;
    }
    if (!cur.target) return;
    const t = cur.target;
    const at = columns.findIndex((c) => c.day === t.day && c.person === t.person);
    let next: DropTarget | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const c = columns[Math.min(columns.length - 1, Math.max(0, at + (e.key === "ArrowLeft" ? -1 : 1)))];
      next = { ...t, day: c.day, person: c.person };
    } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && t.time) {
      next = { ...t, time: toHHMM(snapStart(toMin(t.time) + (e.key === "ArrowUp" ? -SNAP_MIN : SNAP_MIN))) };
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      set(null);
      if (cur.plan) onDrop(cur.plan, cur.dragged);
      return;
    } else if (e.key === "Escape") {
      e.preventDefault();
      set(null);
      say("Move cancelled — it's back where it was.");
      return;
    } else if (e.key !== "Tab") {
      return;
    }
    e.preventDefault();
    if (!next) return;
    const s = withPlan(cur, next);
    set(s);
    say(s.plan?.kind === "blocked" ? `Can't drop here: ${s.plan.reason}` : s.plan?.kind === "none" ? "Where it is now." : (s.preview?.text ?? ""));
  }

  return { drag, dragProps };
}

// ---------------------------------------------------------------------------------------------------------
// The grid
// ---------------------------------------------------------------------------------------------------------

/** Side-by-side lanes for visits that overlap in one column. */
export function lanes(items: { key: string; start: number; end: number }[]) {
  const out: Record<string, { lane: number; of: number }> = {};
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  let cluster: { key: string; lane: number }[] = [];
  let clusterEnd = -1;
  let laneEnds: number[] = [];
  const close = () => {
    const of = Math.max(1, laneEnds.length);
    for (const c of cluster) out[c.key] = { lane: c.lane, of };
    cluster = [];
    laneEnds = [];
  };
  for (const it of sorted) {
    if (it.start >= clusterEnd) close();
    let lane = laneEnds.findIndex((e) => e <= it.start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = it.end;
    cluster.push({ key: it.key, lane });
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  close();
  return out;
}

export function DispatchGrid({
  columns,
  columnKind,
  timed,
  drag,
  dragProps,
  saving,
  card,
  minColumn,
  onMove,
}: {
  columns: GridColumn[];
  columnKind: "person" | "day";
  /** Show the time grid (Aftersales: visits have times). */
  timed: boolean;
  drag: DragState | null;
  dragProps: ReturnType<typeof useBoardDrag>["dragProps"];
  saving: Set<string>;
  card: (i: BoardItem, opts: { fill?: boolean; dragging?: boolean; saving?: boolean; handle?: boolean; lines?: number }) => React.ReactNode;
  minColumn: string;
  /** Move / Assign for this card (the M key). */
  onMove: (i: BoardItem) => void;
}) {
  const cols = `3.25rem repeat(${columns.length}, minmax(${minColumn}, 1fr))`;
  const spanOf = (i: BoardItem) => {
    const st = toMin(i.start!);
    const e = toMin(i.end!);
    return { start: st, end: e <= st ? 24 * 60 : e }; // runs past midnight: to the end of the day
  };
  const range = gridHours(columns.flatMap((c) => c.timed.map(spanOf)));
  const height = (range.to - range.from) * PX;
  const hours = Array.from({ length: (range.to - range.from) / 60 + 1 }, (_, n) => range.from / 60 + n);
  // A tooltip on keyboard focus too (hover has the card's own title): how to move it, or why it can't be.
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!tip) return;
    const hide = () => setTip(null);
    window.addEventListener("scroll", hide, { once: true, capture: true });
    return () => window.removeEventListener("scroll", hide, { capture: true });
  }, [tip]);
  const t = drag?.target;
  const hit = (c: GridColumn) => !!t && t.day === c.day && t.person === c.person;
  const bad = drag?.plan?.kind === "blocked";
  const wrap = (i: BoardItem, c: GridColumn, body: React.ReactNode, start: string | null) => {
    const props = dragProps({ item: i, from: c.person }, { start, column: { day: c.day, person: c.person }, onMove: () => onMove(i) });
    const block = props["data-drag-block"];
    return (
      <div
        {...props}
        className={cn("relative h-full", props["data-draggable"] !== undefined && "cursor-grab active:cursor-grabbing", drag?.key === i.key && !drag.keyboard && "opacity-40")}
        onFocus={(e) => {
          if (!(e.target as HTMLElement).matches(":focus-visible")) return; // keyboard focus only
          const r = e.currentTarget.getBoundingClientRect();
          setTip({ text: block ?? MOVE_HINT, x: r.left, y: r.top });
        }}
        onBlur={() => setTip(null)}
        data-drag-item={i.key}
      >
        {body}
      </div>
    );
  };
  return (
    <div className="overflow-x-auto" data-dispatch-grid={columnKind}>
      <div className="grid gap-x-1.5" style={{ gridTemplateColumns: cols, minWidth: columnKind === "day" ? "48rem" : undefined }}>
        {/* Headers */}
        <div aria-hidden />
        {columns.map((c) => (
          <div key={`h-${c.key}`} className={cn("sticky top-0 z-10 rounded-t-xl border border-b-0 bg-card px-1.5 pt-1.5", c.tone === "today" && "border-primary/60 bg-primary/5", c.tone === "nobody" && "border-amber-500/60 bg-amber-50 dark:bg-amber-950")}>
            {c.label}
          </div>
        ))}
        {/* All day: tasks due, maintenance due, leave */}
        <div className="flex items-start justify-end pr-1 pt-1.5 text-[11px] font-medium text-muted-foreground">All day</div>
        {columns.map((c) => (
          <section
            key={`a-${c.key}`}
            aria-label={`${c.aria} · all day`}
            data-drop-zone="allday"
            data-drop-day={c.day}
            data-drop-person={c.person ?? ""}
            data-board-person={columnKind === "person" ? (c.person ?? "") : undefined}
            data-board-col={c.day}
            className={cn(
              // Long lists scroll inside (the times stay in view).
              "grid max-h-60 min-h-14 content-start gap-1.5 overflow-y-auto overscroll-contain border-x bg-card p-1.5",
              !timed && "rounded-b-xl border-b",
              c.tone === "today" && "border-primary/60 bg-primary/5",
              c.tone === "past" && "bg-muted/30",
              c.tone === "nobody" && "border-amber-500/60 bg-amber-50 dark:bg-amber-950",
              hit(c) && !t?.time && (bad ? "ring-2 ring-inset ring-destructive" : "ring-2 ring-inset ring-primary"),
            )}
          >
            {c.allDay.map((i) => (
              <div key={i.key}>{wrap(i, c, card(i, { saving: saving.has(i.key), handle: true }), null)}</div>
            ))}
            {hit(c) && !t?.time && drag && <DropNote drag={drag} />}
          </section>
        ))}
        {/* The times */}
        {timed && (
          <>
            <div className="relative" style={{ height }} aria-hidden>
              {hours.map((h, n) => (
                <span
                  key={h}
                  className={cn("absolute right-1 text-[11px] tabular-nums", n === 0 ? "translate-y-0.5" : n === hours.length - 1 ? "-translate-y-full" : "-translate-y-1/2", "text-muted-foreground")}
                  style={{ top: (h * 60 - range.from) * PX }}
                >
                  {`${String(h % 24).padStart(2, "0")}:00`}
                </span>
              ))}
            </div>
            {columns.map((c) => {
              const spans = c.timed.map((i) => ({ key: i.key, ...spanOf(i), item: i }));
              const lane = lanes(spans);
              return (
                <section
                  key={`t-${c.key}`}
                  aria-label={`${c.aria} · times`}
                  data-drop-zone="timed"
                  data-drop-day={c.day}
                  data-drop-person={c.person ?? ""}
                  data-drop-start={range.from}
                  className={cn("relative rounded-b-xl border border-t-0 bg-card", c.tone === "today" && "border-primary/60", c.tone === "past" && "bg-muted/30", c.tone === "nobody" && "border-amber-500/60")}
                  style={{ height, backgroundImage: `repeating-linear-gradient(to bottom, var(--color-border) 0 1px, transparent 1px ${60 * PX}px)`, backgroundPositionY: `${60 * PX}px` }}
                >
                  {/* Before 06:00 and after 22:00: outside booking hours (shaded, still shown). */}
                  {range.from < DAY_START && <div className="pointer-events-none absolute inset-x-0 top-0 bg-muted/50" style={{ height: (DAY_START - range.from) * PX }} aria-hidden />}
                  {range.to > DAY_END && <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-muted/50" style={{ height: (range.to - DAY_END) * PX }} aria-hidden />}
                  {spans.map(({ key, start, end, item }) => {
                    const l = lane[key] ?? { lane: 0, of: 1 };
                    const top = (start - range.from) * PX;
                    const h = Math.max(44, (end - start) * PX);
                    // Day (wide columns): side by side. Week (narrow): stacked with an offset, like a calendar —
                    // the one pointed at or focused comes to the front.
                    const place =
                      columnKind === "person"
                        ? { left: `${(l.lane / l.of) * 100}%`, width: `${100 / l.of}%` }
                        : { left: `${l.lane * 14}px`, width: `calc(100% - ${l.lane * 14}px)`, zIndex: l.lane + 1 };
                    const boxH = Math.min(h, height - Math.min(top, height - 44));
                    // Stacked (Week): only the lines above the card laid over this one, so no half line peeks out.
                    const cover =
                      columnKind === "person"
                        ? Infinity
                        : Math.min(...spans.filter((o) => (lane[o.key]?.lane ?? 0) > l.lane && o.start < end && o.end > start).map((o) => (o.start - start) * PX));
                    return (
                      <div key={key} className="absolute px-0.5 hover:!z-30 focus-within:!z-30" style={{ top: Math.min(top, height - 44), height: boxH, ...place }}>
                        {wrap(item, c, card(item, { fill: true, saving: saving.has(key), handle: true, lines: cardLines(Math.min(boxH, cover)) }), item.start)}
                      </div>
                    );
                  })}
                  {hit(c) && t?.time && drag && (
                    <div
                      className={cn("pointer-events-none absolute inset-x-0.5 z-20 rounded-lg border-2 border-dashed", bad ? "border-destructive bg-destructive/10" : drag.preview?.warnings.length ? "border-amber-500 bg-amber-500/15" : "border-primary bg-primary/10")}
                      style={{ top: (toMin(t.time) - range.from) * PX, height: Math.max(24, drag.minutes * PX) }}
                      data-drop-indicator
                    >
                      <span className="block px-1 text-xs font-semibold tabular-nums">{t.time}</span>
                    </div>
                  )}
                </section>
              );
            })}
          </>
        )}
      </div>
      {drag && !drag.keyboard && <DragTip drag={drag} />}
      {tip && !drag && (
        <div role="tooltip" className="pointer-events-none fixed z-50 max-w-64 -translate-y-full rounded-md border bg-popover px-2 py-1 text-xs font-medium shadow" style={{ left: tip.x, top: tip.y - 4 }} data-focus-tip>
          {tip.text}
        </div>
      )}
    </div>
  );
}

/** The preview that follows the pointer: who, when, how long, and any clash — before the drop. */
function DragTip({ drag }: { drag: DragState }) {
  const p = drag.plan;
  return (
    <div
      role="tooltip"
      className={cn("pointer-events-none fixed z-50 grid max-w-72 gap-0.5 rounded-lg border bg-popover px-3 py-2 text-sm shadow-lg", p?.kind === "blocked" && "border-destructive")}
      style={{ left: Math.min(drag.x + 16, (typeof window === "undefined" ? 1200 : window.innerWidth) - 300), top: drag.y + 16 }}
      data-drag-preview
    >
      {!p ? (
        <span className="text-muted-foreground">Drop on a person, day or time</span>
      ) : p.kind === "blocked" ? (
        <span className="font-medium text-destructive">Can&apos;t drop here — {p.reason}</span>
      ) : p.kind === "none" ? (
        <span className="text-muted-foreground">Where it is now</span>
      ) : (
        drag.preview && (
          <>
            <span className="font-semibold">{drag.preview.who}</span>
            <span className="tabular-nums">{drag.preview.when}</span>
            {drag.preview.duration && <span className="text-muted-foreground">{drag.preview.duration} (kept)</span>}
            {p.kind === "book" && <span className="text-muted-foreground">Opens Book a visit to check the details</span>}
            {drag.preview.warnings.map((w) => (
              <span key={w} className="font-medium text-amber-700 dark:text-amber-400" data-drag-warning>
                ⚠ {w}
              </span>
            ))}
          </>
        )
      )}
    </div>
  );
}

function DropNote({ drag }: { drag: DragState }) {
  const p = drag.plan;
  return (
    <p className={cn("rounded-md border border-dashed px-2 py-1 text-xs", p?.kind === "blocked" ? "border-destructive text-destructive" : "border-primary text-primary")} data-drop-indicator>
      {p?.kind === "blocked" ? "Can't drop here" : p?.kind === "none" ? "Where it is now" : drag.preview?.when}
    </p>
  );
}

/** While a card is held by keyboard, what dropping now would do (also announced). */
export function KeyboardMoveBar({ drag }: { drag: DragState | null }) {
  if (!drag?.keyboard) return null;
  const p = drag.plan;
  return (
    <div role="status" className="sticky top-16 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center gap-x-2 rounded-full border bg-card px-4 py-2 text-sm shadow" data-keyboard-move>
      <Move className="size-4 shrink-0" aria-hidden />
      <span className="font-medium">{p?.kind === "blocked" ? `Can't drop here — ${p.reason}` : p?.kind === "none" ? "Where it is now" : (drag.preview?.text ?? "")}</span>
      <span className="text-muted-foreground">← → {drag.target?.time ? "↑ ↓ " : ""}move · Enter drop · Esc cancel</span>
    </div>
  );
}


// ---------------------------------------------------------------------------------------------------------
// Move / Assign — the same moves without dragging (phones, keyboards)
// ---------------------------------------------------------------------------------------------------------

export function MoveAssignDialog({
  item,
  booking,
  people,
  ctx,
  leave,
  names,
  run,
  onClose,
}: {
  item: BoardItem;
  booking: Booking | null;
  people: AsPerson[];
  ctx: MoveContext;
  leave: LeaveMark[];
  names: (id: string) => string;
  run: (plan: Plan, dragged: Dragged | null, opts?: { seen?: string[] }) => Promise<boolean>;
  onClose: () => void;
}) {
  const was = booking ? bookingTimes(booking) : null;
  const [date, setDate] = useState(was?.day ?? item.day);
  const [time, setTime] = useState(was?.start ?? "09:00");
  const [who, setWho] = useState<string[]>(booking?.people ?? []);
  const [taskWho, setTaskWho] = useState("");
  const [busy, setBusy] = useState(false);
  const bookable: PickItem[] = people.filter((p) => ctx.bookable.has(p.id)).map((p) => ({ id: p.id, label: p.name, person: true }));

  const plan: Plan = useMemo(() => {
    if (booking && was) {
      if (date === was.day && time === was.start && who.length === booking.people.length && who.every((p) => booking.people.includes(p))) return { kind: "none" };
      return { kind: "booking", booking, date, time, minutes: was.minutes, people: who };
    }
    if (!taskWho && date === item.day) return { kind: "none" };
    return { kind: "task", item, due: date, assign: taskWho || null };
  }, [booking, was, date, time, who, taskWho, item]);
  const preview = previewOf(plan, ctx, leave, names);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (plan.kind === "none") return onClose();
    setBusy(true);
    const ok = await run(plan, { item, from: null }, { seen: preview?.warnings });
    setBusy(false);
    if (ok) onClose();
  }
  return (
    <FormSheet
      title="Move / Assign"
      description={booking ? "Choose who, the day and the start time. It keeps its length." : "Choose who it's for and when it's due."}
      onClose={onClose}
      onSubmit={save}
      busy={busy}
      requiredNote={false}
      footer={
        <>
          <SheetCancel />
          <SheetSubmit busy={busy} disabled={plan.kind === "none"} data-move-save>
            {!busy && <CalendarClock aria-hidden />} {preview?.warnings.length ? "Move anyway" : plan.kind === "task" && plan.assign ? "Assign" : "Move"}
          </SheetSubmit>
        </>
      }
    >
      <div className="rounded-lg bg-muted/60 px-3 py-2" data-move-about>
        <span className="block break-words font-medium">{item.title}</span>
        {item.sub && <span className="block break-words text-sm text-muted-foreground">{item.sub}</span>}
      </div>
      {booking ? (
        <Field id="move-who" label="Who is going?">
          <MultiSearchPicker items={bookable} value={who} onChange={setWho} placeholder="Choose people" title="Who is going?" searchPlaceholder="Find a colleague" recentKey="people" />
        </Field>
      ) : (
        <Field id="move-task-who" label="Give it to">
          <NativeSelect value={taskWho} onChange={(e) => setTaskWho(e.target.value)}>
            <option value="">Nobody yet</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      <Field id="move-date" label={booking ? "Date" : "Due"} as="fieldset">
        <QuickDate value={date} onChange={setDate} allowNone={false} label={booking ? "Date" : "Due"} />
      </Field>
      {booking && was && (
        <>
          <Field id="move-time" label="Start time" className="max-w-48">
            <NativeSelect value={time} onChange={(e) => setTime(e.target.value)}>
              {!TIMES.includes(time) && <option value={time}>{time}</option>}
              {TIMES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <p className="text-sm text-muted-foreground">Length: {durationLabel(was.minutes)} — kept. To change it, use Change / move.</p>
        </>
      )}
      <div role="status" aria-live="polite" className="grid gap-1" data-move-preview>
        {plan.kind === "none" ? (
          <p className="text-sm text-muted-foreground">Nothing changed yet.</p>
        ) : (
          preview && (
            <>
              <p className="text-sm">
                <span className="font-medium">{preview.who}</span> · <span className="tabular-nums">{preview.when}</span>
                {preview.duration && ` · ${preview.duration}`}
              </p>
              {preview.warnings.map((w) => (
                <p key={w} className="rounded-md bg-amber-500/10 px-2 py-1 text-sm font-medium text-amber-800 dark:text-amber-300" data-move-warning>
                  ⚠ {w}
                </p>
              ))}
            </>
          )
        )}
      </div>
      {busy && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Saving…
        </p>
      )}
    </FormSheet>
  );
}
