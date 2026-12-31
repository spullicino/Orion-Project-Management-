import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftHasContent, draftParts, listJoin, loadDraft, saveDraft } from "@/lib/diary/daily-draft";
import { blankNeed, DEFAULT_QTY, duplicateOf, groupNeeds, isBlankNeed, mergeDuplicate, needErrors, withName, type NeedRow } from "@/lib/diary/materials-needed";

const src = (p: string) => readFileSync(p, "utf8");
const form = src("src/components/diary/daily-update-form.tsx");
const store = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const row = (r: Partial<NeedRow>, key = Math.random().toString(36)): NeedRow => ({ ...blankNeed(key), ...r });
const ROLL = { name: "Cable, Twin & Earth 2.5mm 100m roll", product_id: "p-roll", unit: "roll" };

describe("11C · drafts keyed by project: A and B never mix", () => {
  it("A's Work done / Hours / materials and B's are each restored as they were", () => {
    const s = store();
    saveDraft(s, "A", { workDone: "A: second fix", hours: "8", issues: "", needs: [row({ ...ROLL, quantity: "2" }, "a1")] });
    saveDraft(s, "B", { workDone: "B: snagging", hours: "4", issues: "Waiting for keys", needs: [] });
    const a = loadDraft(s, "A")!;
    const b = loadDraft(s, "B")!;
    expect([a.workDone, a.hours, a.needs.map((r) => `${r.name} ×${r.quantity}`)]).toEqual(["A: second fix", "8", ["Cable, Twin & Earth 2.5mm 100m roll ×2"]]);
    expect([b.workDone, b.hours, b.issues, b.needs]).toEqual(["B: snagging", "4", "Waiting for keys", []]);
    // Changing B doesn't touch A.
    saveDraft(s, "B", { workDone: "B: changed", hours: "", issues: "", needs: [] });
    expect(loadDraft(s, "A")!.workDone).toBe("A: second fix");
  });
  it("an other job keeps its job name / place / ticket in its own draft", () => {
    const s = store();
    saveDraft(s, "__other__", { workDone: "Fixed leak", hours: "", issues: "", needs: [], jobName: "Call-out – Mr Borg", jobLocation: "Sliema", ticketId: "t1" });
    expect(loadDraft(s, "__other__")).toMatchObject({ jobName: "Call-out – Mr Borg", jobLocation: "Sliema", ticketId: "t1" });
    expect(loadDraft(s, "A")).toBeNull();
    expect(draftHasContent({ jobName: "Call-out" })).toBe(true);
  });
  it("switching saves this project's draft (photos too, while the page is open) and shows the other's; never clears or posts", () => {
    expect(form).toContain("safeStorage(() => saveDraft(localStorage, projectId, current), undefined);");
    expect(form).toContain("if (photos.length || docs.length) attachments.current.set(projectId, { photos, docs });");
    expect(form).toMatch(/const att = attachments\.current\.get\(id\);[\s\S]{0,120}setPhotos\(att\?\.photos \?\? \[\]\);\s+setDocs\(att\?\.docs \?\? \[\]\);/);
    const change = form.slice(form.indexOf("async function changeProject"), form.indexOf("function nameItem"));
    expect(change).not.toContain("clearDraft");
    expect(change).not.toContain("enqueue");
    expect(form.indexOf("{dialog}")).toBeGreaterThan(form.lastIndexOf("</form>")); // its buttons can't send the form
  });
  it("asks whenever either draft has something, and says exactly what happens", () => {
    expect(form).toContain("if (mine.length || theirs.length) {");
    expect(form).toContain("const ok = await confirm(`Switch to ${to}?`, {");
    expect(form).toContain("mine.length ? `Your draft for ${from} (${listJoin(mine)}) is kept for ${from} — switch back to carry on with it.` : \"\"");
    expect(form).toContain("theirs.length ? `${to}'s own draft (${listJoin(theirs)}) is shown.` : `${to} starts empty.`");
    expect(form).toContain('"Nothing is posted."');
    expect(form).toContain('confirmLabel: "Switch project"');
    expect(form).toContain("cancelLabel: `Stay on ${from}`");
    expect(draftParts({ workDone: "x", hours: "8", needs: [row({ name: "Screws" })] }, 2, 0)).toEqual(["work done", "hours", "1 material", "2 photos"]);
    expect(draftParts({ needs: [blankNeed("b")] })).toEqual([]); // a fresh row isn't content
    expect(listJoin(["work done", "hours", "2 photos"])).toBe("work done, hours and 2 photos");
    expect(listJoin(["work done"])).toBe("work done");
  });
});

describe("11C · the same product twice", () => {
  it("picking a product already listed adds its quantity to that row (same unit and date)", () => {
    const rows = [row({ ...ROLL, quantity: "2" }, "a"), row({ name: "Back boxes", quantity: "20" }, "b"), row({ ...ROLL, quantity: "1" }, "c")];
    expect(duplicateOf(rows, 2)).toBe(0);
    const m = mergeDuplicate(rows, 2)!;
    expect(m.into).toBe(0);
    expect(m.total).toBe("3");
    expect(m.rows.map((r) => `${r.key}:${r.quantity}`)).toEqual(["a:3", "b:20"]);
  });
  it("typed names match too (case / spaces); a different unit or needed-by date is a different line", () => {
    const rows = [row({ name: "Back boxes 35mm", quantity: "10" }), row({ name: "  back BOXES 35mm ", quantity: "5" })];
    expect(duplicateOf(rows, 1)).toBe(0);
    expect(mergeDuplicate(rows, 1)!.total).toBe("15");
    expect(duplicateOf([row({ ...ROLL }), row({ ...ROLL, unit: "m" })], 1)).toBe(-1);
    expect(duplicateOf([row({ ...ROLL }), row({ ...ROLL, needed_by: "2027-01-20" })], 1)).toBe(-1);
    expect(duplicateOf([row({ name: "" }), row({ name: "" })], 1)).toBe(-1);
  });
  it("a repeat left as it is blocks Post with a clear message (and a one-tap Add to material N)", () => {
    const errs = needErrors([row({ ...ROLL, quantity: "2" }), row({ ...ROLL, quantity: "1" })], "2027-01-11");
    expect(errs).toEqual({ "needs.1.name": "Already in material 1 — change the quantity there instead" });
    expect(form).toContain("Already in material {duplicateOf(needs, i) + 1} — the same item can&apos;t be listed twice.");
    expect(form).toContain("Add to material {duplicateOf(needs, i) + 1}");
    expect(form).toContain("const merged = product ? mergeDuplicate(next, i) : null;");
  });
});

describe("11C · quantity 1 everywhere; restore without an extra row", () => {
  it("every row starts at 1; naming an item keeps 1 (or fills 1 if emptied); never 0", () => {
    expect(blankNeed("k").quantity).toBe(DEFAULT_QTY);
    expect(DEFAULT_QTY).toBe("1");
    expect(withName(blankNeed("k"), "Screws").quantity).toBe("1");
    expect(withName({ ...blankNeed("k"), quantity: "" }, "Screws").quantity).toBe("1");
    expect(withName({ ...blankNeed("k"), quantity: "6" }, "Screws").quantity).toBe("6");
    expect(groupNeeds([withName(blankNeed("k"), "Screws")])[0].items[0].quantity).toBe(1);
  });
  it("a fresh row (no item, quantity 1) is blank: not posted, not saved, nothing to discard", () => {
    expect(isBlankNeed(blankNeed("k"))).toBe(true);
    expect(isBlankNeed({ ...blankNeed("k"), quantity: "5" })).toBe(false); // a quantity with no item still asks "which item"
    expect(needErrors([blankNeed("a"), blankNeed("b")], "2027-01-11")).toEqual({});
    expect(draftHasContent({ workDone: "", needs: [blankNeed("a")] })).toBe(false);
    const s = store();
    saveDraft(s, "A", { workDone: "x", hours: "", issues: "", needs: [blankNeed("a"), row({ name: "Screws" }, "b")] });
    expect(loadDraft(s, "A")!.needs.map((r) => r.key)).toEqual(["b"]);
  });
  it("restoring a draft shows exactly its rows (no extra blank one); none → one fresh row", () => {
    expect(form).toContain("setNeeds(saved.length ? saved : [newNeed()]);");
    expect(form).not.toContain("[...saved, newNeed()]");
  });
});
