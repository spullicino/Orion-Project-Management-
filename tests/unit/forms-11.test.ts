import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { blankNeed, groupNeeds, needErrors, needSummary, type NeedRow } from "@/lib/diary/materials-needed";
import { matchesKind } from "@/lib/diary/kinds";

const src = (p: string) => readFileSync(p, "utf8");
const row = (r: Partial<NeedRow>, key = Math.random().toString(36)): NeedRow => ({ ...blankNeed(key), ...r });
const TODAY = "2027-01-11";

describe("Prompt 11 · Materials needed rows", () => {
  it("empty rows are ignored; a started row must say what and how many", () => {
    expect(needErrors([blankNeed("a"), blankNeed("b")], TODAY)).toEqual({});
    expect(needErrors([row({ name: "Cable, Twin & Earth 2.5mm 100m roll", quantity: "" })], TODAY)).toEqual({ "needs.0.quantity": "How many?" });
    expect(needErrors([row({ quantity: "3" })], TODAY)).toEqual({ "needs.0.name": "Say which item is needed" });
    expect(needErrors([row({ name: "Screws", quantity: "0" })], TODAY)).toEqual({ "needs.0.quantity": "Enter a number above 0" });
    expect(needErrors([row({ name: "Screws", quantity: "2,5" })], TODAY)).toEqual({}); // comma decimals (phones)
    expect(needErrors([row({ name: "Screws", quantity: "2", needed_by: "2027-01-10" })], TODAY)).toEqual({ "needs.0.needed_by": "That date has passed" });
  });

  it("one material request per needed-by date, items in row order, units kept (roll), blank rows dropped", () => {
    const groups = groupNeeds([
      row({ name: "Cable, Twin & Earth 2.5mm 100m roll", product_id: "p1", quantity: "2", unit: "roll", needed_by: "2027-01-13" }),
      blankNeed("x"),
      row({ name: "  Back boxes 35mm  ", quantity: "20", unit: "pcs" }),
      row({ name: "Cable, Twin & Earth 1.5mm 100m roll", quantity: "1", unit: "roll", needed_by: "2027-01-13" }),
    ]);
    expect(groups).toEqual([
      {
        needed_by: "2027-01-13",
        items: [
          { name: "Cable, Twin & Earth 2.5mm 100m roll", quantity: 2, unit: "roll", note: null, product_id: "p1" },
          { name: "Cable, Twin & Earth 1.5mm 100m roll", quantity: 1, unit: "roll", note: null, product_id: null },
        ],
      },
      { needed_by: null, items: [{ name: "Back boxes 35mm", quantity: 20, unit: "pcs", note: null, product_id: null }] },
    ]);
    expect(needSummary(groups)).toBe("3 items → 2 material requests");
    expect(needSummary(groupNeeds([row({ name: "Screws", quantity: "1" })]))).toBe("1 item → 1 material request");
    expect(needSummary([])).toBe("");
  });
});

describe("Prompt 11 · Diary 'Show' filter", () => {
  const u = { photos: [] as never[], issues: null as string | null, materials: [] as never[] };
  it("photos / material requests / issues are told apart", () => {
    expect(matchesKind(u, null)).toBe(true);
    expect(matchesKind({ ...u, photos: [{}] as never[] }, "photos")).toBe(true);
    expect(matchesKind(u, "photos")).toBe(false);
    expect(matchesKind({ ...u, materials: [{}] as never[] }, "materials")).toBe(true);
    expect(matchesKind({ ...u, issues: "Waiting for permit" }, "materials")).toBe(false);
    expect(matchesKind({ ...u, issues: "  " }, "issues")).toBe(false);
    expect(matchesKind({ ...u, issues: "Waiting for permit" }, "issues")).toBe(true);
  });
  it("the feed reads further back for a filter, and is offered on the Diary", () => {
    const data = src("src/lib/data/diary.ts");
    expect(data).toContain("for (let i = 0; i < KIND_SCAN_PAGES && raw.length < limit; i++)");
    expect(data).toContain('.in("daily_update_id", ids)');
    expect(data).toContain("if (error) return out; // e.g. the column isn't there yet");
    expect(src("src/app/(app)/daily-update/actions.ts")).toContain("kind: z.enum(DIARY_KINDS).nullable().optional()");
    const feed = src("src/components/diary/diary-feed.tsx");
    expect(feed).toContain('aria-label="Show"');
    expect(feed).toContain('"With material requests"');
    expect(feed).toContain('aria-label="Filter by person"');
  });
});

// ---------------------------------------------------------------------------
// Offline outbox: the update, then its material requests (linked), safe to repeat.
// ---------------------------------------------------------------------------
const calls = vi.hoisted(() => ({ daily: [] as unknown[], material: [] as Record<string, unknown>[], failMaterial: 0, stored: new Map<string, unknown>() }));
vi.mock("@/app/(app)/daily-update/actions", () => ({
  createDailyUpdate: async (x: unknown) => (calls.daily.push(x), { ok: true, data: { id: "upd-1", project_id: "proj-1" } }),
  createPhotoUploads: async () => ({ ok: true, data: [] }),
  registerPhotos: async () => ({ ok: true }),
  createDailyFileUploads: async () => ({ ok: true, data: [] }),
  registerDailyFiles: async () => ({ ok: true }),
}));
vi.mock("@/app/(app)/materials/actions", () => ({
  createMaterialRequest: async (x: Record<string, unknown>) => {
    if (calls.failMaterial > 0) {
      calls.failMaterial--;
      throw new Error("fetch failed");
    }
    calls.material.push(x);
    return { ok: true, data: { id: x.id, number: 7 + calls.material.length, project_id: x.project_id, daily_update_id: x.daily_update_id } };
  },
  createMaterialPhotoUploads: async () => ({ ok: true, data: [] }),
  registerMaterialPhotos: async () => ({ ok: true }),
}));
// Since Prompt 20 the outbox sends through /api/sync (remote.ts) — route each call to the same server functions.
vi.mock("@/lib/offline/remote", async () => {
  const daily = await import("@/app/(app)/daily-update/actions");
  const materials = await import("@/app/(app)/materials/actions");
  const fns = { ...daily, ...materials } as unknown as Record<string, (a: unknown) => Promise<unknown>>;
  return { remote: (op: string, arg: unknown) => fns[op](arg) };
});
vi.mock("@/lib/offline/outbox", () => {
  const store = {
    put: async (i: { client_ref: string }) => void calls.stored.set(i.client_ref, structuredClone(i)),
    get: async (r: string) => structuredClone(calls.stored.get(r)),
    list: async () => [...calls.stored.values()].map((x) => structuredClone(x)),
    remove: async (r: string) => void calls.stored.delete(r),
  };
  return { outbox: store, materialOutbox: { put: async () => {}, get: async () => undefined, list: async () => [], remove: async () => {} } };
});

describe("Prompt 11 · sending an update with Materials needed", () => {
  beforeEach(() => {
    calls.daily.length = 0;
    calls.material.length = 0;
    calls.failMaterial = 0;
    calls.stored.clear();
  });
  const item = () => ({
    client_ref: "ref-1",
    user_id: "u1",
    project_id: "proj-1",
    project_name: "Valletta",
    work_date: TODAY,
    work_done: "Second fix",
    hours: null,
    issues: null,
    photos: [],
    materials: [
      { id: "mr-a", needed_by: "2027-01-13", items: [{ name: "Cable, Twin & Earth 2.5mm 100m roll", quantity: 2, unit: "roll", note: null, product_id: null }] },
      { id: "mr-b", needed_by: null, items: [{ name: "Back boxes", quantity: 20, unit: "pcs", note: null }] },
    ],
    created_at: 0,
    attempts: 0,
    status: "pending" as const,
  });

  it("creates the update, then one material request per group, each linked to the update", async () => {
    const { syncOutbox } = await import("@/lib/offline/sync");
    calls.stored.set("ref-1", item());
    const res = await syncOutbox("u1");
    expect(res.sent).toEqual(["ref-1"]);
    expect(calls.daily).toHaveLength(1);
    expect(calls.material).toEqual([
      expect.objectContaining({ id: "mr-a", project_id: "proj-1", needed_by: "2027-01-13", daily_update_id: "upd-1", urgent: false }),
      expect.objectContaining({ id: "mr-b", project_id: "proj-1", needed_by: null, daily_update_id: "upd-1" }),
    ]);
  });

  it("no signal half-way: the retry doesn't post the update or the first request again", async () => {
    const { syncOutbox } = await import("@/lib/offline/sync");
    calls.stored.set("ref-1", item());
    calls.failMaterial = 1; // the first request fails to send (network)
    const first = await syncOutbox("u1");
    expect(first.offline).toBe(true);
    expect(calls.daily).toHaveLength(1);
    const saved = calls.stored.get("ref-1") as { update_id: string };
    expect(saved.update_id).toBe("upd-1");
    // Automatic tries wait a little after a connection problem (Prompt 20); Sync now / Retry don't.
    expect((await syncOutbox("u1")).sent).toEqual([]);
    const second = await syncOutbox("u1", undefined, { force: true });
    expect(second.sent).toEqual(["ref-1"]);
    expect(calls.daily).toHaveLength(1); // the update once
    expect(calls.material.map((m) => m.id)).toEqual(["mr-a", "mr-b"]); // each request once
  });
});

// ---------------------------------------------------------------------------
// The server action: linked through 0073; before 0073 the request is still made, not claimed linked.
// ---------------------------------------------------------------------------
describe("Prompt 11 · createMaterialRequest from a daily update", () => {
  it("uses create_material_request_for_daily, and falls back to the plain request only when 0073 isn't there", () => {
    const a = src("src/app/(app)/materials/actions.ts");
    expect(a).toContain('supabase.rpc("create_material_request_for_daily", {');
    expect(a).toContain("p_daily_update: v.daily_update_id,");
    expect(a).toContain("if (v.daily_update_id && isMissingSchema(res.error)) res = await plain();");
    expect(src("src/lib/validation/materials.ts")).toContain("daily_update_id: uuid.nullable().optional(),");
    const sql = src("supabase/migrations/20270123000073_material_request_from_daily_update.sql");
    expect(sql).toContain("add column if not exists daily_update_id uuid references public.daily_updates (id) on delete set null");
    expect(sql).toContain("and d.project_id = new.project_id");
    expect(sql).toContain("r := public.create_material_request(p_id, p_project, p_needed_by, p_urgent, p_note, p_items, null);");
  });
  it("the request says which update it came from; the update lists its requests (opening them in Materials)", () => {
    expect(src("src/components/materials/material-detail.tsx")).toContain("daily update of {formatDate(r.from_daily.work_date)}");
    const card = src("src/components/diary/diary-card.tsx");
    expect(card).toContain("href={`/materials?request=${m.id}`}");
    expect(card).toContain("Material request #{m.number}");
    expect(card).toContain("<Camera className=\"size-3.5\" aria-hidden /> Photos ({update.photos.length})");
  });
});

describe("Prompt 11 · naming, entry points, form", () => {
  it("Diary = past updates (project tab), Daily Update = post today's", () => {
    expect(src("src/components/board/project-tabs.tsx")).toContain('{ href: at("diary"), label: "Diary", icon: NotebookPen }');
    const diary = src("src/app/(app)/projects/[projectId]/diary/page.tsx");
    expect(diary).toContain('export const metadata: Metadata = { title: "Diary" };');
    expect(diary).toContain("everyone&apos;s past daily updates for this project, newest first.");
    expect(src("src/app/(app)/daily-update/page.tsx")).toContain("Past updates are in each project's Diary.");
  });
  it("+ Update on Today and the project header; Photo opens the form with photos first (1 tap, then the camera)", () => {
    const today = src("src/components/today/my-day.tsx");
    expect(today).toContain('<Link href={dailyUpdateHref(day.updateProject, true)} aria-label="Photo update">');
    expect(today).toContain("<Plus aria-hidden /> Update");
    expect(src("src/components/projects/project-header.tsx")).toContain("<Plus aria-hidden /> Update");
    expect(src("src/app/(app)/daily-update/page.tsx")).toContain('photoFirst={photo === "1"}');
  });
  it("sections Work done / Issues & delays / Materials needed / Photos; Post stays in view at every width", () => {
    const f = src("src/components/diary/daily-update-form.tsx");
    for (const t of ['title="Work done"', 'title="Issues & delays"', 'title="Materials needed"', "title={`Photos${"]) expect(f).toContain(t);
    expect(f).toContain('data-post-bar className="sticky bottom-0');
    expect(f).toContain("<StickyActions label=\"Post the update\">");
    // Only the project and Work done are required; materials only for a project.
    expect(f).toContain("const canNeed = !!project;");
    expect(f).toContain("materials: groups.map((g) => ({ id: crypto.randomUUID(), needed_by: g.needed_by, items: g.items })),");
    // The unsent draft keeps the material rows too.
    expect(f).toContain("saveDraft(localStorage, projectId, { workDone, hours, issues, needs, jobName, jobLocation, ticketId })");
  });
});
