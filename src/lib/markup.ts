/**
 * Photo markup (Prompt 17): the drawing model, undo/redo, drawing onto a canvas and "Marked" naming.
 * No React and no server code, so screens and tests share it.
 *
 * Shapes are stored in the photo's own pixels, so they land in the same place at any zoom and on the
 * full-size copy that is saved. The original photo is never changed: saving makes a new "Marked" copy.
 */

export type MarkupTool = "pen" | "arrow" | "ellipse" | "text";
export type Pt = { x: number; y: number };
export type StrokeWidth = "thin" | "medium" | "thick";

type Base = { id: string; color: string; width: StrokeWidth };
export type Shape =
  | (Base & { tool: "pen"; points: Pt[] })
  | (Base & { tool: "arrow"; from: Pt; to: Pt })
  | (Base & { tool: "ellipse"; from: Pt; to: Pt })
  | (Base & { tool: "text"; at: Pt; text: string });

/** High-contrast colours; every mark also gets a thin outline in the opposite tone so it shows on any photo. */
export const MARKUP_COLORS: { value: string; label: string }[] = [
  { value: "#ff1f1f", label: "Red" },
  { value: "#ffe600", label: "Yellow" },
  { value: "#ffffff", label: "White" },
  { value: "#111111", label: "Black" },
  { value: "#1e6bff", label: "Blue" },
  { value: "#00c853", label: "Green" },
];
export const MARKUP_WIDTHS: { value: StrokeWidth; label: string }[] = [
  { value: "thin", label: "Thin" },
  { value: "medium", label: "Medium" },
  { value: "thick", label: "Thick" },
];
export const MARKUP_TOOLS: { value: MarkupTool; label: string; key: string }[] = [
  { value: "pen", label: "Pen", key: "p" },
  { value: "arrow", label: "Arrow", key: "a" },
  { value: "ellipse", label: "Circle", key: "o" },
  { value: "text", label: "Text", key: "t" },
];

/** Line thickness in photo pixels: scales with the photo so marks look the same on a small or a big picture. */
export function strokePx(width: StrokeWidth, imgW: number, imgH: number): number {
  const base = Math.max(2, Math.max(imgW, imgH) / 320);
  return Math.round(base * (width === "thin" ? 1 : width === "medium" ? 2 : 3.5));
}
/** Text size in photo pixels. */
export const textPx = (width: StrokeWidth, imgW: number, imgH: number) => Math.round(strokePx(width, imgW, imgH) * 4 + Math.max(imgW, imgH) / 60);

/** The dark or light outline drawn under a colour. */
export const haloFor = (color: string) => (["#ffffff", "#ffe600", "#00c853"].includes(color.toLowerCase()) ? "rgba(0,0,0,0.85)" : "rgba(255,255,255,0.9)");

/** The two short lines of an arrow head at `to`, pointing away from `from`. */
export function arrowHead(from: Pt, to: Pt, size: number): [Pt, Pt] {
  const a = Math.atan2(to.y - from.y, to.x - from.x);
  const spread = Math.PI / 7;
  return [
    { x: to.x - size * Math.cos(a - spread), y: to.y - size * Math.sin(a - spread) },
    { x: to.x - size * Math.cos(a + spread), y: to.y - size * Math.sin(a + spread) },
  ];
}

// ---------------------------------------------------------------------------- undo / redo
export type MarkupHistory = { past: Shape[][]; present: Shape[]; future: Shape[][] };
export const emptyHistory = (): MarkupHistory => ({ past: [], present: [], future: [] });

export type MarkupAction =
  | { type: "add"; shape: Shape }
  | { type: "replaceLast"; shape: Shape }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "clear" };

/** Every change is one step back with Undo; Clear is a step too (Undo brings the marks back). */
export function markupReducer(h: MarkupHistory, a: MarkupAction): MarkupHistory {
  switch (a.type) {
    case "add":
      return { past: [...h.past, h.present], present: [...h.present, a.shape], future: [] };
    case "replaceLast":
      // Moving the last mark with the keyboard: one Undo step per move would be tiring, so it edits in place.
      return h.present.length ? { ...h, present: [...h.present.slice(0, -1), a.shape] } : h;
    case "undo":
      return h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h;
    case "redo":
      return h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h;
    case "clear":
      return h.present.length ? { past: [...h.past, h.present], present: [], future: [] } : h;
  }
}

/** Moves a shape by (dx, dy) photo pixels (keyboard nudging). */
export function moveShape(s: Shape, dx: number, dy: number): Shape {
  const m = (p: Pt) => ({ x: p.x + dx, y: p.y + dy });
  switch (s.tool) {
    case "pen":
      return { ...s, points: s.points.map(m) };
    case "text":
      return { ...s, at: m(s.at) };
    default:
      return { ...s, from: m(s.from), to: m(s.to) };
  }
}

/** A shape added from the keyboard (Enter on the photo): placed in the middle, a fifth of the photo in size. */
export function defaultShape(tool: Exclude<MarkupTool, "text" | "pen">, id: string, color: string, width: StrokeWidth, imgW: number, imgH: number): Shape {
  const c = { x: imgW / 2, y: imgH / 2 };
  const r = Math.min(imgW, imgH) / 5;
  if (tool === "arrow") return { id, tool, color, width, from: { x: c.x - r, y: c.y - r }, to: c };
  return { id, tool, color, width, from: { x: c.x - r, y: c.y - r * 0.7 }, to: { x: c.x + r, y: c.y + r * 0.7 } };
}

/** A pen line is kept only if it's more than a dot; arrows and circles only if they have some size. */
export function isMeaningful(s: Shape, minPx = 4): boolean {
  if (s.tool === "pen") return s.points.length > 1;
  if (s.tool === "text") return s.text.trim().length > 0;
  return Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y) >= minPx;
}

// ---------------------------------------------------------------------------- drawing
type Ctx = Pick<
  CanvasRenderingContext2D,
  "save" | "restore" | "beginPath" | "moveTo" | "lineTo" | "stroke" | "ellipse" | "fillText" | "strokeText" | "measureText" | "fillRect"
> & { strokeStyle: unknown; fillStyle: unknown; lineWidth: number; lineCap: CanvasLineCap; lineJoin: CanvasLineJoin; font: string; textBaseline: CanvasTextBaseline };

function path(ctx: Ctx, s: Shape, w: number, imgW: number, imgH: number) {
  ctx.beginPath();
  if (s.tool === "pen") {
    s.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  } else if (s.tool === "arrow") {
    ctx.moveTo(s.from.x, s.from.y);
    ctx.lineTo(s.to.x, s.to.y);
    const [l, r] = arrowHead(s.from, s.to, Math.max(w * 4, Math.max(imgW, imgH) / 40));
    ctx.moveTo(l.x, l.y);
    ctx.lineTo(s.to.x, s.to.y);
    ctx.lineTo(r.x, r.y);
  } else if (s.tool === "ellipse") {
    const cx = (s.from.x + s.to.x) / 2;
    const cy = (s.from.y + s.to.y) / 2;
    ctx.ellipse(cx, cy, Math.abs(s.to.x - s.from.x) / 2, Math.abs(s.to.y - s.from.y) / 2, 0, 0, Math.PI * 2);
  }
}

/** Draws the marks (in photo pixels) on a context already showing the photo. */
export function drawShapes(ctx: Ctx, shapes: Shape[], imgW: number, imgH: number) {
  for (const s of shapes) {
    const w = strokePx(s.width, imgW, imgH);
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (s.tool === "text") {
      const size = textPx(s.width, imgW, imgH);
      ctx.font = `700 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.textBaseline = "middle";
      ctx.lineWidth = Math.max(3, size / 6);
      ctx.strokeStyle = haloFor(s.color);
      ctx.strokeText(s.text, s.at.x, s.at.y);
      ctx.fillStyle = s.color;
      ctx.fillText(s.text, s.at.x, s.at.y);
    } else {
      // Outline first, then the colour on top.
      ctx.strokeStyle = haloFor(s.color);
      ctx.lineWidth = w + Math.max(2, w * 0.6);
      path(ctx, s, w, imgW, imgH);
      ctx.stroke();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = w;
      path(ctx, s, w, imgW, imgH);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** The saved copy: the longest side is kept up to this (photos are already made smaller before upload). */
export const MARKUP_MAX_SIDE = 2560;
export function exportSize(w: number, h: number, max = MARKUP_MAX_SIDE): { w: number; h: number; scale: number } {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * scale), h: Math.round(h * scale), scale };
}

// ---------------------------------------------------------------------------- naming and labels
const MARKED_RE = /\s*\(Marked(?: \d+)?\)$/i;

/** "IMG_1234.HEIC" → "IMG_1234 (Marked).jpg". Marking a marked copy again gives "(Marked)" once, not twice. */
export function markedName(name: string): string {
  const base = (name || "photo").replace(/\.[^./\\]+$/, "").replace(MARKED_RE, "").trim() || "photo";
  return `${base} (Marked).jpg`;
}
/** Is this file a marked copy? By name ("… (Marked).jpg") or storage path ("…-marked.jpg"). */
export function isMarkedName(nameOrPath: string | null | undefined): boolean {
  if (!nameOrPath) return false;
  const s = nameOrPath.replace(/\.[^./\\]+$/, "");
  return MARKED_RE.test(s) || /-marked$/i.test(s);
}
/** Daily Update photos have no file name: the (otherwise unused) caption says "Marked". */
export const MARKED_CAPTION = "Marked";

/** Images that can be marked up (not GIFs, HEIC the browser can't draw, PDFs or other files). */
export function canMarkUp(type: string | null | undefined, name?: string | null): boolean {
  const t = (type ?? "").toLowerCase();
  if (t) return /^image\/(jpeg|jpg|png|webp|bmp)$/.test(t);
  return /\.(jpe?g|png|webp|bmp)$/i.test(name ?? "");
}

// ---------------------------------------------------------------------------- pending files (before upload)
/**
 * Before upload a marked copy sits right after its original in the list; both are sent, so the original is
 * always kept. Marking again replaces the earlier marked copy. "Use original" removes the marked copy.
 */
export function withMarked<T>(list: T[], original: T, marked: T, originalOf: (x: T) => T | undefined): T[] {
  const rest = list.filter((x) => originalOf(x) !== original);
  const i = rest.indexOf(original);
  if (i < 0) return list;
  return [...rest.slice(0, i + 1), marked, ...rest.slice(i + 1)];
}
export function withoutMarked<T>(list: T[], marked: T): T[] {
  return list.filter((x) => x !== marked);
}
/** Removing an original also removes its marked copy (it was made from it). */
export function withoutOriginal<T>(list: T[], original: T, originalOf: (x: T) => T | undefined): T[] {
  return list.filter((x) => x !== original && originalOf(x) !== original);
}
