import { existsSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findProducts, mergeProducts, searchCatalogue, type CatalogueAnswer, type CatalogueRow } from "@/lib/product-search";

// Prompt 10G: Scott's log on 0ad6c2e — "twin" / "cable twin" → 0 of 131, "cable" → 10 of 131. The phone's
// list (131) didn't hold the Twin & Earth rolls and the server search added nothing (its errors were
// swallowed; a server action also breaks on a phone running an older build). Now: a plain GET route that
// searches the whole catalogue, a merge into the list, and a top line that always says something.
const src = (f: string) => readFileSync(f, "utf8");

const TWIN = ["Cable, Twin & Earth 1.5mm 100m roll", "Cable, Twin & Earth 2.5mm 100m roll"];
// A live-sized catalogue: 131 active products, 10 of them cables — and the two Twin & Earth rolls.
const OTHER_CABLES = ["Cable Clips 6mm", "Cable Gland 20mm", "Cable Glands M25", "Cable Lugs 10mm", "Cable Marker set", "Cable Reel stand", "Cable Sleeve 4mm", "Cable Stripper", "Cable Tester", "Cable ties 200mm"];
const row = (name: string, i: number, active = true): CatalogueRow => ({ id: `p${i}`, name, unit: name.includes("roll") ? "roll" : "pcs", category: "Electrical", code: null, active });
const phoneList = [...OTHER_CABLES, ...Array.from({ length: 121 }, (_, i) => `Fixing ${i}`)].map((n, i) => row(n, i));
const twinRows = TWIN.map((n, i) => row(n, 500 + i));

describe("what Scott's phone had: 131 products, 10 cables, no Twin & Earth", () => {
  it("reproduces the log: twin → 0 of 131, cable → 10 of 131", () => {
    expect(phoneList).toHaveLength(131);
    expect(findProducts(phoneList, "twin").total).toBe(0);
    expect(findProducts(phoneList, "cable twin").total).toBe(0);
    expect(findProducts(phoneList, "cable").total).toBe(10);
  });
  it("with the server's answer merged in, every search finds the rolls first", () => {
    const answer = searchCatalogue([...phoneList, ...twinRows], "twin");
    const all = mergeProducts(phoneList, answer.products);
    for (const q of ["twin", "twin cable", "cable twin", "cab tw", "Twin & Earth"]) {
      expect(findProducts(all, q).shown.slice(0, 2).map((p) => p.name).sort()).toEqual(TWIN);
    }
    expect(findProducts(all, "1.5mm twin").shown.map((p) => p.name)).toEqual([TWIN[0]]);
  });
});

describe("searchCatalogue (the route's answer)", () => {
  it("counts the active catalogue and lists active matches only", () => {
    const a = searchCatalogue([...phoneList, ...twinRows], "cable twin");
    expect(a.catalogue).toBe(133);
    expect(a.products.map((p) => p.name).sort()).toEqual(TWIN);
    expect(a.total).toBe(2);
    expect(a.retired).toEqual([]);
  });
  it("retired matches are reported, not listed — so the list can say why", () => {
    const retired = TWIN.map((n, i) => row(n, 700 + i, false));
    const a = searchCatalogue([...phoneList, ...retired], "twin");
    expect(a.products).toEqual([]);
    expect(a.catalogue).toBe(131);
    expect(a.retired.sort()).toEqual(TWIN);
  });
  it("nothing typed: no list", () => {
    expect(searchCatalogue([...phoneList, ...twinRows], "  ")).toMatchObject({ products: [], total: 0, retired: [] });
  });
});

// The route itself, with the database and sign-in mocked.
const session = vi.hoisted(() => ({ state: null as unknown }));
const db = vi.hoisted(() => ({ rows: [] as unknown[], error: null as null | { message: string }, ranges: [] as [number, number][] }));
vi.mock("@/lib/auth/session", () => ({ getSessionState: async () => session.state }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      const q = {
        select: () => q,
        order: () => q,
        range: async (from: number, to: number) => {
          db.ranges.push([from, to]);
          return db.error ? { data: null, error: db.error } : { data: db.rows.slice(from, to + 1), error: null };
        },
      };
      return q;
    },
  }),
}));

async function ask(q: string) {
  const { GET } = await import("@/app/api/products/search/route");
  const { NextRequest } = await import("next/server");
  const res = await GET(new NextRequest(`http://localhost/api/products/search?q=${encodeURIComponent(q)}`));
  return { status: res.status, body: (await res.json()) as CatalogueAnswer & { error?: string }, cache: res.headers.get("cache-control") };
}

describe("GET /api/products/search", () => {
  beforeEach(() => {
    session.state = { userId: "u1", profile: { status: "active" } };
    db.rows = [...phoneList, ...twinRows];
    db.error = null;
    db.ranges = [];
  });
  it.each(["twin", "twin cable", "cable twin", "cab tw", "1.5mm twin"])("%s → the Twin & Earth rolls", async (q) => {
    const r = await ask(q);
    expect(r.status).toBe(200);
    expect(r.cache).toBe("no-store");
    expect(r.body.catalogue).toBe(133);
    expect(r.body.products.length).toBeGreaterThan(0);
    expect(r.body.products.every((p) => p.name.includes("Twin & Earth"))).toBe(true);
  });
  it("reads every page past the 1,000-row cap", async () => {
    db.rows = [...Array.from({ length: 1200 }, (_, i) => row(`Adaptor ${String(i).padStart(4, "0")}`, 2000 + i)), ...twinRows];
    const r = await ask("twin");
    expect(db.ranges).toEqual([[0, 999], [1000, 1999]]);
    expect(r.body.catalogue).toBe(1202);
    expect(r.body.products).toHaveLength(2);
  });
  it("signed out → 401; not active → 403 (no products)", async () => {
    session.state = { userId: null };
    expect((await ask("twin")).status).toBe(401);
    session.state = { userId: "u1", profile: { status: "pending" } };
    expect((await ask("twin")).status).toBe(403);
  });
  it("a database problem is an error the list can show, not an empty answer", async () => {
    db.error = { message: "boom" };
    const r = await ask("twin");
    expect(r.status).toBe(500);
    expect(r.body.error).toBe("Couldn't read the product list.");
  });
});

describe("the list never shows an empty box", () => {
  const picker = src("src/components/materials/product-picker.tsx");
  it("a top line that always says something: searching, how many, none, or couldn't search", () => {
    expect(picker).toContain("data-product-status");
    for (const s of ["Searching all products…", "products match", "No product matches", "Couldn't search the full product list — check the signal", "type another word to narrow it down"]) {
      expect(picker).toContain(s);
    }
  });
  it("no match → says so (and names retired matches); while searching → no 'not in the list' yet", () => {
    expect(picker).toContain("data-no-match");
    expect(picker).toContain("Retired in Products:");
    expect(picker).toContain('!(serverNow?.state === "searching")');
  });
  it("uses the GET route (works on any app version) and only for what's typed now", () => {
    expect(picker).toContain("fetch(`/api/products/search?q=${encodeURIComponent(query)}`");
    expect(picker).toContain("const serverNow = server.query === query ? server : null;");
    expect(picker).not.toContain("searchProducts(");
  });
});

describe("temporary typing log removed", () => {
  it("is gone, with nothing left pointing at it", () => {
    expect(existsSync("src/components/materials/typing-log.tsx")).toBe(false);
    for (const f of ["src/components/materials/material-form.tsx", "src/components/materials/product-picker.tsx"]) {
      expect(src(f)).not.toMatch(/typing-?log|TypingLog|LoggedInput|logSearch/i);
    }
  });
});
