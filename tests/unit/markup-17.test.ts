import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  arrowHead,
  canMarkUp,
  defaultShape,
  drawShapes,
  emptyHistory,
  exportSize,
  haloFor,
  isMarkedName,
  isMeaningful,
  MARKED_CAPTION,
  markedName,
  markupReducer,
  MARKUP_COLORS,
  MARKUP_TOOLS,
  MARKUP_WIDTHS,
  moveShape,
  strokePx,
  withMarked,
  withoutMarked,
  withoutOriginal,
  type Shape,
} from "@/lib/markup";
import { HELP_TOPICS as HELP } from "@/lib/help";
import { WHATS_NEW } from "@/lib/whats-new";
import { materialPhotoRegisterSchema, materialPhotoTicketSchema } from "@/lib/validation/materials";
import { photoRegisterSchema, photoTicketSchema } from "@/lib/validation/diary";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const pen = (id: string): Shape => ({ id, tool: "pen", color: "#ff1f1f", width: "medium", points: [{ x: 1, y: 1 }, { x: 20, y: 20 }] });
const UUID = "30000000-0000-4000-8000-000000000001";

describe("Prompt 17 — markup tools", () => {
  it("has pen, arrow, circle and text with keyboard keys, high-contrast colours and three line widths", () => {
    expect(MARKUP_TOOLS.map((t) => t.value)).toEqual(["pen", "arrow", "ellipse", "text"]);
    expect(MARKUP_TOOLS.map((t) => t.label)).toContain("Circle");
    expect(new Set(MARKUP_TOOLS.map((t) => t.key)).size).toBe(4);
    expect(MARKUP_COLORS.map((c) => c.label)).toEqual(["Red", "Yellow", "White", "Black", "Blue", "Green"]);
    expect(MARKUP_WIDTHS.map((w) => w.value)).toEqual(["thin", "medium", "thick"]);
  });

  it("line width grows with the setting and the photo size", () => {
    expect(strokePx("thin", 1600, 1200)).toBeLessThan(strokePx("medium", 1600, 1200));
    expect(strokePx("medium", 1600, 1200)).toBeLessThan(strokePx("thick", 1600, 1200));
    expect(strokePx("medium", 3200, 2400)).toBeGreaterThan(strokePx("medium", 800, 600));
  });

  it("every colour gets a contrasting outline so it reads on any photo", () => {
    expect(haloFor("#ffffff")).toMatch(/0,0,0/);
    expect(haloFor("#ffe600")).toMatch(/0,0,0/);
    expect(haloFor("#111111")).toMatch(/255,255,255/);
    expect(haloFor("#ff1f1f")).toMatch(/255,255,255/);
  });

  it("arrow head points back from the tip", () => {
    const [a, b] = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 10);
    expect(a.x).toBeLessThan(100);
    expect(b.x).toBeLessThan(100);
    expect(a.y).toBeCloseTo(-b.y);
  });

  it("keyboard defaults put an arrow / circle in the middle of the photo", () => {
    const a = defaultShape("arrow", "a", "#ff1f1f", "medium", 1000, 800);
    expect(a.tool === "arrow" && a.to).toEqual({ x: 500, y: 400 });
    const o = defaultShape("ellipse", "o", "#ff1f1f", "medium", 1000, 800);
    expect(o.tool === "ellipse" && o.from.x < 500 && o.to.x > 500).toBe(true);
    const moved = moveShape(o, 10, -5);
    expect(moved.tool === "ellipse" && o.tool === "ellipse" && moved.from.x - o.from.x).toBe(10);
    expect(moved.tool === "ellipse" && o.tool === "ellipse" && moved.to.y - o.to.y).toBe(-5);
    const t = moveShape({ id: "t", tool: "text", color: "#fff", width: "thin", at: { x: 1, y: 1 }, text: "Leak" }, 2, 3);
    expect(t.tool === "text" && t.at).toEqual({ x: 3, y: 4 });
  });

  it("taps and empty labels aren't kept as marks", () => {
    expect(isMeaningful({ ...pen("p"), points: [{ x: 1, y: 1 }] } as Shape)).toBe(false);
    expect(isMeaningful(pen("p"))).toBe(true);
    expect(isMeaningful({ id: "a", tool: "arrow", color: "#f00", width: "thin", from: { x: 0, y: 0 }, to: { x: 1, y: 1 } })).toBe(false);
    expect(isMeaningful({ id: "t", tool: "text", color: "#f00", width: "thin", at: { x: 0, y: 0 }, text: "  " })).toBe(false);
    expect(isMeaningful({ id: "t", tool: "text", color: "#f00", width: "thin", at: { x: 0, y: 0 }, text: "Crack here" })).toBe(true);
  });
});

describe("Prompt 17 — undo, redo, clear", () => {
  it("undo / redo step through marks; a new mark drops the redo list", () => {
    let h = emptyHistory();
    h = markupReducer(h, { type: "add", shape: pen("1") });
    h = markupReducer(h, { type: "add", shape: pen("2") });
    expect(h.present.map((s) => s.id)).toEqual(["1", "2"]);
    h = markupReducer(h, { type: "undo" });
    expect(h.present.map((s) => s.id)).toEqual(["1"]);
    h = markupReducer(h, { type: "redo" });
    expect(h.present.map((s) => s.id)).toEqual(["1", "2"]);
    h = markupReducer(h, { type: "undo" });
    h = markupReducer(h, { type: "add", shape: pen("3") });
    expect(h.present.map((s) => s.id)).toEqual(["1", "3"]);
    expect(markupReducer(h, { type: "redo" })).toBe(h);
  });

  it("undo with nothing to undo changes nothing", () => {
    const h = emptyHistory();
    expect(markupReducer(h, { type: "undo" })).toBe(h);
    expect(markupReducer(h, { type: "clear" })).toBe(h);
  });

  it("Clear removes every mark and Undo brings them back", () => {
    let h = emptyHistory();
    h = markupReducer(h, { type: "add", shape: pen("1") });
    h = markupReducer(h, { type: "add", shape: { id: "t", tool: "text", color: "#fff", width: "thin", at: { x: 5, y: 5 }, text: "Here" } });
    h = markupReducer(h, { type: "clear" });
    expect(h.present).toEqual([]);
    h = markupReducer(h, { type: "undo" });
    expect(h.present.map((s) => s.tool)).toEqual(["pen", "text"]);
  });

  it("moving the last mark with the arrow keys edits it in place (no extra undo steps)", () => {
    let h = markupReducer(emptyHistory(), { type: "add", shape: pen("1") });
    const steps = h.past.length;
    h = markupReducer(h, { type: "replaceLast", shape: moveShape(h.present[0], 5, 5) });
    expect(h.past.length).toBe(steps);
    expect(h.present[0].tool === "pen" && h.present[0].points[0]).toEqual({ x: 6, y: 6 });
  });
});

describe("Prompt 17 — drawing", () => {
  it("draws every kind of mark with an outline first, and text as bold with an outline", () => {
    const calls: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_t, k) => (typeof k === "string" && /^(beginPath|moveTo|lineTo|stroke|fill|ellipse|closePath|save|restore|fillText|strokeText|measureText)$/.test(k) ? (...a: unknown[]) => (calls.push(k), k === "measureText" ? { width: 10 * String(a[0]).length } : undefined) : undefined),
        set: (_t, k, v) => (calls.push(`${String(k)}=${v}`), true),
      },
    ) as unknown as CanvasRenderingContext2D;
    drawShapes(
      ctx,
      [
        pen("p"),
        { id: "a", tool: "arrow", color: "#ffe600", width: "thick", from: { x: 0, y: 0 }, to: { x: 100, y: 100 } },
        { id: "o", tool: "ellipse", color: "#1e6bff", width: "thin", from: { x: 10, y: 10 }, to: { x: 60, y: 40 } },
        { id: "t", tool: "text", color: "#ffffff", width: "medium", at: { x: 50, y: 50 }, text: "Leak" },
      ],
      1600,
      1200,
    );
    expect(calls).toContain("ellipse");
    expect(calls).toContain("fillText");
    expect(calls).toContain("strokeText");
    expect(calls.some((c) => c.startsWith("font=") && /bold|700/.test(c))).toBe(true);
    // The outline colour is set before the mark's own colour.
    const firstHalo = calls.findIndex((c) => c.startsWith("strokeStyle=rgba"));
    const firstColour = calls.findIndex((c) => c === "strokeStyle=#ff1f1f");
    expect(firstHalo).toBeGreaterThan(-1);
    expect(firstHalo).toBeLessThan(firstColour);
  });

  it("very large photos are saved at most 2560px on the long side", () => {
    expect(exportSize(4000, 3000)).toEqual({ w: 2560, h: 1920, scale: 0.64 });
    expect(exportSize(1600, 1200)).toEqual({ w: 1600, h: 1200, scale: 1 });
  });
});

describe("Prompt 17 — labelled Marked, original kept", () => {
  it("names the copy “… (Marked).jpg” without stacking labels", () => {
    expect(markedName("IMG_2041.HEIC")).toBe("IMG_2041 (Marked).jpg");
    expect(markedName("board.png")).toBe("board (Marked).jpg");
    expect(markedName("board (Marked).jpg")).toBe("board (Marked).jpg");
    expect(markedName("")).toBe("photo (Marked).jpg");
  });

  it("recognises marked copies by name, material path or caption", () => {
    expect(isMarkedName("IMG_1 (Marked).jpg")).toBe(true);
    expect(isMarkedName("proj/materials/req/" + UUID + "-marked.jpg")).toBe(true);
    expect(isMarkedName("IMG_1.jpg")).toBe(false);
    expect(isMarkedName("marked-up drawing.pdf")).toBe(false);
    expect(isMarkedName(null)).toBe(false);
    expect(MARKED_CAPTION).toBe("Marked");
  });

  it("only photos the browser can draw on offer Mark up (not PDFs, videos, HEIC or GIF)", () => {
    expect(canMarkUp("image/jpeg")).toBe(true);
    expect(canMarkUp("image/png")).toBe(true);
    expect(canMarkUp("image/webp")).toBe(true);
    expect(canMarkUp("application/pdf")).toBe(false);
    expect(canMarkUp("video/mp4")).toBe(false);
    expect(canMarkUp("image/heic")).toBe(false);
    expect(canMarkUp("image/gif")).toBe(false);
    expect(canMarkUp(null, "site.JPG")).toBe(true);
    expect(canMarkUp(null, "drawing.dwg")).toBe(false);
  });

  it("the marked copy goes right after its original; both stay in the list", () => {
    const a = { n: "a" }, b = { n: "b" }, c = { n: "c" };
    const m1 = { n: "b-marked" };
    const origin = new Map<object, object>([[m1, b]]);
    const of = (x: object) => origin.get(x) as typeof a | undefined;
    const list = withMarked([a, b, c], b, m1, of);
    expect(list.map((x) => x.n)).toEqual(["a", "b", "b-marked", "c"]);
    // Marking up again replaces the earlier copy (never a pile of copies).
    const m2 = { n: "b-marked-2" };
    origin.set(m2, b);
    expect(withMarked(list, b, m2, of).map((x) => x.n)).toEqual(["a", "b", "b-marked-2", "c"]);
    // Use original: drops only the copy.
    expect(withoutMarked(list, m1).map((x) => x.n)).toEqual(["a", "b", "c"]);
    // Removing the original drops its copy too.
    expect(withoutOriginal(list, b, of).map((x) => x.n)).toEqual(["a", "c"]);
    // An original that's no longer there: unchanged.
    expect(withMarked([a], b, m1, of)).toEqual([a]);
  });
});

describe("Prompt 17 — offline queue and saving (no schema change)", () => {
  it("photo tickets and records accept `marked`, and older callers without it still work", () => {
    expect(photoTicketSchema.safeParse({ update_id: UUID, photos: [{ id: UUID, size: 10, thumb_size: 5, marked: true }] }).success).toBe(true);
    expect(photoRegisterSchema.safeParse({ update_id: UUID, photos: [{ id: UUID, width: 10, height: 10, size: 10, marked: true }] }).success).toBe(true);
    expect(photoRegisterSchema.safeParse({ update_id: UUID, photos: [{ id: UUID, width: 10, height: 10, size: 10 }] }).success).toBe(true);
    expect(materialPhotoTicketSchema.safeParse({ request_id: UUID, photos: [{ id: UUID, size: 10, thumb_size: 5, marked: true }] }).success).toBe(true);
    expect(materialPhotoRegisterSchema.safeParse({ request_id: UUID, photos: [{ id: UUID, width: 10, height: 10, size: 10, marked: true }] }).success).toBe(true);
  });

  it("the outbox carries `marked` to both upload steps; retries reuse the same id (upsert, no duplicates)", () => {
    const sync = src("src/lib/offline/sync.ts");
    expect(sync.match(/marked: true/g)?.length).toBe(4);
    expect(src("src/lib/offline/outbox.ts")).toMatch(/marked\?: boolean/);
    const daily = src("src/app/(app)/daily-update/actions.ts");
    expect(daily).toMatch(/caption: MARKED_CAPTION/);
    expect(daily).toMatch(/onConflict: "storage_path", ignoreDuplicates: true/);
    const mat = src("src/app/(app)/materials/actions.ts");
    expect(mat).toMatch(/\$\{marked \? "-marked" : ""\}\.jpg/);
    expect(mat).toMatch(/photoPaths\(req\.project_id, req\.id, p\.id, p\.marked\)\.full/);
  });

  it("the Daily Update and material forms queue the marked copy as a photo flagged marked", () => {
    for (const f of ["src/components/diary/daily-update-form.tsx", "src/components/materials/material-form.tsx"]) {
      const s = src(f);
      expect(s).toMatch(/PhotoTileMarkup/);
      expect(s).toMatch(/\.\.\.\(p\.markedOf \? \{ marked: true \} : \{\}\)/);
    }
  });

  it("trays that upload keep only what failed, so trying again never sends a file twice", () => {
    expect(src("src/components/aftersales/visit-view.tsx")).toMatch(/left\.push\(f\)/);
    expect(src("src/components/board/task-drawer.tsx")).toMatch(/failed\.push\(file\)/);
    expect(src("src/components/diary/diary-files.tsx")).toMatch(/return ok\.slice\(added\)/);
    expect(src("src/components/materials/material-documents.tsx")).toMatch(/left\.push\(f\)/);
  });

  it("no database migration was added for markup", () => {
    expect(readdirSync(join(process.cwd(), "supabase/migrations")).some((f: string) => /mark/i.test(f))).toBe(false);
  });
});

describe("Prompt 17 — every photo upload place offers Mark up", () => {
  const places: [string, string, RegExp][] = [
    ["Daily Update photos", "src/components/diary/daily-update-form.tsx", /PhotoTileMarkup photo=\{p\}/],
    ["Daily Update files", "src/components/diary/daily-update-form.tsx", /PendingFileMarkup file=\{d\.file\}/],
    ["Daily Update — saved photos", "src/components/diary/diary-card.tsx", /addMarkedDailyPhoto\(update\.id, f\)/],
    ["Daily Update — saved files", "src/components/diary/diary-files.tsx", /<PendingTray/],
    ["Project Photos gallery", "src/components/diary/photo-gallery.tsx", /addMarkedDailyPhoto\(photos\[i\]\.daily_update_id, f\)/],
    ["New ticket photos", "src/components/aftersales/new-ticket-dialog.tsx", /PendingFileMarkup file=\{f\} files=\{photos\}/],
    ["Ticket reply / note", "src/components/aftersales/ticket-view.tsx", /PendingFileMarkup file=\{f\} files=\{files\}/],
    ["Ticket Files", "src/components/aftersales/ticket-view.tsx", /uploadTicketFile\(ticket\.id, m, f\.message_id \?\? null, visit\)/],
    ["Visit photos", "src/components/aftersales/visit-view.tsx", /<PendingTray/],
    ["Visit — saved photos", "src/components/aftersales/visit-view.tsx", /source=\{\{ url: `\/api\/aftersales-files\/\$\{p\.id\}`, name: p\.file_name \}\}/],
    ["Task files", "src/components/board/task-drawer.tsx", /<PendingTray/],
    ["Task — saved files", "src/components/board/task-drawer.tsx", /await upload\(\[m\]\)/],
    ["Task comments", "src/components/board/task-drawer.tsx", /onChange=\{setCommentFiles\}/],
    ["General task comments", "src/components/my-tasks/general-task-sheet.tsx", /onChange=\{setCommentFiles\}/],
    ["Editing a comment", "src/components/comments/comment-files.tsx", /onChange=\{setAdded\}/],
    ["Material request photos", "src/components/materials/material-form.tsx", /PhotoTileMarkup photo=\{p\}/],
    ["Material — saved photos", "src/components/materials/material-detail.tsx", /addMarkedMaterialPhoto\(r\.id, f\)/],
    ["Delivery documents", "src/components/materials/material-documents.tsx", /<PickedFiles/],
    ["Delivery documents — saved", "src/components/materials/material-documents.tsx", /uploadMaterialDocument\(requestId, m, d\.kind/],
    ["Chat composer", "src/components/chat/composer.tsx", /addMarked\(f, m\)/],
    ["Chat photos", "src/components/chat/conversation.tsx", /markup=\{channel\.can_post \?/],
    ["Chat Photos & files", "src/components/chat/chat-media.tsx", /markup=\{onMarked \?/],
    ["Customer portal", "src/components/portal/attach.tsx", /PendingFileMarkup/],
  ];
  it.each(places)("%s", (_name, file, re) => {
    expect(src(file)).toMatch(re);
  });

  it("the editor is available in the staff app and the customer portal", () => {
    expect(src("src/app/(app)/layout.tsx")).toMatch(/<MarkupProvider>/);
    expect(src("src/app/portal/layout.tsx")).toMatch(/<MarkupProvider>/);
  });

  it("profile photo, client logo, product import and the leave certificate are left out on purpose", () => {
    for (const f of ["src/components/profile/avatar-upload.tsx", "src/components/clients/clients-manager.tsx", "src/components/products/products-view.tsx", "src/components/attendance/leave-view.tsx"]) {
      expect(src(f)).not.toMatch(/markup/i);
    }
  });
});

describe("Prompt 17 — the editor", () => {
  const e = src("src/components/markup/markup-editor.tsx");
  it("has labelled 44px controls for every tool, colour, width, undo/redo/clear and zoom", () => {
    for (const label of ['aria-label="Undo"', 'aria-label="Redo"', 'aria-label="Clear all marks"', 'aria-label="Zoom in"', 'aria-label="Zoom out"', 'aria-label="Tool"', 'aria-label="Colour"', 'aria-label="Line width"']) {
      expect(e).toContain(label);
    }
    expect(e).toMatch(/size-11/);
    expect(e).toMatch(/h-11 min-w-11/);
  });
  it("Cancel keeps the original; Save makes a new JPEG named (Marked)", () => {
    expect(e).toMatch(/Cancel/);
    expect(e).toMatch(/Save marked copy/);
    expect(e).toMatch(/new File\(\[blob\], markedName\(name\)/);
    expect(e).toMatch(/the original photo is kept as it is/);
  });
  it("works with touch (pinch / two-finger pan), mouse (wheel zoom) and keyboard shortcuts", () => {
    expect(e).toMatch(/touch-none/);
    expect(e).toMatch(/pointers\.current\.size === 2/);
    expect(e).toMatch(/onWheel/);
    expect(e).toMatch(/e\.key\.toLowerCase\(\) === "z"/);
    expect(e).toMatch(/ArrowLeft/);
    expect(e).toMatch(/env\(safe-area-inset-bottom\)/);
  });
  it("the text label has a visible field with a 16px font (no zoom on iPhone)", () => {
    expect(e).toMatch(/id="markup-text"/);
    expect(e).toMatch(/text-base/);
  });
});

describe("Prompt 17 — release notes and help", () => {
  it("What's new and Help explain Mark up", () => {
    const e = WHATS_NEW.find((x) => x.id === "2027-01-24-photo-markup");
    expect(e?.help).toBe("/help#daily-update");
    const g = HELP.find((s) => s.id === "daily-update")?.guides.find((x) => /Mark up a photo/.test(x.title));
    expect(g?.steps.join(" ")).toMatch(/Use original/);
    expect(g?.steps.join(" ")).toMatch(/never changed/);
  });
});

describe("Prompt 17B — cancel and loading polish", () => {
  const ed = readFileSync("src/components/markup/markup-editor.tsx", "utf8");
  const mk = readFileSync("src/components/markup/markup.tsx", "utf8");
  const lb = readFileSync("src/components/diary/lightbox.tsx", "utf8");
  it("Cancel, Esc and closing all go through the discard question when there are marks", () => {
    expect(ed).toMatch(/requestCancel = \(\) => \(h\.present\.length > 0 && !saving \? setConfirm\(true\) : onCancel\(\)\)/);
    expect(ed).toMatch(/onOpenChange=\{\(o\) => !o && requestCancel\(\)\}/);
    expect(ed).toMatch(/onClick=\{requestCancel\}/);
    expect(ed).not.toMatch(/onClick=\{onCancel\}\s*\n\s*aria-label="Cancel/);
  });
  it("the question is an accessible alert dialog: Keep editing (focused) or Discard marks, 44px, Esc keeps editing", () => {
    expect(ed).toMatch(/role="alertdialog"/);
    expect(ed).toMatch(/Discard your marks\?/);
    expect(ed).toMatch(/autoFocus onClick=\{\(\) => setConfirm\(false\)\} data-markup-keep/);
    expect(ed).toMatch(/className="h-11" onClick=\{onCancel\} data-markup-discard/);
    expect(ed).toMatch(/onEscapeKeyDown[\s\S]{0,120}if \(confirm\)[\s\S]{0,60}setConfirm\(false\)/);
    expect(ed.match(/inert=\{confirm\}/g)).toHaveLength(3);
    expect(ed).toMatch(/if \(confirm\) return;/); // shortcuts paused
  });
  it("Loading markup covers the screen the moment Mark up is pressed (photo and editor load together)", () => {
    expect(mk).toMatch(/setLoading\(\{ name, cancel/);
    expect(mk).toMatch(/Loading markup…/);
    expect(mk).toMatch(/loading: \(\) => <MarkupLoading \/>/);
    expect(mk).toMatch(/Promise\.all\(\[[\s\S]*loadEditor\(\),\s*\]\)/);
    expect(mk).toMatch(/signal: ctl\.signal/);
    expect(mk).toMatch(/data-markup-loading-cancel/);
    expect(ed).toMatch(/Loading markup…/);
  });
  it("the photo viewer stays open under the editor: Cancel returns to it, Save closes it", () => {
    expect(lb).toMatch(/const f = await openMarkup\([\s\S]{0,120}\);\s*if \(!f\) return;\s*onClose\(\);\s*await markup\.onMarked\(f, at\)/);
    expect(lb).toMatch(/querySelector\("\[data-markup-editor\], \[data-markup-loading\]"\)\) return;/);
  });
});
