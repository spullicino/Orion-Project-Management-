import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import { DATABASE_URL, PROJECTS, USERS, asUser, prepareDatabase } from "./db";

// Migration 0072: default "Working on it" orange → blue, "Stuck" red → amber; customised rows untouched.
beforeAll(async () => {
  await prepareDatabase();
});

/** Runs as the database owner inside a transaction that is always rolled back. */
async function asOwner(fn: (q: <T = Record<string, unknown>>(sql: string, p?: unknown[]) => Promise<T[]>) => Promise<void>) {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  try {
    await c.query("begin");
    await fn(async (sql, p) => (await c.query(sql, p)).rows);
  } finally {
    await c.query("rollback");
    await c.end();
  }
}

const P = PROJECTS.valletta;

describe("0072 task status colours", () => {
  it("new projects start with Working on it blue and Stuck amber (names, order, done flags unchanged)", async () => {
    await asOwner(async (q) => {
      const [{ id }] = await q<{ id: string }>("insert into public.projects (name) values ('Colour test') returning id");
      const rows = await q("select name, color, position, is_done from public.status_labels where project_id = $1 order by position", [id]);
      expect(rows).toEqual([
        { name: "Not started", color: "#94a3b8", position: 0, is_done: false },
        { name: "Working on it", color: "#3b82f6", position: 1, is_done: false },
        { name: "Stuck", color: "#f59e0b", position: 2, is_done: false },
        { name: "Done", color: "#22c55e", position: 3, is_done: true },
      ]);
    });
  });

  it("recolours only rows with the exact old default name AND colour; keeps customised ones", async () => {
    await asOwner(async (q) => {
      await q("delete from public.status_labels where project_id = $1 and position >= 10", [P]);
      const ins = async (name: string, color: string, position: number) =>
        (await q<{ id: string }>("insert into public.status_labels (project_id, name, color, position) values ($1, $2, $3, $4) returning id", [P, name, color, position]))[0].id;
      const ids = {
        oldWorking: await ins("Working on it", "#f59e0b", 10),
        oldStuck: await ins("Stuck", "#ef4444", 11),
        renamed: await ins("Working on it!", "#f59e0b", 12), // custom name, old colour
        recoloured: await ins("Stuck", "#7c3aed", 13), // old name, custom colour
        upper: await ins("Stuck", "#EF4444", 14), // not an exact match: left alone
        lower: await ins("stuck", "#ef4444", 15),
        other: await ins("On site", "#ef4444", 16),
      };
      const [{ n }] = await q<{ n: number }>("select app.recolour_default_task_statuses() as n");
      expect(n).toBeGreaterThanOrEqual(2);
      const color = async (id: string) => (await q<{ color: string }>("select color from public.status_labels where id = $1", [id]))[0].color;
      expect(await color(ids.oldWorking)).toBe("#3b82f6");
      expect(await color(ids.oldStuck)).toBe("#f59e0b");
      expect(await color(ids.renamed)).toBe("#f59e0b");
      expect(await color(ids.recoloured)).toBe("#7c3aed");
      expect(await color(ids.upper)).toBe("#EF4444");
      expect(await color(ids.lower)).toBe("#ef4444");
      expect(await color(ids.other)).toBe("#ef4444");
      // Names and positions never change.
      expect(await q("select name, position from public.status_labels where id = any($1) order by position", [[ids.oldWorking, ids.oldStuck]])).toEqual([
        { name: "Working on it", position: 10 },
        { name: "Stuck", position: 11 },
      ]);
      // Recorded for an exact undo; running it again changes nothing (Stuck is now amber, not red).
      expect(await q("select old_color, new_color from app.status_label_recolour_0072 where label_id = any($1) order by old_color", [[ids.oldWorking, ids.oldStuck]])).toEqual([
        { old_color: "#ef4444", new_color: "#f59e0b" },
        { old_color: "#f59e0b", new_color: "#3b82f6" },
      ]);
      const [{ n: again }] = await q<{ n: number }>("select app.recolour_default_task_statuses() as n");
      expect(again).toBe(0);
      expect(await color(ids.oldStuck)).toBe("#f59e0b");
    });
  });

  it("the rollback puts back exactly what was changed", async () => {
    await asOwner(async (q) => {
      const [{ id }] = await q<{ id: string }>("insert into public.status_labels (project_id, name, color, position) values ($1, 'Stuck', '#ef4444', 20) returning id", [P]);
      await q("select app.recolour_default_task_statuses()");
      const { readFileSync } = await import("node:fs");
      await q(readFileSync("supabase/rollbacks/20270122000072_task_status_colours.sql", "utf8"));
      expect((await q<{ color: string }>("select color from public.status_labels where id = $1", [id]))[0].color).toBe("#ef4444");
      const [{ id: p2 }] = await q<{ id: string }>("insert into public.projects (name) values ('After rollback') returning id");
      expect(await q("select name, color from public.status_labels where project_id = $1 and position in (1, 2) order by position", [p2])).toEqual([
        { name: "Working on it", color: "#f59e0b" },
        { name: "Stuck", color: "#ef4444" },
      ]);
    });
  });

  it("app users can't read the undo record or run the recolour", async () => {
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("select * from app.status_label_recolour_0072")).toMatch(/permission denied/);
      expect(await db.fails("select app.recolour_default_task_statuses()")).toMatch(/permission denied/);
    });
  });
});
