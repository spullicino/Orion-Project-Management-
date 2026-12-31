import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { searchItems } from "@/lib/recents";
import { matchesWords, normalizeSearch, searchWords } from "@/lib/text-search";

// Prompt 10E: the material item box on iPhones, and search with the exact live product names.
const src = (f: string) => readFileSync(f, "utf8");
const product = src("src/components/materials/product-picker.tsx");
const sheet = src("src/components/forms/form-sheet.tsx");
const log = src("src/components/materials/typing-log.tsx");

const LIVE = ["Cable, Twin & Earth 1.5mm 100m roll", "Cable, Twin & Earth 2.5mm 100m roll"];
const found = (q: string) => LIVE.filter((name) => matchesWords(`${name} Electrical`, searchWords(q)));

describe("search: the exact live products", () => {
  it.each(["twin", "twin cable", "cable twin", "cab tw", "Twin & Earth", "twin, earth", "cable,twin", "earth twin cable", "100m roll", "TWIN"])("%s finds both", (q) => {
    expect(found(q)).toEqual(LIVE);
  });
  it.each([["1.5", 0], ["2.5mm", 1], ["2.5 mm", 1], ["twin 1.5mm", 0]] as const)("%s finds only the right one", (q, i) => {
    expect(found(q)).toEqual([LIVE[i]]);
  });
  it("commas and ampersands are just gaps; the text the search looks at", () => {
    expect(normalizeSearch(LIVE[0])).toBe("cable twin earth 1.5mm 100m roll");
    expect(searchWords("cable, twin &")).toEqual(["cable", "twin"]);
  });
  it("other lists search the same way", () => {
    const items = LIVE.map((label, i) => ({ id: String(i), label }));
    expect(searchItems(items, "twin cable").rest).toHaveLength(2);
  });
});

describe("item box set up like the Note box", () => {
  // On Scott's iPhone the Note box kept every space ("ab c") while the item box lost the one after "cable".
  // The differences were the combobox roles on the box and switched-off autocorrect (since 10D, when it got worse).
  it("a plain text box: no combobox role, aria-activedescendant or aria-autocomplete on the input", () => {
    expect(product).not.toContain('role="combobox"');
    expect(product).not.toContain("aria-activedescendant");
    expect(product).not.toContain("aria-autocomplete");
    expect(product).not.toContain("aria-expanded");
  });
  it("the phone's own keyboard settings (like Note), the value straight from the form, never trimmed while typing", () => {
    expect(product).not.toContain("autoCorrect");
    expect(product).not.toContain("spellCheck");
    expect(product).not.toContain("defaultValue");
    expect(product).toContain("value={value}");
    expect(product).toContain("onChange({ name: e.target.value, product: null });");
    expect(product).not.toMatch(/\.trim\(\)\s*\)?\s*;?\s*\n\s*onChange/);
  });
  it("Space is never handled by the list: only Esc, arrows and Enter", () => {
    const keys = [...product.matchAll(/e\.key === "([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(keys)).toEqual(new Set(["Escape", "ArrowDown", "ArrowUp", "Enter"]));
  });
  it("Esc still closes only the list (the wrapper says the list is open)", () => {
    expect(product).toContain('data-list-open={showList ? "" : undefined}');
    expect(sheet).toContain('!!el.closest("[data-list-open]")');
  });
  it("screen readers still hear how many products match", () => {
    expect(product).toContain("products match — press down arrow to choose one.");
  });
});

describe("temporary typing log", () => {
  it("is off unless ?typinglog=1, and sends nothing anywhere", () => {
    expect(log).toContain('get("typinglog")');
    expect(log).toContain("if (!el || !typingLogOn()) return;");
    expect(log).not.toMatch(/fetch\(|sendBeacon|XMLHttpRequest/);
  });
});
