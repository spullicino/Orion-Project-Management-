import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clearDraft, draftHasContent, draftKey, LEGACY_DRAFT_KEY, loadDraft, parseHours, postStatus, saveDraft } from "@/lib/diary/daily-draft";
import { blankNeed, groupNeeds, needErrors, withName } from "@/lib/diary/materials-needed";
import { dailyUpdateHref, dailyUpdateProject } from "@/lib/today";

const src = (p: string) => readFileSync(p, "utf8");
const store = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const draft = (workDone: string) => ({ workDone, hours: "", issues: "", needs: [] });

describe("11B · Diary From / To filter", () => {
  const feed = src("src/components/diary/diary-feed.tsx");
  it("only the latest search's answer is shown (an iPhone date wheel sends a change per turn)", () => {
    expect(feed).toContain("const n = ++seq.current;");
    expect(feed).toContain("if (n !== seq.current) return; // a newer search has started");
    expect(feed).toContain("onChange={(e) => apply({ ...filters, from: e.target.value }, DATE_WAIT)}");
    expect(feed).toContain("onChange={(e) => apply({ ...filters, to: e.target.value }, DATE_WAIT)}");
  });
  it("From after To says so (instead of an empty Diary) and doesn't search; the boxes limit each other", () => {
    expect(feed).toContain("“From” is after “To” — choose a From date on or before the To date.");
    expect(feed).toContain("if (f.from && f.to && f.from > f.to) {");
    expect(feed).toContain("max={filters.to || undefined}");
    expect(feed).toContain("min={filters.from || undefined}");
  });
});

describe("11B · Today's Photo / + Update open the right project", () => {
  it("punched-in project first, then today's posted update's, then the one project of today's jobs", () => {
    expect(dailyUpdateProject({ punchedIn: "A", postedToday: "B", todayTaskProjects: ["C"] })).toBe("A");
    expect(dailyUpdateProject({ punchedIn: null, postedToday: "B", todayTaskProjects: ["C"] })).toBe("B");
    expect(dailyUpdateProject({ punchedIn: null, postedToday: null, todayTaskProjects: ["C", "C", null] })).toBe("C");
    expect(dailyUpdateProject({ punchedIn: null, postedToday: null, todayTaskProjects: ["C", "D"] })).toBeNull();
    expect(dailyUpdateProject({ punchedIn: undefined, postedToday: undefined, todayTaskProjects: [] })).toBeNull();
  });
  it("the links carry ?project (and photo=1)", () => {
    expect(dailyUpdateHref("p1")).toBe("/daily-update?project=p1");
    expect(dailyUpdateHref("p1", true)).toBe("/daily-update?project=p1&photo=1");
    expect(dailyUpdateHref(null, true)).toBe("/daily-update?photo=1");
    expect(dailyUpdateHref(null)).toBe("/daily-update");
    const today = src("src/components/today/my-day.tsx");
    expect(today.match(/dailyUpdateHref\(day\.updateProject, true\)/g)).toHaveLength(2);
    expect(today.match(/dailyUpdateHref\(day\.updateProject\)/g)).toHaveLength(2);
    expect(today).not.toContain('href="/daily-update');
    expect(src("src/lib/data/today.ts")).toContain('.select("id, created_at, project_id")');
  });
  it("the Diary page no longer repeats + Update / Photo (the project header has + Update)", () => {
    const diary = src("src/app/(app)/projects/[projectId]/diary/page.tsx");
    expect(diary).not.toContain("/daily-update?project=");
    expect(diary).not.toContain("data-diary-post");
    expect(src("src/components/projects/project-header.tsx")).toContain("<Plus aria-hidden /> Update");
  });
});

describe("11B · draft per project, Discard, project change", () => {
  it("a draft belongs to its project: B never shows A's", () => {
    const s = store();
    saveDraft(s, "A", draft("Boarding meeting room 2"));
    expect(loadDraft(s, "A")?.workDone).toBe("Boarding meeting room 2");
    expect(loadDraft(s, "B")).toBeNull();
    expect([...s.m.keys()]).toEqual([draftKey("A")]);
  });
  it("an empty draft is removed, not saved; Discard clears it", () => {
    const s = store();
    saveDraft(s, "A", draft("x"));
    saveDraft(s, "A", draft("   "));
    expect(s.m.size).toBe(0);
    saveDraft(s, "A", draft("x"));
    clearDraft(s, "A");
    expect(loadDraft(s, "A")).toBeNull();
  });
  it("the old shared draft (before 11B) goes to the first project opened, once", () => {
    const s = store();
    s.setItem(LEGACY_DRAFT_KEY, JSON.stringify({ workDone: "old text", hours: "8", issues: "" }));
    expect(loadDraft(s, "A")?.workDone).toBe("old text");
    expect(s.getItem(LEGACY_DRAFT_KEY)).toBeNull();
    expect(loadDraft(s, "B")).toBeNull();
    expect(loadDraft(s, "A")?.hours).toBe("8");
  });
  it("material rows are saved (blank ones dropped) and count as something to discard", () => {
    const s = store();
    const row = { ...blankNeed("k1"), name: "Back boxes", quantity: "20" };
    saveDraft(s, "A", { ...draft(""), needs: [row, blankNeed("k2")] });
    expect(loadDraft(s, "A")?.needs).toEqual([row]);
    expect(draftHasContent({ needs: [row] })).toBe(true);
    expect(draftHasContent({ needs: [blankNeed("k3")] })).toBe(false);
  });
  it("form: Discard asks first; changing project with materials asks, then clears them; the choice is saved straight away", () => {
    const f = src("src/components/diary/daily-update-form.tsx");
    expect(f).toContain('const ok = await confirm("Discard this update?"');
    expect(f).toContain('confirmLabel: "Change project and clear"');
    expect(f).toContain('onChange={(id) => void changeProject(id ?? "")}');
    expect(f).toContain("safeStorage(() => localStorage.setItem(LAST_PROJECT, id), undefined);");
    expect(f).toContain("if (didRestore.current) return;");
    expect(f).not.toContain('"orion:daily-draft"');
  });
});

describe("11B · a confirm dialog never sends the form it was opened from", () => {
  it("Discard / Change project: the dialog's own submit stops there, and the dialog sits outside the Daily Update form", () => {
    const c = src("src/components/ui/confirm.tsx");
    expect(c).toMatch(/e\.preventDefault\(\);[\s\S]{0,250}e\.stopPropagation\(\);\s+if \(!blocked\) close\(true\);/);
    const f = src("src/components/diary/daily-update-form.tsx");
    expect(f.indexOf("{dialog}")).toBeGreaterThan(f.lastIndexOf("</form>"));
  });
});

describe("11B · Post bar status, hours, quantity, product list", () => {
  it("says what's still needed, or Ready with live counts", () => {
    expect(postStatus({ missing: ["the project", "work done"], photos: 0, files: 0, requests: 0, preparing: 0 })).toEqual({ ready: false, text: "Still needed: the project, work done" });
    expect(postStatus({ missing: [], photos: 0, files: 0, requests: 0, preparing: 0 })).toEqual({ ready: true, text: "Ready to post" });
    expect(postStatus({ missing: [], photos: 2, files: 1, requests: 1, preparing: 0 })).toEqual({ ready: true, text: "Ready to post · 2 photos · 1 file · 1 material request" });
    expect(postStatus({ missing: [], photos: 1, files: 0, requests: 0, preparing: 2 })).toEqual({ ready: false, text: "Preparing 2 photos…" });
    const f = src("src/components/diary/daily-update-form.tsx");
    expect(f.match(/data-post-summary data-ready=\{status\.ready \|\| undefined\} aria-live="polite"/g)).toHaveLength(2); // computer bar + phone bar
  });
  it("hours: 0 to 24 only; negative, letters and over 24 are errors (comma decimals fine)", () => {
    expect(parseHours("")).toBeNull();
    expect(parseHours("0")).toBe(0);
    expect(parseHours("7.5")).toBe(7.5);
    expect(parseHours("7,5")).toBe(7.5);
    expect(parseHours("24")).toBe(24);
    for (const bad of ["-1", "-0.5", "25", "8h", "e", "1e1", "."]) expect(parseHours(bad), bad).toBeNaN();
    const f = src("src/components/diary/daily-update-form.tsx");
    expect(f).toContain('errors.hours = "Hours must be a number from 0 to 24, e.g. 7.5"');
    expect(f).not.toMatch(/aria-label="Other number of hours"\s+type="number"/);
  });
  it("quantity: 1 when an item is given (never 0); cleared again with the name; blank still prompts", () => {
    const r = withName(blankNeed("k"), "Back boxes");
    expect(r.quantity).toBe("1");
    expect(withName(r, "").quantity).toBe("");
    expect(withName({ ...r, quantity: "5" }, "Back boxes 35mm").quantity).toBe("5");
    expect(withName({ ...r, quantity: "5" }, "").quantity).toBe("5"); // typed by the person: kept
    expect(withName(blankNeed("k"), "Cable roll", "p1", "roll")).toMatchObject({ product_id: "p1", unit: "roll", quantity: "1" });
    expect(groupNeeds([r])[0].items[0].quantity).toBe(1);
    expect(needErrors([{ ...r, quantity: "" }], "2027-01-11")).toEqual({ "needs.0.quantity": "How many?" });
    expect(src("src/components/diary/daily-update-form.tsx")).toContain('placeholder="1"');
  });
  it("the product list opens in the page under the item, so it never covers Qty / Unit", () => {
    const pp = src("src/components/materials/product-picker.tsx");
    expect(pp).toContain('inline ? "relative mt-1 max-h-64 shadow-sm" : "absolute inset-x-0 top-full z-50 mt-1 shadow-lg"');
    expect(src("src/components/diary/daily-update-form.tsx")).toMatch(/withName\(x, name, null\)\) : x\)\)\)\}\s+inline/);
  });
  it("0073 link and fallback are unchanged", () => {
    const a = src("src/app/(app)/materials/actions.ts");
    expect(a).toContain('supabase.rpc("create_material_request_for_daily", {');
    expect(a).toContain("if (v.daily_update_id && isMissingSchema(res.error)) res = await plain();");
    expect(src("src/lib/offline/sync.ts")).toContain("daily_update_id: item.update_id");
  });
});
