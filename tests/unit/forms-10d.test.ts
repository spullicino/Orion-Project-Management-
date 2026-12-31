import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { searchItems } from "@/lib/recents";
import { matchesWords, normalizeSearch, searchWords } from "@/lib/text-search";
import { materialFormErrors } from "@/lib/validation/material-form";

// Prompt 10D: spaces in material items on iPhones, product search, blur on empty Project / Item.
const src = (f: string) => readFileSync(f, "utf8");
const product = src("src/components/materials/product-picker.tsx");
const form = src("src/components/materials/material-form.tsx");
const sheet = src("src/components/forms/form-sheet.tsx");

const TWIN = "Twin & earth cable 2.5mm Electrical";
const finds = (q: string) => matchesWords(TWIN, searchWords(q));

describe("product search: every word, any order, part of a word", () => {
  it.each(["cable twin", "twin cable", "twin", "cable", "Twin & Earth", "TWIN EARTH", "earth  cable", "cab tw", "2.5mm", "2.5 mm", "electrical twin", "twin-earth"])("%s finds Twin & earth cable 2.5mm", (q) => {
    expect(finds(q)).toBe(true);
  });
  it.each(["twin copper", "cables twin x", "3mm"])("%s doesn't", (q) => {
    expect(finds(q)).toBe(false);
  });
  it("odd characters from phones or spreadsheets don't break it", () => {
    expect(matchesWords("Twin\u00a0&\u00a0earth\u00a0cable", searchWords("twin cable"))).toBe(true); // non-breaking spaces
    expect(matchesWords("Twin\u200b & earth cable", searchWords("twin"))).toBe(true); // zero-width space
    expect(matchesWords("Câble twin", searchWords("cable"))).toBe(true); // accents
    expect(normalizeSearch("  Twin  &  Earth. ")).toBe("twin earth");
    expect(searchWords("   ")).toEqual([]);
  });
  it("the pickers (project, people, customers…) search the same way", () => {
    const items = [
      { id: "1", label: "Twin & earth cable 2.5mm" },
      { id: "2", label: "Valletta Office Fit-out" },
    ];
    expect(searchItems(items, "cable twin").rest.map((i) => i.id)).toEqual(["1"]);
    expect(searchItems(items, "office valletta").rest.map((i) => i.id)).toEqual(["2"]);
    expect(searchItems(items, "fit out").rest.map((i) => i.id)).toEqual(["2"]);
  });
  it("the product list uses it", () => {
    expect(product).toContain("matchesWords(`${p.name} ${p.category ?? \"\"} ${p.code ?? \"\"}`, words)");
  });
});

describe("item box: typed text is never rewritten", () => {
  it("uncontrolled: the phone owns the text; React only writes when the value changes from elsewhere", () => {
    expect(product).toContain("defaultValue={value}");
    expect(product).not.toContain("value={text}");
    expect(product).toContain("if (value === typed.current) return; // our own typing coming back");
    expect(product).toContain("typed.current = now;");
  });
  it("no trim on blur (Send trims), no autocorrect swapping words", () => {
    expect(product).not.toContain("tidy");
    expect(product).toContain('autoCorrect="off"');
    expect(product).toContain("spellCheck={false}");
  });
  it("each row has its own stable key, so removing a row doesn't move text between rows", () => {
    expect(form).toContain("key={it.rowKey ?? i}");
    expect(form).toContain("start.items.map(withRowKey)");
    // rowKey stays on this screen: it isn't sent.
    expect(form).not.toMatch(/rowKey:\s*it\.rowKey/);
  });
  it("the sheet never scrolls while someone is typing", () => {
    expect(sheet).toContain("if (Date.now() - lastTyped.current < 1500) return;");
    expect(sheet).toContain("onInput={() => (lastTyped.current = Date.now())}");
  });
  it("Send keeps inner spaces", () => {
    expect(materialFormErrors({ needProject: false, projectId: "", items: [{ name: "cable twin", quantity: "1" }] })).toEqual({});
    expect(form).toContain("name: it.name.trim(),");
  });
});

describe("leaving empty required fields", () => {
  it("Project: closing its list without a choice, or tabbing past, says it's needed", () => {
    expect(form).toContain('onDismiss={() => afterClick(() => v.touch("project"))}');
    expect(form).toContain('onTouched={() => v.touch("project")}');
    expect(src("src/components/forms/search-picker.tsx")).toContain("if (!value) p.onDismiss?.();");
  });
  it("Item: an empty row left for another field says an item is needed (not for Cancel / ✕)", () => {
    expect(form).toContain('afterClick(() => v.touch("items"))');
    expect(form).toContain('!next.closest("[data-sheet-cancel], [data-sheet-close]")');
    expect(form).toContain('(i === 0 && !!err("items"))');
  });
});
