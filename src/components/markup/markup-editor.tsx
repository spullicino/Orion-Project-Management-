"use client";

import { ArrowUpRight, Circle, Hand, Loader2, Minus, PenLine, Plus, Redo2, Save, Trash2, Type, Undo2, X, ZoomIn } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  defaultShape,
  drawShapes,
  emptyHistory,
  exportSize,
  isMeaningful,
  markedName,
  markupReducer,
  moveShape,
  MARKUP_COLORS,
  MARKUP_TOOLS,
  MARKUP_WIDTHS,
  type MarkupTool,
  type Pt,
  type Shape,
  type StrokeWidth,
} from "@/lib/markup";
import { cn } from "@/lib/utils";

type Mode = MarkupTool | "move";
const TOOL_ICON: Record<Mode, typeof PenLine> = { pen: PenLine, arrow: ArrowUpRight, ellipse: Circle, text: Type, move: Hand };
const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2));
const MIN_ZOOM = 1;
const MAX_ZOOM = 6;

/**
 * Full-screen photo markup. `onSave` gets a new JPEG File named "… (Marked).jpg"; Cancel (or Esc) calls
 * `onCancel` and nothing is changed — the original photo is never touched.
 */
export function MarkupEditor({ src, name, onSave, onCancel }: { src: string; name: string; onSave: (file: File) => void; onCancel: () => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<Mode>("pen");
  const [color, setColor] = useState(MARKUP_COLORS[0].value);
  const [width, setWidth] = useState<StrokeWidth>("medium");
  const [h, dispatch] = useReducer(markupReducer, undefined, emptyHistory);
  const [draft, setDraft] = useState<Shape | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Pt>({ x: 0, y: 0 });
  const [textAt, setTextAt] = useState<Pt | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  // "Discard your marks?" — asked when Cancel/Esc would throw marks away.
  const [confirm, setConfirm] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Pt>());
  const gesture = useRef<{ dist: number; zoom: number; mid: Pt; pan: Pt } | null>(null);
  const panStart = useRef<{ at: Pt; pan: Pt } | null>(null);
  const textTap = useRef<Pt | null>(null);
  const [fit, setFit] = useState({ w: 0, h: 0 });

  // Load the photo (a blob: or same-origin URL, so the canvas can be saved).
  useEffect(() => {
    const i = new Image();
    i.decoding = "async";
    i.onload = () => setImg(i);
    i.onerror = () => setFailed(true);
    i.src = src;
  }, [src]);

  const W = img ? exportSize(img.naturalWidth, img.naturalHeight).w : 0;
  const H = img ? exportSize(img.naturalWidth, img.naturalHeight).h : 0;

  // Fit the photo in the space available (phone portrait or landscape, computer).
  useEffect(() => {
    if (!img || !stage.current) return;
    const el = stage.current;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const s = Math.min(r.width / W, r.height / H);
      setFit({ w: Math.floor(W * s), h: Math.floor(H * s) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [img, W, H]);

  // Redraw: photo, then the marks (and the one being drawn).
  useEffect(() => {
    const c = canvas.current;
    if (!img || !c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(img, 0, 0, W, H);
    drawShapes(ctx, draft ? [...h.present, draft] : h.present, W, H);
  }, [img, h.present, draft, W, H]);

  const toPhoto = useCallback((clientX: number, clientY: number): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((clientX - r.left) / r.width) * W, y: ((clientY - r.top) / r.height) * H };
  }, [W, H]);

  const clampPan = (p: Pt, z: number) => {
    const mx = (fit.w * (z - 1)) / 2;
    const my = (fit.h * (z - 1)) / 2;
    return { x: Math.max(-mx, Math.min(mx, p.x)), y: Math.max(-my, Math.min(my, p.y)) };
  };
  const setZoomTo = (z: number) => {
    const nz = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
    setZoom(nz);
    setPan((p) => clampPan(p, nz));
  };

  // ------------------------------------------------------------------ pointer: draw, pan, pinch
  const onPointerDown = (e: React.PointerEvent) => {
    if (!img || textAt) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      // Two fingers: zoom and move, and drop the mark (or label spot) that the first finger started.
      setDraft(null);
      textTap.current = null;
      const [a, b] = [...pointers.current.values()];
      gesture.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, pan };
      return;
    }
    if (mode === "move" || e.button === 1) {
      panStart.current = { at: { x: e.clientX, y: e.clientY }, pan };
      return;
    }
    const p = toPhoto(e.clientX, e.clientY);
    if (mode === "text") {
      // The label box opens when the finger lifts — unless a second finger turned it into a pinch.
      textTap.current = p;
      return;
    }
    const base = { id: uid(), color, width };
    setDraft(mode === "pen" ? { ...base, tool: "pen", points: [p] } : { ...base, tool: mode, from: p, to: p });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const g = gesture.current;
      const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, g.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / (g.dist || 1))));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      setZoom(z);
      setPan(clampPan({ x: g.pan.x + mid.x - g.mid.x, y: g.pan.y + mid.y - g.mid.y }, z));
      return;
    }
    if (panStart.current) {
      const s = panStart.current;
      setPan(clampPan({ x: s.pan.x + e.clientX - s.at.x, y: s.pan.y + e.clientY - s.at.y }, zoom));
      return;
    }
    if (!draft) return;
    const p = toPhoto(e.clientX, e.clientY);
    setDraft(draft.tool === "pen" ? { ...draft, points: [...draft.points, p] } : draft.tool === "text" ? draft : { ...draft, to: p });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (textTap.current && !gesture.current && pointers.current.size === 0) {
      setTextAt(textTap.current);
      setText("");
    }
    if (pointers.current.size === 0) textTap.current = null;
    if (pointers.current.size < 2) gesture.current = null;
    if (panStart.current) {
      panStart.current = null;
      return;
    }
    if (draft && isMeaningful(draft, Math.max(W, H) / 200)) dispatch({ type: "add", shape: draft });
    setDraft(null);
  };
  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey && mode !== "move") return;
    setZoomTo(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
  };

  // ------------------------------------------------------------------ keyboard
  const last = h.present[h.present.length - 1];
  const onStageKey = (e: React.KeyboardEvent) => {
    // Only keys pressed on the photo itself (not in the label box, which sits inside it).
    if (!img || e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      // Keyboard: add the chosen mark in the middle; arrow keys then move it.
      if (mode === "text") {
        setTextAt({ x: W / 2, y: H / 2 });
        setText("");
      } else if (mode === "arrow" || mode === "ellipse" || mode === "pen") {
        dispatch({ type: "add", shape: defaultShape(mode === "pen" ? "arrow" : mode, uid(), color, width, W, H) });
      }
      return;
    }
    const step = (e.shiftKey ? 10 : 2) * (Math.max(W, H) / 400);
    const d: Record<string, Pt> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
    if (d[e.key] && last) {
      e.preventDefault();
      dispatch({ type: "replaceLast", shape: moveShape(last, d[e.key].x, d[e.key].y) });
    }
  };
  const requestCancel = () => (h.present.length > 0 && !saving ? setConfirm(true) : onCancel());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirm) return;
      const typing = (e.target as HTMLElement)?.closest?.("input, textarea");
      if (typing) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? "redo" : "undo" });
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        dispatch({ type: "redo" });
      } else if (!mod && (e.key === "+" || e.key === "=")) setZoomTo(zoom * 1.25);
      else if (!mod && e.key === "-") setZoomTo(zoom / 1.25);
      else if (!mod && !e.altKey) {
        const t = MARKUP_TOOLS.find((x) => x.key === e.key.toLowerCase());
        if (t) setMode(t.value);
        else if (e.key.toLowerCase() === "m") setMode("move");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const addText = () => {
    if (textAt && text.trim()) dispatch({ type: "add", shape: { id: uid(), tool: "text", color, width, at: textAt, text: text.trim().slice(0, 80) } });
    setTextAt(null);
    setText("");
    stage.current?.focus();
  };

  const save = async () => {
    const c = canvas.current;
    if (!c || !img) return;
    setSaving(true);
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(img, 0, 0, W, H);
    drawShapes(ctx, h.present, W, H);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
    setSaving(false);
    if (!blob) return;
    onSave(new File([blob], markedName(name), { type: "image/jpeg", lastModified: Date.now() }));
  };

  const ctl = "size-11 shrink-0"; // 44px controls
  return (
    <D.Root open onOpenChange={(o) => !o && requestCancel()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[80] bg-black/90" />
        <D.Content
          className="fixed inset-0 z-[80] flex flex-col bg-neutral-950 text-white outline-none"
          data-markup-editor
          onPointerDownOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            // Esc on the question means "keep editing".
            if (confirm) {
              e.preventDefault();
              setConfirm(false);
            }
          }}
          aria-describedby="markup-help"
        >
          <D.Title className="sr-only">Mark up photo</D.Title>
          <p id="markup-help" className="sr-only">
            Draw on the photo with the pen, arrow, circle or text tools. Keyboard: P pen, A arrow, O circle, T text, M move; Enter adds the chosen mark in the middle and the arrow keys move it; Ctrl+Z undo, Ctrl+Shift+Z redo; plus and minus zoom. Save makes a new marked copy — the original photo is kept as it is.
          </p>
          {/* Top bar: Cancel · title · Undo Redo Clear · Save */}
          <div inert={confirm} className="flex items-center gap-1 border-b border-white/10 px-2 py-1.5" style={{ paddingTop: "max(0.375rem, env(safe-area-inset-top))" }}>
            <Button
              type="button"
              variant="ghost"
              className="h-11 min-w-11 text-white hover:bg-white/10 hover:text-white max-[359px]:px-0"
              onClick={requestCancel}
              aria-label="Cancel — keep the original"
              data-markup-cancel
            >
              <X aria-hidden /> <span className="max-[359px]:sr-only">Cancel</span>
            </Button>
            <span className="ml-1 hidden min-w-0 flex-1 truncate text-sm text-white/70 sm:block" aria-hidden>
              Mark up · {name}
            </span>
            <span className="flex-1 sm:hidden" />
            <Button type="button" variant="ghost" size="icon" className={cn(ctl, "text-white hover:bg-white/10 hover:text-white")} onClick={() => dispatch({ type: "undo" })} disabled={!h.past.length} aria-label="Undo" title="Undo (Ctrl+Z)" data-markup-undo>
              <Undo2 aria-hidden />
            </Button>
            <Button type="button" variant="ghost" size="icon" className={cn(ctl, "text-white hover:bg-white/10 hover:text-white")} onClick={() => dispatch({ type: "redo" })} disabled={!h.future.length} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" data-markup-redo>
              <Redo2 aria-hidden />
            </Button>
            <Button type="button" variant="ghost" size="icon" className={cn(ctl, "text-white hover:bg-white/10 hover:text-white")} onClick={() => dispatch({ type: "clear" })} disabled={!h.present.length} aria-label="Clear all marks" title="Clear all marks (Undo brings them back)" data-markup-clear>
              <Trash2 aria-hidden />
            </Button>
            <Button type="button" className="ml-1 h-11" onClick={() => void save()} disabled={!img || saving || !h.present.length} data-markup-save>
              {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
              <span className="max-sm:sr-only">Save marked copy</span>
              <span className="sm:hidden" aria-hidden>
                Save
              </span>
            </Button>
          </div>

          {/* The photo */}
          <div
            ref={stage}
            inert={confirm}
            tabIndex={0}
            role="application"
            aria-label={`Photo to mark up. Tool: ${mode === "move" ? "Move" : MARKUP_TOOLS.find((t) => t.value === mode)?.label}. ${h.present.length} mark${h.present.length === 1 ? "" : "s"}.`}
            onKeyDown={onStageKey}
            className="relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
            onWheel={onWheel}
            data-markup-stage
          >
            {failed ? (
              <p className="px-6 text-center text-sm">This photo couldn&apos;t be opened for markup. Cancel keeps it as it is.</p>
            ) : !img ? (
              <p role="status" className="flex items-center gap-2 text-sm text-white/80" data-markup-loading-photo>
                <Loader2 className="size-6 animate-spin" aria-hidden /> Loading markup…
              </p>
            ) : (
              <canvas
                ref={canvas}
                width={W}
                height={H}
                data-markup-canvas
                data-marks={h.present.length}
                className={cn(mode === "move" ? "cursor-grab" : mode === "text" ? "cursor-text" : "cursor-crosshair")}
                style={{ width: fit.w, height: fit.h, transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: "center" }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              />
            )}
            {textAt && (
              <form
                className="absolute inset-x-3 bottom-3 mx-auto flex max-w-md gap-2 rounded-xl bg-neutral-900/95 p-2 shadow-lg ring-1 ring-white/20"
                onSubmit={(e) => {
                  e.preventDefault();
                  addText();
                }}
                data-markup-textbox
              >
                <label htmlFor="markup-text" className="sr-only">
                  Label text
                </label>
                <input
                  id="markup-text"
                  autoFocus
                  value={text}
                  maxLength={80}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setTextAt(null))}
                  placeholder="Type a label"
                  className="h-11 min-w-0 flex-1 rounded-lg bg-white px-3 text-base text-black outline-none"
                />
                <Button type="submit" className="h-11" disabled={!text.trim()}>
                  Add
                </Button>
                <Button type="button" variant="ghost" size="icon" className="size-11 text-white hover:bg-white/10 hover:text-white" onClick={() => setTextAt(null)} aria-label="Don't add a label">
                  <X aria-hidden />
                </Button>
              </form>
            )}
          </div>

          {/* Tools, colours, line width, zoom */}
          <div inert={confirm} className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-white/10 px-2 py-1.5" style={{ paddingBottom: "max(0.375rem, env(safe-area-inset-bottom))" }}>
            <div role="radiogroup" aria-label="Tool" className="flex gap-0.5">
              {[...MARKUP_TOOLS.map((t) => ({ value: t.value as Mode, label: t.label, key: t.key })), { value: "move" as Mode, label: "Move", key: "m" }].map((t) => {
                const Icon = TOOL_ICON[t.value];
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="radio"
                    aria-checked={mode === t.value}
                    aria-label={`${t.label} (${t.key.toUpperCase()})`}
                    title={`${t.label} (${t.key.toUpperCase()})`}
                    onClick={() => setMode(t.value)}
                    data-markup-tool={t.value}
                    className={cn("flex h-11 min-w-11 flex-col items-center justify-center rounded-lg px-1.5 text-[10px] leading-none", mode === t.value ? "bg-white text-black" : "text-white hover:bg-white/10")}
                  >
                    <Icon className="size-5" aria-hidden />
                    <span className="mt-0.5 hidden sm:block">{t.label}</span>
                  </button>
                );
              })}
            </div>
            <div role="radiogroup" aria-label="Colour" className="flex gap-0.5">
              {MARKUP_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={color === c.value}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => setColor(c.value)}
                  data-markup-color={c.label.toLowerCase()}
                  className={cn("flex size-11 items-center justify-center rounded-lg", color === c.value && "bg-white/20")}
                >
                  <span className={cn("size-7 rounded-full ring-2", color === c.value ? "ring-white" : "ring-white/30")} style={{ background: c.value }} />
                </button>
              ))}
            </div>
            <div role="radiogroup" aria-label="Line width" className="flex gap-0.5">
              {MARKUP_WIDTHS.map((w, i) => (
                <button
                  key={w.value}
                  type="button"
                  role="radio"
                  aria-checked={width === w.value}
                  aria-label={`${w.label} line`}
                  title={`${w.label} line`}
                  onClick={() => setWidth(w.value)}
                  data-markup-width={w.value}
                  className={cn("flex size-11 items-center justify-center rounded-lg", width === w.value ? "bg-white text-black" : "text-white hover:bg-white/10")}
                >
                  <span className="block w-5 rounded-full bg-current" style={{ height: [2, 4, 7][i] }} />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-0.5" aria-label="Zoom" role="group">
              <button type="button" onClick={() => setZoomTo(zoom / 1.25)} disabled={zoom <= MIN_ZOOM} aria-label="Zoom out" className="flex size-11 items-center justify-center rounded-lg hover:bg-white/10 disabled:opacity-40" data-markup-zoom-out>
                <Minus className="size-5" aria-hidden />
              </button>
              <button type="button" onClick={() => (setZoom(1), setPan({ x: 0, y: 0 }))} aria-label={`Fit the photo (zoom ${Math.round(zoom * 100)}%)`} className="flex h-11 min-w-11 items-center justify-center rounded-lg px-1 text-xs tabular-nums hover:bg-white/10" data-markup-zoom={zoom.toFixed(2)}>
                {zoom === 1 ? <ZoomIn className="size-5" aria-hidden /> : `${Math.round(zoom * 100)}%`}
              </button>
              <button type="button" onClick={() => setZoomTo(zoom * 1.25)} disabled={zoom >= MAX_ZOOM} aria-label="Zoom in" className="flex size-11 items-center justify-center rounded-lg hover:bg-white/10 disabled:opacity-40" data-markup-zoom-in>
                <Plus className="size-5" aria-hidden />
              </button>
            </div>
          </div>
          {confirm && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/70 p-4">
              <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="markup-discard-title"
                aria-describedby="markup-discard-body"
                className="w-full max-w-sm rounded-xl bg-white p-5 text-neutral-900 shadow-xl"
                data-markup-confirm
              >
                <h2 id="markup-discard-title" className="text-lg font-semibold">
                  Discard your marks?
                </h2>
                <p id="markup-discard-body" className="mt-1 text-sm text-neutral-600">
                  {h.present.length} mark{h.present.length === 1 ? "" : "s"} will be lost. The original photo stays as it is.
                </p>
                <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button type="button" variant="destructive" className="h-11" onClick={onCancel} data-markup-discard>
                    Discard marks
                  </Button>
                  <Button type="button" className="h-11" autoFocus onClick={() => setConfirm(false)} data-markup-keep>
                    Keep editing
                  </Button>
                </div>
              </div>
            </div>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
