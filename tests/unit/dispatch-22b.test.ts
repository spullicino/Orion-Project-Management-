import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DAY_END, DAY_START, MOVE_HINT, cardLines, gridHours, snapStart, toHHMM } from "@/lib/dispatch-move";

const src = (f: string) => readFileSync(f, "utf8");
const m = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

describe("Prompt 22B · dispatch small fixes", () => {
  it("the grid's hours match what Move / Assign offers (06:00–21:45), and grow to fit anything outside", () => {
    expect(gridHours([])).toEqual({ from: DAY_START, to: DAY_END });
    expect(toHHMM(DAY_START)).toBe("06:00");
    expect(toHHMM(snapStart(DAY_END))).toBe("21:45");
    // A visit 21:45–22:45 runs past the bookable day: the grid goes to 23:00 so it isn't squashed.
    expect(gridHours([{ start: m("21:45"), end: m("22:45") }])).toEqual({ from: DAY_START, to: m("23:00") });
    // Booked earlier than 06:00 some other way: shown from that hour.
    expect(gridHours([{ start: m("05:30"), end: m("06:30") }])).toEqual({ from: m("05:00"), to: DAY_END });
    expect(gridHours([{ start: m("23:00"), end: 24 * 60 }]).to).toBe(24 * 60);
  });
  it("a card shows only whole lines: 30 min → 2, 1 hour → 3 (time, title, client / site), 75 min+ → who too", () => {
    expect(cardLines(44)).toBe(2); // 30 minutes (cards are at least 44px)
    expect(cardLines(60)).toBe(3);
    expect(cardLines(75)).toBe(4);
    expect(cardLines(8)).toBe(1);
    const dispatch = src("src/components/aftersales/dispatch.tsx");
    expect(dispatch).toContain("export const PX = 1;");
    expect(dispatch).toContain("lines: cardLines(Math.min(boxH, cover))");
    const view = src("src/components/aftersales/schedule-view.tsx");
    expect(view).toContain("const sub = lines >= 3 && !!i.sub;");
    expect(view).toContain("const names2 = lines >= 4;");
    // Initials beside the time when there's room; the time is never the thing that's cut.
    expect(view).toContain('<span className="ml-auto hidden shrink-0 items-center gap-0.5 @[9rem]:flex" aria-hidden>');
    expect(view).toContain('<span className="shrink-0">\n            {i.start}');
  });
  it("draggable cards have a grip and say how to move them; locked ones say why", () => {
    expect(MOVE_HINT).toBe("Drag to move · M for Move / Assign");
    const view = src("src/components/aftersales/schedule-view.tsx");
    expect(view).toContain("hint={o.handle ? (lock ?? MOVE_HINT) : undefined}");
    expect(view.match(/data-drag-grip/g)?.length).toBeGreaterThanOrEqual(3); // grid cards, all-day cards, Needs a slot
    const dispatch = src("src/components/aftersales/dispatch.tsx");
    expect(dispatch).toContain("setTip({ text: block ?? MOVE_HINT, x: r.left, y: r.top });");
    expect(dispatch).toContain('if (!(e.target as HTMLElement).matches(":focus-visible")) return; // keyboard focus only');
  });
  it("Move / Assign: Move is off until something changes", () => {
    const dispatch = src("src/components/aftersales/dispatch.tsx");
    expect(dispatch).toContain('<SheetSubmit busy={busy} disabled={plan.kind === "none"} data-move-save>');
    expect(dispatch).toContain('<p className="text-sm text-muted-foreground">Nothing changed yet.</p>');
  });
  it("an empty time grid gets one slim line (phones keep the full message)", () => {
    const view = src("src/components/aftersales/schedule-view.tsx");
    expect(view).toContain("data-board-empty-slim");
    expect(view).toContain('<div className={cn(gridOnDesktop && "md:hidden")}>');
  });
});
