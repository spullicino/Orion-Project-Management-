import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isConflict, isDue, retryDelay, safeError, summarize, toEntries } from "@/lib/offline/sync-model";
import { WHATS_NEW } from "@/lib/whats-new";
import { HELP_TOPICS } from "@/lib/help";

const src = (f: string) => readFileSync(f, "utf8");

// A tiny browser for the localStorage queues.
const mem = new Map<string, string>();
const target = new EventTarget();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size;
    },
  },
  window: { addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target), dispatchEvent: target.dispatchEvent.bind(target) },
});
const net = { onLine: true };
Object.defineProperty(globalThis, "navigator", { value: net, configurable: true });

// The server, as /api/sync answers: punches are recognised by client_ref (sent twice = saved once).
const server = vi.hoisted(() => ({ punches: [] as { kind: string; ref: string }[], calls: [] as string[], lose: 0, refuse: new Map<string, string>(), offline: false }));
vi.mock("@/lib/offline/remote", () => ({
  remote: async (op: string, arg: Record<string, unknown>) => {
    server.calls.push(op);
    if (server.offline) throw new Error("No connection");
    if (op === "punch") {
      const ref = arg.client_ref as string;
      if (server.refuse.has(ref)) return { ok: false, error: server.refuse.get(ref) };
      if (!server.punches.some((p) => p.ref === ref)) server.punches.push({ kind: arg.kind as string, ref });
      if (server.lose > 0) {
        server.lose--;
        throw new Error("Failed to fetch"); // saved, but the answer never arrived
      }
      return { ok: true, data: {} };
    }
    if (op === "saveWorkDone" && arg.visitId === "signed") return { ok: false, error: "This visit is signed and locked." };
    return { ok: true };
  },
}));

const U = "u1";
const P = (kind: "in" | "out", ref: string) => ({ kind, client_ref: ref, client_time: new Date().toISOString(), lat: null, lng: null, accuracy: null, project_id: null, note: null });

describe("Prompt 20 — queue engine (punches and visit changes)", () => {
  beforeEach(() => {
    mem.clear();
    server.punches.length = 0;
    server.calls.length = 0;
    server.lose = 0;
    server.refuse.clear();
    server.offline = false;
  });

  it("sends punches oldest first; a lost answer is retried without a duplicate", async () => {
    const { punchQueue } = await import("@/lib/offline/quick-queue");
    const { syncQuick } = await import("@/lib/offline/quick-sync");
    punchQueue.add(U, P("in", "a"));
    punchQueue.add(U, P("out", "b"));
    server.lose = 1;
    const first = await syncQuick(U);
    expect(first.offline).toBe(true);
    expect(server.calls).toEqual(["punch"]); // stopped: "out" waits behind "in"
    const waiting = punchQueue.list(U);
    expect(waiting.map((p) => [p.client_ref, p.attempts])).toEqual([["a", 1], ["b", 0]]);
    expect(waiting[0].next_retry_at! - Date.now()).toBeGreaterThan(20_000);
    expect((await syncQuick(U)).sent).toBe(0); // automatic try waits
    const second = await syncQuick(U, { force: true }); // Sync now
    expect(second.punchesSent).toBe(2);
    expect(server.punches).toEqual([{ kind: "in", ref: "a" }, { kind: "out", ref: "b" }]); // once each, in order
    expect(punchQueue.list(U)).toEqual([]);
  });

  it("a refused punch is kept as Needs attention (never dropped) and never retried by itself", async () => {
    const { punchQueue } = await import("@/lib/offline/quick-queue");
    const { syncQuick, retryQuick } = await import("@/lib/offline/quick-sync");
    punchQueue.add(U, P("in", "x"));
    punchQueue.add(U, P("out", "y"));
    server.refuse.set("x", "You're already punched in (since 07:58 02/01)");
    const r = await syncQuick(U);
    expect(r.problems).toBe(1);
    expect(punchQueue.list(U).map((p) => [p.client_ref, p.status])).toEqual([["x", "conflict"]]);
    expect(server.punches.map((p) => p.ref)).toEqual(["y"]); // the server checks each punch, so the next still goes
    server.calls.length = 0;
    await syncQuick(U, { force: true });
    expect(server.calls).toEqual([]); // needs the person: not sent again automatically
    retryQuick(U, "x");
    server.refuse.delete("x");
    await syncQuick(U, { force: true });
    expect(punchQueue.list(U)).toEqual([]);
  });

  it("offline: nothing is attempted and nothing changes", async () => {
    const { punchQueue } = await import("@/lib/offline/quick-queue");
    const { syncQuick } = await import("@/lib/offline/quick-sync");
    net.onLine = false;
    punchQueue.add(U, P("in", "o"));
    const r = await syncQuick(U, { force: true });
    net.onLine = true;
    expect(r.offline).toBe(true);
    expect(server.calls).toEqual([]);
    expect(punchQueue.list(U)[0].attempts).toBe(0);
  });

  it("visit changes: a refusal holds back later changes of that visit only", async () => {
    const { visitQueue } = await import("@/lib/offline/quick-queue");
    const { syncQuick } = await import("@/lib/offline/quick-sync");
    visitQueue.add(U, "signed", { type: "work", text: "late note" });
    visitQueue.add(U, "signed", { type: "remove", id: "m1" });
    visitQueue.add(U, "open", { type: "work", text: "Replaced the valve" });
    await syncQuick(U);
    const left = visitQueue.list(U);
    expect(left.map((c) => [c.visit_id, c.type, c.status])).toEqual([
      ["signed", "work", "conflict"],
      ["signed", "remove", "pending"],
    ]);
    expect(server.calls).toEqual(["saveWorkDone", "saveWorkDone"]); // the signed visit's removal wasn't sent
  });

  it("a newer 'work done' replaces the one still waiting for the same visit", async () => {
    const { visitQueue } = await import("@/lib/offline/quick-queue");
    visitQueue.add(U, "v", { type: "work", text: "first" });
    visitQueue.add(U, "v", { type: "work", text: "first and more" });
    expect(visitQueue.list(U).map((c) => (c.type === "work" ? c.text : ""))).toEqual(["first and more"]);
  });

  it("the older per-visit queue moves into the person's list", async () => {
    mem.set("orion:visit-queue:old-visit", JSON.stringify([{ type: "action", action: "start", at: "2027-01-01T08:00:00Z", lat: null, lng: null, ref: "r1" }]));
    const { visitQueue } = await import("@/lib/offline/quick-queue");
    expect(visitQueue.list(U).map((c) => [c.visit_id, c.key])).toEqual([["old-visit", "r1"]]);
    expect(mem.has("orion:visit-queue:old-visit")).toBe(false);
  });

  it("each person's queue is their own", async () => {
    const { punchQueue } = await import("@/lib/offline/quick-queue");
    punchQueue.add("someone-else", P("in", "z"));
    expect(punchQueue.list(U)).toEqual([]);
  });
});

describe("Prompt 20 — rules", () => {
  it("waits longer after each failed try, up to 15 minutes", () => {
    expect([1, 2, 3, 4, 5, 6, 9].map(retryDelay)).toEqual([30_000, 60_000, 120_000, 240_000, 480_000, 900_000, 900_000]);
    expect(isDue({}, 5)).toBe(true);
    expect(isDue({ next_retry_at: 10 }, 5)).toBe(false);
  });
  it("errors are shown in safe, plain wording", () => {
    expect(safeError("TypeError: Failed to fetch")).toMatch(/weak or no signal/);
    expect(safeError('duplicate key value violates unique constraint "x"')).toMatch(/couldn't save it/);
    expect(safeError("SIGNED_OUT")).toMatch(/sign in again/);
    expect(safeError("You're already punched in (since 07:58 02/01)")).toBe("You're already punched in (since 07:58 02/01)");
    expect(safeError(undefined)).toBeUndefined();
  });
  it("conflicts: punches and visits that clash with what the server has", () => {
    expect(isConflict("punch", "A later punch is already saved — ask a manager to fix it")).toBe(true);
    expect(isConflict("punch", "This punch is more than a day old — ask a manager to add it")).toBe(true);
    expect(isConflict("visit", "This visit is signed and locked.")).toBe(true);
    expect(isConflict("daily", "anything")).toBe(false);
  });
  it("rows: states, photos apart from the record, discard wording", () => {
    const rows = toEntries({
      daily: [{ client_ref: "d", project_id: "p", project_name: "Valletta", work_date: "2027-01-02", created_at: 1, status: "pending", update_id: "u", photos: [{ uploaded: true }, { uploaded: false }], attempts: 1 }],
      materials: [{ client_ref: "m", project_name: "Mosta", items: [1, 2], created_at: 2, status: "failed", photos: [], last_error: "PGRST116 boom" }],
      punches: [{ client_ref: "p", kind: "in", client_time: "2027-01-02T07:00:00Z", status: "conflict", last_error: "You're already punched in" }],
      visits: [
        { key: "v1", visit_id: "v", title: "Visit · Work done", status: "conflict", created_at: 3 },
        { key: "v2", visit_id: "v", title: "Visit · Finish", created_at: 4 },
      ],
      progress: {},
      sending: new Set(),
    });
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(rows[0].state).toBe("attention"); // most urgent first
    expect(by.d).toMatchObject({ state: "waiting", recordSaved: true, photos: { done: 1, total: 2 }, href: "/projects/p/diary?date=2027-01-02#update-u" });
    expect(by.d.discardWarning).toMatch(/already saved\. 1 photo still on this device will be lost/);
    expect(by.m).toMatchObject({ state: "failed", error: expect.stringMatching(/couldn't save it/) });
    expect(by.p).toMatchObject({ state: "attention", href: "/attendance" });
    expect(by.p.discardWarning).toMatch(/will NOT be recorded/);
    expect(by.v2.state).toBe("blocked");
    expect(summarize(rows)).toMatchObject({ total: 5, attention: 2, failed: 1, problems: 3, waiting: 2 });
  });
});

describe("Prompt 20 — wiring", () => {
  it("/api/sync: same-site, signed in and active, a fixed list of the same checked server functions", () => {
    const r = src("src/app/api/sync/route.ts");
    expect(r).toMatch(/new URL\(origin\)\.host !== host\) return json\(\{ ok: false, error: "Not allowed" \}, 403\)/);
    expect(r).toMatch(/if \(!me\) return json\(\{ ok: false, error: "SIGNED_OUT" \}\)/);
    expect(r).toMatch(/me\.status !== "active"/);
    expect(r).toMatch(/op: z\.enum\(SYNC_OPS\)/);
    expect(r).not.toMatch(/createAdminClient/);
    expect(src("src/lib/offline/remote.ts")).toMatch(/signal: ctrl\.signal/);
  });
  it("punch and visit actions say SIGNED_OUT so the phone keeps the item", () => {
    expect(src("src/app/(app)/attendance/actions.ts")).toMatch(/if \(!\(await getCurrentProfile\(\)\)\) return fail\("SIGNED_OUT"\);\n  const me = await member\(\);/);
    expect(src("src/app/(app)/aftersales/visit-actions.ts").match(/if \(await signedOut\(\)\) return fail\("SIGNED_OUT"\)/g)).toHaveLength(4);
  });
  it("daily updates: records first, then photos; a connection problem waits on that item only", () => {
    const s = src("src/lib/offline/sync.ts");
    expect(s).toMatch(/for \(const phase of \["record", "uploads"\] as Phase\[\]\)/);
    expect(s).toMatch(/fresh\.next_retry_at = Date\.now\(\) \+ retryDelay\(fresh\.attempts\)/);
    expect(s).toMatch(/if \(\+\+networkFails >= 2\) break;/);
  });
  it("a finished job is never left marked as running", () => {
    for (const f of ["src/lib/offline/sync.ts", "src/lib/offline/quick-sync.ts"]) {
      const s = src(f);
      expect(s).toMatch(/if \(running\) return running;/);
      expect(s).toMatch(/await Promise\.resolve\(\);/);
      expect(s).toMatch(/if \(running === job\) running = null;/);
    }
  });
  it("a new punch waits behind punches already queued (order); offline notice doesn't block the punch", () => {
    const p = src("src/components/attendance/punch-panel.tsx");
    expect(p).toMatch(/if \(waitingPunches > 0\) return saveOffline\("queue"\);/);
    expect(p).toMatch(/if \(!navigator\.onLine\) store\(\(\) => localStorage\.setItem\(noticeKey\(userId\), "1"\), undefined\);/);
    expect(src("src/components/aftersales/visit-view.tsx")).toMatch(/const behind = visitQueue\.forVisit\(meId, visit\.id\)\.length > 0;/);
  });
  it("entry points: header/sidebar cloud, offline bar, Today strip, Profile card, sign-out warning", () => {
    expect(src("src/components/layout/mobile-header.tsx")).toMatch(/<SyncIndicator \/>/);
    expect(src("src/components/layout/sidebar.tsx")).toMatch(/<SyncIndicator className=/);
    expect(src("src/components/pwa/app-helpers.tsx")).toMatch(/<Link href="\/sync" data-offline-banner/);
    expect(src("src/app/(app)/layout.tsx")).toMatch(/<OutboxPanel compact \/>/);
    expect(src("src/app/(app)/profile/page.tsx")).toMatch(/<SyncProfileCard \/>/);
    expect(src("src/components/pwa/sign-out-button.tsx")).toMatch(/They stay on this device and send the next time you sign in here/);
    expect(src("src/app/(app)/sync/page.tsx")).toMatch(/await requireActiveProfile\(\);/);
  });
  it("punches are removed only when refused, after typing 'remove'", () => {
    const c = src("src/components/sync/sync-centre.tsx");
    expect(c).toMatch(/const canDiscard = e\.state !== "syncing" && \(e\.kind !== "punch" \|\| problem\);/);
    expect(c).toMatch(/typeToConfirm: e\.kind === "punch" \? "remove" : undefined/);
  });
  it("Today, tomorrow's schedule and the Sync Centre are saved for offline", () => {
    const a = src("src/components/pwa/app-helpers.tsx");
    expect(a).toMatch(/WARM_PAGES = \["\/home", "\/schedule", "\/my-tasks", "\/attendance", "\/daily-update", "\/sync"/);
    expect(src("public/sw.js")).toMatch(/data\.urls\.slice\(0, 8\)/);
  });
  it("What's new and Help", () => {
    expect(WHATS_NEW.some((e) => e.id === "2027-01-01-sync-centre")).toBe(true);
    const offline = HELP_TOPICS.find((t) => t.id === "offline")!;
    expect(offline.guides.map((g) => g.title)).toContain("Use the Sync Centre");
  });
});

describe("Prompt 20B — small fixes", () => {
  it("Search lists Sync Centre under Go to", async () => {
    const { paletteSections } = await import("@/lib/palette");
    expect(src("src/components/layout/search.tsx")).toMatch(/SYNC_DESTINATION = \{ href: "\/sync", label: "Sync Centre"/);
    const dest = [{ href: "/home", label: "Today" }, { href: "/sync", label: "Sync Centre", description: "What's saved on this device and waiting to send — offline sync" }];
    const go = paletteSections({ query: "sync centre", actions: [], destinations: dest, assigned: [], recent: [], results: [] }).find((s) => s.key === "nav")!;
    expect(go.items.map((i) => ("href" in i ? i.href : null))).toEqual(["/sync"]);
  });
  it("What's new date is the release date", () => {
    expect(WHATS_NEW.find((e) => e.id === "2027-01-01-sync-centre")!.date).toBe("2027-01-01");
  });
  it("device-neutral wording on every Sync Centre surface", () => {
    for (const f of ["src/components/sync/sync-centre.tsx", "src/app/(app)/sync/page.tsx", "src/components/work/sync-attention.tsx", "src/lib/offline/sync-model.ts", "src/components/pwa/sign-out-button.tsx"])
      expect(src(f)).not.toMatch(/this phone/);
    expect(src("src/components/sync/sync-centre.tsx")).toMatch(/Nothing sent from this device/);
  });
});
