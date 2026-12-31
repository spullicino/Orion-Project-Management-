import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { groupHits, type SearchHit } from "@/lib/search";
import { WHATS_NEW } from "@/lib/whats-new";

const src = (p: string) => readFileSync(p, "utf8");
const hit = (kind: SearchHit["kind"], title: string, score: number): SearchHit => ({ kind, id: title, title, subtitle: null, link: `/x/${title}`, score });

describe("16 · search: a weak first group never hides a name that starts with what was typed", () => {
  it("“vallet”: the project (name starts with it) goes above a site found only by its address", () => {
    const g = groupHits([hit("site", "Head office", 0.6), hit("project", "VAL-001 – Valletta Office Fit-out", 0.9)]);
    expect(g.map((x) => x.key)).toEqual(["projects", "customers"]);
  });
  it("tickets still lead over a slightly better client, and an exact number still jumps to the top", () => {
    expect(groupHits([hit("ticket", "OGT-1 · Intercom", 0.7), hit("customer", "Solair", 0.9)]).map((x) => x.key)).toEqual(["tickets", "customers"]);
    expect(groupHits([hit("site", "Flat", 0.6), hit("project", "Proj", 0.95), hit("ticket", "OGT-12", 2)])[0].key).toBe("tickets");
  });
  it("leaves the order alone when nothing is a strong match", () => {
    expect(groupHits([hit("site", "a", 0.6), hit("task", "b", 0.65)]).map((x) => x.key)).toEqual(["customers", "tasks"]);
  });
});

describe("16 · first punch is one press", () => {
  const s = src("src/components/attendance/punch-panel.tsx");
  it("“I understand” carries on with the punch instead of asking to press Punch in again", () => {
    expect(s).toMatch(/const go = async \(acknowledged\?: unknown\)/);
    expect(s).toMatch(/if \(!seen && acknowledged !== true\) return setAskNotice\(true\)/);
    expect(s).toMatch(/void go\(true\);/);
  });
});

describe("16 · small layout and tap fixes", () => {
  it("New task opened from a link drops ?general= once closed (refresh doesn't reopen it)", () => {
    const s = src("src/components/my-tasks/my-tasks-view.tsx");
    expect(s).toMatch(/url\.searchParams\.delete\("general"\)/);
    expect(s).toMatch(/window\.history\.replaceState/);
  });
  it("Today's Daily update card: text keeps a readable width; phone buttons get their own row", () => {
    const s = src("src/components/today/my-day.tsx");
    expect(s.match(/min-w-0 flex-1 basis-48/g)?.length).toBe(2);
    expect(s.match(/max-sm:w-full max-sm:\[&>\*\]:flex-1/g)?.length).toBe(2);
  });
  it("notification presets go three across only when the card is wide enough", () => {
    const s = src("src/components/notifications/notification-settings.tsx");
    expect(s).toMatch(/@container grid gap-2" data-prefs-presets/);
    expect(s).toMatch(/grid gap-2 @lg:grid-cols-3/);
  });
  it("small × buttons (chosen person, attached file) have a 44px tap area", () => {
    expect(src("src/components/forms/search-picker.tsx")).toMatch(/aria-label=\{`Remove \$\{c\.label\}`\} className="hit-44 /);
    expect(src("src/components/aftersales/ticket-view.tsx")).toMatch(/aria-label=\{`Remove \$\{f\.name\}`\}[^\n]*className="hit-44 /);
  });
  it("What's new has the entry at the top", () => {
    expect(WHATS_NEW.some((e) => e.id === "2027-01-22-launch-check")).toBe(true);
  });
});
