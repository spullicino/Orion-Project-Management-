import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findProducts, mergeProducts } from "@/lib/product-search";

// Prompt 10F: the product list was cut at the database's 1,000-row cap (A–Z), so "Cable, Twin & Earth…"
// never reached the phone; the search now covers the whole catalogue. Plus the typing log export.
const src = (f: string) => readFileSync(f, "utf8");

const LIVE = ["Cable, Twin & Earth 1.5mm 100m roll", "Cable, Twin & Earth 2.5mm 100m roll"];
const CABLES = ["Cable Clips 6mm", "Cable Gland 20mm", "Cable Glands M25", "Cable Glands M32", "Cable Lugs 10mm", "Cable Marker set", "Cable Reel stand", "Cable Sleeve 4mm", "Cable Stripper", "Cable Tester", "Cable Tidy wrap", "Cable ties 200mm"];
const catalogue = [
  ...Array.from({ length: 990 }, (_, i) => `Adaptor ${String(i).padStart(4, "0")}`),
  ...CABLES,
  ...LIVE,
  ...Array.from({ length: 300 }, (_, i) => `Zinc plate ${i}`),
].map((name, i) => ({ id: `p${i}`, name, category: "Electrical", code: null, unit: "pcs" }));

/** How Postgres (en_US collation) puts them in order: punctuation is ignored at first, so "Cable, Twin" sorts as "CableTwin". */
const pgOrder = (names: string[]) => [...names].sort((a, b) => a.replace(/[^\p{L}\p{N}]/gu, "").localeCompare(b.replace(/[^\p{L}\p{N}]/gu, ""), "en"));

describe("the cut that hid the Twin & Earth rolls", () => {
  it("the first 1,000 A–Z hold 10 cable products and no Twin & Earth — what Scott saw", () => {
    const first1000 = pgOrder(catalogue.map((p) => p.name)).slice(0, 1000);
    expect(first1000.filter((n) => /^cable/i.test(n))).toHaveLength(10);
    expect(first1000.some((n) => n.includes("Twin & Earth"))).toBe(false);
  });
  it("the form now loads every page (fixed order), not one capped request", () => {
    const data = src("src/lib/data/products.ts");
    expect(data).toContain(".range(from, Math.min(from + PAGE, PRODUCT_LIST_MAX) - 1)");
    expect(data).toContain('.order("id")');
    expect(data).toContain("if (!data || data.length < PAGE) break;");
    expect(data).not.toContain(".limit(5000)");
  });
  it("and asks the server about the whole catalogue as you type (every word, any order)", () => {
    const actions = src("src/app/(app)/products/actions.ts");
    expect(actions).toContain("export async function searchProducts(query: unknown)");
    expect(actions).toContain("await requireActiveProfile();");
    expect(actions).toContain("for (const w of words) q = q.or(`name.ilike.*${w}*,category.ilike.*${w}*,code.ilike.*${w}*`);");
    const picker = src("src/components/materials/product-picker.tsx");
    expect(picker).toContain("const res = await searchProducts(query)");
    expect(picker).toContain("mergeProducts(products, found)");
  });
});

describe("search over the whole catalogue (1,307 products, more than 10 cables)", () => {
  it.each(["twin", "twin cable", "cable twin", "cab tw", "twin, earth", "Twin & Earth"])("%s finds both rolls, first", (q) => {
    const { shown } = findProducts(catalogue, q, 30);
    expect(shown.slice(0, 2).map((p) => p.name).sort()).toEqual(LIVE);
  });
  it("cable finds all 14 cable products — none hidden by A–Z or a cap", () => {
    const r = findProducts(catalogue, "cable", 30);
    expect(r.total).toBe(14);
    expect(r.shown.map((p) => p.name)).toEqual(expect.arrayContaining(LIVE));
  });
  it("more matches than shown: the best ones come first and the count is known", () => {
    const r = findProducts(catalogue, "adaptor", 30);
    expect(r.shown).toHaveLength(30);
    expect(r.total).toBe(990);
    expect(src("src/components/materials/product-picker.tsx")).toContain("type another word to narrow it down.");
  });
  it("words starting a word of the name beat words inside one, which beat category-only", () => {
    const items = [
      { id: "a", name: "Intwine thing", category: null, code: null },
      { id: "b", name: "Spare part", category: "Twin cables", code: null },
      { id: "c", name: "Cable, Twin & Earth 2.5mm 100m roll", category: null, code: null },
    ];
    expect(findProducts(items, "twin").shown.map((p) => p.id)).toEqual(["c", "a", "b"]);
  });
  it("1.5mm vs 2.5mm narrows to the right roll", () => {
    expect(findProducts(catalogue, "1.5mm twin").shown.map((p) => p.name)).toEqual([LIVE[0]]);
  });
  it("server finds are added without duplicates", () => {
    const local = catalogue.slice(0, 3);
    expect(mergeProducts(local, [catalogue[1], catalogue[1000]]).map((p) => p.id)).toEqual(["p0", "p1", "p2", "p1000"]);
  });
});

describe("typing log: visible, exportable, opt-in", () => {
  const log = src("src/components/materials/typing-log.tsx");
  it("shows the log in a box on the page, and can Download / Share it as a file", () => {
    expect(log).toContain("data-log-text");
    expect(log).toContain("readOnly");
    expect(log).toContain("a.download = `orion-typing-log-");
    expect(log).toContain("navigator.share({ files: [f]");
  });
  it("the header has the build, the phone, and how the item and Note boxes are set up", () => {
    expect(log).toContain("`build ${process.env.NEXT_PUBLIC_BUILD_ID");
    expect(log).toContain("`device ${navigator.userAgent}`");
    expect(log).toContain('attrs("Item 1")');
    expect(log).toContain('attrs("Note for item 1")');
  });
  it("keeps the relevant events only, and a capped number of lines", () => {
    expect(log).toContain("export const MAX = 600;");
    expect(log).not.toContain('on("keyup"');
    expect(log).toContain("seen.get(name) === now"); // unchanged attributes React re-sets aren't logged
  });
  it("the Note box is logged too, to compare", () => {
    expect(src("src/components/materials/material-form.tsx")).toContain("<LoggedInput value={it.note}");
  });
  it("opt-in only, nothing sent anywhere", () => {
    expect(log).toContain('get("typinglog")');
    expect(log).not.toMatch(/fetch\(|sendBeacon|XMLHttpRequest/);
  });
});
