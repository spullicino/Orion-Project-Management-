import { beforeAll, describe, expect, it } from "vitest";
import { GROUPS, PROJECTS, TASKS, USERS, asUser, prepareDatabase, withSetup } from "./db";

beforeAll(async () => {
  await prepareDatabase();
});

const count = async (db: { query: (s: string, p?: unknown[]) => Promise<Record<string, unknown>[]> }, sql: string, p?: unknown[]) =>
  Number((await db.query(`select count(*)::int as n from (${sql}) x`, p))[0].n);

const insertTask = (projectId: string, groupId: string) =>
  `insert into public.tasks (project_id, group_id, title) values ('${projectId}', '${groupId}', 'RLS test task')`;

// ---------------------------------------------------------------------------
describe("anonymous visitors", () => {
  it("cannot read or write anything", async () => {
    await asUser(null, async (db) => {
      for (const t of ["profiles", "projects", "tasks", "daily_updates", "messages", "share_links", "clients"]) {
        expect(await db.fails(`select 1 from public.${t}`)).toMatch(/permission denied/);
      }
      expect(await db.fails("insert into public.projects (name) values ('x')")).toMatch(/permission denied/);
    });
  });
});

describe("table privileges", () => {
  it("signed-in users can query every app table (RLS then filters rows)", async () => {
    const tables = await (async () => {
      let names: string[] = [];
      await asUser(USERS.admin, async (db) => {
        names = (
          await db.query<{ tablename: string }>(
            "select tablename from pg_tables where schemaname = 'public' and tablename not in ('rate_limits', 'push_outbox', 'job_secrets', 'user_activity', 'audit_log', 'deleted_tasks', 'as_mail_settings', 'quote_responses', 'quote_response_codes', 'quote_contracts', 'quote_contract_changes', 'quote_contract_milestones', 'quote_material_drafts') order by 1",
          )
        ).map((r) => r.tablename);
      });
      return names;
    })();
    expect(tables.length).toBeGreaterThan(20);
    await asUser(USERS.tech1, async (db) => {
      for (const t of tables) expect(await db.fails(`select 1 from public.${t} limit 1`), t).toBeNull();
      expect(await db.fails("select 1 from public.rate_limits")).toMatch(/permission denied/);
      // 0082: clients' answers and their codes are read only through server functions.
      expect(await db.fails("select 1 from public.quote_responses")).toMatch(/permission denied/);
      expect(await db.fails("select 1 from public.quote_response_codes")).toMatch(/permission denied/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("pending (unapproved) users", () => {
  it("see only their own profile and no projects, chats or settings", async () => {
    await asUser(USERS.pending, async (db) => {
      const profiles = await db.query<{ id: string }>("select id from public.profiles");
      expect(profiles.map((p) => p.id)).toEqual([USERS.pending]);
      expect(await count(db, "select 1 from public.projects")).toBe(0);
      expect(await count(db, "select 1 from public.channels")).toBe(0);
      expect(await count(db, "select 1 from public.app_settings")).toBe(0);
    });
  });

  it("cannot approve themselves or change their level", async () => {
    await asUser(USERS.pending, async (db) => {
      expect(await db.fails(`update public.profiles set status = 'active' where id = '${USERS.pending}'`)).toMatch(
        /Only an administrator/,
      );
      expect(await db.fails(`update public.profiles set role = 'admin' where id = '${USERS.pending}'`)).toMatch(
        /Only an administrator/,
      );
    });
  });

  it("can still edit their own name", async () => {
    await asUser(USERS.pending, async (db) => {
      await db.query(`update public.profiles set first_name = 'Paulina' where id = '${USERS.pending}'`);
      const [p] = await db.query<{ first_name: string }>("select first_name from public.profiles");
      expect(p.first_name).toBe("Paulina");
    });
  });
});

// ---------------------------------------------------------------------------
describe("names set by an administrator", () => {
  it("an admin can fill in another person's first name and surname", async () => {
    await asUser(USERS.admin, async (db) => {
      const rows = await db.query(`update public.profiles set first_name = 'Sunny', last_name = 'Lakha' where id = '${USERS.tech2}' returning first_name, last_name`);
      expect(rows).toEqual([{ first_name: "Sunny", last_name: "Lakha" }]);
    });
  });

  it("a manager cannot change someone else's name (row is invisible to update)", async () => {
    await asUser(USERS.manager, async (db) => {
      expect(await db.query(`update public.profiles set first_name = 'X' where id = '${USERS.tech1}' returning id`)).toHaveLength(0);
    });
  });

  it("a technician cannot change someone else's name", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.query(`update public.profiles set first_name = 'X' where id = '${USERS.tech2}' returning id`)).toHaveLength(0);
    });
  });
});

// ---------------------------------------------------------------------------
describe("user levels & approval", () => {
  it("a technician cannot promote themselves", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(`update public.profiles set role = 'manager' where id = '${USERS.tech1}'`)).toMatch(
        /Only an administrator/,
      );
    });
  });

  it("a manager cannot change another user's level (row is invisible to update)", async () => {
    await asUser(USERS.manager, async (db) => {
      const rows = await db.query(`update public.profiles set role = 'admin' where id = '${USERS.tech1}' returning id`);
      expect(rows).toHaveLength(0);
    });
  });

  it("a manager cannot see pending users", async () => {
    await asUser(USERS.manager, async (db) => {
      expect(await count(db, `select 1 from public.profiles where id = '${USERS.pending}'`)).toBe(0);
    });
  });

  it("an admin can approve a pending user and set their level", async () => {
    await asUser(USERS.admin, async (db) => {
      const rows = await db.query<{ status: string; role: string; approved_by: string }>(
        `update public.profiles set status = 'active', role = 'technician'
         where id = '${USERS.pending}' returning status, role, approved_by`,
      );
      expect(rows[0]).toMatchObject({ status: "active", role: "technician", approved_by: USERS.admin });
    });
  });

  it("an admin cannot remove their own admin access", async () => {
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails(`update public.profiles set role = 'manager' where id = '${USERS.admin}'`)).toMatch(
        /cannot remove your own/,
      );
    });
  });

  it("only admins can see invites or change settings", async () => {
    await asUser(USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.invites")).toBe(0);
      expect(await db.fails("insert into public.invites (email, role) values ('x@y.com', 'manager')")).toMatch(
        /row-level security/,
      );
      const upd = await db.query("update public.app_settings set basic_can_post_chat = true returning id");
      expect(upd).toHaveLength(0);
    });
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("insert into public.invites (email, role) values ('x@y.com', 'manager')")).toBeNull();
    });
  });

  it("an invited email is auto-approved at the invited level on sign-up", async () => {
    await withSetup(
      `insert into public.invites (email, role, invited_by) values ('new.tech@orion.test', 'technician', '${USERS.admin}');
       insert into auth.users (id, email, raw_user_meta_data)
       values ('00000000-0000-4000-8000-0000000000aa', 'New.Tech@orion.test', '{"full_name":"Nina Tech Galea"}');`,
      USERS.admin,
      async (db) => {
        const [p] = await db.query<{ role: string; status: string; first_name: string; last_name: string }>(
          "select role, status, first_name, last_name from public.profiles where id = '00000000-0000-4000-8000-0000000000aa'",
        );
        expect(p).toMatchObject({ role: "technician", status: "active", first_name: "Nina", last_name: "Tech Galea" });
        const [inv] = await db.query<{ accepted_at: string | null }>(
          "select accepted_at from public.invites where email = 'new.tech@orion.test'",
        );
        expect(inv.accepted_at).not.toBeNull();
      },
    );
  });

  it("a deactivated user loses access to everything", async () => {
    await withSetup(`update public.profiles set status = 'deactivated' where id = '${USERS.tech1}'`, USERS.tech1, async (db) => {
      expect(await count(db, "select 1 from public.projects")).toBe(0);
      expect(await count(db, "select 1 from public.tasks")).toBe(0);
      expect(await db.fails(insertTask(PROJECTS.valletta, GROUPS.vallettaInProgress))).toMatch(/row-level security/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("project visibility", () => {
  it("managers and admins see every project", async () => {
    for (const u of [USERS.admin, USERS.manager]) {
      await asUser(u, async (db) => {
        expect(await count(db, "select 1 from public.projects")).toBe(2);
      });
    }
  });

  it("a technician cannot read a project they are not assigned to", async () => {
    await asUser(USERS.tech1, async (db) => {
      const projects = await db.query<{ id: string }>("select id from public.projects");
      expect(projects.map((p) => p.id)).toEqual([PROJECTS.valletta]);
      expect(await count(db, `select 1 from public.tasks where project_id = '${PROJECTS.mosta}'`)).toBe(0);
      expect(await count(db, `select 1 from public.daily_updates where project_id = '${PROJECTS.mosta}'`)).toBe(0);
      expect(await count(db, `select 1 from public.channels where project_id = '${PROJECTS.mosta}'`)).toBe(0);
    });
    await asUser(USERS.tech2, async (db) => {
      const projects = await db.query<{ id: string }>("select id from public.projects");
      expect(projects.map((p) => p.id)).toEqual([PROJECTS.mosta]);
    });
  });

  it("a basic user sees only assigned projects", async () => {
    await asUser(USERS.basic, async (db) => {
      const projects = await db.query<{ id: string }>("select id from public.projects");
      expect(projects.map((p) => p.id)).toEqual([PROJECTS.valletta]);
    });
  });
});

// ---------------------------------------------------------------------------
describe("project & task writes", () => {
  it("technicians and basic users cannot create projects; managers can", async () => {
    for (const u of [USERS.tech1, USERS.basic]) {
      await asUser(u, async (db) => {
        expect(await db.fails("insert into public.projects (name) values ('Nope')")).toMatch(/row-level security/);
      });
    }
    await asUser(USERS.manager, async (db) => {
      const [p] = await db.query<{ id: string }>("insert into public.projects (name) values ('New one') returning id");
      // Trigger: default labels, project channel, creator membership
      expect(await count(db, `select 1 from public.status_labels where project_id = '${p.id}'`)).toBe(4);
      expect(await count(db, `select 1 from public.channels where project_id = '${p.id}'`)).toBe(1);
      expect(await count(db, `select 1 from public.project_members where project_id = '${p.id}'`)).toBe(1);
    });
  });

  it("only admins can delete projects", async () => {
    await asUser(USERS.manager, async (db) => {
      expect(await db.query(`delete from public.projects where id = '${PROJECTS.mosta}' returning id`)).toHaveLength(0);
    });
    await asUser(USERS.admin, async (db) => {
      expect(await db.query(`delete from public.projects where id = '${PROJECTS.mosta}' returning id`)).toHaveLength(1);
    });
  });

  it("a technician sees their project's tasks and comments on them, but doesn't change them (0047)", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await count(db, `select 1 from public.tasks where id = '${TASKS.vallettaPartitions}'`)).toBe(1);
      expect(await db.fails(insertTask(PROJECTS.valletta, GROUPS.vallettaInProgress))).toMatch(/row-level security/);
      expect(await db.query(`update public.tasks set progress = 70 where id = '${TASKS.vallettaPartitions}' returning id`)).toHaveLength(0);
      expect(await db.fails(`insert into public.task_checklist_items (task_id, title) values ('${TASKS.vallettaPartitions}', 'x')`)).toMatch(/row-level security/);
      expect(await db.fails(`insert into public.attachments (task_id, storage_path, file_name, uploaded_by) values ('${TASKS.vallettaPartitions}', 'x', 'x.pdf', '${USERS.tech1}')`)).toMatch(/row-level security/);
      expect(await db.fails(`insert into public.comments (task_id, author_id, body) values ('${TASKS.vallettaPartitions}', '${USERS.tech1}', 'Done the first coat')`)).toBeNull();
      // Their other work on the project is unchanged.
      expect(await db.fails(`insert into public.daily_updates (project_id, author_id, work_done) values ('${PROJECTS.valletta}', '${USERS.tech1}', 'x')`)).toBeNull();
    });
    await asUser(USERS.manager, async (db) => {
      expect(await db.fails(insertTask(PROJECTS.valletta, GROUPS.vallettaInProgress))).toBeNull();
      expect(await db.query(`update public.tasks set progress = 70 where id = '${TASKS.vallettaPartitions}' returning id`)).toHaveLength(1);
    });
  });

  it("a technician cannot delete tasks", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.query(`delete from public.tasks where id = '${TASKS.vallettaPartitions}' returning id`)).toHaveLength(0);
    });
  });

  it("basic users cannot write anything on their project", async () => {
    await asUser(USERS.basic, async (db) => {
      expect(await db.fails(insertTask(PROJECTS.valletta, GROUPS.vallettaInProgress))).toMatch(/row-level security/);
      expect(await db.query(`update public.tasks set progress = 5 where id = '${TASKS.vallettaPartitions}' returning id`)).toHaveLength(0);
      expect(
        await db.fails(`insert into public.comments (task_id, author_id, body) values ('${TASKS.vallettaPartitions}', '${USERS.basic}', 'hi')`),
      ).toMatch(/row-level security/);
      expect(
        await db.fails(`insert into public.daily_updates (project_id, author_id, work_done) values ('${PROJECTS.valletta}', '${USERS.basic}', 'x')`),
      ).toMatch(/row-level security/);
    });
  });

  it("technicians don't assign anyone, not even themselves (0047)", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(
        await db.fails(`insert into public.task_assignees (task_id, user_id) values ('${TASKS.vallettaPartitions}', '${USERS.basic}')`),
      ).toMatch(/row-level security/);
      // tech1 is assigned to partitions and can't take themselves off.
      expect(await db.query(`delete from public.task_assignees where task_id = '${TASKS.vallettaPartitions}' and user_id = '${USERS.tech1}' returning task_id`)).toHaveLength(0);
    });
  });

  it("technicians cannot add project members or create share links", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(
        await db.fails(`insert into public.project_members (project_id, user_id) values ('${PROJECTS.valletta}', '${USERS.tech2}')`),
      ).toMatch(/row-level security/);
      expect(await db.fails(`insert into public.share_links (project_id) values ('${PROJECTS.valletta}')`)).toMatch(
        /row-level security/,
      );
      expect(await count(db, "select 1 from public.share_links")).toBe(0);
    });
  });

  it("task changes are recorded in the activity log with the actor", async () => {
    await asUser(USERS.manager, async (db) => {
      await db.query(`update public.tasks set progress = 75 where id = '${TASKS.vallettaPartitions}'`);
      const [log] = await db.query<{ actor_id: string; changes: Record<string, unknown> }>(
        `select actor_id, changes from public.activity_log where task_id = '${TASKS.vallettaPartitions}' order by id desc limit 1`,
      );
      expect(log.actor_id).toBe(USERS.manager);
      expect(log.changes).toEqual({ progress: [60, 75] });
      expect(await db.fails(`insert into public.activity_log (project_id, action) values ('${PROJECTS.valletta}', 'fake')`)).toMatch(
        /row-level security/,
      );
    });
  });
});

// ---------------------------------------------------------------------------
describe("material requests made from a daily update (0073)", () => {
  const upd = "75000000-0000-4000-8000-000000000001";
  const req = "75000000-0000-4000-8000-0000000000a1";
  const asTech1 = `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true);`;
  const post = `${asTech1} insert into public.daily_updates (id, project_id, author_id, work_done) values ('${upd}', '${PROJECTS.valletta}', '${USERS.tech1}', 'Second fix'); reset role;`;
  const fromDaily = (id = req, update = upd, project: string = PROJECTS.valletta) =>
    `select public.create_material_request_for_daily('${id}', '${project}', '${update}', public.malta_today() + 2, false, '',
      '[{"name":"Cable, Twin & Earth 2.5mm 100m roll","quantity":2,"unit":"roll"}]'::jsonb) as v`;

  it("the author's update creates a normal request #N, linked to the update; repeating it doesn't duplicate", async () => {
    await withSetup(post, USERS.tech1, async (db) => {
      const [{ v }] = await db.query<{ v: { number: number; daily_update_id: string } }>(fromDaily());
      expect(v).toMatchObject({ number: 1, daily_update_id: upd });
      await db.query(fromDaily()); // offline retry
      expect(await count(db, `select 1 from public.material_requests where daily_update_id = '${upd}'`)).toBe(1);
      expect(await count(db, `select 1 from public.material_request_items where request_id = '${req}' and unit = 'roll'`)).toBe(1);
    });
    // Others on the project see the link; the update can be found from the request.
    await withSetup(`${post} ${asTech1} ${fromDaily()}; reset role;`, USERS.manager, async (db) => {
      expect(await count(db, `select 1 from public.material_requests r join public.daily_updates d on d.id = r.daily_update_id where r.id = '${req}'`)).toBe(1);
    });
  });

  it("can't be linked to someone else's update, or an update on another project", async () => {
    await withSetup(post, USERS.basic, async (db) => {
      // basic can't request at all (as before)
      expect(await db.fails(fromDaily())).toMatch(/row-level security/);
    });
    const tech2Post = `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.tech2}","role":"authenticated"}', true);
      insert into public.daily_updates (id, project_id, author_id, work_done) values ('75000000-0000-4000-8000-000000000002', '${PROJECTS.mosta}', '${USERS.tech2}', 'Mosta'); reset role;`;
    await withSetup(`${post} ${tech2Post}`, USERS.tech1, async (db) => {
      // tech1's request on Valletta pointing at tech2's Mosta update
      expect(await db.fails(fromDaily(req, "75000000-0000-4000-8000-000000000002"))).toMatch(/same project|row-level security/);
      // nor can an existing request be re-pointed at it
      await db.query(fromDaily());
      expect(await db.fails(`update public.material_requests set daily_update_id = '75000000-0000-4000-8000-000000000002' where id = '${req}'`)).toMatch(/same project/);
    });
  });

  it("deleting the update keeps the request and only clears the link; ordinary requests are unchanged", async () => {
    await withSetup(`${post} ${asTech1} ${fromDaily()}; reset role;`, USERS.manager, async (db) => {
      await db.query(`delete from public.daily_updates where id = '${upd}'`);
      const rows = await db.query<{ daily_update_id: string | null }>(`select daily_update_id from public.material_requests where id = '${req}'`);
      expect(rows).toEqual([{ daily_update_id: null }]);
    });
    await asUser(USERS.tech1, async (db) => {
      await db.query(`select public.create_material_request('${req}', '${PROJECTS.valletta}', null, false, '', '[{"name":"Screws","quantity":1,"unit":"box"}]'::jsonb)`);
      expect(await db.query(`select daily_update_id from public.material_requests where id = '${req}'`)).toEqual([{ daily_update_id: null }]);
    });
  });
});

describe("daily updates", () => {
  it("a technician posts only on assigned projects and only as themselves", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(
        await db.fails(`insert into public.daily_updates (project_id, author_id, work_done) values ('${PROJECTS.valletta}', '${USERS.tech1}', 'ok')`),
      ).toBeNull();
      expect(
        await db.fails(`insert into public.daily_updates (project_id, author_id, work_done) values ('${PROJECTS.mosta}', '${USERS.tech1}', 'no')`),
      ).toMatch(/row-level security/);
      expect(
        await db.fails(`insert into public.daily_updates (project_id, author_id, work_done) values ('${PROJECTS.valletta}', '${USERS.basic}', 'spoof')`),
      ).toMatch(/row-level security/);
    });
  });

  it("authors can edit their own update for 24 hours only", async () => {
    await withSetup(
      `update public.daily_updates set created_at = now() - interval '2 days'
       where author_id = '${USERS.tech1}' and work_date < public.malta_today()`,
      USERS.tech1,
      async (db) => {
        const fresh = await db.query(
          `update public.daily_updates set hours = 6 where author_id = '${USERS.tech1}' and work_date = public.malta_today() returning id`,
        );
        expect(fresh).toHaveLength(1);
        const old = await db.query(
          `update public.daily_updates set hours = 6 where author_id = '${USERS.tech1}' and work_date < public.malta_today() returning id`,
        );
        expect(old).toHaveLength(0);
      },
    );
  });
});

// ---------------------------------------------------------------------------
describe("chats", () => {
  const projectChannel = (p: string) => `(select id from public.channels where project_id = '${p}')`;
  const post = (channelSql: string, author: string) =>
    `insert into public.messages (channel_id, author_id, body) values (${channelSql}, '${author}', 'hello')`;

  it("technicians cannot see the management channel; managers can", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await count(db, "select 1 from public.channels where type = 'management'")).toBe(0);
    });
    await asUser(USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.channels where type = 'management'")).toBe(1);
      expect(await db.fails(post("(select id from public.channels where type = 'management')", USERS.manager))).toBeNull();
    });
  });

  it("everyone reads General; only managers+ post there", async () => {
    await asUser(USERS.basic, async (db) => {
      expect(await count(db, "select 1 from public.messages m join public.channels c on c.id = m.channel_id where c.type = 'general'")).toBe(1);
    });
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(post("(select id from public.channels where type = 'general')", USERS.tech1))).toMatch(
        /row-level security/,
      );
    });
  });

  it("project members can post in the project chat; other technicians cannot even read it", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(post(projectChannel(PROJECTS.valletta), USERS.tech1))).toBeNull();
    });
    await asUser(USERS.tech2, async (db) => {
      expect(await count(db, `select 1 from public.messages where channel_id = ${projectChannel(PROJECTS.valletta)}`)).toBe(0);
    });
  });

  it("basic users read the project chat but cannot post unless the admin setting allows it", async () => {
    await asUser(USERS.basic, async (db) => {
      expect(await count(db, `select 1 from public.messages where channel_id = ${projectChannel(PROJECTS.valletta)}`)).toBe(1);
      expect(await db.fails(post(projectChannel(PROJECTS.valletta), USERS.basic))).toMatch(/row-level security/);
    });
    await withSetup("update public.app_settings set basic_can_post_chat = true", USERS.basic, async (db) => {
      expect(await db.fails(post(projectChannel(PROJECTS.valletta), USERS.basic))).toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------
describe("notifications & server-only functions", () => {
  it("users only see their own notifications and cannot create them", async () => {
    await withSetup(
      `insert into public.notifications (user_id, type, title) values ('${USERS.tech2}', 'mention', 'for tech2')`,
      USERS.tech1,
      async (db) => {
        expect(await count(db, "select 1 from public.notifications")).toBe(0);
        expect(
          await db.fails(`insert into public.notifications (user_id, type, title) values ('${USERS.tech1}', 'x', 'y')`),
        ).toMatch(/row-level security/);
      },
    );
  });

  it("the daily email summary goes to everyone unless they switched it off", async () => {
    const setup = `
      insert into public.notification_preferences (user_id, email_digest) values ('${USERS.tech2}', false)
        on conflict (user_id) do update set email_digest = false;
      delete from public.notification_preferences where user_id = '${USERS.tech1}';
      create temp table digest_out as select jsonb_array_elements(public.get_digest_recipients()) ->> 'user_id' as id;
      grant select on digest_out to authenticated;`;
    await withSetup(setup, USERS.tech1, async (db) => {
      const ids = (await db.query<{ id: string }>("select id from digest_out")).map((r) => r.id);
      expect(ids).toContain(USERS.tech1);
      expect(ids).not.toContain(USERS.tech2);
    });
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("select public.get_digest_recipients()")).toMatch(/permission denied/);
    });
  });

  it("the rate limiter cannot be called from the browser", async () => {
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("select public.check_rate_limit('k', 1, 60)")).toMatch(/permission denied/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("storage", () => {
  const upload = (bucket: string, name: string, owner: string) =>
    `insert into storage.objects (bucket_id, name, owner_id) values ('${bucket}', '${name}', '${owner}')`;

  it("technicians upload project files only to their own projects", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(upload("project-files", `${PROJECTS.valletta}/daily/x/a.jpg`, USERS.tech1))).toBeNull();
      expect(await db.fails(upload("project-files", `${PROJECTS.mosta}/daily/x/a.jpg`, USERS.tech1))).toMatch(
        /row-level security/,
      );
      expect(await db.fails(upload("project-files", `not-a-uuid/a.jpg`, USERS.tech1))).toMatch(/row-level security/);
    });
  });

  it("basic users cannot upload project files", async () => {
    await asUser(USERS.basic, async (db) => {
      expect(await db.fails(upload("project-files", `${PROJECTS.valletta}/daily/x/a.jpg`, USERS.basic))).toMatch(
        /row-level security/,
      );
    });
  });

  it("users can only write avatars into their own folder", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(upload("avatars", `${USERS.tech1}/me.jpg`, USERS.tech1))).toBeNull();
      expect(await db.fails(upload("avatars", `${USERS.tech2}/me.jpg`, USERS.tech1))).toMatch(/row-level security/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("phase 2: board, My Tasks and templates functions", () => {
  type Row = Record<string, unknown>;
  const one = async (db: { query: (s: string) => Promise<Row[]> }, sql: string) => (await db.query(sql))[0];

  it("get_project_board returns the board only to people who can see the project", async () => {
    await asUser(USERS.tech1, async (db) => {
      const r = await one(db, `select public.get_project_board('${PROJECTS.valletta}') as b`);
      const b = r.b as { tasks: { assignees: string[]; blocked_by: string[] }[]; groups: unknown[]; labels: unknown[]; members: unknown[] };
      expect(b.groups).toHaveLength(3);
      expect(b.labels).toHaveLength(4);
      expect(b.tasks).toHaveLength(6);
      expect(b.members.length).toBeGreaterThanOrEqual(3);
      expect(b.tasks.some((t) => t.blocked_by.length > 0)).toBe(true);
      expect((await one(db, `select public.get_project_board('${PROJECTS.mosta}') as b`)).b).toBeNull();
    });
  });

  it("get_task_detail hides tasks from other projects", async () => {
    await asUser(USERS.tech2, async (db) => {
      expect((await one(db, `select public.get_task_detail('${TASKS.vallettaPartitions}') as d`)).d).toBeNull();
      const d = (await one(db, `select public.get_task_detail('${TASKS.mostaRails}') as d`)).d as { task: { title: string } };
      expect(d.task.title).toBe("Mounting rails");
    });
  });

  it("get_my_tasks returns only my own assignments", async () => {
    await asUser(USERS.tech1, async (db) => {
      const tasks = (await one(db, "select public.get_my_tasks() as t")).t as { project_id: string }[];
      expect(tasks).toHaveLength(3);
      expect(tasks.every((t) => t.project_id === PROJECTS.valletta)).toBe(true);
    });
    await asUser(USERS.basic, async (db) => {
      expect((await one(db, "select public.get_my_tasks() as t")).t).toEqual([]);
    });
  });

  it("list_projects follows project visibility", async () => {
    await asUser(USERS.manager, async (db) => {
      expect(((await one(db, "select public.list_projects() as p")).p as unknown[]).length).toBe(2);
    });
    await asUser(USERS.basic, async (db) => {
      const p = (await one(db, "select public.list_projects() as p")).p as { id: string; task_count: number }[];
      expect(p.map((x) => x.id)).toEqual([PROJECTS.valletta]);
      expect(p[0].task_count).toBe(6);
    });
  });

  it("only managers can duplicate a project; the copy keeps structure, not people or progress", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(`select public.duplicate_project('${PROJECTS.valletta}', 'Copy')`)).toMatch(/Only managers/);
    });
    await asUser(USERS.manager, async (db) => {
      const { id } = (await one(db, `select public.duplicate_project('${PROJECTS.valletta}', 'Template', true, public.malta_today() + 7) as id`)) as { id: string };
      const b = (await one(db, `select public.get_project_board('${id}') as b`)).b as {
        project: { is_template: boolean; start_date: string };
        groups: unknown[];
        labels: unknown[];
        tasks: { progress: number; blocked_by: string[]; assignees: string[]; checklist_total: number }[];
      };
      expect(b.project.is_template).toBe(true);
      expect(b.groups).toHaveLength(3);
      expect(b.labels).toHaveLength(4);
      expect(b.tasks).toHaveLength(6);
      expect(b.tasks.every((t) => t.progress === 0 && t.assignees.length === 0)).toBe(true);
      expect(b.tasks.filter((t) => t.blocked_by.length > 0)).toHaveLength(2);
      expect(b.tasks.reduce((n, t) => n + Number(t.checklist_total), 0)).toBe(3);
      // Templates get no chat channel and don't show up in the normal project list.
      expect(await count(db, `select 1 from public.channels where project_id = '${id}'`)).toBe(0);
      expect(((await one(db, "select public.list_projects() as p")).p as unknown[]).length).toBe(2);
      expect(((await one(db, "select public.list_projects(false, true) as p")).p as unknown[]).length).toBe(1);
    });
  });

  it("anonymous visitors cannot call the board functions", async () => {
    await asUser(null, async (db) => {
      expect(await db.fails(`select public.get_project_board('${PROJECTS.valletta}')`)).toMatch(/permission denied/);
      expect(await db.fails("select public.get_my_tasks()")).toMatch(/permission denied/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("phase 3: client share links", () => {
  const create = (extra = "") =>
    `insert into public.share_links (project_id, token${extra ? ", " + extra.split("=")[0] : ""})
     values ('${PROJECTS.valletta}', repeat('a', 48)${extra ? ", " + extra.split("=")[1] : ""});`;
  type Shared = { project: { name: string }; tasks: { owners: string[]; title: string }[]; milestones: unknown[] } | null;
  const fetchShared = async (db: { query: (s: string) => Promise<Record<string, unknown>[]> }, token = "a".repeat(48)) =>
    (await db.query(`select public.get_shared_project('${token}') as s`))[0].s as Shared;

  it("a valid link shows the project to a visitor with no login, without owners by default", async () => {
    await withSetup(create(), USERS.admin, async (db) => {
      await db.query("reset role");
      await db.query("set local role anon");
      await db.query("select set_config('request.jwt.claims', '{\"role\":\"anon\"}', true)");
      const s = await fetchShared(db);
      expect(s?.project.name).toBe("Valletta Office Fit-out");
      expect(s?.tasks).toHaveLength(6);
      expect(s?.milestones).toHaveLength(2);
      expect(s?.tasks.every((t) => t.owners.length === 0)).toBe(true);
      expect(JSON.stringify(s)).not.toMatch(/internal_notes|description|email/);
      // …but cannot read the tables themselves
      expect(await db.fails("select * from public.share_links")).toMatch(/permission denied/);
      expect(await db.fails("select * from public.tasks")).toMatch(/permission denied/);
    });
  });

  it("owners are included only when the link allows it", async () => {
    await withSetup(create("hide_owners=false"), USERS.admin, async (db) => {
      const s = await fetchShared(db);
      expect(s?.tasks.find((t) => t.title === "Partition walls")?.owners).toEqual(["Tina Camilleri"]);
    });
  });

  it("revoked, expired and unknown links show nothing", async () => {
    await withSetup(create("revoked_at=now()"), USERS.admin, async (db) => {
      expect(await fetchShared(db)).toBeNull();
    });
    await withSetup(create("expires_at=now() - interval '1 day'"), USERS.admin, async (db) => {
      expect(await fetchShared(db)).toBeNull();
    });
    await withSetup(create(), USERS.admin, async (db) => {
      expect(await fetchShared(db, "b".repeat(48))).toBeNull();
      expect(await fetchShared(db, "short")).toBeNull();
    });
  });

  it("only managers can create share links or milestones", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(`insert into public.milestones (project_id, title, date) values ('${PROJECTS.valletta}', 'X', public.malta_today())`)).toMatch(/row-level security/);
    });
    await asUser(USERS.manager, async (db) => {
      expect(await db.fails(`insert into public.milestones (project_id, title, date) values ('${PROJECTS.valletta}', 'X', public.malta_today())`)).toBeNull();
      expect(await db.fails(`insert into public.share_links (project_id) values ('${PROJECTS.valletta}')`)).toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------
describe("phase 4: daily diary feed, gallery and status", () => {
  type Row = Record<string, unknown>;
  const val = async (db: { query: (s: string) => Promise<Row[]> }, sql: string) => (await db.query(`select ${sql} as v`))[0].v;

  it("the feed only contains updates from projects the user can see", async () => {
    await asUser(USERS.tech1, async (db) => {
      const feed = (await val(db, "public.get_daily_feed()")) as { project_id: string; author: { first_name: string } }[];
      expect(feed.length).toBe(2);
      expect(feed.every((u) => u.project_id === PROJECTS.valletta)).toBe(true);
      expect(feed[0].author.first_name).toBe("Tina");
    });
    await asUser(USERS.manager, async (db) => {
      expect(((await val(db, "public.get_daily_feed()")) as unknown[]).length).toBe(3);
      expect(((await val(db, `public.get_daily_feed(p_project => '${PROJECTS.mosta}')`)) as unknown[]).length).toBe(1);
    });
  });

  it("the feed pages without repeating or skipping updates", async () => {
    await asUser(USERS.manager, async (db) => {
      const page1 = (await val(db, "public.get_daily_feed(p_limit => 2)")) as { id: string; work_date: string; created_at: string }[];
      const last = page1[page1.length - 1];
      const page2 = (await val(db, `public.get_daily_feed(p_limit => 2, p_before_date => '${last.work_date}', p_before_created => '${last.created_at}')`)) as { id: string }[];
      expect(page1).toHaveLength(2);
      expect(page2).toHaveLength(1);
      expect(new Set([...page1, ...page2].map((u) => u.id)).size).toBe(3);
    });
  });

  it("only managers get the who-has-posted overview", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await val(db, "public.get_daily_status(public.malta_today())")).toBeNull();
    });
    await asUser(USERS.manager, async (db) => {
      const s = (await val(db, "public.get_daily_status(public.malta_today())")) as { project: { name: string }; people: { first_name: string; posted: boolean }[] }[];
      const valletta = s.find((p) => p.project.name === "Valletta Office Fit-out")!;
      expect(valletta.people).toEqual([expect.objectContaining({ first_name: "Tina", posted: true })]);
      const yesterday = (await val(db, "public.get_daily_status(public.malta_today() - 3)")) as typeof s;
      expect(yesterday.find((p) => p.project.name === "Mosta Solar Installation")!.people[0].posted).toBe(false);
    });
  });

  it("people can only post updates for projects they work on", async () => {
    await asUser(USERS.tech2, async (db) => {
      expect(((await val(db, "public.get_postable_projects()")) as { name: string }[]).map((p) => p.name)).toEqual(["Mosta Solar Installation"]);
    });
    await asUser(USERS.basic, async (db) => {
      expect(await val(db, "public.get_postable_projects()")).toEqual([]);
    });
    await asUser(USERS.manager, async (db) => {
      expect(((await val(db, "public.get_postable_projects()")) as unknown[]).length).toBe(2);
    });
  });

  it("photos: gallery follows project access, and only the author (24h) or a manager can add them", async () => {
    await withSetup(
      `insert into public.daily_update_photos (daily_update_id, project_id, storage_path, uploaded_by)
       select id, project_id, project_id || '/daily/' || id || '/p1.jpg', author_id from public.daily_updates
       where author_id = '${USERS.tech1}' and work_date = public.malta_today();
       create temp table t_update as select id, project_id from public.daily_updates where author_id = '${USERS.tech1}' and work_date = public.malta_today();
       grant select on t_update to authenticated;`,
      USERS.tech2,
      async (db) => {
        expect(await val(db, `public.get_project_photos('${PROJECTS.valletta}')`)).toEqual([]);
        // tech2 cannot attach a photo to tech1's update
        expect(
          await db.fails(`insert into public.daily_update_photos (daily_update_id, project_id, storage_path, uploaded_by)
            select id, project_id, 'x/y.jpg', '${USERS.tech2}' from t_update`),
        ).toMatch(/row-level security/);
      },
    );
  });
});

// ---------------------------------------------------------------------------
describe("phase 5: chat", () => {
  type Row = Record<string, unknown>;
  const val = async (db: { query: (s: string) => Promise<Row[]> }, sql: string) => (await db.query(`select ${sql} as v`))[0].v;
  type Channel = { id: string; type: string; name: string; unread: number; can_post: boolean };
  const channels = async (db: { query: (s: string) => Promise<Row[]> }) => (await val(db, "public.list_my_channels()")) as Channel[];

  it("everyone sees the channels they're allowed to, with the right 'can post' flag", async () => {
    await asUser(USERS.tech1, async (db) => {
      const c = await channels(db);
      expect(c.map((x) => x.type).sort()).toEqual(["general", "project"]);
      expect(c.find((x) => x.type === "general")!.can_post).toBe(false);
      expect(c.find((x) => x.type === "project")!.can_post).toBe(true);
    });
    await asUser(USERS.basic, async (db) => {
      const c = await channels(db);
      expect(c.find((x) => x.type === "project")!.can_post).toBe(false);
    });
    await asUser(USERS.manager, async (db) => {
      expect((await channels(db)).map((x) => x.type).sort()).toEqual(["general", "management", "project", "project"]);
    });
  });

  it("counts unread messages from others and clears them when read", async () => {
    await asUser(USERS.tech1, async (db) => {
      const project = (await channels(db)).find((x) => x.type === "project")!;
      expect(Number(project.unread)).toBe(1); // the manager's welcome message
      expect(Number(await val(db, "public.get_unread_total()"))).toBe(2); // + General announcement
      await db.query(`select public.mark_channel_read('${project.id}')`);
      expect(Number((await channels(db)).find((x) => x.id === project.id)!.unread)).toBe(0);
      expect(Number(await val(db, "public.get_unread_total()"))).toBe(1);
    });
  });

  it("messages come with author, reactions, reply count and only visible task links", async () => {
    await asUser(USERS.tech1, async (db) => {
      const ch = (await channels(db)).find((x) => x.type === "project")!.id;
      const [{ id }] = await db.query<{ id: string }>(
        `insert into public.messages (channel_id, author_id, body, task_id) values ('${ch}', '${USERS.tech1}', 'See task', '${TASKS.vallettaPartitions}') returning id`,
      );
      await db.query(`insert into public.messages (channel_id, author_id, body, parent_id) values ('${ch}', '${USERS.tech1}', 'reply', '${id}')`);
      await db.query(`insert into public.message_reactions (message_id, user_id, emoji) values ('${id}', '${USERS.tech1}', '👍')`);
      const msgs = (await val(db, `public.get_channel_messages('${ch}')`)) as {
        id: string; body: string; reply_count: number; author: { first_name: string }; reactions: { emoji: string; count: number; mine: boolean }[]; task: { title: string } | null;
      }[];
      const m = msgs.find((x) => x.id === id)!;
      expect(msgs.some((x) => x.body === "reply")).toBe(false); // replies stay in the thread
      expect(m).toMatchObject({ reply_count: 1, author: { first_name: "Tina" }, task: { title: "Partition walls" } });
      expect(m.reactions).toEqual([expect.objectContaining({ emoji: "👍", count: 1, mine: true })]);
      const thread = (await val(db, `public.get_thread('${id}')`)) as { replies: unknown[] };
      expect(thread.replies).toHaveLength(1);
    });
  });

  it("technicians can't read other projects' or the management chat, and @mention lists respect access", async () => {
    await asUser(USERS.manager, async (db) => {
      const mgmt = (await channels(db)).find((x) => x.type === "management")!.id;
      const people = (await val(db, `public.get_channel_people('${mgmt}')`)) as { first_name: string }[];
      expect(people.map((p) => p.first_name).sort()).toEqual(["Ada", "Mark"]);
      await asUser(USERS.tech1, async (tdb) => {
        expect(await val(tdb, `public.get_channel_messages('${mgmt}')`)).toEqual([]);
        expect(await val(tdb, `public.get_channel_people('${mgmt}')`)).toBeNull();
      });
    });
    await asUser(USERS.tech2, async (db) => {
      const valletta = `(select id from public.channels where project_id = '${PROJECTS.valletta}')`;
      expect(await val(db, `public.get_channel_messages(${valletta})`)).toEqual([]);
    });
  });

  it("send_chat_message saves the message and attachments together, and checks permissions", async () => {
    const id = "70000000-0000-4000-8000-000000000001";
    const send = (ch: string, path: string) =>
      `select public.send_chat_message('${id}', ${ch}, 'Photo of the wall', null, null, '{}',
        '[{"id":"71000000-0000-4000-8000-000000000001","storage_path":"${path}","file_name":"wall.jpg","mime_type":"image/jpeg","size_bytes":1000,"width":10,"height":10}]'::jsonb) as v`;
    const valletta = `(select id from public.channels where project_id = '${PROJECTS.valletta}')`;
    await asUser(USERS.tech1, async (db) => {
      const [{ id: ch }] = await db.query<{ id: string }>(`select id from public.channels where project_id = '${PROJECTS.valletta}'`);
      const [{ v }] = await db.query<{ v: { attachments: unknown[]; body: string } }>(send(valletta, `${ch}/${id}/a.jpg`));
      expect(v.body).toBe("Photo of the wall");
      expect(v.attachments).toHaveLength(1);
    });
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(send(valletta, `someone-else/${id}/a.jpg`))).toMatch(/Invalid attachment/);
    });
    await asUser(USERS.basic, async (db) => {
      const [{ id: ch }] = await db.query<{ id: string }>(`select id from public.channels where project_id = '${PROJECTS.valletta}'`);
      expect(await db.fails(send(valletta, `${ch}/${id}/a.jpg`))).toMatch(/row-level security/);
    });
  });

  it("a technician can only edit their own messages", async () => {
    await asUser(USERS.tech1, async (db) => {
      const n = await db.query(`update public.messages set body = 'hacked' where author_id <> '${USERS.tech1}' returning id`);
      expect(n).toHaveLength(0);
    });
  });
});

// ---------------------------------------------------------------------------
describe("phase 6: notifications and delay warnings", () => {
  type Row = Record<string, unknown>;
  const val = async (db: { query: (s: string) => Promise<Row[]> }, sql: string) => (await db.query(`select ${sql} as v`))[0].v;
  const notes = async (db: { query: (s: string) => Promise<Row[]> }) =>
    (await db.query("select type, title from public.notifications order by created_at")) as { type: string; title: string }[];

  it("assigning someone to a task notifies them (not the person who did it)", async () => {
    await asUser(USERS.manager, async (db) => {
      await db.query(`insert into public.task_assignees (task_id, user_id, assigned_by) values ('${TASKS.vallettaPartitions}', '${USERS.basic}', '${USERS.manager}')`);
      await db.query(`insert into public.task_assignees (task_id, user_id, assigned_by) values ('${TASKS.mostaRails}', '${USERS.manager}', '${USERS.manager}')`);
      expect(await notes(db)).toEqual([]); // the manager gets nothing for assigning themselves
    });
    await withSetup(
      `insert into public.task_assignees (task_id, user_id, assigned_by) values ('${TASKS.vallettaPartitions}', '${USERS.basic}', '${USERS.manager}')`,
      USERS.basic,
      async (db) => {
        expect(await notes(db)).toEqual([{ type: "task.assigned", title: "Mark Borg assigned you a task" }]);
      },
    );
  });

  it("status changes, comments and @mentions notify the right people", async () => {
    await asUser(USERS.manager, async (db) => {
      await db.query(`update public.tasks set status_id = (select id from public.status_labels where project_id = '${PROJECTS.valletta}' and name = 'Done') where id = '${TASKS.vallettaPartitions}'`);
      await db.query(`insert into public.comments (task_id, author_id, body) values ('${TASKS.vallettaPartitions}', '${USERS.manager}', 'Nice work')`);
      await db.query(`insert into public.messages (channel_id, author_id, body, mentions)
        values ((select id from public.channels where project_id = '${PROJECTS.valletta}'), '${USERS.manager}', '@Tina hi', '{${USERS.tech1}}')`);
      const rows = (await db.query(`select user_id, type from public.notifications order by type`)) as { user_id: string; type: string }[];
      // The manager can't read other people's notifications (RLS) — check as Tina below.
      expect(rows).toEqual([]);
    });
  });

  it("people can switch a notification type off", async () => {
    await withSetup(
      `insert into public.notification_preferences (user_id, types) values ('${USERS.tech1}', '{"task.status": false}');
       set local role authenticated;
       select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true);
       update public.tasks set status_id = (select id from public.status_labels where project_id = '${PROJECTS.valletta}' and name = 'Done') where id = '${TASKS.vallettaPartitions}';
       insert into public.messages (channel_id, author_id, body, mentions)
         values ((select id from public.channels where project_id = '${PROJECTS.valletta}'), '${USERS.manager}', '@Tina hi', '{${USERS.tech1}}');
       reset role;`,
      USERS.tech1,
      async (db) => {
        expect((await notes(db)).map((n) => n.type)).toEqual(["mention"]);
      },
    );
  });

  it("Bell only (14B: push:<type> false) still lands in the bell; only Off stops it", async () => {
    await withSetup(
      `insert into public.notification_preferences (user_id, types) values ('${USERS.tech1}', '{"push:task.status": false, "push:mention": false}');
       set local role authenticated;
       select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true);
       update public.tasks set status_id = (select id from public.status_labels where project_id = '${PROJECTS.valletta}' and name = 'Done') where id = '${TASKS.vallettaPartitions}';
       insert into public.messages (channel_id, author_id, body, mentions)
         values ((select id from public.channels where project_id = '${PROJECTS.valletta}'), '${USERS.manager}', '@Tina hi', '{${USERS.tech1}}');
       reset role;`,
      USERS.tech1,
      async (db) => {
        expect((await notes(db)).map((n) => n.type).sort()).toEqual(["mention", "task.status"]);
      },
    );
  });

  it("a new daily update notifies managers on the project", async () => {
    await withSetup(
      `set local role authenticated;
       select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true);
       insert into public.daily_updates (project_id, author_id, work_done) values ('${PROJECTS.valletta}', '${USERS.tech1}', 'Did things');
       reset role;`,
      USERS.manager,
      async (db) => {
        expect((await notes(db)).map((n) => n.type)).toEqual(["daily.new"]);
      },
    );
  });

  it("the daily job sends due/overdue reminders once and only the server may run it", async () => {
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("select public.create_due_notifications()")).toMatch(/permission denied/);
      expect(await db.fails("select * from public.claim_push_batch()")).toMatch(/permission denied/);
    });
    await withSetup(
      `update public.tasks set due_date = public.malta_today() + 1, start_date = null where id = '${TASKS.vallettaPartitions}';
       select public.create_due_notifications(); select public.create_due_notifications();`,
      USERS.tech1,
      async (db) => {
        expect(await notes(db)).toEqual([{ type: "task.due_soon", title: "Due tomorrow: Partition walls" }]);
      },
    );
  });

  it("health: delay rules on the demo data", async () => {
    await asUser(USERS.manager, async (db) => {
      const risks = (await db.query(
        `select t.title, app.task_risk(t, public.malta_today()) as r from public.tasks t where t.project_id = '${PROJECTS.valletta}' order by t.position, t.title`,
      )) as { title: string; r: { level: string; reason: string } | null }[];
      const by = Object.fromEntries(risks.map((x) => [x.title, x.r?.level ?? "ok"]));
      expect(by["Electrical first fix"]).toBe("amber"); // due in 2 days, 20 %
      expect(by["Data cabling"]).toBe("amber"); // waiting for an unfinished task, starts in 3 days
      expect(by["Partition walls"]).toBe("ok");
      const projects = (await val(db, "public.list_projects()")) as { name: string; health: { level: string } }[];
      expect(projects.find((p) => p.name === "Valletta Office Fit-out")!.health.level).toBe("amber");
      expect(projects.find((p) => p.name === "Mosta Solar Installation")!.health.level).toBe("green");
    });
    await withSetup(
      `update public.tasks set due_date = public.malta_today() - 1, start_date = public.malta_today() - 6 where id = '40000000-0000-4000-8000-000000000004';`,
      USERS.manager,
      async (db) => {
        const r = (await db.query(`select t.title, app.task_risk(t, public.malta_today()) as r from public.tasks t where t.title in ('Electrical first fix', 'Data cabling') order by t.title`)) as {
          title: string;
          r: { level: string; reason: string };
        }[];
        expect(r.map((x) => [x.title, x.r.level])).toEqual([["Data cabling", "red"], ["Electrical first fix", "red"]]);
        expect(r[0].r.reason).toBe("Waiting for a late task: Electrical first fix");
        // A critical task is overdue → the whole project is red.
        const projects = (await val(db, "public.list_projects()")) as { name: string; health: { level: string } }[];
        expect(projects.find((p) => p.name === "Valletta Office Fit-out")!.health.level).toBe("red");
      },
    );
  });
});

// ---------------------------------------------------------------------------
describe("personal notes and to-dos are private", () => {
  const add = (u: string) =>
    `insert into public.personal_notes (user_id, title, body) values ('${u}', 'Private', 'Secret');
     insert into public.personal_todos (user_id, title, due_date) values ('${u}', 'Call the bank', public.malta_today());`;

  it("only the owner can see them — not managers, not administrators", async () => {
    await withSetup(add(USERS.tech1), USERS.tech1, async (db) => {
      expect(await count(db, "select 1 from public.personal_notes")).toBe(1);
      expect(await count(db, "select 1 from public.personal_todos")).toBe(1);
    });
    for (const u of [USERS.admin, USERS.manager, USERS.tech2]) {
      await withSetup(add(USERS.tech1), u, async (db) => {
        expect(await count(db, "select 1 from public.personal_notes")).toBe(0);
        expect(await count(db, "select 1 from public.personal_todos")).toBe(0);
        expect(await db.query("update public.personal_notes set body = 'x' returning id")).toHaveLength(0);
        expect(await db.query("delete from public.personal_todos returning id")).toHaveLength(0);
      });
    }
  });

  it("nobody can create items for someone else; pending users can't use it", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(`insert into public.personal_notes (user_id, title) values ('${USERS.tech2}', 'x')`)).toMatch(/row-level security/);
      expect(await db.fails(`insert into public.personal_todos (title) values ('Mine')`)).toBeNull();
    });
    await asUser(USERS.pending, async (db) => {
      expect(await db.fails(`insert into public.personal_todos (title) values ('x')`)).toMatch(/row-level security/);
    });
  });

  it("the daily job reminds the owner about their own to-dos due today", async () => {
    await withSetup(`${add(USERS.tech1)} select public.create_due_notifications();`, USERS.tech1, async (db) => {
      const n = await db.query<{ type: string; title: string }>("select type, title from public.notifications where type = 'personal.due'");
      expect(n).toEqual([{ type: "personal.due", title: "Due today: Call the bank" }]);
    });
  });
});

describe("phone notifications for chat messages", () => {
  const subs = Object.values(USERS)
    .map((u, i) => `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ('${u}', 'https://push.example/${i}', 'k', 'a');`)
    .join("\n");
  const valletta = `(select id from public.channels where project_id = '${PROJECTS.valletta}')`;
  // Deferred trigger: fire it now (tests never commit), then read the queue as the server would.
  const queued = async (db: { query: <T>(s: string) => Promise<T[]> }) => {
    await db.query("set constraints all immediate");
    await db.query("reset role");
    return db.query<{ user_id: string; title: string; body: string; sender: string; tag: string; link: string }>(
      "select user_id, title, body, sender, tag, link from public.push_outbox order by user_id",
    );
  };

  it("everyone who can read the chat is notified, except the writer; nobody can read the queue from the app", async () => {
    await withSetup(subs, USERS.tech1, async (db) => {
      await db.query(`insert into public.messages (channel_id, author_id, body) values (${valletta}, '${USERS.tech1}', 'Tiles arrived on site')`);
      expect(await db.fails("select 1 from public.push_outbox")).toMatch(/permission denied/); // never readable from the app
      const rows = await queued(db);
      expect(rows.map((r) => r.user_id)).toEqual([USERS.admin, USERS.manager, USERS.basic].sort());
      expect(rows[0]).toMatchObject({ body: "Tiles arrived on site", sender: "Tina Camilleri", link: expect.stringMatching(/^\/chats\//), tag: expect.stringMatching(/^chat-/) });
    });
  });

  it("not sent to people who muted the chat, switched chat notifications off, or were @mentioned", async () => {
    const setup = `${subs}
      insert into public.channel_members (channel_id, user_id, muted) values (${valletta}, '${USERS.manager}', true);
      insert into public.notification_preferences (user_id, types) values ('${USERS.admin}', '{"chat.message": false}');`;
    await withSetup(setup, USERS.tech1, async (db) => {
      await db.query(`insert into public.messages (channel_id, author_id, body, mentions) values (${valletta}, '${USERS.tech1}', 'Hi', '{${USERS.basic}}')`);
      expect(await queued(db)).toEqual([]);
    });
  });

  it("management chat only reaches managers and admins; photo-only messages say 📷 Photo", async () => {
    await withSetup(subs, USERS.manager, async (db) => {
      const [{ id: ch }] = await db.query<{ id: string }>("select id from public.channels where type = 'management'");
      const id = "72000000-0000-4000-8000-000000000001";
      await db.query(`select public.send_chat_message('${id}', '${ch}', '', null, null, '{}',
        '[{"id":"72100000-0000-4000-8000-000000000001","storage_path":"${ch}/${id}/p.jpg","file_name":"p.jpg","mime_type":"image/jpeg","size_bytes":10,"width":1,"height":1}]'::jsonb)`);
      const rows = await queued(db);
      expect(rows.map((r) => r.user_id)).toEqual([USERS.admin]);
      expect(rows[0].body).toBe("📷 Photo");
    });
  });

  it("only the server can take notifications from the queue", async () => {
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("select public.claim_chat_push_batch(10)")).toMatch(/permission denied/);
    });
  });
});

describe("repeating tasks", () => {
  const task = "40000000-0000-4000-8000-000000000004"; // Electrical first fix: tech1 owner, 3 checklist items, start -5, due +2
  const done = `(select id from public.status_labels where project_id = '${PROJECTS.valletta}' and is_done limit 1)`;
  const notDone = `(select id from public.status_labels where project_id = '${PROJECTS.valletta}' and not is_done order by position limit 1)`;
  type Next = { id: string; start_date: string; due_date: string; done: boolean; title: string; days: number; owners: number; checks: number; ticked: number };
  const nextOf = async (db: { query: <T>(s: string) => Promise<T[]> }) =>
    db.query<Next>(`select n.id, n.title, (n.completed_at is not null) as done, (n.due_date - o.due_date) as days, (n.due_date - n.start_date) as span_days,
        (select count(*)::int from public.task_assignees a where a.task_id = n.id) as owners,
        (select count(*)::int from public.task_checklist_items c where c.task_id = n.id) as checks,
        (select count(*)::int from public.task_checklist_items c where c.task_id = n.id and c.is_done) as ticked
      from public.tasks n join public.tasks o on o.id = n.repeated_from where n.repeated_from = '${task}'`);

  it("finishing a weekly task creates next week's, with owners and an unticked checklist", async () => {
    await asUser(USERS.manager, async (db) => {
      await db.query(`update public.tasks set repeat_rule = 'weekly' where id = '${task}'`);
      await db.query(`update public.tasks set status_id = ${done} where id = '${task}'`);
      const next = await nextOf(db);
      expect(next).toHaveLength(1);
      expect(next[0]).toMatchObject({ title: "Electrical first fix", done: false, days: 7, span_days: 7, owners: 1, checks: 3, ticked: 0 });
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true)`);
      const n = await db.query<{ title: string }>(`select title from public.notifications where user_id = '${USERS.tech1}' and task_id = '${next[0].id}'`);
      expect(n[0].title).toBe("🔁 Repeating task: Electrical first fix");
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true)`);

      // Un-done and done again: still only one next task.
      await db.query(`update public.tasks set status_id = ${notDone} where id = '${task}'`);
      await db.query(`update public.tasks set status_id = ${done} where id = '${task}'`);
      expect(await nextOf(db)).toHaveLength(1);
    });
  });

  it("stops after the 'until' date, and skips ahead when finished late", async () => {
    await asUser(USERS.manager, async (db) => {
      await db.query(`update public.tasks set repeat_rule = 'monthly', repeat_until = due_date + 5 where id = '${task}'`);
      await db.query(`update public.tasks set status_id = ${done} where id = '${task}'`);
      expect(await nextOf(db)).toHaveLength(0);
    });
    await asUser(USERS.manager, async (db) => {
      await db.query(`update public.tasks set repeat_rule = 'daily', start_date = null, due_date = public.malta_today() - 10 where id = '${task}'`);
      await db.query(`update public.tasks set status_id = ${done} where id = '${task}'`);
      const [n] = await db.query<{ due: string; today: string }>(
        `select due_date::text as due, public.malta_today()::text as today from public.tasks where repeated_from = '${task}'`,
      );
      expect(n.due).toBe(n.today);
    });
  });

  it("next dates: weekdays skip the weekend, months keep the end of the month", async () => {
    await asUser(USERS.tech1, async (db) => {
      const [r] = await db.query<Record<string, string>>(`select
        app.next_repeat_date('2026-11-27', 'weekdays')::text as fri, app.next_repeat_date('2026-11-28', 'weekdays')::text as sat,
        app.next_repeat_date('2026-01-31', 'monthly')::text as jan31, app.next_repeat_date('2026-11-20', 'fortnightly')::text as fort,
        app.next_repeat_date('2026-11-20', 'quarterly')::text as q, app.next_repeat_date('2028-02-29', 'yearly')::text as leap`);
      expect(r).toEqual({ fri: "2026-11-30", sat: "2026-11-30", jan31: "2026-02-28", fort: "2026-12-04", q: "2027-02-20", leap: "2029-02-28" });
    });
  });

  it("only known repeat options are accepted, and other projects' tasks can't be changed", async () => {
    await asUser(USERS.manager, async (db) => {
      expect(await db.fails(`update public.tasks set repeat_rule = 'hourly' where id = '${task}'`)).toMatch(/check constraint/);
    });
    await asUser(USERS.tech2, async (db) => {
      expect(await db.query(`update public.tasks set repeat_rule = 'daily' where id = '${task}' returning id`)).toHaveLength(0);
    });
  });
});

describe("repeating tasks in copied projects", () => {
  it("a copy keeps the repeat setting and only the latest task of each series", async () => {
    const task = "40000000-0000-4000-8000-000000000004";
    await asUser(USERS.manager, async (db) => {
      await db.query(`update public.tasks set repeat_rule = 'weekly' where id = '${task}'`);
      await db.query(`update public.tasks set status_id = (select id from public.status_labels where project_id = '${PROJECTS.valletta}' and is_done limit 1) where id = '${task}'`);
      const [{ v: copy }] = await db.query<{ v: string }>(`select public.duplicate_project('${PROJECTS.valletta}', 'Copy') as v`);
      const rows = await db.query<{ repeat_rule: string }>(`select repeat_rule from public.tasks where project_id = '${copy}' and title = 'Electrical first fix'`);
      expect(rows).toEqual([{ repeat_rule: "weekly" }]);
    });
  });
});

describe("internal tasks", () => {
  const invoice = `insert into public.tasks (id, project_id, group_id, title, is_internal, due_date)
    values ('41000000-0000-4000-8000-000000000001', '${PROJECTS.valletta}', '${GROUPS.vallettaInProgress}', 'Issue monthly invoice', true, public.malta_today() - 3);
    insert into public.task_dependencies (task_id, depends_on_task_id) values ('${TASKS.vallettaPartitions}', '41000000-0000-4000-8000-000000000001');
    insert into public.share_links (project_id, token) values ('${PROJECTS.valletta}', repeat('b', 48));`;

  it("never appear on the client's share link (nor as a 'waiting for' arrow)", async () => {
    await withSetup(invoice, USERS.tech1, async (db) => {
      await db.query("reset role");
      await db.query("set local role anon");
      const [{ s }] = await db.query<{ s: { tasks: { title: string; id: string; blocked_by: string[] }[] } }>(`select public.get_shared_project(repeat('b', 48)) as s`);
      expect(s.tasks.map((t) => t.title)).not.toContain("Issue monthly invoice");
      expect(s.tasks.find((t) => t.id === TASKS.vallettaPartitions)!.blocked_by).toEqual([]);
    });
  });

  it("the team still sees them, but they don't count towards progress or health", async () => {
    await withSetup(invoice, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.tasks where title = 'Issue monthly invoice'")).toBe(1);
      const [{ before }] = await db.query<{ before: { task_count: number; overdue_count: number; health: unknown } }>(
        `select x as before from jsonb_array_elements(public.list_projects()) x where x->>'id' = '${PROJECTS.valletta}'`,
      );
      await db.query("update public.tasks set is_internal = false where title = 'Issue monthly invoice'");
      const [{ after }] = await db.query<{ after: { task_count: number; overdue_count: number; health: unknown } }>(
        `select x as after from jsonb_array_elements(public.list_projects()) x where x->>'id' = '${PROJECTS.valletta}'`,
      );
      expect(Number(after.task_count)).toBe(Number(before.task_count) + 1);
      expect(Number(after.overdue_count)).toBe(Number(before.overdue_count) + 1);
      expect(after.health).not.toEqual(before.health);
    });
  });

  it("basic users can see them but not change them", async () => {
    await withSetup(invoice, USERS.basic, async (db) => {
      expect(await count(db, "select 1 from public.tasks where is_internal")).toBe(1);
      expect(await db.query("update public.tasks set is_internal = false where is_internal returning id")).toHaveLength(0);
    });
  });
});

describe("people only see projects they're on (managers included; admins see all)", () => {
  const other = "20000000-0000-4000-8000-0000000000aa";
  // A project the manager is NOT on (created by the admin), with a task, a chat message and a daily update.
  const setup = `
    insert into public.projects (id, name, created_by) values ('${other}', 'Sliema Tower', '${USERS.admin}');
    insert into public.groups (id, project_id, name) values ('30000000-0000-4000-8000-0000000000aa', '${other}', 'Main');
    insert into public.tasks (project_id, group_id, title) values ('${other}', '30000000-0000-4000-8000-0000000000aa', 'Secret task');
    insert into public.messages (channel_id, author_id, body) values ((select id from public.channels where project_id = '${other}'), '${USERS.admin}', 'Hello Sliema');
    insert into public.share_links (project_id, token) values ('${other}', repeat('c', 48));`;

  it("a manager who isn't on a project can't see it or anything in it", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      expect(await count(db, `select 1 from public.projects where id = '${other}'`)).toBe(0);
      expect(await count(db, `select 1 from public.tasks where project_id = '${other}'`)).toBe(0);
      expect(await count(db, `select 1 from public.groups where project_id = '${other}'`)).toBe(0);
      expect(await count(db, `select 1 from public.status_labels where project_id = '${other}'`)).toBe(0);
      expect(await count(db, `select 1 from public.share_links where project_id = '${other}'`)).toBe(0);
      expect(await count(db, `select 1 from public.channels where project_id = '${other}'`)).toBe(0);
      expect(await count(db, "select 1 from public.messages where body = 'Hello Sliema'")).toBe(0);
      const list = (await db.query<{ v: { id: string }[] }>("select public.list_projects() as v"))[0].v;
      expect(list.map((p) => p.id)).not.toContain(other);
      const status = (await db.query<{ v: { project: { id: string } }[] }>("select public.get_daily_status(public.malta_today()) as v"))[0].v;
      expect(status.map((s) => s.project.id)).not.toContain(other);
    });
  });

  it("…and can't change it, add people, or delete from it", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      expect(await db.query(`update public.projects set name = 'x' where id = '${other}' returning id`)).toHaveLength(0);
      expect(await db.fails(`insert into public.project_members (project_id, user_id) values ('${other}', '${USERS.manager}')`)).toMatch(/row-level security/);
      expect(await db.query(`delete from public.tasks where project_id = '${other}' returning id`)).toHaveLength(0);
      expect(await db.fails(`insert into public.groups (project_id, name) values ('${other}', 'Sneaky')`)).toMatch(/row-level security/);
    });
  });

  it("once added to the project, the manager sees and manages it", async () => {
    await withSetup(`${setup} insert into public.project_members (project_id, user_id) values ('${other}', '${USERS.manager}');`, USERS.manager, async (db) => {
      expect(await count(db, `select 1 from public.tasks where project_id = '${other}'`)).toBe(1);
      expect(await db.query(`update public.projects set name = 'Sliema Tower B' where id = '${other}' returning id`)).toHaveLength(1);
    });
  });

  it("administrators see every project", async () => {
    await withSetup(setup.replace(`'${USERS.admin}');\n`, `'${USERS.manager}');\n`).replace("created_by) values ('" + other + "', 'Sliema Tower', '" + USERS.admin + "')", "created_by) values ('" + other + "', 'Sliema Tower', '" + USERS.manager + "')"), USERS.admin, async (db) => {
      expect(await count(db, `select 1 from public.projects where id = '${other}'`)).toBe(1);
    });
  });

  it("whoever creates a project is added to it automatically (and copies too)", async () => {
    await asUser(USERS.manager, async (db) => {
      const [{ id }] = await db.query<{ id: string }>("insert into public.projects (name) values ('New job') returning id");
      expect(await count(db, `select 1 from public.project_members where project_id = '${id}' and user_id = '${USERS.manager}'`)).toBe(1);
      const [{ v: copy }] = await db.query<{ v: string }>(`select public.duplicate_project('${PROJECTS.valletta}', 'Copy') as v`);
      expect(await count(db, `select 1 from public.project_members where project_id = '${copy}' and user_id = '${USERS.manager}'`)).toBe(1);
      expect(await count(db, `select 1 from public.tasks where project_id = '${copy}'`)).toBeGreaterThan(0);
    });
  });

  it("@mention lists and chat notifications leave out managers who aren't on the project", async () => {
    await withSetup(setup, USERS.admin, async (db) => {
      const people = (await db.query<{ v: { first_name: string }[] }>(
        `select public.get_channel_people((select id from public.channels where project_id = '${other}')) as v`,
      ))[0].v;
      expect(people.map((p) => p.first_name)).toEqual(["Ada"]);
    });
  });
});

describe("copy a task to other projects", () => {
  const task = "40000000-0000-4000-8000-000000000004"; // Valletta "Electrical first fix": tech1 owner, 3 checklist items
  const copy = (targets: string) => `select public.copy_task_to_projects('${task}', '${targets}'::jsonb) as v`;
  type Copied = { title: string; due: string; days: number; done: boolean; checks: number; ticked: number; owners: string[]; internal: boolean; rule: string | null };
  const copiedInto = async (db: { query: <T>(s: string) => Promise<T[]> }, project: string) =>
    db.query<Copied>(`select n.title, n.due_date::text as due, (n.due_date - o.due_date) as days, (n.completed_at is not null) as done,
        n.is_internal as internal, n.repeat_rule as rule,
        (select count(*)::int from public.task_checklist_items c where c.task_id = n.id) as checks,
        (select count(*)::int from public.task_checklist_items c where c.task_id = n.id and c.is_done) as ticked,
        coalesce((select array_agg(a.user_id::text order by a.user_id) from public.task_assignees a where a.task_id = n.id), '{}') as owners
      from public.tasks n, public.tasks o where o.id = '${task}' and n.project_id = '${project}' and n.title = 'Electrical first fix'`);

  it("a manager copies it to another project with a new date; owners not on that project are left off", async () => {
    await asUser(USERS.manager, async (db) => {
      await db.query(`update public.tasks set is_internal = true, repeat_rule = 'monthly' where id = '${task}'`);
      await db.query(`insert into public.task_assignees (task_id, user_id) values ('${task}', '${USERS.manager}')`);
      const [{ v }] = await db.query<{ v: { project_id: string; task_id: string }[] }>(
        copy(`[{"project_id":"${PROJECTS.mosta}","due_date":"2027-01-20"}]`),
      );
      expect(v).toHaveLength(1);
      const [c] = await copiedInto(db, PROJECTS.mosta);
      // Mosta members: manager + tech2 — so tech1 (not on Mosta) is dropped.
      expect(c).toMatchObject({ due: "2027-01-20", done: false, checks: 3, ticked: 0, internal: true, rule: "monthly", owners: [USERS.manager] });
    });
  });

  it("a technician can't copy into a project they're not on", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(copy(`[{"project_id":"${PROJECTS.mosta}"}]`))).toMatch(/can't add tasks/);
    });
  });

  it("nobody can copy a task from a project they can't see", async () => {
    await asUser(USERS.tech2, async (db) => {
      expect(await db.fails(copy(`[{"project_id":"${PROJECTS.mosta}"}]`))).toMatch(/Task not found/);
    });
  });

  it("basic users can't copy at all", async () => {
    await asUser(USERS.basic, async (db) => {
      expect(await db.fails(copy(`[{"project_id":"${PROJECTS.valletta}"}]`))).toMatch(/can't add tasks/);
    });
  });
});

describe("photos & files of a chat", () => {
  const valletta = `(select id from public.channels where project_id = '${PROJECTS.valletta}')`;
  const setup = `
    insert into public.messages (id, channel_id, author_id, body) values ('73000000-0000-4000-8000-000000000001', ${valletta}, '${USERS.tech1}', 'Photos');
    insert into public.message_attachments (message_id, storage_path, file_name, mime_type, size_bytes, width, height) values
      ('73000000-0000-4000-8000-000000000001', 'x/73000000-0000-4000-8000-000000000001/a.jpg', 'a.jpg', 'image/jpeg', 100, 10, 10),
      ('73000000-0000-4000-8000-000000000001', 'x/73000000-0000-4000-8000-000000000001/plan.pdf', 'plan.pdf', 'application/pdf', 900, null, null);
    insert into public.messages (id, channel_id, author_id, body, deleted_at) values ('73000000-0000-4000-8000-000000000002', ${valletta}, '${USERS.tech1}', '', now());
    insert into public.message_attachments (message_id, storage_path, file_name, mime_type, size_bytes, width, height) values
      ('73000000-0000-4000-8000-000000000002', 'x/73000000-0000-4000-8000-000000000002/gone.jpg', 'gone.jpg', 'image/jpeg', 100, 10, 10);`;
  const media = (kind: string) => `select public.get_channel_media(${valletta}, '${kind}') as v`;

  it("lists photos and files separately, without deleted messages", async () => {
    await withSetup(setup, USERS.basic, async (db) => {
      const [{ v: photos }] = await db.query<{ v: { file_name: string; author: { first_name: string } }[] }>(media("photos"));
      const [{ v: files }] = await db.query<{ v: { file_name: string }[] }>(media("files"));
      expect(photos.map((p) => p.file_name)).toEqual(["a.jpg"]);
      expect(photos[0].author.first_name).toBe("Tina");
      expect(files.map((f) => f.file_name)).toEqual(["plan.pdf"]);
    });
  });

  it("shows nothing from chats you can't read", async () => {
    await withSetup(setup, USERS.tech2, async (db) => {
      const [{ v }] = await db.query<{ v: unknown[] }>(media("photos"));
      expect(v).toEqual([]);
    });
  });
});

describe("material requests", () => {
  const req = "74000000-0000-4000-8000-000000000001";
  const create = (id = req, project: string = PROJECTS.valletta) =>
    `select public.create_material_request('${id}', '${project}', public.malta_today() + 3, false, 'Leave at gate 2',
      '[{"name":"Plasterboard 12.5mm","quantity":40,"unit":"sheets"},{"name":"Drywall screws","quantity":2,"unit":"boxes"}]'::jsonb) as v`;
  const finish = async (db: { query: <T>(s: string) => Promise<T[]> }) => {
    await db.query("set constraints all immediate"); // fire the end-of-transaction notification trigger
  };

  it("a technician on the project requests materials; it gets #1 and the project's managers are notified", async () => {
    await asUser(USERS.tech1, async (db) => {
      const [{ v }] = await db.query<{ v: { number: number } }>(create());
      expect(v.number).toBe(1);
      // Asking again with the same id (offline retry) doesn't create a second request.
      await db.query(create());
      expect(await count(db, "select 1 from public.material_requests")).toBe(1);
      await finish(db);
      await db.query("reset role");
      const n = await db.query<{ user_id: string; title: string; body: string }>("select user_id, title, body from public.notifications where type = 'material.new'");
      expect(n.map((x) => x.user_id)).toEqual([USERS.manager]); // the manager on Valletta
      expect(n[0].title).toBe("Material request #1 from Tina Camilleri · Valletta Office Fit-out");
      expect(n[0].body).toMatch(/^Plasterboard 12.5mm ×40 sheets, Drywall screws ×2 boxes · needed by/);
    });
  });

  it("people not on the project can't see or create requests; basic users can't create", async () => {
    await withSetup(`set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true); ${create()}; reset role;`, USERS.tech2, async (db) => {
      expect(await count(db, "select 1 from public.material_requests")).toBe(0);
      expect(await count(db, "select 1 from public.material_request_items")).toBe(0);
      expect(await db.fails(create("74000000-0000-4000-8000-000000000009", PROJECTS.valletta))).toMatch(/row-level security/);
    });
    await asUser(USERS.basic, async (db) => {
      expect(await db.fails(create())).toMatch(/row-level security/);
    });
  });

  it("the requester can't mark it ordered or record deliveries; a manager can, and the requester is told", async () => {
    const setup = `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true); ${create()}; reset role;`;
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await db.fails(`update public.material_requests set status = 'ordered' where id = '${req}'`)).toMatch(/Only managers/);
      await db.query(`update public.material_request_items set delivered_qty = 40 where request_id = '${req}'`);
      expect(await count(db, `select 1 from public.material_request_items where request_id = '${req}' and delivered_qty > 0`)).toBe(0);
      // …but can still fix their own request while it's waiting, or cancel it.
      await db.query(`update public.material_request_items set quantity = 45 where request_id = '${req}' and name like 'Plaster%'`);
      expect(await count(db, `select 1 from public.material_request_items where quantity = 45`)).toBe(1);
    });
    await withSetup(setup, USERS.manager, async (db) => {
      await db.query(`update public.material_requests set status = 'ordered', supplier = 'Build Supplies Ltd', po_number = 'PO-881', expected_date = '2027-01-15' where id = '${req}'`);
      await db.query(`update public.material_request_items set delivered_qty = 40 where request_id = '${req}' and name like 'Plaster%'`);
      await db.query(`update public.material_requests set status = 'partly_delivered' where id = '${req}'`);
      await db.query("reset role");
      const n = await db.query<{ title: string; body: string }>(`select title, body from public.notifications where type = 'material.status' and user_id = '${USERS.tech1}' order by created_at, title`);
      expect(n.map((x) => x.title)).toEqual(["Your material request #1 was ordered", "Your material request #1 was partly delivered"]);
      expect(n[0].body).toBe("Build Supplies Ltd · expected 15 Jan · PO PO-881");
      const [{ v }] = await db.query<{ v: { name: string; delivered: number }[] }>(`select public.get_project_materials('${PROJECTS.valletta}') as v`);
      expect(v).toEqual([expect.objectContaining({ name: "Plasterboard 12.5mm", delivered: 40 })]);
    });
  });

  it("once it's being handled, the requester can't change it any more", async () => {
    const setup = `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true); ${create()};
      select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true);
      update public.material_requests set status = 'ordered' where id = '${req}'; reset role;`;
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await db.fails(`update public.material_requests set status = 'cancelled' where id = '${req}'`)).toMatch(/already being handled/);
      expect(await db.query(`update public.material_request_items set quantity = 1 where request_id = '${req}' returning id`)).toHaveLength(0);
    });
  });

  it("a manager who isn't on the project can't see or handle its requests", async () => {
    const other = "20000000-0000-4000-8000-0000000000bb";
    const setup = `insert into public.projects (id, name, created_by) values ('${other}', 'Gozo Villa', '${USERS.admin}');
      insert into public.material_requests (id, project_id, requested_by, number) values ('${req}', '${other}', '${USERS.admin}', 1);`;
    await withSetup(setup, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.material_requests")).toBe(0);
      expect(await db.query(`update public.material_requests set status = 'ordered' where id = '${req}' returning id`)).toHaveLength(0);
    });
  });

  it("comments notify the requester and managers; the morning job flags materials needed tomorrow that aren't ordered", async () => {
    const setup = `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true); ${create()};
      update public.material_requests set needed_by = public.malta_today() + 1 where id = '${req}'; reset role;`;
    await withSetup(setup, USERS.manager, async (db) => {
      await db.query(`insert into public.material_request_comments (request_id, body) values ('${req}', 'Is 15mm OK instead?')`);
      await db.query("reset role");
      await db.query("select public.create_due_notifications()");
      const rows = await db.query<{ user_id: string; title: string }>("select user_id, title from public.notifications where type in ('material.comment', 'material.status') order by title");
      expect(rows).toEqual([
        { user_id: USERS.tech1, title: "Mark Borg commented on material request #1" },
        { user_id: USERS.manager, title: "Material needed tomorrow, not ordered yet: #1 · Valletta Office Fit-out" },
      ]);
    });
  });
});

describe("product catalogue and materials report", () => {
  const plaster = "75000000-0000-4000-8000-000000000001";
  const products = `insert into public.products (id, name, unit, category) values ('${plaster}', 'Plasterboard 12.5mm', 'sheets', 'Drylining');`;
  const req = "75100000-0000-4000-8000-000000000001";
  const asTech = (sql: string) => `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true); ${sql}; reset role;`;
  const create = `select public.create_material_request('${req}', '${PROJECTS.valletta}', null, false, null,
      '[{"name":"Plasterboard 12.5mm","quantity":40,"unit":"sheets","product_id":"${plaster}"},
        {"name":"drywall screws","quantity":3,"unit":"boxes"},
        {"name":"Bonding plaster","quantity":5,"unit":"bags"}]'::jsonb)`;

  it("everyone signed in can read products; only managers add or change them; only admins delete", async () => {
    await withSetup(products, USERS.tech1, async (db) => {
      expect(await count(db, "select 1 from public.products")).toBe(1);
      expect(await db.fails("insert into public.products (name) values ('Cement')")).toMatch(/row-level security/);
      expect(await db.query("update public.products set name = 'x' returning id")).toHaveLength(0);
    });
    await withSetup(products, USERS.manager, async (db) => {
      expect(await db.fails("insert into public.products (name, unit, category) values ('Cement', 'bags', 'Building')")).toBeNull();
      expect(await db.query("delete from public.products returning id")).toHaveLength(0);
    });
    await withSetup(products, USERS.admin, async (db) => {
      expect(await db.query("delete from public.products where name = 'Plasterboard 12.5mm' returning id")).toHaveLength(1);
    });
  });

  it("requests record the chosen product; typed items matching a product (or added later) are linked automatically", async () => {
    await withSetup(`${products} ${asTech(create)}`, USERS.manager, async (db) => {
      const linked = await db.query<{ name: string; product_id: string | null }>(`select name, product_id from public.material_request_items where request_id = '${req}' order by position`);
      expect(linked.map((r) => !!r.product_id)).toEqual([true, false, false]);
      // A manager adds "Drywall screws" (boxes) to the catalogue → the typed item is linked.
      await db.query("insert into public.products (name, unit, category) values ('Drywall screws', 'boxes', 'Fixings')");
      const again = await db.query<{ product_id: string | null }>(`select product_id from public.material_request_items where request_id = '${req}' order by position`);
      expect(again.map((r) => !!r.product_id)).toEqual([true, true, false]);
    });
  });

  it("the report adds up delivered quantities per product, within the dates, and shows typed items too", async () => {
    const deliver = `update public.material_requests set status = 'ordered' where id = '${req}';
      update public.material_request_items set delivered_qty = quantity where request_id = '${req}' and name <> 'Bonding plaster';
      update public.material_request_items set delivered_qty = 2 where request_id = '${req}' and name = 'Bonding plaster';
      update public.material_requests set status = 'partly_delivered' where id = '${req}';`;
    await withSetup(`${products} ${asTech(create)}`, USERS.manager, async (db) => {
      await db.query(deliver);
      type Line = { name: string; delivered: number; requested: number; in_catalogue: boolean; category: string | null };
      const [{ v }] = await db.query<{ v: Line[] }>(`select public.get_material_report('${PROJECTS.valletta}') as v`);
      expect(v.map((l) => [l.name, Number(l.delivered), Number(l.requested), l.in_catalogue])).toEqual([
        ["Plasterboard 12.5mm", 40, 40, true],
        ["Bonding plaster", 2, 5, false],
        ["drywall screws", 3, 3, false],
      ]);
      const [{ v: none }] = await db.query<{ v: Line[] }>(`select public.get_material_report('${PROJECTS.valletta}', public.malta_today() + 1, null) as v`);
      expect(none).toEqual([]);
    });
    // Someone not on the project gets nothing.
    await withSetup(`${products} ${asTech(create)}`, USERS.tech2, async (db) => {
      const [{ v }] = await db.query<{ v: unknown[] }>(`select public.get_material_report('${PROJECTS.valletta}') as v`);
      expect(v).toEqual([]);
    });
  });
});

describe("inserting a task between others, and moving tasks", () => {
  // Valletta "In progress" group: Partition walls (pos 1), Electrical first fix (2), Data cabling (3); Data cabling waits for Electrical.
  const order = async (db: { query: <T>(s: string) => Promise<T[]> }) =>
    (await db.query<{ title: string }>(`select title from public.tasks where group_id = '${GROUPS.vallettaInProgress}' order by position, created_at`)).map((r) => r.title);
  const elec = "40000000-0000-4000-8000-000000000004";
  const partition = TASKS.vallettaPartitions;

  it("inserts below a task, in the right place, and rewires A → new → B", async () => {
    await asUser(USERS.manager, async (db) => {
      const [{ v: id }] = await db.query<{ v: string }>(`select public.insert_task_at('${elec}', 'below', 'Containment inspection') as v`);
      expect(await order(db)).toEqual(["Partition walls", "Electrical first fix", "Containment inspection", "Data cabling"]);
      const links = await db.query<{ t: string; d: string }>(
        `select t.title as t, d2.title as d from public.task_dependencies d join public.tasks t on t.id = d.task_id join public.tasks d2 on d2.id = d.depends_on_task_id
         where t.group_id = '${GROUPS.vallettaInProgress}' order by 1`,
      );
      expect(links).toEqual([
        { t: "Containment inspection", d: "Electrical first fix" },
        { t: "Data cabling", d: "Containment inspection" },
      ]);
      expect(id).toBeTruthy();
    });
  });

  it("inserts above a task (managers); technicians can't insert (0047)", async () => {
    await asUser(USERS.manager, async (db) => {
      await db.query(`select public.insert_task_at('${partition}', 'above', 'Set out walls')`);
      expect(await order(db)).toEqual(["Set out walls", "Partition walls", "Electrical first fix", "Data cabling"]);
    });
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(`select public.insert_task_at('${partition}', 'above', 'Set out walls')`)).toMatch(/row-level security/);
    });
  });

  it("moves a task before another, or to the end, and only for people who can edit", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(`select public.move_task('${partition}', '${GROUPS.vallettaInProgress}', null)`)).toMatch(/can't move tasks/);
    });
    await asUser(USERS.manager, async (db) => {
      await db.query(`select public.move_task('${partition}', '${GROUPS.vallettaInProgress}', null)`);
      expect(await order(db)).toEqual(["Electrical first fix", "Data cabling", "Partition walls"]);
      await db.query(`select public.move_task('${partition}', '${GROUPS.vallettaInProgress}', '${elec}')`);
      expect(await order(db)).toEqual(["Partition walls", "Electrical first fix", "Data cabling"]);
    });
    await asUser(USERS.basic, async (db) => {
      expect(await db.fails(`select public.move_task('${partition}', '${GROUPS.vallettaInProgress}', null)`)).toMatch(/can't move tasks/);
    });
    await asUser(USERS.tech2, async (db) => {
      expect(await db.fails(`select public.move_task('${partition}', '${GROUPS.vallettaInProgress}', null)`)).toMatch(/Task not found/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("daily update reminder", () => {
  type Row = Record<string, unknown>;
  const at = (local: string) => `'${local}'::timestamp at time zone 'Europe/Malta'`;
  const run = (local: string) => `select public.queue_daily_update_reminders(${at(local)});`;
  const reminders = async (db: { query: (s: string) => Promise<Row[]> }) =>
    (await db.query("select title from public.notifications where type = 'daily.reminder'")).length;

  it("only the server may run it", async () => {
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("select public.queue_daily_update_reminders()")).toMatch(/permission denied/);
      expect(await db.fails("select * from public.job_secrets")).toMatch(/permission denied/);
    });
  });

  it("reminds technicians on active projects who haven't posted, once, at the chosen time on working days", async () => {
    // Wednesday 9 Jan 2030. tech2 already posted that day; tech1 hasn't.
    const setup = `
      insert into public.daily_updates (project_id, author_id, work_date, work_done)
        values ('${PROJECTS.mosta}', '${USERS.tech2}', '2030-01-09', 'Rails done');
      ${run("2030-01-09 16:00")} ${run("2030-01-09 16:30")} ${run("2030-01-09 16:45")}`;
    await withSetup(setup, USERS.tech1, async (db) => expect(await reminders(db)).toBe(1));
    await withSetup(setup, USERS.tech2, async (db) => expect(await reminders(db)).toBe(0));
    await withSetup(setup, USERS.manager, async (db) => expect(await reminders(db)).toBe(0));
    await withSetup(setup, USERS.basic, async (db) => expect(await reminders(db)).toBe(0));
  });

  it("follows the time an administrator sets, skips weekends and can be switched off", async () => {
    await withSetup(`update public.app_settings set daily_reminder_time = '17:15'; ${run("2030-01-09 16:45")}`, USERS.tech1, async (db) =>
      expect(await reminders(db)).toBe(0),
    );
    await withSetup(`update public.app_settings set daily_reminder_time = '17:15'; ${run("2030-01-09 17:15")}`, USERS.tech1, async (db) =>
      expect(await reminders(db)).toBe(1),
    );
    await withSetup(run("2030-01-12 16:45"), USERS.tech1, async (db) => expect(await reminders(db)).toBe(0)); // Saturday
    await withSetup(`update public.app_settings set daily_reminder_enabled = false; ${run("2030-01-09 16:45")}`, USERS.tech1, async (db) =>
      expect(await reminders(db)).toBe(0),
    );
  });

  it("only administrators can change the reminder settings", async () => {
    await asUser(USERS.manager, async (db) => {
      expect(await db.query("update public.app_settings set daily_reminder_time = '09:00' where id returning id")).toHaveLength(0);
    });
    await asUser(USERS.admin, async (db) => {
      expect(await db.query("update public.app_settings set daily_reminder_time = '17:00' where id returning id")).toHaveLength(1);
    });
  });
});

// ---------------------------------------------------------------------------
describe("who is using the app (Admin → Activity)", () => {
  type Person = { id: string; last_seen_at: string | null; last_update: string | null; push_on: boolean; projects: string[] };

  it("opening the app records only your own 'last active' time", async () => {
    await withSetup("", USERS.tech1, async (db) => {
      await db.query("select public.touch_last_seen()");
      expect(await db.fails("select * from public.user_activity")).toMatch(/permission denied/);
      expect(await db.fails(`insert into public.user_activity (user_id) values ('${USERS.tech2}')`)).toMatch(/permission denied/);
    });
  });

  it("only administrators can see everyone's activity", async () => {
    for (const u of [USERS.manager, USERS.tech1, USERS.basic]) {
      await asUser(u, async (db) => {
        expect(await db.fails("select public.get_user_activity()")).toMatch(/Only administrators/);
      });
    }
  });

  it("shows last active, last daily update, notifications and projects — least active first", async () => {
    const setup = `
      set local role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true);
      select public.touch_last_seen();
      reset role;
      insert into public.daily_updates (project_id, author_id, work_date, work_done)
        values ('${PROJECTS.valletta}', '${USERS.tech1}', '2030-01-09', 'Partitions');`;
    await withSetup(setup, USERS.admin, async (db) => {
      const [{ list }] = await db.query<{ list: Person[] }>("select public.get_user_activity() as list");
      const tech1 = list.find((p) => p.id === USERS.tech1)!;
      const tech2 = list.find((p) => p.id === USERS.tech2)!;
      expect(tech1.last_seen_at).not.toBeNull();
      expect(tech1.last_update).toBe("2030-01-09");
      expect(tech1.projects.length).toBeGreaterThan(0);
      expect(tech2.last_seen_at).toBeNull();
      expect(tech1.push_on).toBe(false);
      expect(list.findIndex((p) => p.id === USERS.tech2)).toBeLessThan(list.findIndex((p) => p.id === USERS.tech1)); // never seen comes first
      expect(list.some((p) => p.id === USERS.pending)).toBe(false); // waiting for approval: not listed
    });
  });
});

// ---------------------------------------------------------------------------
describe("important messages (administrators only)", () => {
  type Row = Record<string, unknown>;
  const send = (users: string[], remind = 2) =>
    `select public.send_announcement('Site closed', 'Do not go to Valletta tomorrow.', array[${users.map((u) => `'${u}'::uuid`).join(",")}], ${remind}::smallint)`;
  const asAdmin = `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.admin}","role":"authenticated"}', true);`;

  it("only administrators can send", async () => {
    for (const u of [USERS.manager, USERS.tech1]) {
      await asUser(u, async (db) => {
        expect(await db.fails(send([USERS.tech2]))).toMatch(/Only administrators/);
        expect(await db.fails("insert into public.announcements (title, body) values ('x', 'y')")).toMatch(/permission denied|row-level security/);
      });
    }
  });

  it("recipients get a notification, see only their own messages and can mark them read", async () => {
    const setup = `${asAdmin} ${send([USERS.tech1])}; reset role;`;
    await withSetup(setup, USERS.tech1, async (db) => {
      const [a] = await db.query<{ id: string; title: string }>("select id, title from public.announcements");
      expect(a.title).toBe("Site closed");
      expect((await db.query("select 1 from public.notifications where type = 'announcement'")).length).toBe(1);
      expect(await db.fails(`update public.announcement_recipients set read_at = now() where announcement_id = '${a.id}'`)).toMatch(/permission denied/);
      expect((await db.query<Row>("select read_at from public.announcement_recipients"))[0].read_at).toBeNull();
      await db.query(`select public.mark_announcement_read('${a.id}')`);
      const [r] = await db.query<Row>("select read_at from public.announcement_recipients");
      expect(r.read_at).not.toBeNull();
    });
    await withSetup(setup, USERS.tech2, async (db) => {
      expect(await db.query("select id from public.announcements")).toHaveLength(0);
      expect(await db.query("select 1 from public.announcement_recipients")).toHaveLength(0);
      expect(await db.query("select 1 from public.notifications where type = 'announcement'")).toHaveLength(0);
    });
  });

  it("administrators see who has read it", async () => {
    await withSetup(`${asAdmin} ${send([USERS.tech1, USERS.tech2])}; reset role;`, USERS.admin, async (db) => {
      expect(await db.query("select user_id from public.announcement_recipients")).toHaveLength(2);
    });
  });

  it("unread messages are sent again during working hours only, and only the server may do it", async () => {
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("select public.queue_announcement_reminders()")).toMatch(/permission denied/);
    });
    const when = (t: string) => `((now() at time zone 'Europe/Malta')::date + time '${t}') at time zone 'Europe/Malta'`;
    const setup = (t: string) => `${asAdmin} ${send([USERS.tech1, USERS.tech2])}; reset role;
      update public.announcement_recipients set last_sent_at = ${when(t)} - interval '3 hours';
      update public.announcement_recipients set read_at = now() where user_id = '${USERS.tech2}';
      select public.queue_announcement_reminders(${when(t)}); select public.queue_announcement_reminders(${when(t)});`;
    const count = async (db: { query: (s: string) => Promise<Row[]> }) =>
      (await db.query("select 1 from public.notifications where type = 'announcement'")).length;
    // Midday: tech1 (unread) gets one reminder (not two); tech2 (read) gets none.
    await withSetup(setup("12:00"), USERS.tech1, async (db) => expect(await count(db)).toBe(2));
    await withSetup(setup("12:00"), USERS.tech2, async (db) => expect(await count(db)).toBe(1));
    // Night: nothing new.
    await withSetup(setup("23:30"), USERS.tech1, async (db) => expect(await count(db)).toBe(1));
  });
});

// ---------------------------------------------------------------------------
describe("general tasks (not linked to a project)", () => {
  type Row = Record<string, unknown>;
  const as = (u: string) => `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const ID = "60000000-0000-4000-8000-000000000001";
  // The manager creates a task and gives it to tech1.
  const create = `${as(USERS.manager)}
    insert into public.general_tasks (id, title, created_by) values ('${ID}', 'Chase ABC Ltd for tender update', '${USERS.manager}');
    insert into public.general_task_assignees (task_id, user_id) values ('${ID}', '${USERS.tech1}');
    reset role;`;

  it("only managers and administrators can create them", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(`insert into public.general_tasks (title, created_by) values ('x', '${USERS.tech1}')`)).toMatch(/row-level security/);
    });
    await asUser(USERS.manager, async (db) => {
      expect(await db.query(`insert into public.general_tasks (title, created_by) values ('x', '${USERS.manager}') returning id`)).toHaveLength(1);
    });
  });

  it("the person assigned is notified and sees it; others don't", async () => {
    await withSetup(create, USERS.tech1, async (db) => {
      expect(await db.query("select title from public.general_tasks")).toEqual([{ title: "Chase ABC Ltd for tender update" }]);
      const notes = await db.query<Row>("select type, title from public.notifications where link like '/my-tasks?general=%'");
      expect(notes).toEqual([{ type: "task.assigned", title: expect.stringMatching(/gave you a task: Chase ABC Ltd/) }]);
      const [{ list }] = await db.query<{ list: Row[] }>("select public.get_general_tasks() as list");
      expect(list).toHaveLength(1);
    });
    for (const u of [USERS.tech2, USERS.basic]) {
      await withSetup(create, u, async (db) => {
        expect(await db.query("select 1 from public.general_tasks")).toHaveLength(0);
        expect(await db.query("select 1 from public.general_task_assignees")).toHaveLength(0);
        const [{ list }] = await db.query<{ list: Row[] }>("select public.get_general_tasks(true) as list");
        expect(list).toHaveLength(0);
      });
    }
    await withSetup(create, USERS.admin, async (db) => {
      const [{ list }] = await db.query<{ list: Row[] }>("select public.get_general_tasks(true) as list");
      expect(list).toHaveLength(1);
    });
  });

  it("an assignee can change the status, tick the checklist and comment — but not the details", async () => {
    await withSetup(create, USERS.tech1, async (db) => {
      await db.query(`update public.general_tasks set status = 'done', checklist = '[{"text":"Call","done":true}]' where id = '${ID}'`);
      const [t] = await db.query<Row>(`select status, completed_at from public.general_tasks where id = '${ID}'`);
      expect(t.status).toBe("done");
      expect(t.completed_at).not.toBeNull();
      expect(await db.fails(`update public.general_tasks set title = 'Other' where id = '${ID}'`)).toMatch(/Only the person who created/);
      expect(await db.fails(`insert into public.general_task_assignees (task_id, user_id) values ('${ID}', '${USERS.tech2}')`)).toMatch(/row-level security/);
      expect(await db.query(`delete from public.general_tasks where id = '${ID}' returning id`)).toHaveLength(0);
      await db.query(`insert into public.general_task_comments (task_id, author_id, body) values ('${ID}', '${USERS.tech1}', 'Called — reply Monday')`);
    });
    // The creator hears about it.
    await withSetup(`${create} ${as(USERS.tech1)} update public.general_tasks set status = 'done' where id = '${ID}';
      insert into public.general_task_comments (task_id, author_id, body) values ('${ID}', '${USERS.tech1}', 'Done'); reset role;`, USERS.manager, async (db) => {
      const types = (await db.query<Row>("select type from public.notifications where link like '/my-tasks?general=%' order by created_at")).map((r) => r.type);
      expect(types.sort()).toEqual(["task.comment", "task.status"]);
    });
  });

  it("other people can't comment, and the creator can edit and delete", async () => {
    await withSetup(create, USERS.tech2, async (db) => {
      expect(await db.fails(`insert into public.general_task_comments (task_id, author_id, body) values ('${ID}', '${USERS.tech2}', 'x')`)).toMatch(/row-level security/);
    });
    await withSetup(create, USERS.manager, async (db) => {
      await db.query(`update public.general_tasks set title = 'Chase ABC Ltd (urgent)', due_date = '2030-01-09' where id = '${ID}'`);
      expect(await db.query(`delete from public.general_tasks where id = '${ID}' returning id`)).toHaveLength(1);
    });
  });

  it("due reminders go to the people assigned, once, and only the server may run them", async () => {
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("select public.create_general_task_due_notifications()")).toMatch(/permission denied/);
    });
    await withSetup(`${create} update public.general_tasks set due_date = public.malta_today() + 1;
      select public.create_general_task_due_notifications(); select public.create_general_task_due_notifications();`, USERS.tech1, async (db) => {
      expect(await db.query("select title from public.notifications where type = 'task.due_soon'")).toEqual([{ title: "Due tomorrow: Chase ABC Ltd for tender update" }]);
    });
  });
});

// ---------------------------------------------------------------------------
describe("important messages: when repeats are sent", () => {
  type Row = Record<string, unknown>;
  const asAdmin = `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.admin}","role":"authenticated"}', true);`;
  // 2030-01-09 is a Wednesday, 2030-01-12 a Saturday.
  const at = (local: string) => `'${local}'::timestamp at time zone 'Europe/Malta'`;
  const scenario = (sendArgs: string, runAt: string, extra = "") => `
    ${extra}
    ${asAdmin} select public.send_announcement('Site closed', 'Stay away.', array['${USERS.tech1}'::uuid], 2::smallint${sendArgs}); reset role;
    update public.announcements set created_at = ${at("2030-01-09 06:00")};
    update public.announcement_recipients set last_sent_at = ${at(runAt)} - interval '3 hours';
    select public.queue_announcement_reminders(${at(runAt)});`;
  const repeats = async (db: { query: (s: string) => Promise<Row[]> }) =>
    (await db.query("select 1 from public.notifications where type = 'announcement' and title like 'Reminder%'")).length;

  it("uses the default window from Admin → Settings (07:00–17:00)", async () => {
    await withSetup(scenario("", "2030-01-09 16:45"), USERS.tech1, async (db) => expect(await repeats(db)).toBe(1));
    await withSetup(scenario("", "2030-01-09 17:30"), USERS.tech1, async (db) => expect(await repeats(db)).toBe(0));
    await withSetup(scenario("", "2030-01-09 17:30", "update public.app_settings set message_repeat_to = '18:00';"), USERS.tech1, async (db) =>
      expect(await repeats(db)).toBe(1),
    );
  });

  it("can be changed for one message, including weekdays only and how many days", async () => {
    const evening = ", '18:00'::time, '21:00'::time";
    await withSetup(scenario(evening, "2030-01-09 20:00"), USERS.tech1, async (db) => expect(await repeats(db)).toBe(1));
    await withSetup(scenario(evening, "2030-01-09 12:00"), USERS.tech1, async (db) => expect(await repeats(db)).toBe(0));
    await withSetup(scenario(", null, null, true, 7::smallint", "2030-01-12 10:00"), USERS.tech1, async (db) => expect(await repeats(db)).toBe(0)); // Saturday, weekdays only
    await withSetup(scenario(", null, null, false, 7::smallint", "2030-01-12 10:00"), USERS.tech1, async (db) => expect(await repeats(db)).toBe(1)); // Saturday allowed
    await withSetup(scenario(", null, null, null, 1::smallint", "2030-01-11 10:00"), USERS.tech1, async (db) => expect(await repeats(db)).toBe(0)); // after 1 day: stop
  });

  it("rejects a window that ends before it starts", async () => {
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("update public.app_settings set message_repeat_from = '18:00', message_repeat_to = '08:00' where id")).toMatch(/message_window/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("audit trail and recycle bin", () => {
  type Row = Record<string, unknown>;
  const as = (u: string) => `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const T = TASKS.vallettaPartitions;
  // tech1 is on the task; the manager adds a checklist step and comment, then deletes it.
  const del = `${as(USERS.manager)}
    insert into public.task_assignees (task_id, user_id) values ('${T}', '${USERS.tech1}') on conflict do nothing;
    insert into public.task_checklist_items (task_id, title) values ('${T}', 'Measure');
    insert into public.comments (task_id, author_id, body) values ('${T}', '${USERS.manager}', 'Keep this');
    update public.tasks set progress = 40 where id = '${T}';
    delete from public.tasks where id = '${T}';
    reset role;`;

  it("only administrators can read the audit log and recycle bin", async () => {
    for (const u of [USERS.manager, USERS.tech1]) {
      await withSetup(del, u, async (db) => {
        expect(await db.query("select 1 from public.audit_log")).toHaveLength(0);
        expect(await db.query("select 1 from public.deleted_tasks")).toHaveLength(0);
        expect(await db.fails("insert into public.audit_log (action, entity) values ('x', 'y')")).toMatch(/permission denied/);
      });
    }
  });

  it("records who changed and deleted a task, with readable details", async () => {
    await withSetup(del, USERS.admin, async (db) => {
      const rows = await db.query<Row>(`select action, actor_name, title, changes from public.audit_log where entity = 'task' and entity_id = '${T}' order by id`);
      const actions = rows.map((r) => r.action);
      expect(actions).toEqual(expect.arrayContaining(["assigned", "updated", "deleted"]));
      const upd = rows.find((r) => r.action === "updated")!;
      expect(upd.changes).toEqual({ progress: [expect.anything(), 40] });
      expect(rows.at(-1)).toMatchObject({ action: "deleted", actor_name: expect.stringMatching(/\S/) });
      const [bin] = await db.query<Row>(`select title, deleted_by from public.deleted_tasks where task_id = '${T}'`);
      expect(bin.deleted_by).toBe(USERS.manager);
    });
  });

  it("an administrator can restore a deleted task with its checklist, comments and people", async () => {
    await withSetup(`${del} ${as(USERS.admin)} select public.restore_task('${T}'); reset role;`, USERS.tech1, async (db) => {
      expect(await db.query(`select title from public.tasks where id = '${T}'`)).toHaveLength(1);
      expect(await db.query(`select 1 from public.task_checklist_items where task_id = '${T}' and title = 'Measure'`)).toHaveLength(1);
      expect(await db.query(`select 1 from public.comments where task_id = '${T}' and body = 'Keep this'`)).toHaveLength(1);
      expect(await db.query(`select 1 from public.task_assignees where task_id = '${T}' and user_id = '${USERS.tech1}'`)).toHaveLength(1);
      expect((await db.query<Row>(`select action from public.activity_log where task_id = '${T}' order by id desc limit 1`))[0].action).toBe("task.restored");
    });
    await withSetup(del, USERS.manager, async (db) => {
      expect(await db.fails(`select public.restore_task('${T}')`)).toMatch(/Only administrators/);
    });
  });

  it("deleting a group keeps its tasks in the recycle bin; restoring puts them in another group", async () => {
    await withSetup(`${as(USERS.manager)} delete from public.groups where id = '${GROUPS.vallettaInProgress}'; reset role;
        ${as(USERS.admin)} select public.restore_task('${T}'); reset role;`, USERS.admin, async (db) => {
      const [t] = await db.query<Row>(`select group_id from public.tasks where id = '${T}'`);
      expect(t.group_id).not.toBe(GROUPS.vallettaInProgress);
      expect(await db.query("select 1 from public.audit_log where entity = 'group' and action = 'deleted'")).toHaveLength(1);
    });
  });

  it("records level changes and people added to projects", async () => {
    await withSetup(`${as(USERS.admin)} update public.profiles set role = 'manager' where id = '${USERS.tech2}';
        insert into public.project_members (project_id, user_id) values ('${PROJECTS.valletta}', '${USERS.tech2}'); reset role;`, USERS.admin, async (db) => {
      const rows = await db.query<Row>("select entity, action, changes from public.audit_log where entity in ('user', 'project_member') and created_at = now() order by id");
      expect(rows).toEqual([
        { entity: "user", action: "updated", changes: { role: ["technician", "manager"] } },
        { entity: "project_member", action: "added", changes: {} },
      ]);
    });
  });
});

// ---------------------------------------------------------------------------
describe("duplicate a task in the same project", () => {
  it("a manager on the project can copy a task into the same project, with its checklist unticked; a technician can't (0047)", async () => {
    const T = TASKS.vallettaPartitions;
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(`select public.copy_task_to_projects('${T}', '[{"project_id":"${PROJECTS.valletta}","group_id":"${GROUPS.vallettaInProgress}"}]'::jsonb)`)).toMatch(/can't add tasks/);
    });
    await withSetup(
      `insert into public.task_checklist_items (task_id, title, is_done) values ('${T}', 'Measure', true);`,
      USERS.manager,
      async (db) => {
        const [{ r }] = await db.query<{ r: { project_id: string; task_id: string }[] }>(
          `select public.copy_task_to_projects('${T}', '[{"project_id":"${PROJECTS.valletta}","group_id":"${GROUPS.vallettaInProgress}"}]'::jsonb) as r`,
        );
        expect(r[0].project_id).toBe(PROJECTS.valletta);
        const [copy] = await db.query<{ title: string; group_id: string }>(`select title, group_id from public.tasks where id = '${r[0].task_id}'`);
        const [orig] = await db.query<{ title: string }>(`select title from public.tasks where id = '${T}'`);
        expect(copy.title).toBe(orig.title);
        expect(await db.query(`select is_done from public.task_checklist_items where task_id = '${r[0].task_id}'`)).toEqual([{ is_done: false }]);
      },
    );
  });
  it("someone not on the project can't", async () => {
    await asUser(USERS.tech2, async (db) => {
      expect(await db.fails(`select public.copy_task_to_projects('${TASKS.vallettaPartitions}', '[{"project_id":"${PROJECTS.valletta}"}]'::jsonb)`)).toMatch(/Task not found|can't add/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("material requests: delivery documents and received on site", () => {
  type Row = Record<string, unknown>;
  const req = "75000000-0000-4000-8000-000000000001";
  const as = (u: string) => `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const setup = `${as(USERS.tech1)}
    select public.create_material_request('${req}', '${PROJECTS.valletta}', null, false, null,
      '[{"name":"Plasterboard 12.5mm","quantity":40,"unit":"sheets"},{"name":"Drywall screws","quantity":2,"unit":"boxes"}]'::jsonb);
    set constraints all immediate;
    reset role;`;
  const items = `(select jsonb_agg(jsonb_build_object('item_id', id, 'delivered_qty', case when name like 'Plaster%' then 40 else 1 end)) from public.material_request_items where request_id = '${req}')`;

  it("anyone on the project can attach a delivery note; managers are told; others can't", async () => {
    await withSetup(`${setup} ${as(USERS.tech1)}
        insert into public.material_request_documents (id, request_id, project_id, kind, storage_path, file_name, uploaded_by)
        values (gen_random_uuid(), '${req}', '${PROJECTS.valletta}', 'delivery_note', '${PROJECTS.valletta}/materials/${req}/docs/a.jpg', 'Delivery note.jpg', '${USERS.tech1}');
        reset role;`, USERS.manager, async (db) => {
      expect(await db.query("select file_name from public.material_request_documents")).toEqual([{ file_name: "Delivery note.jpg" }]);
      const notes = await db.query<Row>("select title from public.notifications where title like '%delivery note%'");
      expect(notes).toHaveLength(1);
    });
    await withSetup(setup, USERS.tech2, async (db) => {
      expect(
        await db.fails(`insert into public.material_request_documents (id, request_id, project_id, storage_path, file_name, uploaded_by)
          values (gen_random_uuid(), '${req}', '${PROJECTS.valletta}', 'x/y.pdf', 'y.pdf', '${USERS.tech2}')`),
      ).toMatch(/row-level security/);
    });
  });

  it("the technician on site marks it received; short items make it Partly delivered; managers are told", async () => {
    await withSetup(`${setup} ${as(USERS.tech1)} select public.receive_material_request('${req}', ${items}, 'Screws: 1 box short'); reset role;`, USERS.manager, async (db) => {
      const [r] = await db.query<Row>(`select status, received_by from public.material_requests where id = '${req}'`);
      expect(r).toEqual({ status: "partly_delivered", received_by: USERS.tech1 });
      expect(await db.query("select 1 from public.notifications where title like 'Received on site%'")).toHaveLength(1);
      expect(await db.query(`select body from public.material_request_comments where request_id = '${req}'`)).toEqual([{ body: "Screws: 1 box short" }]);
    });
    const all = `(select jsonb_agg(jsonb_build_object('item_id', id, 'delivered_qty', quantity)) from public.material_request_items where request_id = '${req}')`;
    await withSetup(`${setup} ${as(USERS.tech1)} select public.receive_material_request('${req}', ${all}); reset role;`, USERS.tech1, async (db) => {
      expect((await db.query<Row>(`select status from public.material_requests where id = '${req}'`))[0].status).toBe("delivered");
    });
  });

  it("people not on the project, and Basic users, can't mark it received", async () => {
    for (const u of [USERS.tech2, USERS.basic]) {
      await withSetup(setup, u, async (db) => {
        expect(await db.fails(`select public.receive_material_request('${req}', '[]'::jsonb)`)).toMatch(/Request not found/);
      });
    }
  });
});

// ---------------------------------------------------------------------------
describe("variations (VO-001 …)", () => {
  type Row = Record<string, unknown>;
  const T = TASKS.vallettaPartitions;
  const as = (u: string) => `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const make = (title = "null") =>
    `select public.create_variation('${PROJECTS.valletta}', '${T}', ${title}, 'Client wants 2 extra doors', 'Mr Borg (client)', '2030-01-09')`;

  it("a manager creates VO-001 from a task: the original stays as it was; numbers go up", async () => {
    await withSetup(`${as(USERS.manager)} ${make()}; ${make("'Extra socket in kitchen'")}; reset role;`, USERS.manager, async (db) => {
      const vos = await db.query<Row>(`select title, variation_no, variation_of, variation_approval, variation_requested_by from public.tasks where variation_no is not null order by variation_no`);
      expect(vos).toHaveLength(2);
      expect(vos[0]).toMatchObject({ variation_no: 1, variation_of: T, variation_approval: "pending", variation_requested_by: "Mr Borg (client)" });
      expect(String(vos[0].title)).toMatch(/^VO-001 · /);
      expect(vos[1].title).toBe("VO-002 · Extra socket in kitchen");
      const [g] = await db.query<Row>(`select g.name from public.tasks t join public.groups g on g.id = t.group_id where t.variation_no = 1`);
      expect(g.name).toBe("Variations");
      expect(await db.query("select 1 from public.groups where project_id = '" + PROJECTS.valletta + "' and name = 'Variations'")).toHaveLength(1);
      const [orig] = await db.query<Row>(`select variation_no from public.tasks where id = '${T}'`);
      expect(orig.variation_no).toBeNull();
    });
  });

  it("technicians can't create variations or change them (they view tasks only — 0047)", async () => {
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(make())).toMatch(/Only managers/);
    });
    await withSetup(`${as(USERS.manager)} ${make()}; reset role;`, USERS.tech1, async (db) => {
      expect(await db.query("update public.tasks set variation_approval = 'approved' where variation_no = 1 returning id")).toHaveLength(0);
      expect(await db.query("update public.tasks set progress = 50 where variation_no = 1 returning id")).toHaveLength(0);
      expect(await count(db, "select 1 from public.tasks where variation_no = 1")).toBe(1);
    });
    await withSetup(`${as(USERS.manager)} ${make()}; update public.tasks set variation_approval = 'approved' where variation_no = 1; reset role;`, USERS.manager, async (db) => {
      expect((await db.query<Row>("select variation_approval from public.tasks where variation_no = 1"))[0].variation_approval).toBe("approved");
    });
  });
});

// ---------------------------------------------------------------------------
describe("banner at the top of the app (administrators only)", () => {
  type Row = Record<string, unknown>;
  const seen = async (db: { query: <T = Row>(s: string) => Promise<T[]> }) =>
    (await db.query<{ body: string }>("select body from public.my_banner_messages()")).map((r) => r.body).sort();

  it("each person sees only live messages meant for them", async () => {
    const sql = `
      insert into public.banner_messages (body, created_by) values ('for everyone', '${USERS.admin}');
      insert into public.banner_messages (body, created_by, audience_type, audience_roles) values ('technicians', '${USERS.admin}', 'levels', '{technician}');
      insert into public.banner_messages (body, created_by, audience_type, audience_projects) values ('valletta team', '${USERS.admin}', 'projects', '{${PROJECTS.valletta}}');
      insert into public.banner_messages (body, created_by, audience_type, audience_people) values ('just tech2', '${USERS.admin}', 'people', '{${USERS.tech2}}');
      insert into public.banner_messages (body, created_by, paused) values ('paused', '${USERS.admin}', true);
      insert into public.banner_messages (body, created_by, starts_at) values ('later', '${USERS.admin}', now() + interval '1 day');
      insert into public.banner_messages (body, created_by, starts_at, ends_at) values ('over', '${USERS.admin}', now() - interval '2 days', now() - interval '1 day');`;
    await withSetup(sql, USERS.tech1, async (db) => {
      expect(await seen(db)).toEqual(["for everyone", "technicians", "valletta team"]);
      // Reading the table directly gives the same: nothing that isn't meant for them.
      expect(await count(db, "select 1 from public.banner_messages")).toBe(3);
    });
    await withSetup(sql, USERS.tech2, async (db) => expect(await seen(db)).toEqual(["for everyone", "just tech2", "technicians"]));
    await withSetup(sql, USERS.manager, async (db) => expect(await seen(db)).toEqual(["for everyone", "valletta team"])); // the manager is on Valletta
    await withSetup(sql, USERS.pending, async (db) => expect(await seen(db)).toEqual([]));
    await withSetup(sql, USERS.admin, async (db) => {
      // Administrators manage all of them, but their own banner only shows what's meant for them.
      expect(await count(db, "select 1 from public.banner_messages")).toBe(7);
      expect(await seen(db)).toEqual(["for everyone"]);
    });
  });

  it("only administrators add, change or remove messages — and it's in the audit log", async () => {
    const sql = `insert into public.banner_messages (id, body, created_by) values ('50000000-0000-4000-8000-0000000000b1', 'site closed Friday', '${USERS.admin}');`;
    for (const u of [USERS.manager, USERS.tech1]) {
      await withSetup(sql, u, async (db) => {
        expect(await db.fails(`insert into public.banner_messages (body, created_by) values ('x', '${u}')`)).toMatch(/row-level security/);
        await db.query("update public.banner_messages set body = 'hacked'");
        await db.query("delete from public.banner_messages");
        expect((await db.query<Row>("select body from public.my_banner_messages()")).map((r) => r.body)).toEqual(["site closed Friday"]);
      });
    }
    await asUser(USERS.admin, async (db) => {
      await db.query(`insert into public.banner_messages (body, tone, ends_at) values ('Toolbox talk', 'reminder', now() + interval '3 days')`);
      await db.query("update public.banner_messages set paused = true where body = 'Toolbox talk'");
      await db.query("delete from public.banner_messages where body = 'Toolbox talk'");
      const log = await db.query<Row>("select action from public.audit_log where entity = 'banner' and created_at = now() order by id");
      expect(log.map((r) => r.action)).toEqual(["created", "updated", "deleted"]);
      expect(await db.fails(`insert into public.banner_messages (body, starts_at, ends_at) values ('bad', now(), now() - interval '1 hour')`)).toMatch(/check/);
      expect(await db.fails(`insert into public.banner_messages (body, link) values ('bad link', 'javascript:alert(1)')`)).toMatch(/check/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("modules: Aftersales (tickets)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: "agent" | "manager") =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const as = (u: string) => `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const T = "60000000-0000-4000-8000-0000000000a1";
  const C = "60000000-0000-4000-8000-0000000000c1";
  const ticket = `
    insert into public.as_customers (id, name, created_by) values ('${C}', 'Solair Owners Assoc.', '${USERS.admin}');
    insert into public.as_tickets (id, subject, customer_id, created_by) values ('${T}', 'Fire panel beeping', '${C}', '${USERS.admin}');`;

  it("people without the module see nothing and can't add anything — even managers", async () => {
    for (const u of [USERS.manager, USERS.tech1, USERS.basic]) {
      await withSetup(ticket, u, async (db) => {
        // Since 0076 managers have the CRM module: they see Clients & sites (customers, contacts, sites) — never tickets.
        const crm = u === USERS.manager ? ["as_customers", "as_contacts", "as_sites"] : [];
        for (const t of ["as_tickets", "as_customers", "as_messages", "as_categories", "as_contacts", "as_sites", "as_files"]) {
          if (!crm.includes(t)) expect(await count(db, `select 1 from public.${t}`), t).toBe(0);
        }
        expect(await db.fails(`insert into public.as_tickets (subject, created_by) values ('x', '${u}')`)).toMatch(/row-level security/);
        if (u !== USERS.manager) expect(await db.fails(`insert into public.as_customers (name) values ('x')`)).toMatch(/row-level security/);
        expect(await db.fails(`insert into storage.objects (bucket_id, name, owner_id) values ('aftersales', 'tickets/${T}/a.pdf', '${u}')`)).toMatch(/row-level security/);
      });
    }
  });

  it("only administrators give access; a pending account gets nothing even with access", async () => {
    await asUser(USERS.manager, async (db) => {
      expect(await db.fails(grant(USERS.manager, "manager"))).toMatch(/row-level security/);
    });
    await withSetup(`${grant(USERS.pending, "manager")} ${ticket}`, USERS.pending, async (db) => {
      expect(await count(db, "select 1 from public.as_tickets")).toBe(0);
    });
    await asUser(USERS.admin, async (db) => {
      await db.query(grant(USERS.tech1, "agent"));
      expect(await count(db, `select 1 from public.module_access where user_id = '${USERS.tech1}'`)).toBe(1);
    });
  });

  it("a new ticket gets an OGT number, a history line, and the managers are told", async () => {
    await withSetup(`${grant(USERS.manager, "manager")} ${grant(USERS.tech1, "agent")}`, USERS.tech1, async (db) => {
      const [t] = await db.query<Row>(`insert into public.as_tickets (subject, priority, created_by) values ('CCTV camera 3 offline', 'high', '${USERS.tech1}') returning id, number, status`);
      expect(Number(t.number)).toBeGreaterThanOrEqual(1001);
      expect(t.status).toBe("new");
      expect((await db.query<Row>(`select body from public.as_messages where ticket_id = '${t.id}'`)).map((r) => r.body)).toEqual(["Ticket opened"]);
    });
    await withSetup(
      `${grant(USERS.manager, "manager")} ${grant(USERS.tech1, "agent")} ${as(USERS.tech1)} insert into public.as_tickets (subject, created_by) values ('Intercom dead', '${USERS.tech1}'); reset role;`,
      USERS.manager,
      async (db) => {
        expect((await db.query<Row>("select title from public.notifications where type = 'ticket.new'")).map((r) => r.title)[0]).toMatch(/^New ticket OGT-\d+$/);
      },
    );
  });

  it("assigning, replying and the customer writing back move the status along", async () => {
    const setup = `${grant(USERS.tech1, "agent")} ${ticket}`;
    await withSetup(setup, USERS.admin, async (db) => {
      const status = async () => (await db.query<Row>(`select status, first_response_at from public.as_tickets where id = '${T}'`))[0];
      await db.query(`update public.as_tickets set assigned_to = '${USERS.tech1}' where id = '${T}'`);
      expect((await status()).status).toBe("assigned");
      await db.query(`insert into public.as_messages (ticket_id, kind, author_id, body) values ('${T}', 'reply', '${USERS.admin}', 'We will visit tomorrow')`);
      const s = await status();
      expect(s.status).toBe("in_progress");
      expect(s.first_response_at).not.toBeNull();
      await db.query(`update public.as_tickets set status = 'resolved' where id = '${T}'`);
      expect((await db.query<Row>(`select resolved_at from public.as_tickets where id = '${T}'`))[0].resolved_at).not.toBeNull();
      await db.query(`insert into public.as_messages (ticket_id, kind, author_id, from_name, body) values ('${T}', 'customer', '${USERS.admin}', 'Mr Borg', 'Still beeping')`);
      expect((await status()).status).toBe("in_progress");
      const history = (await db.query<Row>(`select body from public.as_messages where ticket_id = '${T}' and kind = 'event' order by created_at, body`)).map((r) => r.body);
      expect(history.some((h) => /^Assigned to \S/.test(String(h)))).toBe(true);
      expect(history.some((h) => String(h).startsWith("Status: In progress → Resolved"))).toBe(true);
      expect(await count(db, "select 1 from public.audit_log where entity = 'ticket' and created_at = now()")).toBeGreaterThanOrEqual(2);
    });
    await withSetup(`${setup} update public.as_tickets set assigned_to = '${USERS.tech1}' where id = '${T}';`, USERS.tech1, async (db) => {
      expect((await db.query<Row>("select title from public.notifications where type = 'ticket.assigned'")).length).toBe(1);
    });
  });

  it("ticket numbers read OGT-… in notifications and the audit log", async () => {
    await withSetup(`${grant(USERS.tech1, "agent")} ${ticket} update public.as_tickets set assigned_to = '${USERS.tech1}' where id = '${T}';`, USERS.tech1, async (db) => {
      expect((await db.query<Row>("select title from public.notifications where type = 'ticket.assigned'"))[0].title).toMatch(/^OGT-\d+ was given to you$/);
    });
    await withSetup(ticket, USERS.admin, async (db) => {
      expect((await db.query<Row>(`select title from public.audit_log where entity = 'ticket' and entity_id = '${T}'`))[0].title).toMatch(/^OGT-\d+ · Fire panel beeping$/);
    });
  });

  it("tickets only go to people with the module; members are listed only to members", async () => {
    await withSetup(`${grant(USERS.tech1, "agent")} ${ticket}`, USERS.admin, async (db) => {
      expect(await db.fails(`update public.as_tickets set assigned_to = '${USERS.tech2}' where id = '${T}'`)).toMatch(/can't use Aftersales/);
      const names = (await db.query<Row>("select user_id, level from public.module_members('aftersales')")).map((r) => `${r.user_id}:${r.level}`);
      expect(names).toEqual(expect.arrayContaining([`${USERS.admin}:manager`, `${USERS.tech1}:agent`]));
      expect(names).toHaveLength(2);
    });
    await asUser(USERS.tech2, async (db) => expect(await count(db, "select * from public.module_members('aftersales')")).toBe(0));
  });

  it("agents work on tickets but can't delete them, change categories, or fake history", async () => {
    await withSetup(`${grant(USERS.tech1, "agent")} ${ticket}`, USERS.tech1, async (db) => {
      expect(await count(db, "select 1 from public.as_categories")).toBe(10);
      await db.query(`insert into public.as_messages (ticket_id, kind, author_id, body) values ('${T}', 'note', '${USERS.tech1}', 'Panel needs new battery')`);
      expect(await db.fails(`insert into public.as_messages (ticket_id, kind, author_id, body) values ('${T}', 'event', '${USERS.tech1}', 'Ticket closed')`)).toMatch(/row-level security/);
      expect(await db.fails(`insert into public.as_messages (ticket_id, kind, author_id, body) values ('${T}', 'note', '${USERS.admin}', 'as someone else')`)).toMatch(/row-level security/);
      expect(await db.fails("update public.as_messages set body = 'edited'")).toMatch(/permission denied/);
      expect(await db.fails("insert into public.as_categories (name) values ('Lifts')")).toMatch(/row-level security/);
      await db.query(`delete from public.as_tickets where id = '${T}'`);
      expect(await count(db, "select 1 from public.as_tickets")).toBe(1);
      expect(await db.fails(`insert into storage.objects (bucket_id, name, owner_id) values ('aftersales', 'tickets/${T}/a.pdf', '${USERS.tech1}')`)).toBeNull();
      expect(await db.fails(`insert into public.as_files (id, ticket_id, storage_path, file_name, uploaded_by) values (gen_random_uuid(), '${T}', 'elsewhere/a.pdf', 'a.pdf', '${USERS.tech1}')`)).toMatch(/row-level security/);
    });
    await withSetup(`${grant(USERS.manager, "manager")} ${ticket}`, USERS.manager, async (db) => {
      await db.query("insert into public.as_categories (name, position) values ('Lifts', 11)");
      await db.query(`delete from public.as_tickets where id = '${T}'`);
      expect(await count(db, "select 1 from public.as_tickets")).toBe(0);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Aftersales email (Gmail)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: "agent" | "manager") =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const connected = `update public.as_mail_settings set mailbox = 'support@oriongroup.com.mt', refresh_token = 'secret-refresh', access_token = 'secret-access', connected_at = now();`;

  it("the mailbox keys are never readable — not even by administrators", async () => {
    await withSetup(connected, USERS.admin, async (db) => {
      expect(await db.fails("select refresh_token from public.as_mail_settings")).toMatch(/permission denied/);
      const status = (await db.query<Row>("select public.aftersales_mail_status() as s"))[0].s as Record<string, unknown>;
      expect(status).toMatchObject({ mailbox: "support@oriongroup.com.mt", connected: true, auto_ack: true });
      expect(JSON.stringify(status)).not.toMatch(/secret-/);
    });
    await withSetup(connected, USERS.manager, async (db) => {
      expect((await db.query<Row>("select public.aftersales_mail_status() as s"))[0].s).toBeNull();
    });
  });

  it("only Aftersales managers change the automatic reply, and it must show the ticket number", async () => {
    await withSetup(grant(USERS.tech1, "agent"), USERS.tech1, async (db) => {
      expect(await db.fails("select public.set_aftersales_mail_options(false, 'Hi {ticket}', 'Orion')")).toMatch(/Only Aftersales managers/);
    });
    await withSetup(grant(USERS.manager, "manager"), USERS.manager, async (db) => {
      expect(await db.fails("select public.set_aftersales_mail_options(true, 'Thanks, we got it', 'Orion')")).toMatch(/must include \{ticket\}/);
      await db.query("select public.set_aftersales_mail_options(true, 'Logged as {ticket}', 'Orion Aftersales')");
      expect((await db.query<Row>("select public.aftersales_mail_status() as s"))[0].s).toMatchObject({ ack_text: "Logged as {ticket}", signature: "Orion Aftersales" });
    });
  });

  it("people can't fake email details on messages", async () => {
    const T = "60000000-0000-4000-8000-0000000000e1";
    await withSetup(`${grant(USERS.tech1, "agent")} insert into public.as_tickets (id, subject, created_by) values ('${T}', 'x', '${USERS.admin}');`, USERS.tech1, async (db) => {
      expect(await db.fails(`insert into public.as_messages (ticket_id, kind, author_id, body, gmail_id) values ('${T}', 'reply', '${USERS.tech1}', 'hi', 'g1')`)).toMatch(/row-level security/);
      expect(await db.fails(`insert into public.as_messages (ticket_id, kind, author_id, body, email_message_id) values ('${T}', 'reply', '${USERS.tech1}', 'hi', '<x@y>')`)).toMatch(/row-level security/);
      expect(await db.fails(`insert into public.as_messages (ticket_id, kind, author_id, body) values ('${T}', 'reply', '${USERS.tech1}', 'hi')`)).toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------
describe("Aftersales response targets", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: "agent" | "manager") =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const mt = (local: string) => `('${local}'::timestamp at time zone 'Europe/Malta')`;
  const local = async (db: { query: <T = Row>(s: string) => Promise<T[]> }, expr: string) =>
    String((await db.query<Row>(`select to_char((${expr}) at time zone 'Europe/Malta', 'Dy YYYY-MM-DD HH24:MI') as v`))[0].v);

  it("counts working hours only: Mon–Fri 08:00–17:00, no public holidays", async () => {
    await withSetup("insert into public.as_holidays (day, name) values ('2030-01-15', 'Test holiday');", USERS.admin, async (db) => {
      // Friday 16:00 + 2 working hours → Monday 09:00
      expect(await local(db, `app.as_add_work_minutes(${mt("2030-01-11 16:00")}, 120)`)).toBe("Mon 2030-01-14 09:00");
      // Before opening time counts from 08:00
      expect(await local(db, `app.as_add_work_minutes(${mt("2030-01-14 06:30")}, 60)`)).toBe("Mon 2030-01-14 09:00");
      // Monday 16:00 + 2 h skips the Tuesday holiday → Wednesday 09:00
      expect(await local(db, `app.as_add_work_minutes(${mt("2030-01-14 16:00")}, 120)`)).toBe("Wed 2030-01-16 09:00");
      expect((await db.query<Row>(`select app.as_work_minutes_between(${mt("2030-01-11 16:00")}, ${mt("2030-01-14 09:00")}) as m`))[0].m).toBe(120);
    });
  });

  it("a ticket gets due times from its priority, and the clock stops while waiting for the customer", async () => {
    const T = "60000000-0000-4000-8000-0000000000f1";
    const setup = `insert into public.as_tickets (id, subject, priority, created_at, created_by) values ('${T}', 'Panel', 'urgent', ${mt("2030-01-11 16:00")}, '${USERS.admin}');`;
    await withSetup(setup, USERS.admin, async (db) => {
      expect(await local(db, `(select first_response_due from public.as_tickets where id = '${T}')`)).toBe("Fri 2030-01-11 17:00");
      expect(await local(db, `(select resolve_due from public.as_tickets where id = '${T}')`)).toBe("Mon 2030-01-14 16:00"); // 1 h Friday + 8 h Monday
      // Priority Low → 2 working days for the first reply.
      await db.query(`update public.as_tickets set priority = 'low' where id = '${T}'`);
      expect(await local(db, `(select first_response_due from public.as_tickets where id = '${T}')`)).toBe("Tue 2030-01-15 16:00");
      // Waiting for the customer: paused. Back in progress: the paused working time is added.
      await db.query(`update public.as_tickets set status = 'waiting' where id = '${T}'`);
      expect((await db.query<Row>(`select paused_since is not null as p from public.as_tickets where id = '${T}'`))[0].p).toBe(true);
    });
    await withSetup(
      `${setup} update public.as_tickets set status = 'waiting' where id = '${T}'; update public.as_tickets set paused_since = now() - interval '7 days' where id = '${T}';`,
      USERS.admin,
      async (db) => {
        const before = (await db.query<Row>(`select resolve_due from public.as_tickets where id = '${T}'`))[0].resolve_due as Date;
        await db.query(`update public.as_tickets set status = 'in_progress' where id = '${T}'`);
        const after = (await db.query<Row>(`select resolve_due, paused_minutes, paused_since from public.as_tickets where id = '${T}'`))[0];
        expect(Number(after.paused_minutes)).toBeGreaterThanOrEqual(4 * 540); // a week has at least 4 working days
        expect((after.resolve_due as Date).getTime()).toBeGreaterThan(before.getTime());
        expect(after.paused_since).toBeNull();
      },
    );
  });

  it("missed targets alert the person on it and the managers — once; resolved tickets close after 7 quiet days", async () => {
    const T = "60000000-0000-4000-8000-0000000000f2";
    const R = "60000000-0000-4000-8000-0000000000f3";
    const setup = `${grant(USERS.manager, "manager")} ${grant(USERS.tech1, "agent")}
      insert into public.as_tickets (id, subject, created_at, assigned_to, created_by) values ('${T}', 'Old one', now() - interval '60 days', '${USERS.tech1}', '${USERS.admin}');
      insert into public.as_tickets (id, subject, created_by) values ('${R}', 'Done one', '${USERS.admin}');
      update public.as_tickets set status = 'resolved' where id = '${R}';
      update public.as_tickets set resolved_at = now() - interval '8 days' where id = '${R}';
      select public.queue_ticket_sla_alerts(); select public.queue_ticket_sla_alerts();`;
    await withSetup(setup, USERS.tech1, async (db) => {
      const titles = (await db.query<Row>("select title from public.notifications where type = 'ticket.sla' order by title")).map((r) => r.title);
      expect(titles).toEqual([expect.stringMatching(/: first reply is overdue$/), expect.stringMatching(/: overdue — not fixed in time$/)]);
      expect((await db.query<Row>(`select status from public.as_tickets where id = '${R}'`))[0].status).toBe("closed");
    });
    await withSetup(setup, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.notifications where type = 'ticket.sla'")).toBe(2);
    });
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("select public.queue_ticket_sla_alerts()")).toMatch(/permission denied/);
    });
  });

  it("only Aftersales managers change targets and holidays", async () => {
    await withSetup(grant(USERS.tech1, "agent"), USERS.tech1, async (db) => {
      expect(await count(db, "select 1 from public.as_holidays")).toBeGreaterThanOrEqual(28);
      await db.query("update public.as_sla_settings set auto_close_days = 0");
      expect((await db.query<Row>("select auto_close_days from public.as_sla_settings"))[0].auto_close_days).toBe(7);
      expect(await db.fails("insert into public.as_holidays (day, name) values ('2030-01-01', 'x')")).toMatch(/row-level security/);
    });
    await withSetup(grant(USERS.manager, "manager"), USERS.manager, async (db) => {
      await db.query("update public.as_sla_settings set auto_close_days = 14");
      await db.query("insert into public.as_holidays (day, name) values ('2030-01-01', 'New Year')");
      expect((await db.query<Row>("select auto_close_days from public.as_sla_settings"))[0].auto_close_days).toBe(14);
    });
    await asUser(USERS.tech2, async (db) => expect(await count(db, "select 1 from public.as_sla_settings")).toBe(0));
  });
});

// ---------------------------------------------------------------------------
describe("Aftersales client portal", () => {
  type Row = Record<string, unknown>;
  const ANNA = "70000000-0000-4000-8000-0000000000a1"; // contact at Solair
  const BEN = "70000000-0000-4000-8000-0000000000b1"; // another contact at Solair
  const EVE = "70000000-0000-4000-8000-0000000000e1"; // not a contact
  const C1 = "70000000-0000-4000-8000-0000000000c1";
  const C2 = "70000000-0000-4000-8000-0000000000c2";
  const S1 = "70000000-0000-4000-8000-0000000000d1";
  const user = (id: string, email: string, confirmed = true) =>
    `insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('${id}', '${email}', ${confirmed ? "now()" : "null"}, '{"portal":true}');`;
  const base = `
    insert into public.module_access (user_id, module, level, granted_by) values ('${USERS.tech1}', 'aftersales', 'agent', '${USERS.admin}');
    insert into public.as_customers (id, name, created_by) values ('${C1}', 'Solair', '${USERS.admin}'), ('${C2}', 'Other Co', '${USERS.admin}');
    insert into public.as_contacts (customer_id, name, email) values ('${C1}', 'Anna Zammit', 'anna@solair.com.mt'), ('${C1}', 'Ben', 'ben@solair.com.mt'), ('${C2}', 'Olga', 'olga@other.com');
    insert into public.as_sites (id, customer_id, name) values ('${S1}', '${C1}', 'Block B');
    insert into public.as_tickets (number, subject, customer_id, contact_id, assigned_to, created_by)
      select 9001, 'Anna''s panel', '${C1}', id, '${USERS.tech1}', '${USERS.admin}' from public.as_contacts where email = 'anna@solair.com.mt';
    insert into public.as_tickets (number, subject, customer_id, contact_id, created_by)
      select 9002, 'Ben''s intercom', '${C1}', id, '${USERS.admin}' from public.as_contacts where email = 'ben@solair.com.mt';
    insert into public.as_tickets (number, subject, customer_id, created_by) values (9003, 'Other company', '${C2}', '${USERS.admin}');
    insert into public.as_messages (ticket_id, kind, author_id, body) select id, 'note', '${USERS.admin}', 'SECRET internal note' from public.as_tickets where number = 9001;
    insert into public.as_messages (ticket_id, kind, author_id, body) select id, 'reply', '${USERS.tech1}', 'We will come at 2' from public.as_tickets where number = 9001;
    ${user(ANNA, "Anna@Solair.com.mt")} ${user(BEN, "ben@solair.com.mt")} ${user(EVE, "eve@nowhere.com")}`;

  it("portal sign-ins never become staff accounts", async () => {
    await withSetup(base, USERS.admin, async (db) => {
      expect(await count(db, `select 1 from public.profiles where id in ('${ANNA}', '${BEN}', '${EVE}')`)).toBe(0);
    });
  });

  it("a contact sees only their own tickets — our replies, never internal notes", async () => {
    await withSetup(base, ANNA, async (db) => {
      expect((await db.query<Row>("select public.portal_me() as m"))[0].m).toMatchObject({ name: "Anna Zammit", customer: "Solair", shared: false });
      expect(((await db.query<Row>("select public.portal_tickets() as t"))[0].t as Row[]).map((t) => t.number)).toEqual([9001]);
      const t = (await db.query<Row>("select public.portal_ticket(9001) as t"))[0].t as { messages: { body: string; who: string }[] };
      expect(t.messages.map((m) => m.body)).toEqual(["We will come at 2"]);
      expect(JSON.stringify(t)).not.toMatch(/SECRET/);
      expect((await db.query<Row>("select public.portal_ticket(9002) as t"))[0].t).toBeNull();
      expect((await db.query<Row>("select public.portal_ticket(9003) as t"))[0].t).toBeNull();
      // The app's tables stay closed to portal users.
      expect(await count(db, "select 1 from public.as_tickets")).toBe(0);
      expect(await count(db, "select 1 from public.as_messages")).toBe(0);
    });
  });

  it("with sharing on, everyone at the company sees the company's tickets", async () => {
    await withSetup(`${base} update public.as_customers set portal_shared = true where id = '${C1}';`, BEN, async (db) => {
      expect(((await db.query<Row>("select public.portal_tickets() as t"))[0].t as Row[]).map((t) => t.number).sort()).toEqual([9001, 9002]);
    });
  });

  it("strangers and unconfirmed emails get nothing", async () => {
    await withSetup(base, EVE, async (db) => {
      expect((await db.query<Row>("select public.portal_me() as m"))[0].m).toBeNull();
      expect((await db.query<Row>("select public.portal_tickets() as t"))[0].t).toEqual([]);
      expect(await db.fails("select public.portal_open_ticket('x', 'y')")).toMatch(/Sign in again/);
    });
    const unconfirmed = base.replace(user(ANNA, "Anna@Solair.com.mt"), user(ANNA, "Anna@Solair.com.mt", false));
    await withSetup(unconfirmed, ANNA, async (db) => {
      expect((await db.query<Row>("select public.portal_ticket(9001) as t"))[0].t).toBeNull();
    });
  });

  it("customers reply and open requests; whoever has the ticket is told", async () => {
    await withSetup(base, ANNA, async (db) => {
      await db.query("select public.portal_add_message(9001, 'Still beeping')");
      expect(await db.fails("select public.portal_add_message(9002, 'not mine')")).toMatch(/Request not found/);
      const n = Number((await db.query<Row>(`select public.portal_open_ticket('Intercom dead', 'Flat 5 cannot hear', '${S1}') as n`))[0].n);
      expect(n).toBeGreaterThan(0);
      expect(await db.fails(`select public.portal_open_ticket('x', 'y', gen_random_uuid())`)).toMatch(/Choose one of your sites/);
      expect(((await db.query<Row>("select public.portal_tickets() as t"))[0].t as Row[]).map((t) => t.subject)).toContain("Intercom dead");
    });
    await withSetup(`${base} set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${ANNA}","role":"authenticated"}', true); select public.portal_add_message(9001, 'Still beeping'); reset role;`, USERS.tech1, async (db) => {
      expect((await db.query<Row>("select title from public.notifications where type = 'ticket.customer'"))[0].title).toMatch(/: the customer wrote$/);
      const m = (await db.query<Row>("select author_id, from_email, from_name from public.as_messages where body = 'Still beeping'"))[0];
      expect(m).toMatchObject({ author_id: null, from_email: "anna@solair.com.mt", from_name: "Anna Zammit" });
    });
  });
});

// ---------------------------------------------------------------------------
describe("comments on daily updates", () => {
  type Row = Record<string, unknown>;
  const U = "80000000-0000-4000-8000-0000000000a1";
  // tech1 posts on Valletta (members: manager, tech1, basic). tech2 is on Mosta only.
  const setup = `insert into public.daily_updates (id, project_id, author_id, work_date, work_done) values ('${U}', '${PROJECTS.valletta}', '${USERS.tech1}', '2030-01-09', 'Partitions done');`;
  const comment = (author: string, body: string, mentions = "{}") =>
    `insert into public.daily_update_comments (update_id, project_id, author_id, body, mentions) values ('${U}', '${PROJECTS.valletta}', '${author}', '${body}', '${mentions}');`;
  const as = (u: string) => `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;

  it("people who can see the update can comment; others can't see or comment", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      await db.query(comment(USERS.manager, "Did you finish level 2?"));
      expect(await count(db, "select 1 from public.daily_update_comments")).toBe(1);
      expect(await db.fails(comment(USERS.tech1, "pretending to be tech1"))).toMatch(/row-level security/);
    });
    await withSetup(`${setup} ${comment(USERS.manager, "Did you finish level 2?")}`, USERS.tech2, async (db) => {
      expect(await count(db, "select 1 from public.daily_update_comments")).toBe(0);
      expect(await db.fails(comment(USERS.tech2, "sneaky"))).toMatch(/row-level security/);
      expect(await count(db, `select * from public.daily_comment_people('${U}')`)).toBe(0);
    });
    await withSetup(setup, USERS.basic, async (db) => {
      await db.query(comment(USERS.basic, "Noted"));
      // The project must match the update's.
      expect(await db.fails(`insert into public.daily_update_comments (update_id, project_id, author_id, body) values ('${U}', '${PROJECTS.mosta}', '${USERS.basic}', 'x')`)).toMatch(/row-level security/);
    });
  });

  it("the author, earlier commenters and @mentioned people are told — not the commenter", async () => {
    const thread = `${setup} ${as(USERS.basic)} ${comment(USERS.basic, "Looks good")} reset role; ${as(USERS.manager)} ${comment(USERS.manager, "@Admin please check", `{${USERS.admin},${USERS.tech2}}`)} reset role;`;
    const titles = async (u: string) => {
      let t: string[] = [];
      await withSetup(thread, u, async (db) => {
        t = (await db.query<Row>("select type, title from public.notifications where type in ('daily.comment', 'mention') order by created_at, title")).map((r) => `${r.type}: ${r.title}`);
      });
      return t;
    };
    const author = await titles(USERS.tech1);
    expect(author).toHaveLength(2);
    expect(author.every((t) => /commented on your daily update/.test(t))).toBe(true);
    expect(await titles(USERS.basic)).toEqual([expect.stringMatching(/^daily\.comment: .* also commented on a daily update/)]);
    expect(await titles(USERS.admin)).toEqual([expect.stringMatching(/^mention: .* mentioned you on a daily update/)]);
    expect(await titles(USERS.tech2)).toEqual([]); // not on the project
    expect(await titles(USERS.manager)).toEqual([]); // the one who wrote it
  });

  it("people edit their own comments; managers and authors delete; deletions are in the audit log", async () => {
    const base = `${setup} ${comment(USERS.basic, "Looks good")}`;
    await withSetup(base, USERS.tech1, async (db) => {
      await db.query("update public.daily_update_comments set body = 'changed'");
      expect((await db.query<Row>("select body from public.daily_update_comments"))[0].body).toBe("Looks good");
      await db.query("delete from public.daily_update_comments");
      expect(await count(db, "select 1 from public.daily_update_comments")).toBe(1);
    });
    await withSetup(base, USERS.basic, async (db) => {
      await db.query(`update public.daily_update_comments set body = 'Looks great', update_id = '${U}', author_id = '${USERS.admin}'`);
      const c = (await db.query<Row>("select body, author_id, edited_at from public.daily_update_comments"))[0];
      expect(c).toMatchObject({ body: "Looks great", author_id: USERS.basic });
      expect(c.edited_at).not.toBeNull();
    });
    await withSetup(base, USERS.manager, async (db) => {
      await db.query("delete from public.daily_update_comments");
      expect(await count(db, "select 1 from public.daily_update_comments")).toBe(0);
    });
    await withSetup(`${base} delete from public.daily_update_comments;`, USERS.admin, async (db) => {
      const a = (await db.query<Row>("select title, changes from public.audit_log where entity = 'daily_comment'"))[0];
      expect(a.title).toMatch(/daily update$/);
      expect(a.changes).toMatchObject({ comment: "Looks good" });
    });
  });
});

// ---------------------------------------------------------------------------
describe("daily updates for other jobs (not a project)", () => {
  type Row = Record<string, unknown>;
  const J = "90000000-0000-4000-8000-0000000000a1";
  const job = `insert into public.daily_updates (id, project_id, author_id, work_date, work_done, job_name, job_location) values ('${J}', null, '${USERS.tech1}', public.malta_today(), 'Fixed leaking pipe', 'Call-out – Mr Borg', 'Sliema');`;
  const upload = (u: string, path: string) => `insert into storage.objects (bucket_id, name, owner_id) values ('project-files', '${path}', '${u}')`;

  it("technicians post them; the author, managers and administrators see them — nobody else", async () => {
    await asUser(USERS.tech1, async (db) => {
      await db.query(`insert into public.daily_updates (project_id, author_id, work_done, job_name) values (null, '${USERS.tech1}', 'Quote visit', 'Quote – Villa Rosa')`);
      expect(await db.fails(`insert into public.daily_updates (project_id, author_id, work_done) values (null, '${USERS.tech1}', 'no job name')`)).toMatch(/project_or_job/);
    });
    await asUser(USERS.basic, async (db) => {
      expect(await db.fails(`insert into public.daily_updates (project_id, author_id, work_done, job_name) values (null, '${USERS.basic}', 'x', 'y')`)).toMatch(/row-level security/);
    });
    for (const [u, n] of [[USERS.tech1, 1], [USERS.tech2, 0], [USERS.basic, 0], [USERS.manager, 1], [USERS.admin, 1]] as const) {
      await withSetup(job, u, async (db) => expect(await count(db, `select 1 from public.daily_updates where id = '${J}'`)).toBe(n));
    }
    await withSetup(job, USERS.manager, async (db) => {
      const feed = (await db.query<Row>("select public.get_daily_feed() as f"))[0].f as Row[];
      const item = feed.find((i) => i.id === J)!;
      expect(item).toMatchObject({ project_id: null, job_name: "Call-out – Mr Borg", job_location: "Sliema", project: { id: null, name: "Other job · Call-out – Mr Borg" } });
    });
  });

  it("someone who logged an other job counts as posted; other jobs get their own line", async () => {
    await withSetup(job, USERS.manager, async (db) => {
      const status = (await db.query<Row>("select public.get_daily_status(public.malta_today()) as s"))[0].s as { project: { id: string | null; name: string }; update_count: number; people: { user_id: string; posted: boolean }[] }[];
      const valletta = status.find((r) => r.project.id === PROJECTS.valletta)!;
      expect(valletta.people.find((p) => p.user_id === USERS.tech1)?.posted).toBe(true);
      expect(status.at(-1)).toMatchObject({ project: { id: null, name: "Other jobs (not a project)" }, update_count: 1 });
    });
  });

  it("photos: the author uploads under jobs/<their id>; others can't read them, managers can", async () => {
    const photo = `jobs/${USERS.tech1}/${J}/p1.jpg`;
    await withSetup(job, USERS.tech1, async (db) => {
      expect(await db.fails(upload(USERS.tech1, photo))).toBeNull();
      expect(await db.fails(upload(USERS.tech1, `jobs/${USERS.tech2}/${J}/p2.jpg`))).toMatch(/row-level security/);
      await db.query(`insert into public.daily_update_photos (daily_update_id, project_id, storage_path, uploaded_by) values ('${J}', null, '${photo}', '${USERS.tech1}')`);
    });
    const withPhoto = `${job} ${upload(USERS.tech1, photo)}; insert into public.daily_update_photos (daily_update_id, project_id, storage_path, uploaded_by) values ('${J}', null, '${photo}', '${USERS.tech1}');`;
    await withSetup(withPhoto, USERS.tech2, async (db) => {
      expect(await count(db, `select 1 from storage.objects where name = '${photo}'`)).toBe(0);
      expect(await count(db, "select 1 from public.daily_update_photos")).toBe(0);
    });
    await withSetup(withPhoto, USERS.manager, async (db) => {
      expect(await count(db, `select 1 from storage.objects where name = '${photo}'`)).toBe(1);
    });
  });

  it("a manager of the project can move it into the project; then the project's people see it", async () => {
    await withSetup(job, USERS.tech1, async (db) => {
      expect(await db.fails(`select public.move_daily_update_to_project('${J}', '${PROJECTS.valletta}')`)).toMatch(/Only managers/);
    });
    await withSetup(`${job} set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true); select public.move_daily_update_to_project('${J}', '${PROJECTS.valletta}'); reset role;`, USERS.basic, async (db) => {
      expect(await count(db, `select 1 from public.daily_updates where id = '${J}' and project_id = '${PROJECTS.valletta}'`)).toBe(1);
    });
  });

  it("comments work on other jobs; the author is told", async () => {
    await withSetup(
      `${job} set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true);
       insert into public.daily_update_comments (update_id, project_id, author_id, body) values ('${J}', null, '${USERS.manager}', 'Was the pipe copper?'); reset role;`,
      USERS.tech1,
      async (db) => {
        expect(await count(db, "select 1 from public.daily_update_comments")).toBe(1);
        const n = (await db.query<Row>("select title, link from public.notifications where type = 'daily.comment'"))[0];
        expect(n.title).toMatch(/commented on your daily update · Other job · Call-out – Mr Borg/);
        expect(n.link).toBe(`/daily-update?comments=${J}#update-${J}`);
      },
    );
    await withSetup(job, USERS.tech2, async (db) => {
      expect(await db.fails(`insert into public.daily_update_comments (update_id, project_id, author_id, body) values ('${J}', null, '${USERS.tech2}', 'x')`)).toMatch(/row-level security/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Time & Attendance (punch in / out)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: "agent" | "manager") =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'attendance', '${level}', '${USERS.admin}');`;
  const L = "a0000000-0000-4000-8000-0000000000a1";
  // The office in Valletta, 150 m radius.
  const office = `insert into public.ta_locations (id, name, lat, lng, radius_m) values ('${L}', 'Head office', 35.8989, 14.5146, 150);`;
  const punch = (kind: string, lat = "null", lng = "null", acc = "null", extra = "") =>
    `select * from public.ta_punch('${kind}', ${lat}, ${lng}, ${acc}${extra})`;
  // A punch by tech1 13 hours ago (made by the database owner in the setup).
  const oldIn = `insert into public.ta_punches (user_id, kind, at, place, source, edit_reason) values ('${USERS.tech1}', 'in', now() - interval '13 hours', 'no_location', 'manager', 'seed');`;

  it("only administrators at first: nobody else can punch or see anything, even managers", async () => {
    for (const u of [USERS.manager, USERS.tech1, USERS.basic]) {
      await withSetup(`${office} ${oldIn}`, u, async (db) => {
        expect(await db.fails(punch("in"))).toMatch(/don't have Time & Attendance/);
        expect(await count(db, "select 1 from public.ta_punches")).toBe(0);
        expect(await count(db, "select 1 from public.ta_locations")).toBe(0);
        expect(await count(db, "select * from public.ta_last_punches()")).toBe(0);
      });
    }
    await withSetup(`${office} ${oldIn}`, USERS.admin, async (db) => {
      expect(await count(db, "select 1 from public.ta_punches")).toBe(1);
      expect((await db.query<Row>(punch("in", "35.8990", "14.5147", "20")))[0]).toMatchObject({ kind: "in", place: "on_site", location_name: "Head office", source: "app" });
    });
    await asUser(USERS.manager, async (db) => {
      expect(await db.fails(grant(USERS.tech1, "agent"))).toMatch(/row-level security/);
    });
  });

  it("an employee punches in and out with the server's time; on site, away or no location", async () => {
    await withSetup(`${grant(USERS.tech1, "agent")} ${office}`, USERS.tech1, async (db) => {
      const [p] = await db.query<Row>(punch("in", "35.8990", "14.5147", "15"));
      expect(p).toMatchObject({ user_id: USERS.tech1, place: "on_site", location_id: L, source: "app" });
      expect(Number(p.distance_m)).toBeLessThan(30);
      expect(await db.fails(punch("in"))).toMatch(/already punched in/);
      // ~1 km away from the office.
      const [o] = await db.query<Row>(punch("out", "35.9079", "14.5146", "10"));
      expect(o).toMatchObject({ kind: "out", place: "away", location_name: "Head office" });
      expect(Number(o.distance_m)).toBeGreaterThan(900);
      expect(await db.fails(punch("out"))).toMatch(/not punched in/);
    });
    await withSetup(`${grant(USERS.tech1, "agent")} ${office}`, USERS.tech1, async (db) => {
      // Location refused: still saved, marked "no location". Big accuracy on the edge still counts (up to 100 m).
      expect((await db.query<Row>(punch("in")))[0]).toMatchObject({ place: "no_location", lat: null, distance_m: null });
    });
  });

  it("employees only see their own punches and can't add, change or delete them directly", async () => {
    await withSetup(`${grant(USERS.tech1, "agent")} ${grant(USERS.tech2, "agent")} ${oldIn}`, USERS.tech2, async (db) => {
      expect(await count(db, "select 1 from public.ta_punches")).toBe(0);
      expect(await db.fails(`insert into public.ta_punches (user_id, kind, source, edit_reason) values ('${USERS.tech2}', 'in', 'manager', 'x')`)).toMatch(/row-level security/);
      await db.query(punch("in"));
      expect(await count(db, "select 1 from public.ta_punches")).toBe(1);
      expect(await count(db, "select * from public.ta_last_punches()")).toBe(1);
      await db.query(`update public.ta_punches set at = now() - interval '3 hours', edit_reason = 'earlier'`);
      expect(await count(db, "select 1 from public.ta_punches where at < now() - interval '1 hour'")).toBe(0);
      await db.query("delete from public.ta_punches");
      expect(await count(db, "select 1 from public.ta_punches")).toBe(1);
      expect(await db.fails(`insert into public.ta_locations (name, lat, lng) values ('Home', 35.9, 14.5)`)).toMatch(/row-level security/);
    });
  });

  it("no signal: the punch keeps the time it was tapped, sending it twice saves it once", async () => {
    await withSetup(grant(USERS.tech1, "agent"), USERS.tech1, async (db) => {
      const ref = "a0000000-0000-4000-8000-0000000000f1";
      const tapped = ", null, null, now() - interval '1 hour', '" + ref + "'";
      const [a] = await db.query<Row>(punch("in", "null", "null", "null", tapped));
      const [b] = await db.query<Row>(punch("in", "null", "null", "null", tapped));
      expect(a.id).toBe(b.id);
      expect(a.source).toBe("offline");
      expect(await count(db, "select 1 from public.ta_punches where at < now() - interval '59 minutes'")).toBe(1);
      expect(await db.fails(punch("out", "null", "null", "null", ", null, null, now() - interval '2 days'"))).toMatch(/more than a day old/);
      expect(await db.fails(punch("out", "null", "null", "null", ", null, null, now() - interval '2 hours'"))).toMatch(/later punch/);
    });
  });

  it("managers see everyone, add missed punches and correct them — always with a reason, in the audit log", async () => {
    await withSetup(`${grant(USERS.manager, "manager")} ${grant(USERS.tech1, "agent")} ${oldIn}`, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.ta_punches")).toBe(1);
      expect((await db.query<Row>("select * from public.ta_last_punches()"))[0]).toMatchObject({ user_id: USERS.tech1, kind: "in" });
      expect(await db.fails(`insert into public.ta_punches (user_id, kind, source) values ('${USERS.tech1}', 'out', 'manager')`)).toMatch(/row-level security/);
      const [added] = await db.query<Row>(`insert into public.ta_punches (user_id, kind, at, source, edit_reason) values ('${USERS.tech1}', 'out', now() - interval '4 hours', 'manager', 'Forgot to punch out') returning *`);
      expect(added.edited_by).toBe(USERS.manager);
      expect(await db.fails(`update public.ta_punches set at = at + interval '30 minutes' where id = '${added.id}'`)).toMatch(/Write why/);
      await db.query(`update public.ta_punches set at = at + interval '30 minutes', edit_reason = 'Left at 5:30 really' where id = '${added.id}'`);
      const [after] = await db.query<Row>(`select original_at, edit_reason from public.ta_punches where id = '${added.id}'`);
      expect(after.original_at).not.toBeNull();
      expect(after.edit_reason).toBe("Left at 5:30 really");
      await db.query(`delete from public.ta_punches where id = '${added.id}'`);
      expect(await db.fails(`update public.ta_punches set user_id = '${USERS.tech2}', edit_reason = 'x'`)).toMatch(/another person/);
      await db.query(office);
    });
    await withSetup(oldIn, USERS.admin, async (db) => {
      await db.query(`insert into public.ta_punches (user_id, kind, source, edit_reason) values ('${USERS.tech1}', 'out', 'manager', 'Forgot')`);
      const log = await db.query<Row>("select action, changes from public.audit_log where entity = 'attendance' and changes ->> 'reason' = 'Forgot'");
      expect(log).toEqual([{ action: "created", changes: { reason: "Forgot" } }]);
    });
  });

  it("“Still punched in?” after 12 hours, once; only the server runs it", async () => {
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("select public.queue_attendance_reminders()")).toMatch(/permission denied/);
    });
    const setup = `${grant(USERS.tech1, "agent")} ${oldIn} select public.queue_attendance_reminders(); select public.queue_attendance_reminders();`;
    await withSetup(setup, USERS.tech1, async (db) => {
      const n = await db.query<Row>("select title, link from public.notifications where type = 'attendance.punch_out'");
      expect(n).toEqual([{ title: "Still punched in?", link: "/attendance" }]);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Time & Attendance: HR (view & export only)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, module: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', '${module}', '${level}', '${USERS.admin}');`;
  const oldIn = `insert into public.ta_punches (user_id, kind, at, place, source, edit_reason) values ('${USERS.tech1}', 'in', now() - interval '3 hours', 'no_location', 'manager', 'seed');`;

  it("sees everyone's punches but can't correct, add, delete or change locations", async () => {
    await withSetup(`${grant(USERS.basic, "attendance", "viewer")} ${grant(USERS.tech1, "attendance", "agent")} ${oldIn}`, USERS.basic, async (db) => {
      expect(await count(db, "select 1 from public.ta_punches")).toBe(1);
      expect(await count(db, "select * from public.ta_last_punches()")).toBe(1);
      expect(await count(db, "select * from public.module_members('attendance') where level = 'viewer'")).toBe(1);
      await db.query(`update public.ta_punches set at = at - interval '1 hour', edit_reason = 'x'`);
      await db.query("delete from public.ta_punches");
      expect(await count(db, "select 1 from public.ta_punches where edit_reason = 'seed'")).toBe(1);
      expect(await db.fails(`insert into public.ta_punches (user_id, kind, source, edit_reason) values ('${USERS.tech1}', 'out', 'manager', 'x')`)).toMatch(/row-level security/);
      expect(await db.fails(`insert into public.ta_locations (name, lat, lng) values ('X', 35.9, 14.5)`)).toMatch(/row-level security/);
      // They can punch for themselves.
      expect((await db.query<Row>("select kind from public.ta_punch('in')"))[0].kind).toBe("in");
    });
  });

  it("only for Time & Attendance; employees still only see their own", async () => {
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails(grant(USERS.basic, "aftersales", "viewer"))).toMatch(/viewer_attendance_only/);
    });
    await withSetup(`${grant(USERS.tech2, "attendance", "agent")} ${grant(USERS.tech1, "attendance", "agent")} ${oldIn}`, USERS.tech2, async (db) => {
      expect(await count(db, "select 1 from public.ta_punches")).toBe(0);
    });
  });
});

// ---------------------------------------------------------------------------
describe("one-to-one (private) chats", () => {
  type Row = Record<string, unknown>;
  const open = (u: string) => `select public.open_direct_chat('${u}') as id`;
  const send = (ch: string, body: string) =>
    `select public.send_chat_message(gen_random_uuid(), '${ch}', '${body}')`;

  it("anyone active can start one; the same pair always gets the same chat", async () => {
    await asUser(USERS.basic, async (db) => {
      const [a] = await db.query<Row>(open(USERS.tech1));
      const [b] = await db.query<Row>(open(USERS.tech1));
      expect(a.id).toBe(b.id);
      expect(await db.fails(open(USERS.basic))).toMatch(/someone else/);
      expect(await db.fails(open(USERS.pending))).toMatch(/isn't active/);
      // Nobody makes one by hand.
      expect(await db.fails(`insert into public.channels (type, name, dm_user_a, dm_user_b) values ('direct', 'x', '${USERS.admin}', '${USERS.basic}')`)).toMatch(/row-level security/);
    });
    await asUser(USERS.pending, async (db) => {
      expect(await db.fails(open(USERS.tech1))).toMatch(/Not allowed/);
    });
  });

  it("only the two people can read it — not managers, not administrators", async () => {
    await asUser(USERS.tech1, async (db) => {
      const [{ id }] = await db.query<Row>(open(USERS.tech2));
      await db.query(send(String(id), "Can you bring the ladder tomorrow?"));
      const mine = ((await db.query<Row>("select public.list_my_channels() as l"))[0].l as Row[]).find((c) => c.id === id)!;
      expect(mine).toMatchObject({ type: "direct", can_post: true, other: { user_id: USERS.tech2, active: true } });
      expect(String(mine.name)).not.toBe("Private chat");
      // Everyone else, in the same transaction:
      for (const u of [USERS.manager, USERS.admin, USERS.basic]) {
        await db.query(`select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true)`);
        expect(await count(db, `select 1 from public.channels where id = '${id}'`)).toBe(0);
        expect(await count(db, `select 1 from public.messages where channel_id = '${id}'`)).toBe(0);
        expect(await db.fails(send(String(id), "hi"))).toMatch(/row-level security/);
        await db.query(`delete from public.messages where channel_id = '${id}'`);
        await db.query(`update public.channels set archived = true where id = '${id}'`);
      }
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.tech2}","role":"authenticated"}', true)`);
      expect(await count(db, `select 1 from public.messages where channel_id = '${id}'`)).toBe(1);
      expect(await count(db, `select 1 from public.channels where id = '${id}' and not archived`)).toBe(1);
      const theirs = ((await db.query<Row>("select public.list_my_channels() as l"))[0].l as Row[]).find((c) => c.id === id)!;
      expect(theirs).toMatchObject({ unread: 1, other: { user_id: USERS.tech1 } });
      const people = (await db.query<Row>(`select public.get_channel_people('${id}') as p`))[0].p as Row[];
      expect(people.map((p) => p.user_id).sort()).toEqual([USERS.tech1, USERS.tech2].sort());
    });
  });

  it("shows up for the other person only once there's a message", async () => {
    await asUser(USERS.tech1, async (db) => {
      const [{ id }] = await db.query<Row>(open(USERS.manager));
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true)`);
      const list = async () => ((await db.query<Row>("select public.list_my_channels() as l"))[0].l as Row[]).some((c) => c.id === id);
      expect(await list()).toBe(false);
      await db.query(send(String(id), "Morning"));
      expect(await list()).toBe(true);
    });
  });

  it("if one of them is deactivated, the other can read but not write; phone notifications go to the other person", async () => {
    const C = "c0000000-0000-4000-8000-0000000000d1";
    const [a, b] = [USERS.tech1, USERS.tech2].sort();
    const chat = `insert into public.channels (id, type, name, dm_user_a, dm_user_b, created_by) values ('${C}', 'direct', 'Private chat', '${a}', '${b}', '${USERS.tech1}');
      insert into public.messages (channel_id, author_id, body) values ('${C}', '${USERS.tech2}', 'Old message');`;
    await withSetup(`${chat} update public.profiles set status = 'deactivated' where id = '${USERS.tech2}';`, USERS.tech1, async (db) => {
      expect(await count(db, `select 1 from public.messages where channel_id = '${C}'`)).toBe(1);
      expect(await db.fails(send(C, "hello?"))).toMatch(/row-level security/);
    });
    await withSetup(`${chat} insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ('${USERS.tech1}', 'https://push.example/1', 'k', 'a'), ('${USERS.manager}', 'https://push.example/2', 'k', 'a');`, USERS.tech2, async (db) => {
      await db.query(send(C, "On my way"));
      await db.query("set constraints all immediate");
      await db.query("reset role");
      const out = await db.query<Row>("select user_id, title, body, sender from public.push_outbox");
      expect(out.length).toBeGreaterThan(0);
      expect(out.every((r) => r.user_id === USERS.tech1)).toBe(true); // the other person only — never the manager
      const mine = out.find((r) => r.body === "On my way")!;
      expect(mine.sender).toBeNull();
      expect(String(mine.title)).not.toBe("Private chat"); // titled with the sender's name
    });
  });
});

// ---------------------------------------------------------------------------
describe("Time & Attendance: punch matched to the chosen project's site", () => {
  type Row = Record<string, unknown>;
  const grant = `insert into public.module_access (user_id, module, level, granted_by) values ('${USERS.tech1}', 'attendance', 'agent', '${USERS.admin}');`;
  // Office in Valletta; the Valletta project's site ~1 km north of it.
  const sites = `
    insert into public.ta_locations (name, lat, lng, radius_m) values ('Head office', 35.8989, 14.5146, 150);
    insert into public.ta_locations (name, lat, lng, radius_m, project_id) values ('Valletta site', 35.9079, 14.5146, 150, '${PROJECTS.valletta}');`;
  const punch = (kind: string, lat: string, lng: string, project = "null") =>
    `select * from public.ta_punch('${kind}', ${lat}, ${lng}, 10, ${project})`;

  it("at the chosen project's site, or away from it (with the distance) — even when at the office", async () => {
    await withSetup(`${grant} ${sites}`, USERS.tech1, async (db) => {
      const [atOffice] = await db.query<Row>(punch("in", "35.8990", "14.5147", `'${PROJECTS.valletta}'`));
      expect(atOffice).toMatchObject({ place: "on_site", location_name: "Head office", project_place: "away_from_project", project_location_name: "Valletta site" });
      expect(Number(atOffice.project_distance_m)).toBeGreaterThan(900);
      // Punching out uses the same project, at the site this time.
      const [out] = await db.query<Row>(punch("out", "35.9080", "14.5147"));
      expect(out).toMatchObject({ project_id: PROJECTS.valletta, project_place: "at_project", project_location_name: "Valletta site" });
    });
  });

  it("a project with no site set says so; no project chosen works as before", async () => {
    await withSetup(`${grant} insert into public.ta_locations (name, lat, lng) values ('Head office', 35.8989, 14.5146);`, USERS.tech1, async (db) => {
      expect((await db.query<Row>(punch("in", "35.8990", "14.5147", `'${PROJECTS.valletta}'`)))[0]).toMatchObject({ place: "on_site", project_place: "no_project_location" });
      expect((await db.query<Row>(punch("out", "35.8990", "14.5147")))[0]).toMatchObject({ project_place: "no_project_location" });
      expect((await db.query<Row>(punch("in", "35.8990", "14.5147")))[0]).toMatchObject({ place: "on_site", project_place: null, project_id: null });
    });
  });

  it("project managers set their own project's site; others can't", async () => {
    const add = (p: string) => `insert into public.ta_locations (name, lat, lng, project_id) values ('Site', 35.9, 14.5, '${p}')`;
    await asUser(USERS.manager, async (db) => {
      const mine = await db.query<Row>(`select project_id from public.project_members where user_id = '${USERS.manager}' limit 1`);
      const own = (mine[0]?.project_id as string) ?? null;
      if (own) {
        await db.query(add(own));
        expect(await count(db, `select 1 from public.ta_locations where project_id = '${own}'`)).toBe(1);
      }
      expect(await db.fails(`insert into public.ta_locations (name, lat, lng) values ('Office', 35.9, 14.5)`)).toMatch(/row-level security/);
    });
    await asUser(USERS.tech1, async (db) => {
      expect(await db.fails(add(PROJECTS.valletta))).toMatch(/row-level security/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Time & Attendance: employee details, leave types and overtime rules", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'attendance', '${level}', '${USERS.admin}');`;
  const details = `
    insert into public.ta_employees (user_id, employee_no, position) values ('${USERS.tech1}', 'E001', 'Technician');
    insert into public.ta_employee_private (user_id, id_card_no, hourly_cost) values ('${USERS.tech1}', '123456M', 14.50);`;

  it("HR and administrators edit details; the change (not the cost itself) goes to the audit log", async () => {
    await withSetup(`${grant(USERS.basic, "viewer")} ${details}`, USERS.basic, async (db) => {
      await db.query(`update public.ta_employees set position = 'Senior technician' where user_id = '${USERS.tech1}'`);
      await db.query(`update public.ta_employee_private set hourly_cost = 16 where user_id = '${USERS.tech1}'`);
      expect((await db.query<Row>(`select hourly_cost, id_card_no from public.ta_employee_private where user_id = '${USERS.tech1}'`))[0]).toEqual({ hourly_cost: "16.00", id_card_no: "123456M" });
      await db.query(`insert into public.ta_employees (user_id, employee_no) values ('${USERS.tech2}', 'E002')`);
    });
    await withSetup(`${grant(USERS.basic, "viewer")} ${details}`, USERS.admin, async (db) => {
      await db.query(`update public.ta_employee_private set hourly_cost = 18 where user_id = '${USERS.tech1}'`);
      const [log] = await db.query<Row>("select title, changes from public.audit_log where entity = 'employee' order by id desc limit 1");
      expect(log.changes).toEqual({ hourly_cost: "changed" });
    });
  });

  it("managers see positions and hours but not cost or ID card numbers; employees see only their own (and their own ID number)", async () => {
    await withSetup(`${grant(USERS.manager, "manager")} ${grant(USERS.tech1, "agent")} ${grant(USERS.tech2, "agent")} ${details}`, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.ta_employees")).toBe(1);
      expect(await count(db, "select 1 from public.ta_employee_private")).toBe(0);
      await db.query(`update public.ta_employees set position = 'x'`);
      expect(await count(db, "select 1 from public.ta_employees where position = 'x'")).toBe(0);
    });
    await withSetup(`${grant(USERS.tech1, "agent")} ${details}`, USERS.tech1, async (db) => {
      expect((await db.query<Row>("select employee_no from public.ta_employees"))[0].employee_no).toBe("E001");
      expect(await count(db, "select 1 from public.ta_employee_private")).toBe(0);
      expect((await db.query<Row>("select public.my_id_card_no() as n"))[0].n).toBe("123456M");
      expect(await db.fails(`update public.ta_employees set annual_leave_hours = 500 where user_id = '${USERS.tech1}'`)).toBeNull();
      expect(await count(db, "select 1 from public.ta_employees where annual_leave_hours = 500")).toBe(0);
    });
    await withSetup(`${grant(USERS.tech1, "agent")} ${details}`, USERS.tech2, async (db) => {
      expect(await count(db, "select 1 from public.ta_employees")).toBe(0);
      expect((await db.query<Row>("select public.my_id_card_no() as n"))[0].n).toBeNull();
    });
  });

  it("eight leave types to start with and overtime rules; only HR and administrators change them", async () => {
    await withSetup(grant(USERS.tech1, "agent"), USERS.tech1, async (db) => {
      expect((await db.query<Row>("select name from public.ta_leave_types order by position")).map((r) => r.name)).toEqual([
        "Annual leave", "Sick leave", "Unpaid leave", "Bereavement", "Marriage", "Birth", "Injury", "Time off in lieu",
      ]);
      expect((await db.query<Row>("select ot_after_daily_hours, ot_saturday from public.ta_settings"))[0]).toEqual({ ot_after_daily_hours: "8.00", ot_saturday: true });
      await db.query("update public.ta_settings set ot_after_daily_hours = 7");
      expect(await db.fails("insert into public.ta_leave_types (name) values ('Party')")).toMatch(/row-level security/);
    });
    await withSetup(grant(USERS.basic, "viewer"), USERS.basic, async (db) => {
      await db.query("update public.ta_settings set ot_after_daily_hours = 9");
      await db.query("insert into public.ta_leave_types (name) values ('Study leave')");
      expect(await count(db, "select 1 from public.ta_leave_types")).toBe(9);
    });
    await withSetup("", USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.ta_leave_types")).toBe(0); // no Time & Attendance
    });
  });
});

// ---------------------------------------------------------------------------
describe("Time & Attendance: leave", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'attendance', '${level}', '${USERS.admin}');`;
  const setup = `${grant(USERS.tech1, "agent")} ${grant(USERS.tech2, "agent")} ${grant(USERS.manager, "manager")} ${grant(USERS.basic, "viewer")}`;
  const annual = "(select id from public.ta_leave_types where name = 'Annual leave')";
  const sick = "(select id from public.ta_leave_types where name = 'Sick leave')";
  // Mon 7 – Wed 9 Dec 2026: Tue 8 Dec is a public holiday → 2 days.
  const ask = (who: string, from = "2026-12-07", to = "2026-12-09", unit = "day", hours = "null", type = annual) =>
    `select public.ta_request_leave('${who}', ${type}, '${from}', '${to}', '${unit}', ${hours}, 'Family trip') as id`;
  const days = async (db: { query: <T>(s: string) => Promise<T[]> }, id: unknown) =>
    (await db.query<Row>(`select day::text as day, hours, status from public.ta_leave_days where request_id = '${id}' order by day`)).map((r) => `${r.day} ${Number(r.hours)} ${r.status}`);

  it("weekends and Malta public holidays are skipped; the approvers are told", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      const [{ id }] = await db.query<Row>(ask(USERS.tech1));
      expect(await days(db, id)).toEqual(["2026-12-07 8 pending", "2026-12-09 8 pending"]);
      expect(await db.fails(ask(USERS.tech1, "2026-12-09", "2026-12-09"))).toMatch(/already leave on 9 Dec/);
      expect(await db.fails(ask(USERS.tech1, "2026-12-12", "2026-12-13"))).toMatch(/no working days/);
      expect(await db.fails(ask(USERS.tech2))).toMatch(/Only managers/);
      const [{ id: half }] = await db.query<Row>(ask(USERS.tech1, "2026-12-10", "2026-12-10", "half_pm"));
      expect(await days(db, half)).toEqual(["2026-12-10 4 pending"]);
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true)`);
      expect(await count(db, "select 1 from public.notifications where type = 'leave.request'")).toBe(2);
    });
  });

  it("managers approve some days; the employee is told; balance goes down only for annual leave", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      const [{ id }] = await db.query<Row>(ask(USERS.tech1)); // on behalf of tech1
      expect(await db.query<Row>(`select public.ta_decide_leave('${id}', array['2026-12-07']::date[], 'Only Monday please') as s`)).toEqual([{ s: "partly_approved" }]);
      expect(await days(db, id)).toEqual(["2026-12-07 8 approved", "2026-12-09 8 rejected"]);
      expect(await db.fails(`select public.ta_decide_leave('${id}', '{}', null)`)).toMatch(/already been dealt with/);
      const [{ id: s }] = await db.query<Row>(ask(USERS.tech1, "2026-12-14", "2026-12-14", "day", "null", sick));
      await db.query(`select public.ta_decide_leave('${s}', array['2026-12-14']::date[], null)`);
      const b = (await db.query<Row>(`select public.ta_leave_balance('${USERS.tech1}', 2026) as b`))[0].b as Row;
      expect(b).toMatchObject({ allowance: 192, adjustments: 0, remaining: 184 });
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true)`);
      // One transaction: every notification has the same created_at, so no order — look for it among them.
      expect((await db.query<Row>("select title from public.notifications where type = 'leave.decision'")).map((r) => r.title)).toContainEqual(expect.stringMatching(/approved for 1 of 2 days/));
    });
    await withSetup(setup, USERS.tech1, async (db) => {
      const [{ id }] = await db.query<Row>(ask(USERS.tech1));
      expect(await db.fails(`select public.ta_decide_leave('${id}', array['2026-12-07']::date[], null)`)).toMatch(/Only Time & Attendance managers/);
    });
    await withSetup(setup, USERS.basic, async (db) => {
      // HR (view only) sees requests and balances but doesn't approve.
      expect(await db.fails(`select public.ta_decide_leave(gen_random_uuid(), '{}', null)`)).toMatch(/Only Time & Attendance managers/);
    });
  });

  it("each person sees only their own leave; managers and HR see everyone's; nobody writes directly", async () => {
    await withSetup(`${setup}`, USERS.tech1, async (db) => {
      await db.query(ask(USERS.tech1));
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.tech2}","role":"authenticated"}', true)`);
      expect(await count(db, "select 1 from public.ta_leave_requests")).toBe(0);
      expect((await db.query<Row>(`select public.ta_leave_balance('${USERS.tech1}', 2026) as b`))[0].b).toBeNull();
      expect(await db.fails(`insert into public.ta_leave_requests (user_id, type_id, start_date, end_date) values ('${USERS.tech2}', ${annual}, '2026-12-07', '2026-12-07')`)).toMatch(/permission denied/);
      for (const u of [USERS.basic, USERS.manager]) {
        await db.query(`select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true)`);
        expect(await count(db, "select 1 from public.ta_leave_requests")).toBe(1);
        expect(await count(db, "select 1 from public.ta_leave_days")).toBe(2);
      }
    });
  });

  it("the employee cancels while pending or before it starts; balance adjustments by HR, with a reason, in the audit log", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      const [{ id }] = await db.query<Row>(ask(USERS.tech1));
      await db.query(`select public.ta_cancel_leave('${id}')`);
      expect(await days(db, id)).toEqual(["2026-12-07 8 cancelled", "2026-12-09 8 cancelled"]);
      // A past one that was approved can't be cancelled by the employee.
      const [{ id: past }] = await db.query<Row>(ask(USERS.tech1, "2026-11-02", "2026-11-02"));
      await db.query("reset role");
      await db.query(`update public.ta_leave_requests set status = 'approved' where id = '${past}'; update public.ta_leave_days set status = 'approved' where request_id = '${past}'`);
      await db.query("set local role authenticated");
      expect(await db.fails(`select public.ta_cancel_leave('${past}')`)).toMatch(/already started/);
      expect(await db.fails(`insert into public.ta_leave_adjustments (user_id, year, hours, reason, created_by) values ('${USERS.tech1}', 2026, 40, 'Opening', '${USERS.tech1}')`)).toMatch(/row-level security/);
    });
    await withSetup(setup, USERS.basic, async (db) => {
      await db.query(`insert into public.ta_leave_adjustments (user_id, year, hours, reason, created_by) values ('${USERS.tech1}', 2026, -96, 'Already taken before the app', '${USERS.basic}')`);
      expect(((await db.query<Row>(`select public.ta_leave_balance('${USERS.tech1}', 2026) as b`))[0].b as Row).remaining).toBe(96);
      await db.query("reset role");
      expect((await db.query<Row>("select changes from public.audit_log where entity = 'leave' order by id desc limit 1"))[0].changes).toEqual({ reason: "Already taken before the app" });
    });
  });

  it("no daily update reminder on a day of approved leave", async () => {
    const at = (local: string) => `'${local}'::timestamp at time zone 'Europe/Malta'`;
    const leave = `
      insert into public.ta_leave_requests (id, user_id, type_id, start_date, end_date, status) values ('b0000000-0000-4000-8000-000000000001', '${USERS.tech1}', ${annual}, '2030-01-09', '2030-01-09', 'approved');
      insert into public.ta_leave_days (request_id, user_id, day, hours, status) values ('b0000000-0000-4000-8000-000000000001', '${USERS.tech1}', '2030-01-09', 8, 'approved');
      select public.queue_daily_update_reminders(${at("2030-01-09 16:30")});`;
    await withSetup(leave, USERS.tech1, async (db) => {
      expect(await count(db, "select 1 from public.notifications where type = 'daily.reminder'")).toBe(0);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Time & Attendance: daily hours per project, approval and correction requests", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'attendance', '${level}', '${USERS.admin}');`;
  const setup = `${grant(USERS.tech1, "agent")} ${grant(USERS.tech2, "agent")} ${grant(USERS.manager, "manager")} ${grant(USERS.basic, "viewer")}`;
  const lines = JSON.stringify([
    { kind: "project", project_id: PROJECTS.valletta, start: "07:30", end: "12:00", break_min: 0 },
    { kind: "other", label: "Call-out – Mr Borg", start: "12:30", end: "16:30", break_min: 30 },
  ]);
  const approve = (status = "working", ls = lines, reason = "null") =>
    `select public.ta_approve_day('${USERS.tech1}', '2026-11-27', '${status}', '${ls}'::jsonb, null, ${reason}) as m`;

  it("managers approve a day split across jobs; changing it later needs a reason (audit log)", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      expect((await db.query<Row>(approve()))[0].m).toBe(270 + 210);
      expect((await db.query<Row>(`select kind, minutes from public.ta_day_lines where user_id = '${USERS.tech1}' order by position`)).map((r) => `${r.kind} ${r.minutes}`)).toEqual(["project 270", "other 210"]);
      expect(await db.fails(approve("absent", "[]"))).toMatch(/already approved/);
      await db.query(approve("absent", "[]", "'Was actually off sick'"));
      expect(await count(db, `select 1 from public.ta_day_lines where user_id = '${USERS.tech1}'`)).toBe(0);
      expect(await db.fails(approve("working", JSON.stringify([{ kind: "project", start: "08:00", end: "09:00" }]), "'x'"))).toMatch(/Choose the project/);
      expect(await db.fails(`select public.ta_approve_day('${USERS.tech1}', '2099-01-01', 'working', '[]'::jsonb, null, null)`)).toMatch(/hasn't happened/);
      // Past midnight counts.
      await db.query(`select public.ta_reopen_day('${USERS.tech1}', '2026-11-27', 'Redo')`);
      expect((await db.query<Row>(approve("working", JSON.stringify([{ kind: "other", label: "Night job", start: "22:00", end: "02:00" }]))))[0].m).toBe(240);
      await db.query("reset role");
      expect(await count(db, "select 1 from public.audit_log where entity = 'hours'")).toBe(2);
    });
  });

  it("employees and HR can't approve; employees see only their own days", async () => {
    for (const u of [USERS.tech1, USERS.basic]) {
      await withSetup(setup, u, async (db) => {
        expect(await db.fails(approve())).toMatch(/Only Time & Attendance managers/);
        expect(await db.fails(`insert into public.ta_days (user_id, day) values ('${USERS.tech1}', '2026-11-27')`)).toMatch(/permission denied/);
      });
    }
    await withSetup(`${setup} select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true); set local role authenticated; ${approve()}; reset role;`, USERS.tech2, async (db) => {
      expect(await count(db, "select 1 from public.ta_days")).toBe(0);
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true)`);
      expect(await count(db, "select 1 from public.ta_day_lines")).toBe(2);
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.basic}","role":"authenticated"}', true)`);
      expect(await count(db, "select 1 from public.ta_days")).toBe(1);
    });
  });

  it("an employee asks for a punch correction; a manager approves it and the punch is added", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      const [{ id }] = await db.query<Row>("select public.ta_request_punch_fix('out', now() - interval '3 hours', 'Forgot to punch out, left at 17:00') as id");
      expect(await db.fails("select public.ta_request_punch_fix('out', now() + interval '1 day', 'future')")).toMatch(/last two months/);
      expect(await db.fails(`select public.ta_decide_punch_fix('${id}', true, null)`)).toMatch(/Only Time & Attendance managers/);
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true)`);
      expect(await count(db, "select 1 from public.notifications where type = 'attendance.fix'")).toBe(1);
      await db.query(`select public.ta_decide_punch_fix('${id}', true, 'OK')`);
      expect((await db.query<Row>(`select kind, source, edit_reason, edited_by from public.ta_punches where user_id = '${USERS.tech1}'`))[0]).toMatchObject({
        kind: "out", source: "manager", edit_reason: "Asked for: Forgot to punch out, left at 17:00", edited_by: USERS.manager,
      });
      expect(await db.fails(`select public.ta_decide_punch_fix('${id}', false, null)`)).toMatch(/already been dealt with/);
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true)`);
      expect((await db.query<Row>("select title from public.notifications where type = 'attendance.fix'"))[0].title).toMatch(/was approved/);
      expect(await db.fails(`update public.ta_punch_requests set status = 'approved'`)).toMatch(/permission denied/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Aftersales job visits (field service)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const T = "70000000-0000-4000-8000-0000000000a1";
  const V = "70000000-0000-4000-8000-0000000000b1";
  const setup = `${grant(USERS.tech1, "agent")} ${grant(USERS.basic, "agent")} ${grant(USERS.manager, "manager")}
    insert into public.as_tickets (id, subject, created_by) values ('${T}', 'Fire panel fault', '${USERS.admin}');`;
  const visit = `insert into public.as_visits (id, ticket_id, created_by) values ('${V}', '${T}', '${USERS.tech1}');`;
  const act = (a: string, extra = "null, null, null, null") => `select public.as_visit_action('${V}', '${a}', ${extra}) as r`;
  const sig = (who: string) => `'tickets/${T}/visits/${V}/${who}.png'`;
  const sign = (customer = `'Mr Borg'`, absent = "null") =>
    `select public.as_sign_visit('${V}', ${customer}, ${sig("customer")}, ${absent}, ${sig("technician")}, 35.9, 14.5)`;

  it("technicians time a visit: travel, start (ticket in progress, with them), pause, resume, finish", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      await db.query(visit.replace(`'${USERS.tech1}')`, `auth.uid())`));
      expect((await db.query<Row>(`select number from public.as_visits where id = '${V}'`))[0].number).toBe(1);
      for (const a of ["travel", "start", "pause", "resume", "finish"]) await db.query(act(a));
      expect((await db.query<Row>(`select kind from public.as_visit_logs where visit_id = '${V}' order by started_at, kind desc`)).map((r) => r.kind).sort()).toEqual(["onsite", "onsite", "pause", "travel"]);
      expect(await count(db, `select 1 from public.as_visit_logs where visit_id = '${V}' and ended_at is null`)).toBe(0);
      expect((await db.query<Row>(`select status, assigned_to from public.as_tickets where id = '${T}'`))[0]).toEqual({ status: "in_progress", assigned_to: USERS.tech1 });
      expect(await db.fails(act("pause"))).toMatch(/isn't running/);
      // Sent twice after no signal: done once.
      const ref = "'70000000-0000-4000-8000-0000000000c1'";
      await db.query(act("start", `now() - interval '10 minutes', null, null, ${ref}`));
      await db.query(act("start", `now() - interval '10 minutes', null, null, ${ref}`));
      expect(await count(db, `select 1 from public.as_visit_logs where client_ref = ${ref}`)).toBe(1);
    });
  });

  it("Basic users with Aftersales can see visits but not work on them; no Aftersales = nothing", async () => {
    await withSetup(`${setup} ${visit}`, USERS.basic, async (db) => {
      expect(await count(db, "select 1 from public.as_visits")).toBe(1);
      expect(await db.fails(act("start"))).toMatch(/Only technicians, managers and administrators/);
      expect(await db.fails(`insert into public.as_visit_materials (visit_id, description) values ('${V}', 'Cable')`)).toMatch(/row-level security/);
    });
    await withSetup(`${setup} ${visit}`, USERS.tech2, async (db) => {
      expect(await count(db, "select 1 from public.as_visits")).toBe(0);
      expect(await db.fails(act("start"))).toMatch(/Only technicians/);
    });
  });

  it("signing needs the work done and both signatures (or why the customer couldn't), then locks everything", async () => {
    await withSetup(`${setup} ${visit}`, USERS.tech1, async (db) => {
      await db.query(`insert into public.as_visit_materials (visit_id, description, quantity, unit) values ('${V}', '2-core fire cable', 25, 'm')`);
      await db.query(act("start"));
      expect(await db.fails(sign())).toMatch(/work done first/);
      await db.query(`update public.as_visits set work_done = 'Replaced faulty detector in zone 3, tested panel.' where id = '${V}'`);
      expect(await db.fails(sign("null"))).toMatch(/customer needs to write their name/);
      expect(await db.fails(`select public.as_sign_visit('${V}', 'Mr Borg', 'elsewhere/x.png', null, ${sig("technician")})`)).toMatch(/customer needs/);
      await db.query(sign());
      const [v] = await db.query<Row>(`select status, customer_name, technician_signed_by from public.as_visits where id = '${V}'`);
      expect(v).toEqual({ status: "signed", customer_name: "Mr Borg", technician_signed_by: USERS.tech1 });
      expect(await count(db, `select 1 from public.as_visit_logs where visit_id = '${V}' and ended_at is null`)).toBe(0);
      // Locked.
      expect(await db.query(`update public.as_visits set work_done = 'changed' where id = '${V}' returning id`)).toHaveLength(0);
      expect(await db.fails(`insert into public.as_visit_materials (visit_id, description) values ('${V}', 'More')`)).toMatch(/row-level security/);
      expect(await db.fails(act("start"))).toMatch(/signed and locked/);
      expect(await db.fails(`update public.as_visits set status = 'open' where id = '${V}'`)).toMatch(/permission denied/);
      expect(await db.fails(`select public.as_reopen_visit('${V}', 'Wrong materials')`)).toMatch(/Only Aftersales managers/);
    });
  });

  it("the customer not being there is allowed with a reason; managers reopen with a reason (new version, audit log)", async () => {
    await withSetup(`${setup} ${visit} update public.as_visits set work_done = 'Serviced the AC units' where id = '${V}';`, USERS.manager, async (db) => {
      await db.query(sign("null", "'Customer not on site, keys left with the guard'"));
      expect((await db.query<Row>(`select customer_absent_reason, customer_signature_path from public.as_visits where id = '${V}'`))[0]).toEqual({
        customer_absent_reason: "Customer not on site, keys left with the guard",
        customer_signature_path: null,
      });
      await db.query(`select public.as_reopen_visit('${V}', 'Forgot a filter in the materials')`);
      expect((await db.query<Row>(`select status, version from public.as_visits where id = '${V}'`))[0]).toEqual({ status: "open", version: 2 });
      await db.query("reset role");
      expect((await db.query<Row>("select action from public.audit_log where entity = 'visit' order by id")).map((r) => r.action)).toEqual(["signed", "reopened"]);
    });
  });
});

// ---------------------------------------------------------------------------
describe("files on task comments (0049)", () => {
  const C = "c1000000-0000-4000-8000-000000000001";
  const comment = (author: string) =>
    `insert into public.comments (id, task_id, author_id, body) values ('${C}', '${TASKS.vallettaPartitions}', '${author}', 'Photo of the wall');`;
  const attach = (u: string, commentId: string | null = C) =>
    `insert into public.attachments (task_id, storage_path, file_name, uploaded_by, comment_id) values ('${TASKS.vallettaPartitions}', '${PROJECTS.valletta}/tasks/${TASKS.vallettaPartitions}/a.jpg', 'a.jpg', '${u}', ${commentId ? `'${commentId}'` : "null"})`;

  it("a technician attaches files to their own comment — not to someone else's, and not to the task itself", async () => {
    await withSetup(comment(USERS.tech1), USERS.tech1, async (db) => {
      expect(await db.fails(attach(USERS.tech1))).toBeNull();
      expect(await db.fails(attach(USERS.tech1, null))).toMatch(/row-level security/);
    });
    await withSetup(comment(USERS.manager), USERS.tech1, async (db) => {
      expect(await db.fails(attach(USERS.tech1))).toMatch(/row-level security/);
    });
    await withSetup(comment(USERS.tech2), USERS.tech2, async (db) => {
      // tech2 isn't on the Valletta project.
      expect(await db.fails(attach(USERS.tech2))).toMatch(/row-level security/);
    });
  });

  it("deleting the comment deletes its files", async () => {
    await withSetup(comment(USERS.tech1), USERS.tech1, async (db) => {
      await db.query(attach(USERS.tech1));
      expect(await count(db, `select 1 from public.attachments where comment_id = '${C}'`)).toBe(1);
      await db.query(`delete from public.comments where id = '${C}'`);
      expect(await count(db, `select 1 from public.attachments where comment_id = '${C}'`)).toBe(0);
    });
  });
});

// ---------------------------------------------------------------------------
describe("@mentions in task comments (0052)", () => {
  type Row = Record<string, unknown>;
  const as = (u: string) => `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const notes = async (setup: string, u: string) => {
    let t: string[] = [];
    await withSetup(setup, u, async (db) => {
      t = (await db.query<Row>("select type, title from public.notifications where type in ('mention', 'task.comment') order by created_at, title")).map((r) => `${r.type}: ${r.title}`);
    });
    return t;
  };

  it("project task: tagged people on the project are told; people who can't open the task are not", async () => {
    // Valletta members: manager, tech1, basic. tech2 is on Mosta only.
    const setup = `${as(USERS.tech1)} insert into public.comments (task_id, author_id, body, mentions) values ('${TASKS.vallettaPartitions}', '${USERS.tech1}', '@Basic @Admin have a look', '{${USERS.basic},${USERS.admin},${USERS.tech2},${USERS.tech1}}'); reset role;`;
    expect(await notes(setup, USERS.basic)).toEqual([expect.stringMatching(/^mention: .* mentioned you on “/)]);
    expect(await notes(setup, USERS.admin)).toEqual([expect.stringMatching(/^mention: /)]);
    expect(await notes(setup, USERS.tech2)).toEqual([]);
    expect(await notes(setup, USERS.tech1)).toEqual([]);
  });

  it("only people who can see the task get the list of people to tag", async () => {
    await withSetup("", USERS.tech1, async (db) => {
      const ids = (await db.query<Row>(`select user_id from public.task_comment_people('${TASKS.vallettaPartitions}')`)).map((r) => r.user_id);
      expect(ids).toEqual(expect.arrayContaining([USERS.manager, USERS.basic, USERS.admin]));
      expect(ids).not.toContain(USERS.tech2);
    });
    await withSetup("", USERS.tech2, async (db) => {
      expect(await count(db, `select * from public.task_comment_people('${TASKS.vallettaPartitions}')`)).toBe(0);
    });
  });

  it("General task: tagged people who can open it are told; the others get the usual comment notice", async () => {
    const G = "9a000000-0000-4000-8000-000000000052";
    const setup = `${as(USERS.manager)}
      insert into public.general_tasks (id, title, created_by) values ('${G}', 'Chase the tender', '${USERS.manager}');
      insert into public.general_task_assignees (task_id, user_id) values ('${G}', '${USERS.tech1}');
      insert into public.general_task_comments (task_id, author_id, body, mentions) values ('${G}', '${USERS.manager}', '@Admin FYI', '{${USERS.admin},${USERS.tech2}}'); reset role;`;
    expect(await notes(setup, USERS.admin)).toEqual([expect.stringMatching(/^mention: .* mentioned you on Chase the tender/)]);
    expect(await notes(setup, USERS.tech2)).toEqual([]);
    expect(await notes(setup, USERS.tech1)).toEqual([expect.stringMatching(/^task\.comment: /)]);
    await withSetup(setup, USERS.tech2, async (db) => {
      expect(await count(db, `select * from public.general_task_comment_people('${G}')`)).toBe(0);
    });
    await withSetup(setup, USERS.tech1, async (db) => {
      const ids = (await db.query<Row>(`select user_id from public.general_task_comment_people('${G}')`)).map((r) => r.user_id);
      expect(ids).toEqual(expect.arrayContaining([USERS.manager, USERS.tech1, USERS.admin]));
      expect(ids).not.toContain(USERS.tech2);
    });
  });
});

describe("material requests split into deliveries (0051)", () => {
  type Row = Record<string, unknown>;
  const R = "d1000000-0000-4000-8000-000000000001";
  const items = JSON.stringify([
    { name: "2-core cable", quantity: 25, unit: "m", suggested_source: "supplier", suggested_supplier: "Electro Ltd" },
    { name: "Floor tiles", quantity: 12, unit: "m2", suggested_source: "supplier", suggested_supplier: "Tiles & Co" },
    { name: "Screws", quantity: 1, unit: "box", suggested_source: "stores" },
  ]);
  const create = `select public.create_material_request('${R}', '${PROJECTS.valletta}', null, false, null, '${items}'::jsonb)`;
  const asTech = `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true); ${create}; reset role;`;
  const ids = async (db: { query: <T>(s: string) => Promise<T[]> }) =>
    Object.fromEntries((await db.query<Row>(`select id, name from public.material_request_items where request_id = '${R}'`)).map((r) => [r.name, r.id]));
  const split = async (db: { query: <T>(s: string) => Promise<T[]> }) => {
    const i = await ids(db);
    const groups = [
      { source: "supplier", supplier: "Electro Ltd", items: [i["2-core cable"]] },
      { source: "supplier", supplier: "Tiles & Co", items: [i["Floor tiles"]] },
      { source: "stores", items: [i["Screws"]] },
    ];
    await db.query(`select public.split_material_request('${R}', '${JSON.stringify(groups)}'::jsonb)`);
  };
  const deliveries = async (db: { query: <T>(s: string) => Promise<T[]> }) =>
    (await db.query<Row>(`select number, source, supplier, status from public.material_deliveries where request_id = '${R}' order by number`)).map((d) => `${d.number} ${d.supplier ?? d.source} ${d.status}`);
  const status = async (db: { query: <T>(s: string) => Promise<T[]> }) => (await db.query<Row>(`select status from public.material_requests where id = '${R}'`))[0].status;

  it("the worker's suggestions are kept; managers split by source; workers can't", async () => {
    await withSetup(asTech, USERS.tech1, async (db) => {
      expect((await db.query<Row>(`select suggested_source, suggested_supplier from public.material_request_items where request_id = '${R}' order by position`))).toEqual([
        { suggested_source: "supplier", suggested_supplier: "Electro Ltd" },
        { suggested_source: "supplier", suggested_supplier: "Tiles & Co" },
        { suggested_source: "stores", suggested_supplier: null },
      ]);
      expect(await db.fails(`select public.split_material_request('${R}', '[]'::jsonb)`)).toMatch(/Only the project's managers/);
    });
    await withSetup(asTech, USERS.manager, async (db) => {
      const i = await ids(db);
      expect(await db.fails(`select public.split_material_request('${R}', '${JSON.stringify([{ source: "stores", items: [i["Screws"]] }])}'::jsonb)`)).toMatch(/every item/);
      await split(db);
      expect(await deliveries(db)).toEqual(["1 Electro Ltd waiting", "2 Tiles & Co waiting", "3 stores waiting"]);
      expect(await status(db)).toBe("requested");
      expect((await db.query<Row>("select * from public.material_suppliers()")).map((r) => Object.values(r)[0])).toEqual(expect.arrayContaining(["Electro Ltd", "Tiles & Co"]));
    });
  });

  it("each delivery moves on its own; the request follows; the requester hears about each one", async () => {
    await withSetup(asTech, USERS.manager, async (db) => {
      await split(db);
      const d = Object.fromEntries((await db.query<Row>(`select number, id from public.material_deliveries where request_id = '${R}'`)).map((r) => [r.number, r.id]));
      expect(await db.fails(`select public.update_material_delivery('${d[3]}', 'ordered', null, null)`)).toMatch(/picked, not ordered/);
      await db.query(`select public.update_material_delivery('${d[1]}', 'ordered', 'PO-4512', '2026-12-10')`);
      expect(await status(db)).toBe("ordered");
      await db.query(`select public.update_material_delivery('${d[3]}', 'picked')`);
      // On site: the stores delivery arrives (a technician marks it).
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true)`);
      const i = await ids(db);
      expect(await db.query<Row>(`select public.receive_material_delivery('${d[3]}', '${JSON.stringify([{ item_id: i["Screws"], delivered_qty: 1 }])}'::jsonb) as s`)).toEqual([{ s: "delivered" }]);
      expect(await status(db)).toBe("partly_delivered");
      expect(await db.fails(`select public.update_material_delivery('${d[2]}', 'cancelled')`)).toMatch(/Only the project's managers/);
      const titles = (await db.query<Row>("select title from public.notifications where type = 'material.status' order by created_at")).map((r) => r.title);
      expect(titles).toEqual(expect.arrayContaining([expect.stringMatching(/Electro Ltd — ordered/), expect.stringMatching(/Our stores — picked/)]));
      // Back as the manager: told it was received; the rest arrives → the request is delivered.
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true)`);
      expect(await count(db, "select 1 from public.notifications where title like 'Received: %Our stores'")).toBe(1);
      await db.query(`select public.receive_material_delivery('${d[1]}', '${JSON.stringify([{ item_id: i["2-core cable"], delivered_qty: 25 }])}'::jsonb)`);
      await db.query(`select public.receive_material_delivery('${d[2]}', '${JSON.stringify([{ item_id: i["Floor tiles"], delivered_qty: 12 }])}'::jsonb)`);
      expect(await status(db)).toBe("delivered");
      expect(await deliveries(db)).toEqual(["1 Electro Ltd delivered", "2 Tiles & Co delivered", "3 stores delivered"]);
    });
  });

  it("re-splitting keeps deliveries that are on their way; workers can't move items between deliveries", async () => {
    await withSetup(asTech, USERS.manager, async (db) => {
      await split(db);
      const d1 = (await db.query<Row>(`select id from public.material_deliveries where request_id = '${R}' and number = 1`))[0].id;
      await db.query(`select public.update_material_delivery('${d1}', 'ordered', 'PO-1', null)`);
      const i = await ids(db);
      // Tiles now from our stores too; Electro keeps its order.
      await db.query(`select public.split_material_request('${R}', '${JSON.stringify([
        { id: d1, source: "supplier", supplier: "Electro Ltd", items: [i["2-core cable"]] },
        { source: "stores", items: [i["Floor tiles"], i["Screws"]] },
      ])}'::jsonb)`);
      expect(await deliveries(db)).toEqual(["1 Electro Ltd ordered", "4 stores waiting"]);
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true)`);
      await db.query(`update public.material_request_items set delivery_id = null where request_id = '${R}'`);
      expect(await count(db, `select 1 from public.material_request_items where request_id = '${R}' and delivery_id is null`)).toBe(0);
    });
  });
});

// ---------------------------------------------------------------------------
describe("editing comments, and files on General task comments (0053)", () => {
  type Row = Record<string, unknown>;
  const as = (u: string) => `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const C = "c1000000-0000-4000-8000-000000000053";
  const comment = (author: string, mentions = "{}") =>
    `${as(author)} insert into public.comments (id, task_id, author_id, body, mentions) values ('${C}', '${TASKS.vallettaPartitions}', '${author}', 'First version', '${mentions}'); reset role;`;
  const mentionsFor = async (setup: string, u: string) => {
    let t: string[] = [];
    await withSetup(setup, u, async (db) => {
      t = (await db.query<Row>("select title from public.notifications where type = 'mention'")).map((r) => String(r.title));
    });
    return t;
  };

  it("project task: only the author edits, only the text changes, and it's marked edited", async () => {
    await withSetup(comment(USERS.tech1), USERS.tech1, async (db) => {
      await db.query(`update public.comments set body = 'Second version', author_id = '${USERS.basic}', created_at = '2000-01-01' where id = '${C}'`);
      const [c] = await db.query<Row>(`select body, author_id, edited_at, created_at from public.comments where id = '${C}'`);
      expect(c.body).toBe("Second version");
      expect(c.author_id).toBe(USERS.tech1);
      expect(c.edited_at).not.toBeNull();
      expect(new Date(String(c.created_at)).getFullYear()).toBeGreaterThan(2000);
    });
    for (const u of [USERS.manager, USERS.admin]) {
      await withSetup(comment(USERS.tech1), u, async (db) => {
        expect(await db.query(`update public.comments set body = 'Hijack' where id = '${C}' returning id`)).toHaveLength(0);
      });
    }
    // An administrator can still delete it.
    await withSetup(comment(USERS.tech1), USERS.admin, async (db) => {
      expect(await db.query(`delete from public.comments where id = '${C}' returning id`)).toHaveLength(1);
    });
  });

  it("project task: people newly tagged in an edit are told; people already tagged are not told again", async () => {
    const setup = `${comment(USERS.tech1, `{${USERS.basic}}`)} ${as(USERS.tech1)}
      update public.comments set body = '@Basic @Admin look', mentions = '{${USERS.basic},${USERS.admin},${USERS.tech2}}' where id = '${C}'; reset role;`;
    expect(await mentionsFor(setup, USERS.basic)).toHaveLength(1);
    expect(await mentionsFor(setup, USERS.admin)).toEqual([expect.stringMatching(/mentioned you on “/)]);
    expect(await mentionsFor(setup, USERS.tech2)).toEqual([]);
  });

  it("project task: the author removes a file from their comment without deleting the comment", async () => {
    const setup = `${comment(USERS.tech1)} ${as(USERS.tech1)}
      insert into public.attachments (task_id, storage_path, file_name, uploaded_by, comment_id) values ('${TASKS.vallettaPartitions}', '${PROJECTS.valletta}/tasks/${TASKS.vallettaPartitions}/x.jpg', 'x.jpg', '${USERS.tech1}', '${C}'); reset role;`;
    await withSetup(setup, USERS.basic, async (db) => {
      expect(await db.query(`delete from public.attachments where comment_id = '${C}' returning id`)).toHaveLength(0);
    });
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await db.query(`delete from public.attachments where comment_id = '${C}' returning id`)).toHaveLength(1);
      expect(await count(db, `select 1 from public.comments where id = '${C}'`)).toBe(1);
    });
  });

  describe("General tasks", () => {
    const G = "9a000000-0000-4000-8000-000000000053";
    const GC = "9b000000-0000-4000-8000-000000000053";
    const path = `general/${G}/${GC}/photo.jpg`;
    const setup = `${as(USERS.manager)}
      insert into public.general_tasks (id, title, created_by) values ('${G}', 'Chase the tender', '${USERS.manager}');
      insert into public.general_task_assignees (task_id, user_id) values ('${G}', '${USERS.tech1}');
      reset role; ${as(USERS.tech1)}
      insert into public.general_task_comments (id, task_id, author_id, body) values ('${GC}', '${G}', '${USERS.tech1}', 'Called them'); reset role;`;
    const addFile = (u: string) =>
      `insert into public.general_task_comment_files (comment_id, task_id, storage_path, file_name, uploaded_by) values ('${GC}', '${G}', '${path}', 'photo.jpg', '${u}')`;
    const upload = (u: string) => `insert into storage.objects (bucket_id, name, owner_id) values ('project-files', '${path}', '${u}')`;
    const withFile = `${setup} ${as(USERS.tech1)} ${upload(USERS.tech1)}; ${addFile(USERS.tech1)}; reset role;`;

    it("the author edits their comment; others can't", async () => {
      await withSetup(setup, USERS.tech1, async (db) => {
        await db.query(`update public.general_task_comments set body = 'Called them twice' where id = '${GC}'`);
        const [c] = await db.query<Row>(`select body, edited_at from public.general_task_comments where id = '${GC}'`);
        expect(c.body).toBe("Called them twice");
        expect(c.edited_at).not.toBeNull();
      });
      for (const u of [USERS.manager, USERS.admin, USERS.tech2]) {
        await withSetup(setup, u, async (db) => {
          expect(await db.query(`update public.general_task_comments set body = 'x' where id = '${GC}' returning id`)).toHaveLength(0);
        });
      }
    });

    it("people newly tagged in an edit are told, if they can open the task", async () => {
      const edited = `${setup} ${as(USERS.tech1)} update public.general_task_comments set body = '@Admin', mentions = '{${USERS.admin},${USERS.tech2}}' where id = '${GC}'; reset role;`;
      expect(await mentionsFor(edited, USERS.admin)).toEqual([expect.stringMatching(/mentioned you on Chase the tender/)]);
      expect(await mentionsFor(edited, USERS.tech2)).toEqual([]);
    });

    it("the comment's author adds files; the task's people see them; others don't", async () => {
      await withSetup(setup, USERS.tech1, async (db) => {
        expect(await db.fails(upload(USERS.tech1))).toBeNull();
        expect(await db.fails(addFile(USERS.tech1))).toBeNull();
      });
      // The creator can see the task but didn't write the comment.
      await withSetup(setup, USERS.manager, async (db) => {
        expect(await db.fails(upload(USERS.manager))).toMatch(/row-level security/);
        expect(await db.fails(addFile(USERS.manager))).toMatch(/row-level security/);
      });
      await withSetup(setup, USERS.tech2, async (db) => {
        expect(await db.fails(upload(USERS.tech2))).toMatch(/row-level security/);
      });
      await withSetup(withFile, USERS.manager, async (db) => {
        expect(await count(db, "select 1 from public.general_task_comment_files")).toBe(1);
        expect(await count(db, `select 1 from storage.objects where name = '${path}'`)).toBe(1);
      });
      await withSetup(withFile, USERS.tech2, async (db) => {
        expect(await count(db, "select 1 from public.general_task_comment_files")).toBe(0);
        expect(await count(db, `select 1 from storage.objects where name = '${path}'`)).toBe(0);
      });
    });

    it("the uploader or an administrator removes a file; deleting the comment removes its files", async () => {
      await withSetup(withFile, USERS.manager, async (db) => {
        expect(await db.query("delete from public.general_task_comment_files returning id")).toHaveLength(0);
        expect(await db.query(`delete from storage.objects where name = '${path}' returning name`)).toHaveLength(0);
      });
      for (const u of [USERS.tech1, USERS.admin]) {
        await withSetup(withFile, u, async (db) => {
          expect(await db.query("delete from public.general_task_comment_files returning id")).toHaveLength(1);
          expect(await db.query(`delete from storage.objects where name = '${path}' returning name`)).toHaveLength(1);
        });
      }
      await withSetup(withFile, USERS.tech1, async (db) => {
        await db.query(`delete from public.general_task_comments where id = '${GC}'`);
        expect(await count(db, "select 1 from public.general_task_comment_files")).toBe(0);
      });
    });
  });
});

// ---------------------------------------------------------------------------
describe("tasks move to the matching group when the status changes (0054)", () => {
  const V = PROJECTS.valletta; // groups: Planning, In progress, Done
  const IN_PROGRESS = GROUPS.vallettaInProgress;
  const DONE_GROUP = "30000000-0000-4000-8000-000000000003";
  const label = (project: string, name: string) => `(select id from public.status_labels where project_id = '${project}' and name = '${name}')`;
  const where = async (db: { query: <T>(s: string) => Promise<T[]> }, id: string) =>
    (await db.query<{ group_id: string; position: number }>(`select group_id, position from public.tasks where id = '${id}'`))[0];

  it("Done → the Done group (at the top); reopened → back to In progress; Stuck stays", async () => {
    await asUser(USERS.manager, async (db) => {
      await db.query(`update public.tasks set status_id = ${label(V, "Done")} where id = '${TASKS.vallettaPartitions}'`);
      const moved = await where(db, TASKS.vallettaPartitions);
      expect(moved.group_id).toBe(DONE_GROUP);
      const [{ top }] = await db.query<{ top: string }>(`select id as top from public.tasks where group_id = '${DONE_GROUP}' order by position limit 1`);
      expect(top).toBe(TASKS.vallettaPartitions);
      await db.query(`update public.tasks set status_id = ${label(V, "Working on it")} where id = '${TASKS.vallettaPartitions}'`);
      expect((await where(db, TASKS.vallettaPartitions)).group_id).toBe(IN_PROGRESS);
      await db.query(`update public.tasks set status_id = ${label(V, "Stuck")} where id = '${TASKS.vallettaPartitions}'`);
      expect((await where(db, TASKS.vallettaPartitions)).group_id).toBe(IN_PROGRESS);
      // The move shows in the task's history.
      const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from public.activity_log where task_id = '${TASKS.vallettaPartitions}' and changes ? 'group_id'`);
      expect(n).toBe(2);
    });
  });

  it("Not started with no To do group, or a project split by phase, stays where it is", async () => {
    await asUser(USERS.manager, async (db) => {
      await db.query(`update public.tasks set status_id = ${label(V, "Not started")} where id = '${TASKS.vallettaPartitions}'`);
      expect((await where(db, TASKS.vallettaPartitions)).group_id).toBe(IN_PROGRESS);
      await db.query(`update public.tasks set status_id = ${label(PROJECTS.mosta, "Done")} where id = '${TASKS.mostaRails}'`);
      expect((await where(db, TASKS.mostaRails)).group_id).toBe(GROUPS.mostaInstall);
    });
  });

  it("a To do group gets Not started tasks; names match ignoring capitals and emoji", async () => {
    await asUser(USERS.manager, async (db) => {
      const [{ id: todo }] = await db.query<{ id: string }>(`insert into public.groups (project_id, name, position) values ('${V}', '📋 To-Do', 0) returning id`);
      await db.query(`update public.groups set name = '✅ Completed' where id = '${DONE_GROUP}'`);
      await db.query(`update public.tasks set status_id = ${label(V, "Not started")} where id = '${TASKS.vallettaPartitions}'`);
      expect((await where(db, TASKS.vallettaPartitions)).group_id).toBe(todo);
      await db.query(`update public.tasks set status_id = ${label(V, "Done")} where id = '${TASKS.vallettaPartitions}'`);
      expect((await where(db, TASKS.vallettaPartitions)).group_id).toBe(DONE_GROUP);
    });
  });

  it("dragging to a group and changing the status together keeps the group chosen", async () => {
    await asUser(USERS.manager, async (db) => {
      const planning = "30000000-0000-4000-8000-000000000001";
      await db.query(`update public.tasks set status_id = ${label(V, "Done")}, group_id = '${planning}' where id = '${TASKS.vallettaPartitions}'`);
      expect((await where(db, TASKS.vallettaPartitions)).group_id).toBe(planning);
    });
  });

  it("a repeating task moves to Done, but its next copy doesn't land in Done", async () => {
    const task = "40000000-0000-4000-8000-000000000004"; // in In progress
    await asUser(USERS.manager, async (db) => {
      await db.query(`update public.tasks set repeat_rule = 'weekly' where id = '${task}'`);
      await db.query(`update public.tasks set status_id = ${label(V, "Done")} where id = '${task}'`);
      expect((await where(db, task)).group_id).toBe(DONE_GROUP);
      const [next] = await db.query<{ group_id: string }>(`select group_id from public.tasks where repeated_from = '${task}'`);
      expect(next.group_id).toBe(IN_PROGRESS);
    });
  });
});

// ---------------------------------------------------------------------------
describe("managers-only tasks (0055)", () => {
  type Row = Record<string, unknown>;
  const as = (u: string) => `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const T = "40000000-0000-4000-8000-0000000000f1";
  const C = "c1000000-0000-4000-8000-0000000000f1";
  const V = PROJECTS.valletta; // members: manager, tech1, basic
  const file = `${V}/tasks/${T}/claim.pdf`;
  const setup = `${as(USERS.manager)}
    insert into public.tasks (id, project_id, group_id, title, managers_only) values ('${T}', '${V}', '${GROUPS.vallettaInProgress}', 'Payment claim 3', true);
    insert into public.task_checklist_items (task_id, title) values ('${T}', 'Measure works done');
    insert into public.comments (id, task_id, author_id, body, mentions) values ('${C}', '${T}', '${USERS.manager}', 'Claim ready for review', '{${USERS.admin},${USERS.tech1}}');
    insert into public.attachments (task_id, storage_path, file_name, uploaded_by) values ('${T}', '${file}', 'claim.pdf', '${USERS.manager}');
    insert into storage.objects (bucket_id, name, owner_id) values ('project-files', '${file}', '${USERS.manager}');
    reset role;`;
  const seen = async (u: string) => {
    let r: Record<string, number> = {};
    await withSetup(setup, u, async (db) => {
      r = {
        task: await count(db, `select 1 from public.tasks where id = '${T}'`),
        comments: await count(db, `select 1 from public.comments where task_id = '${T}'`),
        checklist: await count(db, `select 1 from public.task_checklist_items where task_id = '${T}'`),
        files: await count(db, `select 1 from public.attachments where task_id = '${T}'`),
        storage: await count(db, `select 1 from storage.objects where name = '${file}'`),
        history: await count(db, `select 1 from public.activity_log where task_id = '${T}'`),
        notes: await count(db, `select 1 from public.notifications where task_id = '${T}'`),
      };
    });
    return r;
  };

  it("technicians and basic users on the project see nothing of it; its managers and administrators see it all", async () => {
    for (const u of [USERS.tech1, USERS.basic]) {
      expect(await seen(u)).toEqual({ task: 0, comments: 0, checklist: 0, files: 0, storage: 0, history: 0, notes: 0 });
    }
    expect(await seen(USERS.manager)).toMatchObject({ task: 1, comments: 1, checklist: 1, files: 1, storage: 1 });
    expect(await seen(USERS.admin)).toMatchObject({ task: 1, comments: 1, checklist: 1, files: 1, storage: 1, notes: 1 });
    await withSetup(setup, USERS.manager, async (db) => {
      const [t] = await db.query<Row>(`select is_internal from public.tasks where id = '${T}'`);
      expect(t.is_internal).toBe(true); // never on the client's link either
      const ids = (await db.query<Row>(`select user_id from public.task_comment_people('${T}')`)).map((r) => r.user_id);
      expect(ids).toContain(USERS.admin);
      expect(ids).not.toContain(USERS.tech1);
      expect(ids).not.toContain(USERS.basic);
    });
  });

  it("a technician can't comment on it, and only managers and administrators can be given it", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await db.fails(`insert into public.comments (task_id, author_id, body) values ('${T}', '${USERS.tech1}', 'x')`)).toMatch(/row-level security/);
    });
    await withSetup(setup, USERS.manager, async (db) => {
      expect(await db.fails(`insert into public.task_assignees (task_id, user_id) values ('${T}', '${USERS.tech1}')`)).toMatch(/Only managers and administrators/);
      expect(await db.fails(`insert into public.task_assignees (task_id, user_id) values ('${T}', '${USERS.admin}')`)).toBeNull();
      // Partition walls is given to tech1: switching it to managers only says who to take off first.
      expect(await db.fails(`update public.tasks set managers_only = true where id = '${TASKS.vallettaPartitions}'`)).toMatch(/Take .* off this task first/);
      expect(await db.fails(`update public.tasks set is_internal = false where id = '${T}'`)).toBeNull();
      const [t] = await db.query<Row>(`select is_internal from public.tasks where id = '${T}'`);
      expect(t.is_internal).toBe(true);
    });
  });

  it("repeats and copies stay managers only", async () => {
    const done = `(select id from public.status_labels where project_id = '${V}' and is_done limit 1)`;
    await withSetup(setup, USERS.admin, async (db) => {
      await db.query(`update public.tasks set repeat_rule = 'monthly', due_date = public.malta_today() where id = '${T}'`);
      await db.query(`update public.tasks set status_id = ${done} where id = '${T}'`);
      const [next] = await db.query<Row>(`select managers_only from public.tasks where repeated_from = '${T}'`);
      expect(next.managers_only).toBe(true);
      const [{ copied }] = await db.query<{ copied: { task_id: string }[] }>(
        `select public.copy_task_to_projects('${T}', '[{"project_id":"${PROJECTS.mosta}"}]'::jsonb) as copied`,
      );
      const [copy] = await db.query<Row>(`select managers_only, is_internal from public.tasks where id = '${copied[0].task_id}'`);
      expect(copy).toEqual({ managers_only: true, is_internal: true });
    });
  });
});

// ---------------------------------------------------------------------------
describe("Aftersales maintenance plans (0056)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: "agent" | "manager") =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const C = "60000000-0000-4000-8000-0000000005c1";
  const P = "60000000-0000-4000-8000-0000000005a1";
  const R = "60000000-0000-4000-8000-0000000005a2";
  const setup = `
    ${grant(USERS.manager, "agent")} ${grant(USERS.tech1, "agent")}
    insert into public.as_customers (id, name, created_by) values ('${C}', 'Harbour Hotel', '${USERS.admin}');
    insert into public.as_maint_plans (id, customer_id, kind, title, every_unit, every_count, next_due, assigned_to, created_by)
      values ('${P}', '${C}', 'equipment', 'Fire extinguishers – yearly service', 'years', 1, '2027-03-15', '${USERS.tech1}', '${USERS.admin}');
    insert into public.as_maint_equipment (plan_id, location, kind, size, next_test) values
      ('${P}', 'Reception', 'CO2', '2 kg', '2027-02-01'), ('${P}', 'Kitchen', 'Foam', '6 L', null);
    insert into public.as_maint_plans (id, customer_id, kind, title, every_unit, every_count, next_due, supplier, created_by)
      values ('${R}', '${C}', 'renewal', 'PBX yearly subscription', 'years', 1, '2026-12-01', '3CX', '${USERS.admin}');`;

  it("people without Aftersales see nothing; technicians with it see plans but can't change them", async () => {
    await withSetup(setup, USERS.basic, async (db) => {
      expect(await count(db, "select 1 from public.as_maint_plans")).toBe(0);
      expect(await db.query<{ l: Row[] }>("select public.as_maint_list() as l")).toEqual([{ l: [] }]);
    });
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await count(db, "select 1 from public.as_maint_plans")).toBe(2);
      expect(await count(db, "select 1 from public.as_maint_equipment")).toBe(2);
      expect(await db.fails(`insert into public.as_maint_plans (customer_id, kind, title, next_due, created_by) values ('${C}', 'visit', 'x', '2027-01-01', '${USERS.tech1}')`)).toMatch(/row-level security/);
      expect(await db.query(`update public.as_maint_plans set title = 'x' where id = '${P}' returning id`)).toHaveLength(0);
      expect(await db.fails(`select public.as_maint_create_job('${P}')`)).toMatch(/Only managers/);
    });
  });

  it("managers (app role) with Aftersales set up plans and equipment", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      const [{ id }] = await db.query<{ id: string }>(
        `insert into public.as_maint_plans (customer_id, kind, title, every_unit, every_count, next_due, created_by) values ('${C}', 'visit', 'Six-monthly AC service', 'months', 6, '2027-01-10', '${USERS.manager}') returning id`,
      );
      expect(await db.fails(`insert into public.as_maint_equipment (plan_id, kind) values ('${id}', 'Split unit')`)).toBeNull();
      expect(await db.fails(`insert into public.as_maint_plans (customer_id, kind, title, every_unit, next_due, created_by) values ('${C}', 'visit', 'x', 'months', '2027-01-10', '${USERS.manager}')`)).toMatch(/check constraint/);
    });
  });

  it("the list shows the real due date (an earlier equipment test) and the person", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      const [{ l }] = await db.query<{ l: Row[] }>("select public.as_maint_list() as l");
      const ext = l.find((x) => x.id === P)!;
      expect(ext).toMatchObject({ due: "2027-02-01", next_due: "2027-03-15", equipment_count: 2, customer: { name: "Harbour Hotel" } });
      expect(String(ext.assigned_name)).toMatch(/\w/);
    });
  });

  it("marking done: history, serviced equipment and the next date (from the day done; renewals from the renewal date)", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      const [{ next }] = await db.query<{ next: string }>(`select public.as_maint_done('${P}', '2026-12-05', 'All serviced, tags updated')::text as next`);
      expect(next).toBe("2027-12-05");
      expect(await count(db, `select 1 from public.as_maint_equipment where plan_id = '${P}' and last_service = '2026-12-05'`)).toBe(2);
      const [h] = await db.query<Row>(`select due_was::text, notes, cardinality(equipment) as n from public.as_maint_history where plan_id = '${P}'`);
      expect(h).toEqual({ due_was: "2027-03-15", notes: "All serviced, tags updated", n: 2 });
      // Not given to tech1: only managers can mark it done.
      expect(await db.fails(`select public.as_maint_done('${R}')`)).toMatch(/Only managers or the person/);
    });
    await withSetup(setup, USERS.admin, async (db) => {
      const [{ next }] = await db.query<{ next: string }>(`select public.as_maint_done('${R}', '2026-12-10')::text as next`);
      expect(next).toBe("2027-12-01");
      // Once-only plans end.
      await db.query(`update public.as_maint_plans set every_unit = null, every_count = null where id = '${R}'`);
      await db.query(`select public.as_maint_done('${R}', '2026-12-10')`);
      const [p] = await db.query<Row>(`select status from public.as_maint_plans where id = '${R}'`);
      expect(p.status).toBe("ended");
      expect(await db.fails(`select public.as_maint_done('${R}')`)).toMatch(/has ended/);
    });
  });

  it("Create job: a ticket with a visit for the person it's given to, kept until marked done", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      const [{ n }] = await db.query<{ n: number }>(`select public.as_maint_create_job('${P}') as n`);
      const [{ n: again }] = await db.query<{ n: number }>(`select public.as_maint_create_job('${P}') as n`);
      expect(again).toBe(n);
      const [t] = await db.query<Row>(`select subject, status, assigned_to, (select count(*)::int from public.as_visits v where v.ticket_id = t.id) as visits from public.as_tickets t where number = ${n}`);
      expect(t).toMatchObject({ status: "assigned", assigned_to: USERS.tech1, visits: 1 });
      expect(String(t.subject)).toMatch(/^Maintenance: Fire extinguishers/);
      expect(await db.fails(`select public.as_maint_create_job('${R}')`)).toMatch(/Renewals don't need/);
      await db.query(`select public.as_maint_done('${P}')`);
      const [h] = await db.query<Row>(`select ticket_id is not null as linked from public.as_maint_history where plan_id = '${P}'`);
      expect(h.linked).toBe(true);
      const [p] = await db.query<Row>(`select open_ticket_id from public.as_maint_plans where id = '${P}'`);
      expect(p.open_ticket_id).toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------
describe("Maintenance reminders, automatic jobs and sign-off (0057)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: "agent" | "manager") =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const C = "60000000-0000-4000-8000-0000000006c1";
  const id = (n: number) => `60000000-0000-4000-8000-0000000006a${n}`;
  const plan = (n: number, kind: string, due: string, extra = "", cols = "") =>
    `insert into public.as_maint_plans (id, customer_id, kind, title, every_unit, every_count, next_due, created_by${cols}) values ('${id(n)}', '${C}', '${kind}', 'Plan ${n}', 'months', 6, public.malta_today() + ${due}, '${USERS.admin}'${extra});`;
  const base = `${grant(USERS.manager, "agent")} ${grant(USERS.tech1, "agent")}
    insert into public.as_customers (id, name, created_by) values ('${C}', 'Harbour Hotel', '${USERS.admin}');`;

  it("reminds the person (or the managers), makes the job by itself once, and nags when overdue", async () => {
    const setup = `${base}
      ${plan(1, "visit", "5", `, '${USERS.tech1}', true`, ", assigned_to, auto_job")}
      ${plan(2, "visit", "3")}
      ${plan(3, "visit", "-7", `, '${USERS.tech1}'`, ", assigned_to")}
      ${plan(4, "renewal", "37", ", 30", ", notice_days")}
      ${plan(5, "visit", "60", `, '${USERS.tech1}'`, ", assigned_to")}
      select public.queue_maint_reminders(); select public.queue_maint_reminders();`;
    await withSetup(setup, USERS.tech1, async (db) => {
      const mine = (await db.query<Row>("select type, title, link from public.notifications where type like 'maint.%' order by title")).map((r) => `${r.type} ${r.title}`);
      expect(mine).toEqual([
        expect.stringMatching(/^maint\.due Maintenance due .*: Plan 1$/),
        "maint.overdue Maintenance overdue (7 days): Plan 3",
      ]);
      const [p] = await db.query<Row>(`select open_ticket_id, reminded_due is not null as reminded from public.as_maint_plans where id = '${id(1)}'`);
      expect(p.reminded).toBe(true);
      expect(await count(db, `select 1 from public.as_tickets where subject like 'Maintenance: Plan 1%' and assigned_to = '${USERS.tech1}' and status = 'assigned'`)).toBe(1);
      expect(await count(db, `select 1 from public.as_visits v join public.as_tickets t on t.id = v.ticket_id where t.id = '${p.open_ticket_id}'`)).toBe(1);
      // Plans without "make the job by itself" don't get one.
      expect(await count(db, "select 1 from public.as_tickets")).toBe(1);
    });
    await withSetup(setup, USERS.manager, async (db) => {
      const titles = (await db.query<Row>("select title from public.notifications where type like 'maint.%' order by title")).map((r) => r.title);
      expect(titles).toEqual([expect.stringMatching(/^Cancel by .* if not renewing: Plan 4$/), expect.stringMatching(/\(nobody has it\): Plan 2$/), "Maintenance overdue (7 days): Plan 3"]);
    });
    await asUser(USERS.admin, async (db) => {
      expect(await db.fails("select public.queue_maint_reminders()")).toMatch(/permission denied/);
    });
  });

  it("signing the job's visit marks the plan done, with the work done as the note", async () => {
    const setup = `${base} ${plan(6, "visit", "0", `, '${USERS.tech1}'`, ", assigned_to")}
      insert into public.as_maint_equipment (plan_id, kind) values ('${id(6)}', 'Split unit');
      select app.maint_make_job('${id(6)}', '${USERS.admin}');`;
    await withSetup(setup, USERS.tech1, async (db) => {
      const [{ t, v }] = await db.query<{ t: string; v: string }>(`select p.open_ticket_id as t, (select id from public.as_visits where ticket_id = p.open_ticket_id) as v from public.as_maint_plans p where p.id = '${id(6)}'`);
      await db.query(`select public.as_visit_action('${v}', 'start', null, null, null, null)`);
      await db.query(`update public.as_visits set work_done = 'Cleaned filters and drains' where id = '${v}'`);
      await db.query(`select public.as_sign_visit('${v}', 'Mr Borg', 'tickets/${t}/visits/${v}/customer.png', null, 'tickets/${t}/visits/${v}/technician.png', null, null)`);
      const [p] = await db.query<Row>(`select open_ticket_id, next_due = (public.malta_today() + interval '6 months')::date as moved, last_done = public.malta_today() as done from public.as_maint_plans where id = '${id(6)}'`);
      expect(p).toEqual({ open_ticket_id: null, moved: true, done: true });
      const [h] = await db.query<Row>(`select notes, done_by, ticket_id, cardinality(equipment) as n from public.as_maint_history where plan_id = '${id(6)}'`);
      expect(h).toEqual({ notes: "Cleaned filters and drains", done_by: USERS.tech1, ticket_id: t, n: 1 });
      const [{ r }] = await db.query<{ r: { done: Row[]; open: Row[] } }>("select public.as_maint_report(public.malta_today() - 1, public.malta_today()) as r");
      expect(r.done).toHaveLength(1);
      expect(r.done[0]).toMatchObject({ title: "Plan 6", customer: "Harbour Hotel", equipment_count: 1 });
      expect(r.open).toHaveLength(0);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Leave: managers add, approve at once and change leave (0058)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'attendance', '${level}', '${USERS.admin}');`;
  const setup = `${grant(USERS.tech1, "agent")} ${grant(USERS.manager, "manager")} ${grant(USERS.basic, "viewer")}`;
  const annual = "(select id from public.ta_leave_types where name = 'Annual leave')";
  const sick = "(select id from public.ta_leave_types where name = 'Sick leave')";
  const add = (who: string, approve: boolean, from = "2027-01-11", to = "2027-01-15") =>
    `select public.ta_request_leave('${who}', ${annual}, '${from}', '${to}', 'day', null, null, ${approve}) as id`;
  const days = async (db: { query: <T>(s: string) => Promise<T[]> }, id: unknown) =>
    (await db.query<Row>(`select day::text as day, status from public.ta_leave_days where request_id = '${id}' order by day`)).map((r) => `${r.day} ${r.status}`);
  const as = (u: string) => `select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true)`;

  it("“Approve now”: approved straight away and the employee is told; not for themselves (unless admin) or non-managers", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      const [{ id }] = await db.query<Row>(add(USERS.tech1, true));
      expect((await db.query<Row>(`select status, decided_by from public.ta_leave_requests where id = '${id}'`))[0]).toEqual({ status: "approved", decided_by: USERS.manager });
      expect(await days(db, id)).toHaveLength(5);
      expect((await days(db, id)).every((d) => d.endsWith("approved"))).toBe(true);
      expect(await db.fails(add(USERS.manager, true, "2027-02-01", "2027-02-01"))).toMatch(/Only managers can approve leave straight away/);
      await db.query(as(USERS.tech1));
      expect((await db.query<Row>("select title from public.notifications where type = 'leave.decision'"))[0].title).toMatch(/added your annual leave \(approved\)$/);
    });
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await db.fails(add(USERS.tech1, true))).toMatch(/Only managers can approve/);
    });
    await withSetup(`${setup} ${grant(USERS.admin, "manager")}`, USERS.admin, async (db) => {
      const [{ id }] = await db.query<Row>(add(USERS.admin, true, "2027-02-01", "2027-02-01"));
      expect((await db.query<Row>(`select status from public.ta_leave_requests where id = '${id}'`))[0].status).toBe("approved");
    });
  });

  it("cancel some days of approved leave (came back early); all days → cancelled", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      const [{ id }] = await db.query<Row>(add(USERS.tech1, true));
      expect(await db.query<Row>(`select public.ta_cancel_leave_days('${id}', array['2027-01-14','2027-01-15']::date[], 'Back early') as s`)).toEqual([{ s: "approved" }]);
      expect((await db.query<Row>(`select end_date::text as e from public.ta_leave_requests where id = '${id}'`))[0].e).toBe("2027-01-13");
      const b = (await db.query<Row>(`select public.ta_leave_balance('${USERS.tech1}', 2027) as b`))[0].b as Row;
      expect(b).toMatchObject({ booked: 24 });
      expect(await db.fails(`select public.ta_cancel_leave_days('${id}', array['2027-01-15']::date[])`)).toMatch(/Choose the days/);
      expect(await db.query<Row>(`select public.ta_cancel_leave_days('${id}', array['2027-01-11','2027-01-12','2027-01-13']::date[]) as s`)).toEqual([{ s: "cancelled" }]);
      await db.query(as(USERS.tech1));
      // One transaction: the same created_at for all three, so compare them as a set.
      const titles = (await db.query<Row>("select title from public.notifications where type = 'leave.decision'")).map((r) => r.title as string);
      expect(titles.sort()).toEqual(["2 days of your annual leave cancelled", "Mark Borg added your annual leave (approved)", "Your annual leave was cancelled"]);
    });
    await withSetup(setup, USERS.basic, async (db) => {
      expect(await db.fails(`select public.ta_cancel_leave_days(gen_random_uuid(), '{}')`)).toMatch(/Only Time & Attendance managers/);
    });
  });

  it("change the type and dates: approved stays approved, clashes are checked, it's audited", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      const [{ id }] = await db.query<Row>(add(USERS.tech1, true));
      const [{ id: other }] = await db.query<Row>(add(USERS.tech1, false, "2027-01-20", "2027-01-20"));
      expect(await db.fails(`select public.ta_change_leave('${id}', ${annual}, '2027-01-18', '2027-01-20')`)).toMatch(/already other leave on 20 Jan/);
      expect(await db.query<Row>(`select public.ta_change_leave('${id}', ${sick}, '2027-01-11', '2027-01-12', 'day', null, 'Was sick, not on holiday') as s`)).toEqual([{ s: "approved" }]);
      expect(await days(db, id)).toEqual(["2027-01-11 approved", "2027-01-12 approved"]);
      expect((await db.query<Row>(`select status from public.ta_leave_requests where id = '${other}'`))[0].status).toBe("pending");
      // A waiting request stays waiting when changed.
      expect(await db.query<Row>(`select public.ta_change_leave('${other}', ${annual}, '2027-01-21', '2027-01-21', 'half_am') as s`)).toEqual([{ s: "pending" }]);
      const b = (await db.query<Row>(`select public.ta_leave_balance('${USERS.tech1}', 2027) as b`))[0].b as Row;
      expect(b).toMatchObject({ booked: 0, pending: 4 }); // sick leave doesn't come off annual leave
      await db.query(as(USERS.admin)); // the audit log is for administrators
      expect(await count(db, `select 1 from public.audit_log where entity = 'leave' and entity_id = '${id}' and action = 'updated' and changes->>'reason' = 'Was sick, not on holiday'`)).toBe(1);
      await db.query(as(USERS.tech1));
      expect(await count(db, "select 1 from public.notifications where title = 'Your leave was changed'")).toBe(2);
    });
    await withSetup(setup, USERS.tech1, async (db) => {
      const [{ id }] = await db.query<Row>(add(USERS.tech1, false));
      expect(await db.fails(`select public.ta_change_leave('${id}', ${annual}, '2027-01-11', '2027-01-11')`)).toMatch(/Only Time & Attendance managers/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Aftersales: closing email when a ticket is resolved (0059)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: "agent" | "manager") =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const status = async (db: { query: <R>(sql: string) => Promise<R[]> }) =>
    (await db.query<Row>("select public.aftersales_mail_status() as s"))[0].s as Record<string, unknown>;

  it("is on by default, with the ticket number in the text, and only managers change it", async () => {
    await withSetup(grant(USERS.tech1, "agent"), USERS.tech1, async (db) => {
      const s = await status(db);
      expect(s.auto_resolved).toBe(true);
      expect(String(s.resolved_text)).toMatch(/\{ticket\}.*has been resolved and closed/);
      expect(await db.fails("select public.set_aftersales_resolved_email(false, 'Closed {ticket}')")).toMatch(/Only Aftersales managers/);
    });
    await withSetup(grant(USERS.manager, "manager"), USERS.manager, async (db) => {
      expect(await db.fails("select public.set_aftersales_resolved_email(true, 'All done, thanks')")).toMatch(/must include \{ticket\}/);
      await db.query("select public.set_aftersales_resolved_email(false, '  Your ticket {ticket} is closed.  ')");
      expect(await status(db)).toMatchObject({ auto_resolved: false, resolved_text: "Your ticket {ticket} is closed." });
    });
  });

  it("tickets carry when the closing email went out", async () => {
    const T = "60000000-0000-4000-8000-0000000000f9";
    await withSetup(
      `${grant(USERS.manager, "manager")} insert into public.as_tickets (id, subject, source, created_by) values ('${T}', 'Gate stuck', 'staff', '${USERS.manager}');`,
      USERS.manager,
      async (db) => {
        await db.query(`update public.as_tickets set status = 'resolved' where id = '${T}'`);
        const [t] = await db.query<Row>(`select resolved_at, resolved_emailed_at from public.as_tickets where id = '${T}'`);
        expect(t.resolved_at).not.toBeNull();
        expect(t.resolved_emailed_at).toBeNull();
      },
    );
  });
});

// ---------------------------------------------------------------------------
describe("Comment nudges, waiting for a reply and automatic reminders (0060)", () => {
  type Row = Record<string, unknown>;
  const C = "c6000000-0000-4000-8000-000000000001";
  const R = "c6000000-0000-4000-8000-000000000002";
  const G = "9a000000-0000-4000-8000-000000000060";
  const GC = "c6000000-0000-4000-8000-000000000003";
  // Partition walls (Valletta) is given to tech1. The manager asks a question.
  const comment = (mentions = "{}", ago = "1 hour") =>
    `insert into public.comments (id, task_id, author_id, body, mentions, created_at) values ('${C}', '${TASKS.vallettaPartitions}', '${USERS.manager}', 'Which board size?', '${mentions}', now() - interval '${ago}');`;
  const reply = `insert into public.comments (id, task_id, author_id, body) values ('${R}', '${TASKS.vallettaPartitions}', '${USERS.tech1}', '600 mm');`;
  const nudges = async (db: { query: <T>(s: string) => Promise<T[]> }) =>
    (await db.query<Row>("select title from public.notifications where type = 'comment.nudge' order by created_at, title")).map((r) => String(r.title));

  it("nudge: once a day, to the people tagged or else the people the task is given to, only until someone replies", async () => {
    await withSetup(comment(), USERS.manager, async (db) => {
      expect((await db.query<Row>(`select public.comment_nudge('${C}') as n`))[0].n).toBe(1);
      expect(await db.fails(`select public.comment_nudge('${C}')`)).toMatch(/already nudged about this today/);
      const [f] = await db.query<Row>(`select nudge_count, nudged_at from public.comment_followups where task_comment_id = '${C}'`);
      expect(f.nudge_count).toBe(1);
    });
    await withSetup(`${comment()} select public.comment_nudge('${C}') from (select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true)) s;`, USERS.tech1, async (db) => {
      expect(await nudges(db)).toEqual([expect.stringMatching(/ is waiting for your reply on “Partition walls”$/)]);
      expect(await count(db, `select 1 from public.comment_followups where task_comment_id = '${C}'`)).toBe(1); // who can see the comment sees it was nudged
      expect(await db.fails(`select public.comment_nudge('${C}')`)).toMatch(/only nudge about your own comments/);
      expect(await db.fails(`update public.comment_followups set nudge_count = 0`)).toMatch(/permission denied/);
    });
    await withSetup(comment(`{${USERS.basic}}`), USERS.manager, async (db) => {
      await db.query(`select public.comment_nudge('${C}')`);
    });
    await withSetup(`${comment(`{${USERS.basic}}`)} ${reply}`, USERS.manager, async (db) => {
      expect(await db.fails(`select public.comment_nudge('${C}')`)).toMatch(/already replied/);
    });
    await withSetup(comment(), USERS.tech2, async (db) => {
      expect(await db.fails(`select public.comment_nudge('${C}')`)).toMatch(/Comment not found/);
    });
  });

  it("tagged people get the nudge instead of the assignee", async () => {
    const setup = `${comment(`{${USERS.basic}}`)}
      select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true);
      select public.comment_nudge('${C}');`;
    await withSetup(setup, USERS.basic, async (db) => {
      expect(await nudges(db)).toHaveLength(1);
    });
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await nudges(db)).toEqual([]);
    });
  });

  it("waiting for a reply: comments that tag someone or have a reminder, until answered or stopped", async () => {
    await withSetup(comment(), USERS.manager, async (db) => {
      expect(await count(db, "select * from public.my_waiting_comments()")).toBe(0); // tags nobody, no reminder
      const [due] = await db.query<Row>(`select public.comment_set_reminder('${C}', 2) as d`);
      expect(due.d).not.toBeNull();
      const [w] = await db.query<Row>("select * from public.my_waiting_comments()");
      expect(w).toMatchObject({ comment_id: C, kind: "task", task_title: "Partition walls", link: expect.stringContaining(`task=${TASKS.vallettaPartitions}`) });
      expect(String(w.people)).toMatch(/\S/);
      await db.query(`select public.comment_stop_waiting('${C}')`);
      expect(await count(db, "select * from public.my_waiting_comments()")).toBe(0);
      expect(await db.fails(`select public.comment_set_reminder('${C}', 45)`)).toMatch(/between 1 and 30/);
    });
    await withSetup(comment(`{${USERS.basic}}`), USERS.manager, async (db) => {
      expect(await count(db, "select * from public.my_waiting_comments()")).toBe(1);
    });
    await withSetup(`${comment(`{${USERS.basic}}`)} ${reply}`, USERS.manager, async (db) => {
      expect(await count(db, "select * from public.my_waiting_comments()")).toBe(0);
    });
    await withSetup(comment(`{${USERS.basic}}`), USERS.basic, async (db) => {
      expect(await count(db, "select * from public.my_waiting_comments()")).toBe(0); // only your own
    });
  });

  it("automatic reminder: sent once when due, not when someone replied; server only", async () => {
    const remind = `select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true); select public.comment_set_reminder('${C}', 1);`;
    await withSetup(`${comment("{}", "2 days")} ${remind} select public.queue_comment_reminders(); select public.queue_comment_reminders();`, USERS.tech1, async (db) => {
      expect(await nudges(db)).toEqual([expect.stringMatching(/ is still waiting for your reply on “Partition walls”$/)]);
    });
    await withSetup(`${comment("{}", "2 days")} ${remind}`, USERS.tech1, async (db) => {
      expect(await db.fails("select public.queue_comment_reminders()")).toMatch(/permission denied/);
    });
    await withSetup(`${comment("{}", "2 days")} ${remind} ${reply} select public.queue_comment_reminders();`, USERS.tech1, async (db) => {
      expect(await nudges(db)).toEqual([]);
    });
    await withSetup(`${comment("{}", "3 hours")} ${remind} select public.queue_comment_reminders();`, USERS.tech1, async (db) => {
      expect(await nudges(db)).toEqual([]); // not due yet
    });
  });

  it("General tasks: the people it's given to and its creator are nudged", async () => {
    const setup = `select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true);
      insert into public.general_tasks (id, title, created_by) values ('${G}', 'Chase the tender', '${USERS.manager}');
      insert into public.general_task_assignees (task_id, user_id) values ('${G}', '${USERS.tech1}');
      insert into public.general_task_comments (id, task_id, author_id, body) values ('${GC}', '${G}', '${USERS.tech1}', 'Did they answer?');
      select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true);
      select public.comment_nudge('${GC}');`;
    await withSetup(setup, USERS.manager, async (db) => {
      expect(await nudges(db)).toEqual([expect.stringMatching(/ is waiting for your reply on “Chase the tender”$/)]);
    });
    await withSetup(setup, USERS.tech2, async (db) => {
      expect(await nudges(db)).toEqual([]);
      expect(await count(db, "select 1 from public.comment_followups")).toBe(0);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Emoji reactions on task comments (0061)", () => {
  type Row = Record<string, unknown>;
  const C = "c6100000-0000-4000-8000-000000000001";
  const as = (u: string) => `select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  // The manager asks tech1 (Partition walls, Valletta) something and sets a reminder.
  const comment = `insert into public.comments (id, task_id, author_id, body, mentions, created_at) values ('${C}', '${TASKS.vallettaPartitions}', '${USERS.manager}', 'Which board size?', '{${USERS.tech1}}', now() - interval '2 days');
    ${as(USERS.manager)} select public.comment_set_reminder('${C}', 1);`;
  const react = (u: string, e = "👍") => `${as(u)} insert into public.comment_reactions (task_comment_id, user_id, emoji) values ('${C}', '${u}', '${e}');`;

  it("people who can open the task react; the author is told; others can't add or remove someone else's", async () => {
    await withSetup(comment, USERS.tech1, async (db) => {
      await db.query(`insert into public.comment_reactions (task_comment_id, user_id, emoji) values ('${C}', '${USERS.tech1}', '👍')`);
      expect(await db.fails(`insert into public.comment_reactions (task_comment_id, user_id, emoji) values ('${C}', '${USERS.tech1}', '👍')`)).toMatch(/duplicate|unique/);
      expect(await db.fails(`insert into public.comment_reactions (task_comment_id, user_id, emoji) values ('${C}', '${USERS.basic}', '❤️')`)).toMatch(/row-level security/);
      expect(await db.fails(`insert into public.comment_reactions (task_comment_id, user_id, emoji) values ('${C}', '${USERS.tech1}', '💩')`)).toMatch(/check constraint/);
    });
    await withSetup(comment, USERS.tech2, async (db) => {
      expect(await db.fails(`insert into public.comment_reactions (task_comment_id, user_id, emoji) values ('${C}', '${USERS.tech2}', '👍')`)).toMatch(/row-level security/);
    });
    await withSetup(`${comment} ${react(USERS.tech1)} ${react(USERS.manager, "✅")}`, USERS.manager, async (db) => {
      const titles = (await db.query<Row>("select title from public.notifications where type = 'comment.reaction'")).map((r) => r.title);
      expect(titles).toEqual([expect.stringMatching(/ reacted 👍 to your comment on “Partition walls”$/)]); // not for your own reaction
      expect(await count(db, `select 1 from public.comment_reactions where task_comment_id = '${C}'`)).toBe(2);
      expect(await db.query(`delete from public.comment_reactions where user_id = '${USERS.tech1}' returning 1`)).toHaveLength(0);
    });
    await withSetup(`${comment} ${react(USERS.tech1)}`, USERS.tech2, async (db) => {
      expect(await count(db, "select 1 from public.comment_reactions")).toBe(0);
    });
  });

  it("a reaction from someone else counts as the reply: no nudge, no reminder, off the waiting list", async () => {
    await withSetup(`${comment} ${react(USERS.manager)}`, USERS.manager, async (db) => {
      expect(await count(db, "select * from public.my_waiting_comments()")).toBe(1); // own reaction doesn't count
    });
    await withSetup(`${comment} ${react(USERS.tech1)}`, USERS.manager, async (db) => {
      expect(await count(db, "select * from public.my_waiting_comments()")).toBe(0);
      expect(await db.fails(`select public.comment_nudge('${C}')`)).toMatch(/already replied/);
    });
    await withSetup(`${comment} ${react(USERS.tech1)} reset role; select public.queue_comment_reminders();`, USERS.tech1, async (db) => {
      expect(await count(db, "select 1 from public.notifications where type = 'comment.nudge'")).toBe(0);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Maintenance plans with no date yet (0062)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: "agent" | "manager") =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const C = "60000000-0000-4000-8000-0000000006d1";
  const P = "60000000-0000-4000-8000-0000000006d2";
  const base = `${grant(USERS.tech1, "agent")}
    insert into public.as_customers (id, name, created_by) values ('${C}', 'Harbour Hotel', '${USERS.admin}');`;
  const plan = (kind = "visit", cols = "", vals = "") =>
    `insert into public.as_maint_plans (id, customer_id, kind, title, every_unit, every_count, next_due, auto_job, assigned_to, created_by${cols})
     values ('${P}', '${C}', '${kind}', 'AC service', 'months', 6, null, true, '${USERS.tech1}', '${USERS.admin}'${vals});`;
  const notes = async (db: { query: <T>(s: string) => Promise<T[]> }) =>
    (await db.query<Row>("select title from public.notifications where type like 'maint.%' order by title")).map((r) => String(r.title));

  it("saves without a date: no reminders, no automatic job, not in the report's due list (but counted)", async () => {
    await withSetup(`${base} ${plan()} select public.queue_maint_reminders();`, USERS.tech1, async (db) => {
      expect(await notes(db)).toEqual([]);
      const [p] = await db.query<Row>(`select next_due, open_ticket_id, undated_since from public.as_maint_plans where id = '${P}'`);
      expect(p).toMatchObject({ next_due: null, open_ticket_id: null });
      expect(p.undated_since).not.toBeNull();
      const [{ r }] = await db.query<Row>("select public.as_maint_report(public.malta_today() - 30, public.malta_today() + 30) as r");
      expect(r).toMatchObject({ open: [], undated: 1 });
      const list = (await db.query<Row>("select public.as_maint_list() as l"))[0].l as Row[];
      expect(list[0]).toMatchObject({ next_due: null, due: null });
    });
  });

  it("after 14 days with no date the person is told to chase the client, then once a week", async () => {
    const old = `${base} ${plan()} update public.as_maint_plans set undated_since = now() - interval '15 days' where id = '${P}';`;
    await withSetup(`${old} select public.queue_maint_reminders(); select public.queue_maint_reminders();`, USERS.tech1, async (db) => {
      expect(await notes(db)).toEqual(["Still needs a date: AC service"]);
      expect((await db.query<Row>(`select chased_at from public.as_maint_plans where id = '${P}'`))[0].chased_at).not.toBeNull();
    });
    await withSetup(`${base} ${plan()} update public.as_maint_plans set undated_since = now() - interval '10 days' where id = '${P}'; select public.queue_maint_reminders();`, USERS.tech1, async (db) => {
      expect(await notes(db)).toEqual([]);
    });
    // Given a date: the chasing stops and the plan runs as usual.
    await withSetup(`${old} update public.as_maint_plans set next_due = public.malta_today() + 60 where id = '${P}'; select public.queue_maint_reminders();`, USERS.tech1, async (db) => {
      expect(await notes(db)).toEqual([]);
      expect((await db.query<Row>(`select undated_since from public.as_maint_plans where id = '${P}'`))[0].undated_since).toBeNull();
    });
  });

  it("done before it had a date: a repeating plan carries on from the day it was done; a job says date to confirm", async () => {
    await withSetup(`${base} ${plan()}`, USERS.admin, async (db) => {
      const [{ n }] = await db.query<Row>(`select public.as_maint_create_job('${P}') as n`);
      expect((await db.query<Row>(`select subject from public.as_tickets where number = ${n}`))[0].subject).toBe("Maintenance: AC service (date to confirm)");
      await db.query(`select public.as_maint_done('${P}', public.malta_today(), null, null)`);
      const [p] = await db.query<Row>(`select next_due = (public.malta_today() + interval '6 months')::date as ok, status from public.as_maint_plans where id = '${P}'`);
      expect(p).toMatchObject({ ok: true, status: "active" });
    });
    await withSetup(`${base} ${plan("renewal")}`, USERS.admin, async (db) => {
      await db.query(`select public.as_maint_done('${P}', public.malta_today(), null, null)`);
      expect((await db.query<Row>(`select status, next_due > public.malta_today() as later from public.as_maint_plans where id = '${P}'`))[0]).toMatchObject({ status: "active", later: true });
    });
  });
});

// ---------------------------------------------------------------------------
describe("Remote support visits (0063)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const T = "70000000-0000-4000-8000-0000000063a1";
  const V = "70000000-0000-4000-8000-0000000063b1";
  const setup = `${grant(USERS.tech1, "agent")} ${grant(USERS.tech2, "agent")} ${grant(USERS.manager, "manager")}
    insert into public.as_tickets (id, subject, created_by) values ('${T}', 'PBX not ringing', '${USERS.admin}');
    insert into public.as_visits (id, ticket_id, created_by, mode) values ('${V}', '${T}', '${USERS.tech1}', 'remote');`;
  const act = (a: string) => `select public.as_visit_action('${V}', '${a}', null, 35.9, 14.5, null)`;
  const add = (from: string, to: string) => `select public.as_visit_add_time('${V}', now() - interval '${from}', now() - interval '${to}', null) as id`;
  const finish = (who = "'Ms Camilleri'") => `select public.as_finish_remote_visit('${V}', ${who})`;

  it("the timer logs remote work with no travel and no location", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await db.fails(act("travel"))).toMatch(/no travel/);
      for (const a of ["start", "pause", "resume", "finish"]) await db.query(act(a));
      const logs = await db.query<Row>(`select kind, start_lat from public.as_visit_logs where visit_id = '${V}' order by started_at, kind desc`);
      expect(logs.map((l) => l.kind).sort()).toEqual(["pause", "remote", "remote"]);
      expect(logs.every((l) => l.start_lat === null)).toBe(true);
      expect((await db.query<Row>(`select status from public.as_tickets where id = '${T}'`))[0].status).toBe("in_progress");
    });
  });

  it("time added afterwards: checked, no overlaps, removable by its author while open", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      const [{ id }] = await db.query<Row>(add("3 hours", "2 hours 35 minutes"));
      expect((await db.query<Row>(`select kind, manual from public.as_visit_logs where id = '${id}'`))[0]).toEqual({ kind: "remote", manual: true });
      expect(await db.fails(add("2 hours 50 minutes", "2 hours"))).toMatch(/overlaps/);
      expect(await db.fails(add("1 hour", "2 hours"))).toMatch(/end must be after/);
      expect(await db.fails(add("40 days", "39 days 23 hours"))).toMatch(/too far back/);
      expect(await db.fails(add("14 hours", "1 hour"))).toMatch(/more than 12 hours/);
      expect(await db.fails(`select public.as_visit_add_time('${V}', now() + interval '1 hour', now() + interval '2 hours', null)`)).toMatch(/future/);
      await db.query(`select public.as_visit_remove_time('${id}')`);
      expect(await count(db, `select 1 from public.as_visit_logs where visit_id = '${V}'`)).toBe(0);
      // Timed entries can't be removed this way.
      await db.query(act("start"));
      const [{ id: timed }] = await db.query<Row>(`select id from public.as_visit_logs where visit_id = '${V}'`);
      expect(await db.fails(`select public.as_visit_remove_time('${timed}')`)).toMatch(/only remove time you added/);
    });
    await withSetup(`${setup}`, USERS.tech2, async (db) => {
      const [{ id }] = await db.query<Row>(add("3 hours", "2 hours"));
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.tech1}","role":"authenticated"}', true)`);
      expect(await db.fails(`select public.as_visit_remove_time('${id}')`)).toMatch(/only remove time you added/);
    });
  });

  it("Confirm & finish needs the method, work done and time; locks it with no signatures; on-site visits can't use it", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      await db.query(`update public.as_visits set work_done = 'Reset the PBX trunk over AnyDesk, tested calls.' where id = '${V}'`);
      expect(await db.fails(finish())).toMatch(/how the support was given/);
      await db.query(`update public.as_visits set remote_method = 'remote_desktop', remote_ref = 'AnyDesk 123 456 789' where id = '${V}'`);
      expect(await db.fails(finish())).toMatch(/Log the time first/);
      await db.query(add("1 hour", "30 minutes"));
      await db.query(act("start")); // still running — finishing stops it
      await db.query(finish());
      const [v] = await db.query<Row>(`select status, customer_name, technician_signed_by, customer_signature_path from public.as_visits where id = '${V}'`);
      expect(v).toEqual({ status: "signed", customer_name: "Ms Camilleri", technician_signed_by: USERS.tech1, customer_signature_path: null });
      expect(await count(db, `select 1 from public.as_visit_logs where visit_id = '${V}' and ended_at is null`)).toBe(0);
      expect(await db.fails(add("5 hours", "4 hours"))).toMatch(/signed and locked/);
      expect(await db.fails(finish())).toMatch(/already finished/);
      expect(await db.fails(`update public.as_visits set mode = 'onsite' where id = '${V}'`)).toMatch(/permission denied/);
    });
    await withSetup(setup.replace("'remote');", "'onsite');"), USERS.tech1, async (db) => {
      expect(await db.fails(finish())).toMatch(/signed by the customer/);
      expect(await db.fails(add("1 hour", "30 minutes"))).toMatch(/for remote support/);
    });
  });

  it("a remote visit can't be signed with signatures, and finishing a maintenance job marks the plan done", async () => {
    const C = "70000000-0000-4000-8000-0000000063c1";
    const P = "70000000-0000-4000-8000-0000000063d1";
    const maint = `insert into public.as_customers (id, name, created_by) values ('${C}', 'Borg Advocates', '${USERS.admin}');
      insert into public.as_maint_plans (id, customer_id, kind, title, every_unit, every_count, next_due, created_by)
        values ('${P}', '${C}', 'visit', 'PBX health check', 'months', 6, public.malta_today(), '${USERS.admin}');
      update public.as_maint_plans set open_ticket_id = '${T}' where id = '${P}';
      update public.as_visits set work_done = 'Checked PBX remotely', remote_method = 'phone' where id = '${V}';`;
    await withSetup(`${setup} ${maint}`, USERS.tech1, async (db) => {
      const sig = (who: string) => `'tickets/${T}/visits/${V}/${who}.png'`;
      expect(await db.fails(`select public.as_sign_visit('${V}', 'X', ${sig("c")}, null, ${sig("t")}, null, null)`)).toMatch(/Confirm & finish/);
      await db.query(add("2 hours", "1 hour"));
      await db.query(finish("null"));
      const [p] = await db.query<Row>(`select last_done = public.malta_today() as today, open_ticket_id from public.as_maint_plans where id = '${P}'`);
      expect(p).toEqual({ today: true, open_ticket_id: null });
    });
  });
});

// ---------------------------------------------------------------------------
describe("📎 file counts on notifications (0064)", () => {
  type Row = Record<string, unknown>;
  const C = "c1000000-0000-4000-8000-000000000064";
  const files = async (db: { query: <T>(s: string) => Promise<T[]> }, type: string) =>
    (await db.query<Row>(`select files from public.notifications where type = '${type}' order by created_at`)).map((r) => r.files);

  it("a task comment's files and a daily update's photos are counted on their notifications (and go down when removed)", async () => {
    const people = `insert into public.task_assignees (task_id, user_id) values ('${TASKS.vallettaPartitions}', '${USERS.manager}') on conflict do nothing;
      insert into public.project_members (project_id, user_id) values ('${PROJECTS.valletta}', '${USERS.manager}') on conflict do nothing;`;
    await withSetup("", USERS.admin, async (db) => {
      await db.query("reset role");
      await db.query(people);
      await db.query(`insert into public.comments (id, task_id, author_id, body) values ('${C}', '${TASKS.vallettaPartitions}', '${USERS.tech1}', 'Photos of the wall')`);
      const before = await files(db, "task.comment");
      expect(before.length).toBeGreaterThan(0);
      expect(before.every((f) => f === 0)).toBe(true);
      for (const n of [1, 2])
        await db.query(`insert into public.attachments (task_id, storage_path, file_name, uploaded_by, comment_id)
          values ('${TASKS.vallettaPartitions}', '${PROJECTS.valletta}/tasks/${TASKS.vallettaPartitions}/p${n}.jpg', 'p${n}.jpg', '${USERS.tech1}', '${C}')`);
      expect((await files(db, "task.comment")).every((f) => f === 2)).toBe(true);
      await db.query(`delete from public.attachments where storage_path like '%/p1.jpg'`);
      expect((await files(db, "task.comment")).every((f) => f === 1)).toBe(true);

      const [{ id }] = await db.query<Row>(`insert into public.daily_updates (project_id, author_id, work_done) values ('${PROJECTS.valletta}', '${USERS.tech1}', 'Partitions up') returning id`);
      expect((await files(db, "daily.new")).length).toBeGreaterThan(0);
      await db.query(`insert into public.daily_update_photos (daily_update_id, project_id, storage_path) values ('${id}', '${PROJECTS.valletta}', 'daily/x1.jpg'), ('${id}', '${PROJECTS.valletta}', 'daily/x2.jpg'), ('${id}', '${PROJECTS.valletta}', 'daily/x3.jpg')`);
      expect((await files(db, "daily.new")).every((f) => f === 3)).toBe(true);
      // Other notifications are untouched.
      expect(await count(db, "select 1 from public.notifications where files > 0 and type not in ('task.comment', 'mention', 'daily.new')")).toBe(0);
    });
  });

  it("a customer's email with attachments shows them on 'the customer wrote'", async () => {
    const T = "70000000-0000-4000-8000-0000000064a1";
    const setup = `insert into public.module_access (user_id, module, level, granted_by) values ('${USERS.tech1}', 'aftersales', 'agent', '${USERS.admin}');
      insert into public.as_tickets (id, subject, created_by, assigned_to) values ('${T}', 'Alarm beeping', '${USERS.admin}', '${USERS.tech1}');`;
    await withSetup(setup, USERS.admin, async (db) => {
      await db.query("reset role");
      const [{ id }] = await db.query<Row>(`insert into public.as_messages (ticket_id, kind, from_name, body) values ('${T}', 'customer', 'Mr Borg', 'Photos attached') returning id`);
      expect(await files(db, "ticket.customer")).toEqual([0]);
      await db.query(`insert into public.as_files (id, ticket_id, message_id, storage_path, file_name) values
        (gen_random_uuid(), '${T}', '${id}', 'tickets/${T}/a.jpg', 'a.jpg'), (gen_random_uuid(), '${T}', '${id}', 'tickets/${T}/b.pdf', 'b.pdf')`);
      expect(await files(db, "ticket.customer")).toEqual([2]);
    });
  });
});

describe("files on daily updates (0065)", () => {
  type Row = Record<string, unknown>;
  const as = (id: string) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub: id, role: "authenticated" })}', true)`;

  it("whoever sees the update sees its files; only the writer or a manager adds them; 50 MB at most", async () => {
    await asUser(USERS.tech1, async (db) => {
      const [{ id }] = await db.query<Row>(`insert into public.daily_updates (project_id, author_id, work_done) values ('${PROJECTS.valletta}', '${USERS.tech1}', 'Drawing attached') returning id`);
      const add = (uid: string, name: string, size = 1000) =>
        db.fails(`insert into public.daily_update_files (daily_update_id, project_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
          values ('${id}', '${PROJECTS.valletta}', '${PROJECTS.valletta}/daily/${id}/files/${name}', '${name}', 'application/pdf', ${size}, '${uid}')`);
      expect(await add(USERS.tech1, "a.pdf")).toBeNull();
      expect(await add(USERS.tech1, "big.pdf", 60 * 1024 * 1024)).toMatch(/check constraint/);
      // Wrong project for the update.
      expect(
        await db.fails(`insert into public.daily_update_files (daily_update_id, project_id, storage_path, file_name, uploaded_by)
          values ('${id}', '${PROJECTS.mosta}', 'x/y', 'y.pdf', '${USERS.tech1}')`),
      ).toMatch(/must match|row-level security/);

      // A member of the project (basic) sees it; a technician on another project doesn't, and can't add.
      await db.query(as(USERS.basic));
      expect(await count(db, `select 1 from public.daily_update_files where daily_update_id = '${id}'`)).toBe(1);
      await db.query(as(USERS.tech2));
      expect(await count(db, `select 1 from public.daily_update_files where daily_update_id = '${id}'`)).toBe(0);
      expect(await add(USERS.tech2, "b.pdf")).toMatch(/row-level security/);
      expect((await db.query(`delete from public.daily_update_files where daily_update_id = '${id}' returning 1`)).length).toBe(0);

      // The project's manager adds one too; the writer removes theirs.
      await db.query(as(USERS.admin));
      expect(await add(USERS.admin, "c.pdf")).toBeNull();
      await db.query(as(USERS.tech1));
      expect((await db.query(`delete from public.daily_update_files where file_name = 'a.pdf' and daily_update_id = '${id}' returning 1`)).length).toBe(1);
      expect(await count(db, `select 1 from public.daily_update_files where daily_update_id = '${id}'`)).toBe(1);
    });
  });

  it("files are counted on the daily update notification and move with an other job into a project", async () => {
    await withSetup("", USERS.admin, async (db) => {
      await db.query("reset role");
      await db.query(`insert into public.project_members (project_id, user_id) values ('${PROJECTS.valletta}', '${USERS.manager}') on conflict do nothing`);
      await db.query(as(USERS.tech1));
      const [{ id }] = await db.query<Row>(`insert into public.daily_updates (project_id, author_id, work_done) values ('${PROJECTS.valletta}', '${USERS.tech1}', 'Plans') returning id`);
      expect(await count(db, "select 1 from public.notifications where type = 'daily.new'")).toBeGreaterThan(0);
      await db.query(`insert into public.daily_update_files (daily_update_id, project_id, storage_path, file_name) values
        ('${id}', '${PROJECTS.valletta}', 'v/1', 'plan.pdf'), ('${id}', '${PROJECTS.valletta}', 'v/2', 'section.dwg')`);
      const docs = (await db.query<Row>("select docs, files from public.notifications where type = 'daily.new'"));
      expect(docs.every((r) => r.docs === 2 && r.files === 0)).toBe(true);

      // Other job → project: its files come along.
      const [{ id: job }] = await db.query<Row>(`insert into public.daily_updates (project_id, job_name, author_id, work_done) values (null, 'Call-out', '${USERS.tech1}', 'Fixed') returning id`);
      await db.query(`insert into public.daily_update_files (daily_update_id, project_id, storage_path, file_name) values ('${job}', null, 'jobs/${USERS.tech1}/${job}/files/1', 'quote.pdf')`);
      await db.query(as(USERS.admin));
      await db.query(`select public.move_daily_update_to_project('${job}', '${PROJECTS.valletta}')`);
      expect(await count(db, `select 1 from public.daily_update_files where daily_update_id = '${job}' and project_id = '${PROJECTS.valletta}'`)).toBe(1);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Aftersales Schedule: booked visits (0066)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const T = "70000000-0000-4000-8000-0000000066a1";
  const B = "70000000-0000-4000-8000-0000000066b1";
  const setup = `${grant(USERS.tech1, "agent")} ${grant(USERS.tech2, "agent")} ${grant(USERS.manager, "manager")} ${grant(USERS.basic, "agent")}
    insert into public.as_tickets (id, subject, created_by) values ('${T}', 'Lift alarm faulty', '${USERS.admin}');`;
  const book = (id = B, when = "now() + interval '3 days'") =>
    `insert into public.as_bookings (id, ticket_id, starts_at, ends_at, created_by) values ('${id}', '${T}', ${when}, ${when} + interval '2 hours', auth.uid())`;
  const titles = async (db: { query: <X>(s: string) => Promise<X[]> }, type: string, user: string) =>
    (await db.query<Row>(`select title from public.notifications where type = '${type}' and user_id = '${user}' order by created_at`)).map((r) => String(r.title));

  it("technicians book, move and cancel; the people booked are told; others with Aftersales only see", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      await db.query(book());
      await db.query(`insert into public.as_booking_people (booking_id, user_id) values ('${B}', '${USERS.tech1}'), ('${B}', '${USERS.tech2}')`);
      await db.query("reset role");
      expect(await titles(db, "booking.new", USERS.tech2)).toEqual([expect.stringMatching(/^Visit booked .*Lift alarm faulty/)]);
      expect(await titles(db, "booking.new", USERS.tech1)).toEqual([]); // not told about their own booking
      expect((await db.query<Row>(`select link from public.notifications where type = 'booking.new'`))[0].link).toMatch(new RegExp(`^/aftersales/schedule\\?date=\\d{4}-\\d{2}-\\d{2}&booking=${B}$`));
      await db.query("set local role authenticated");
      await db.query(`update public.as_bookings set starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day' where id = '${B}'`);
      await db.query(`delete from public.as_booking_people where booking_id = '${B}' and user_id = '${USERS.tech2}'`);
      await db.query("reset role");
      expect(await titles(db, "booking.moved", USERS.tech2)).toEqual([expect.stringMatching(/^Visit moved to .*\(was /)]);
      expect(await titles(db, "booking.cancelled", USERS.tech2)).toEqual([expect.stringMatching(/^Taken off the visit/)]);
    });
    // Aftersales users with the basic role see bookings but can't book; people without Aftersales see nothing.
    await withSetup(`${setup} insert into public.as_bookings (id, ticket_id, starts_at, ends_at, created_by) values ('${B}', '${T}', now(), now() + interval '1 hour', '${USERS.tech1}');`, USERS.basic, async (db) => {
      expect(await count(db, `select 1 from public.as_bookings`)).toBe(1);
      expect(await db.fails(book("70000000-0000-4000-8000-0000000066b2"))).toMatch(/row-level security/);
      expect(await db.query(`update public.as_bookings set note = 'x' returning id`)).toHaveLength(0);
    });
    await withSetup(`insert into public.as_tickets (id, subject, created_by) values ('${T}', 'Lift', '${USERS.admin}');
      insert into public.as_bookings (id, ticket_id, starts_at, ends_at, created_by) values ('${B}', '${T}', now(), now() + interval '1 hour', '${USERS.admin}');`, USERS.tech1, async (db) => {
      expect(await count(db, `select 1 from public.as_bookings`)).toBe(0);
    });
  });

  it("checks: an end after the start, at most a day, a ticket or plan, people with Aftersales; delete by the booker or managers", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await db.fails(`insert into public.as_bookings (ticket_id, starts_at, ends_at, created_by) values ('${T}', now(), now() - interval '1 hour', auth.uid())`)).toMatch(/check/);
      expect(await db.fails(`insert into public.as_bookings (ticket_id, starts_at, ends_at, created_by) values ('${T}', now(), now() + interval '25 hours', auth.uid())`)).toMatch(/check/);
      expect(await db.fails(`insert into public.as_bookings (starts_at, ends_at, created_by) values (now(), now() + interval '1 hour', auth.uid())`)).toMatch(/check/);
      await db.query(book());
      expect(await db.fails(`insert into public.as_booking_people (booking_id, user_id) values ('${B}', '${USERS.pending}')`)).toMatch(/row-level security/);
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.tech2}","role":"authenticated"}', true)`);
      expect(await db.query(`delete from public.as_bookings where id = '${B}' returning id`)).toHaveLength(0);
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true)`);
      expect(await db.query(`delete from public.as_bookings where id = '${B}' returning id`)).toHaveLength(1);
    });
  });

  it("the day-before reminder goes once, and again after a move; cancelling tells the people", async () => {
    const people = `insert into public.as_booking_people (booking_id, user_id) values ('${B}', '${USERS.tech2}');`;
    const tomorrow = `((public.malta_today() + 1)::timestamp + time '09:00') at time zone 'Europe/Malta'`;
    await withSetup(`${setup} ${book(B, tomorrow).replace("auth.uid()", `'${USERS.tech1}'`)}; ${people}`, USERS.tech1, async (db) => {
      await db.query("reset role");
      expect((await db.query<Row>(`select public.queue_booking_reminders() as n`))[0].n).toBe(1);
      expect((await db.query<Row>(`select public.queue_booking_reminders() as n`))[0].n).toBe(0);
      expect(await titles(db, "booking.reminder", USERS.tech2)).toEqual([expect.stringMatching(/^Tomorrow 09:00: OGT-\d+ · Lift alarm faulty/)]);
      await db.query(`update public.as_bookings set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' where id = '${B}'`);
      expect((await db.query<Row>(`select public.queue_booking_reminders() as n`))[0].n).toBe(1);
      await db.query("set local role authenticated");
      await db.query(`update public.as_bookings set status = 'cancelled' where id = '${B}'`);
      await db.query("reset role");
      expect(await titles(db, "booking.cancelled", USERS.tech2)).toEqual([expect.stringMatching(/^Visit cancelled/)]);
      expect((await db.query<Row>(`select public.queue_booking_reminders() as n`))[0].n).toBe(0);
    });
    // Only the daily job may send them.
    await withSetup(setup, USERS.admin, async (db) => {
      expect(await db.fails(`select public.queue_booking_reminders()`)).toMatch(/permission denied/);
    });
  });

  it("the Schedule shows the team's approved leave (no type), only to Aftersales users; a started visit must be the booking's ticket's", async () => {
    const leave = `insert into public.ta_leave_requests (id, user_id, type_id, start_date, end_date, unit, status)
        values ('70000000-0000-4000-8000-0000000066c1', '${USERS.tech2}', (select id from public.ta_leave_types where name = 'Annual leave'), '2027-01-11', '2027-01-11', 'half_pm', 'approved'),
               ('70000000-0000-4000-8000-0000000066c2', '${USERS.tech2}', (select id from public.ta_leave_types where name = 'Annual leave'), '2027-01-12', '2027-01-12', 'day', 'pending');
      insert into public.ta_leave_days (request_id, user_id, day, hours, status) values
        ('70000000-0000-4000-8000-0000000066c1', '${USERS.tech2}', '2027-01-11', 4, 'approved'),
        ('70000000-0000-4000-8000-0000000066c2', '${USERS.tech2}', '2027-01-12', 8, 'pending');`;
    await withSetup(`${setup} ${leave}`, USERS.tech1, async (db) => {
      const rows = await db.query<Row>(`select user_id, day::text as day, part from public.as_schedule_leave('2027-01-01', '2027-01-31')`);
      expect(rows).toEqual([{ user_id: USERS.tech2, day: "2027-01-11", part: "pm" }]);
      const other = "70000000-0000-4000-8000-0000000066a2";
      await db.query(book());
      await db.query("reset role");
      await db.query(`insert into public.as_tickets (id, subject, created_by) values ('${other}', 'Other', '${USERS.admin}');
        insert into public.as_visits (id, ticket_id, created_by) values ('70000000-0000-4000-8000-0000000066d1', '${other}', '${USERS.tech1}'),
                                                                      ('70000000-0000-4000-8000-0000000066d2', '${T}', '${USERS.tech1}');`);
      await db.query("set local role authenticated");
      expect(await db.fails(`update public.as_bookings set visit_id = '70000000-0000-4000-8000-0000000066d1' where id = '${B}'`)).toMatch(/belong to the booking's ticket/);
      await db.query(`update public.as_bookings set visit_id = '70000000-0000-4000-8000-0000000066d2', status = 'done' where id = '${B}'`);
    });
    await withSetup(leave, USERS.tech1, async (db) => {
      expect(await count(db, `select * from public.as_schedule_leave('2027-01-01', '2027-01-31')`)).toBe(0);
    });
  });
});

describe("Aftersales Schedule: starting a booked visit (0066)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const C = "70000000-0000-4000-8000-0000000066e1";
  const P = "70000000-0000-4000-8000-0000000066e2";
  const B = "70000000-0000-4000-8000-0000000066e3";
  const setup = `${grant(USERS.tech1, "agent")} ${grant(USERS.basic, "agent")}
    insert into public.as_customers (id, name, created_by) values ('${C}', 'Hotel Phoenicia', '${USERS.admin}');
    insert into public.as_maint_plans (id, customer_id, kind, title, every_unit, every_count, next_due, created_by)
      values ('${P}', '${C}', 'visit', 'Fire alarm service', 'months', 6, public.malta_today() + 3, '${USERS.admin}');
    insert into public.as_bookings (id, plan_id, starts_at, ends_at, created_by) values ('${B}', '${P}', now() + interval '1 day', now() + interval '1 day 2 hours', '${USERS.admin}');`;

  it("a technician starts a maintenance booking: the job is made, its visit linked, and starting again gives the same visit", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      const [first] = await db.query<Row>(`select * from public.as_booking_start('${B}')`);
      expect(first.ticket_number).toEqual(expect.any(Number));
      const [b] = await db.query<Row>(`select status, ticket_id is not null as has_ticket, visit_id from public.as_bookings where id = '${B}'`);
      expect(b).toEqual({ status: "done", has_ticket: true, visit_id: first.visit_id });
      expect(await count(db, `select 1 from public.as_visits v join public.as_bookings b on b.ticket_id = v.ticket_id where b.id = '${B}'`)).toBe(1); // the job's own visit is used
      const [again] = await db.query<Row>(`select * from public.as_booking_start('${B}')`);
      expect(again).toEqual(first);
    });
    await withSetup(setup, USERS.basic, async (db) => {
      expect(await db.fails(`select * from public.as_booking_start('${B}')`)).toMatch(/Only technicians/);
    });
  });
});

describe("Schedule for everyone: who is off (0067)", () => {
  type Row = Record<string, unknown>;
  const leave = `insert into public.ta_leave_requests (id, user_id, type_id, start_date, end_date, unit, status, note)
      values ('70000000-0000-4000-8000-0000000067c1', '${USERS.tech2}', (select id from public.ta_leave_types where name = 'Sick leave'), '2027-01-11', '2027-01-11', 'day', 'approved', 'Flu');
    insert into public.ta_leave_days (request_id, user_id, day, hours, status) values ('70000000-0000-4000-8000-0000000067c1', '${USERS.tech2}', '2027-01-11', 8, 'approved');`;

  it("anyone signed in sees who is off (name, day, part) without Aftersales or Attendance; pending users see nothing", async () => {
    await withSetup(leave, USERS.basic, async (db) => {
      const rows = await db.query<Row>(`select user_id, day::text as day, part, name from public.schedule_leave('2027-01-01', '2027-01-31')`);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ user_id: USERS.tech2, day: "2027-01-11", part: "day" });
      expect(Object.keys(rows[0]).sort()).toEqual(["day", "name", "part", "user_id"]); // no type, no note
    });
    await withSetup(leave, USERS.pending, async (db) => {
      expect(await count(db, `select * from public.schedule_leave('2027-01-01', '2027-01-31')`)).toBe(0);
    });
  });
});

describe("A booked visit stops the ticket's clock (0068)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const T = "70000000-0000-4000-8000-0000000068a1";
  const B = "70000000-0000-4000-8000-0000000068b1";
  const setup = `${grant(USERS.tech1, "agent")} ${grant(USERS.tech2, "agent")} ${grant(USERS.manager, "manager")}
    insert into public.as_tickets (id, subject, created_by, assigned_to, status, created_at)
      values ('${T}', 'Security camera replacement', '${USERS.admin}', '${USERS.tech1}', 'in_progress', now() - interval '20 days');`;
  const book = (from: string, to: string) =>
    `insert into public.as_bookings (id, ticket_id, starts_at, ends_at, created_by) values ('${B}', '${T}', ${from}, ${to}, auth.uid())`;
  const ticket = async (db: { query: <X>(s: string) => Promise<X[]> }) =>
    (await db.query<Row>(`select paused_since is not null as paused, visit_at is not null as has_visit, resolve_due > now() as in_time, resolve_due >= visit_grace_until as after_grace from public.as_tickets where id = '${T}'`))[0];

  it("booking a visit stops the clock (no longer overdue); cancelling it starts it again", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await ticket(db)).toMatchObject({ paused: false, has_visit: false, in_time: false }); // 20 days old: overdue
      await db.query(book("now() + interval '3 days'", "now() + interval '3 days 2 hours'"));
      expect(await ticket(db)).toMatchObject({ paused: true, has_visit: true });
      await db.query(`update public.as_bookings set status = 'cancelled' where id = '${B}'`);
      expect(await ticket(db)).toMatchObject({ paused: false, has_visit: false, in_time: false });
    });
  });

  it("after the visit the clock goes on, with 2 working days before it's overdue", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      await db.query(book("now() + interval '1 minute'", "now() + interval '2 minutes'"));
      expect((await ticket(db)).paused).toBe(true);
      await db.query("reset role");
      // The visit is over (moved into the past, as the clock would see it later).
      await db.query(`update public.as_bookings set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' where id = '${B}'`);
      await db.query(`select public.resume_ticket_clocks()`);
      expect(await ticket(db)).toMatchObject({ paused: false, has_visit: true, in_time: true, after_grace: true });
      const [{ days }] = await db.query<Row>(`select (visit_grace_until - visit_until) > interval '1 day' as days from public.as_tickets where id = '${T}'`);
      expect(days).toBe(true);
    });
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await db.fails(`select public.resume_ticket_clocks()`)).toMatch(/permission denied/);
      expect(await db.fails(`select public.queue_visit_followups()`)).toMatch(/permission denied/);
    });
  });

  it("the morning after the visit, the technicians and the person assigned are asked to resolve it or book again — once", async () => {
    const past = `${setup}
      insert into public.as_bookings (id, ticket_id, starts_at, ends_at, created_by) values ('${B}', '${T}', now() - interval '2 days', now() - interval '2 days' + interval '2 hours', '${USERS.manager}');
      insert into public.as_booking_people (booking_id, user_id) values ('${B}', '${USERS.tech2}');`;
    await withSetup(past, USERS.admin, async (db) => {
      await db.query("reset role");
      expect((await db.query<Row>(`select public.queue_visit_followups() as n`))[0].n).toBe(2);
      expect((await db.query<Row>(`select public.queue_visit_followups() as n`))[0].n).toBe(0);
      const who = (await db.query<Row>(`select user_id, title from public.notifications where type = 'booking.followup' order by user_id`));
      expect(who.map((r) => r.user_id)).toEqual([USERS.tech1, USERS.tech2]);
      expect(String(who[0].title)).toMatch(/^Visit on \d{2} \w{3} — is OGT-\d+ done\?$/);
    });
    // Not when it's resolved, or another visit is booked.
    await withSetup(`${past} update public.as_tickets set status = 'resolved' where id = '${T}';`, USERS.admin, async (db) => {
      await db.query("reset role");
      expect((await db.query<Row>(`select public.queue_visit_followups() as n`))[0].n).toBe(0);
    });
    await withSetup(`${past} insert into public.as_bookings (ticket_id, starts_at, ends_at, created_by) values ('${T}', now() + interval '2 days', now() + interval '2 days 1 hour', '${USERS.manager}');`, USERS.admin, async (db) => {
      await db.query("reset role");
      expect((await db.query<Row>(`select public.queue_visit_followups() as n`))[0].n).toBe(0);
    });
  });
});

describe("One customer list, step 1: combining Clients with Aftersales customers (0069)", () => {
  type Row = Record<string, unknown>;
  const CL = "70000000-0000-4000-8000-0000000069c1";
  const CU = "70000000-0000-4000-8000-0000000069d1";
  const CU2 = "70000000-0000-4000-8000-0000000069d2";
  // (Since 0070 a new client makes its own customer; switched off here to set up step 1's situation.)
  const setup = `select set_config('app.customer_link', 'on', true);
    insert into public.clients (id, name, contact_name, contact_email, contact_phone, notes, created_by)
      values ('${CL}', 'Solair Developments Ltd', 'Joe Abela', 'joe@solair.test', '+356 7900 0001', 'Pays on time', '${USERS.admin}');
    insert into public.as_customers (id, name, notes) values ('${CU}', 'Solair Developments', null), ('${CU2}', 'Solair Dev (old)', 'x');
    update public.as_customers set client_id = '${CL}' where id = '${CU2}';
    select set_config('app.customer_link', '', true);`;

  it("only admins can combine; managers and technicians can't", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      expect(await db.fails(`select public.combine_client('${CL}', '${CU}')`)).toMatch(/Only administrators/);
      expect(await db.fails(`select public.uncombine_client('${CL}')`)).toMatch(/Only administrators/);
    });
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await db.fails(`select public.combine_client('${CL}', null)`)).toMatch(/Only administrators/);
    });
  });

  it("'same as' links the customer, fills its blanks, unlinks the other one (kept) — contact only when asked", async () => {
    await withSetup(setup, USERS.admin, async (db) => {
      await db.query(`select public.combine_client('${CL}', '${CU}', false)`);
      const rows = await db.query<Row>(`select id, client_id, phone, notes from public.as_customers where id in ('${CU}', '${CU2}') order by id`);
      expect(rows).toEqual([
        { id: CU, client_id: CL, phone: "+356 7900 0001", notes: "Pays on time" },
        { id: CU2, client_id: null, phone: null, notes: "x" },
      ]);
      expect((await db.query(`select 1 from public.as_contacts where customer_id = '${CU}'`)).length).toBe(0);
      await db.query(`select public.combine_client('${CL}', '${CU}', true)`);
      await db.query(`select public.combine_client('${CL}', '${CU}', true)`); // twice: still one contact
      expect(await db.query<Row>(`select name, email::text as email from public.as_contacts where customer_id = '${CU}'`)).toEqual([{ name: "Joe Abela", email: "joe@solair.test" }]);
      const [log] = await db.query<Row>(`select action, changes->>'customer' as customer from public.audit_log where entity = 'client' order by created_at desc limit 1`);
      expect(log).toEqual({ action: "combined", customer: "Solair Developments" });
    });
  });

  it("a new Aftersales customer can be made from the client; names stay in step; undo deletes nothing", async () => {
    await withSetup(setup, USERS.admin, async (db) => {
      const [{ id }] = await db.query<Row>(`select public.combine_client('${CL}', null, true) as id`);
      const [made] = await db.query<Row>(`select name, kind, client_id, phone from public.as_customers where id = '${id}'`);
      expect(made).toEqual({ name: "Solair Developments Ltd", kind: "company", client_id: CL, phone: "+356 7900 0001" });
      expect((await db.query(`select 1 from public.as_customers where client_id = '${CL}'`)).length).toBe(1);

      await db.query(`update public.clients set name = 'Solair Group' where id = '${CL}'`);
      expect((await db.query<Row>(`select name from public.as_customers where id = '${id}'`))[0].name).toBe("Solair Group");
      await db.query(`update public.as_customers set name = 'Solair Group Ltd' where id = '${id}'`);
      expect((await db.query<Row>(`select name from public.clients where id = '${CL}'`))[0].name).toBe("Solair Group Ltd");

      await db.query(`select public.uncombine_client('${CL}')`);
      expect((await db.query<Row>(`select client_id from public.as_customers where id = '${id}'`))[0].client_id).toBeNull();
      expect((await db.query(`select 1 from public.as_customers where id in ('${id}', '${CU}', '${CU2}')`)).length).toBe(3);
      expect((await db.query(`select 1 from public.clients where id = '${CL}'`)).length).toBe(1);
    });
  });
});

describe("One customer list, step 2 (0070)", () => {
  type Row = Record<string, unknown>;
  const CL = "70000000-0000-4000-8000-0000000070c1";
  const CL2 = "70000000-0000-4000-8000-0000000070c2";
  const DEV = "70000000-0000-4000-8000-0000000070d1";
  const S1 = "70000000-0000-4000-8000-0000000070e1";
  const JOE = "70000000-0000-4000-8000-0000000070a1"; // the developer's portal contact
  const grant = (u: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const setup = `${grant(USERS.tech1, "agent")}
    insert into public.as_customers (id, name, created_by, portal_shared) values ('${DEV}', 'Solair Developments', '${USERS.admin}', true);
    insert into public.as_contacts (customer_id, name, email) values ('${DEV}', 'Joe', 'joe@solair.test');
    insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('${JOE}', 'joe@solair.test', now(), '{"portal":true}');
    insert into public.as_sites (id, customer_id, name, project_id) values ('${S1}', '${DEV}', 'Solair – Flat 5', '${PROJECTS.valletta}');
    insert into public.as_tickets (number, subject, customer_id, site_id, created_by) values (9701, 'Snag before the sale', '${DEV}', '${S1}', '${USERS.admin}');`;

  it("every client now has exactly one customer (made when missing); a link can't be typed in", async () => {
    await withSetup(
      `insert into public.clients (id, name, created_by) values ('${CL}', 'Hotel Phoenicia', '${USERS.manager}');`,
      USERS.manager,
      async (db) => {
        // A new client (e.g. "+ New customer" on a project) makes its customer straight away.
        await db.query("reset role");
        const [made] = await db.query<Row>(`select name, kind from public.as_customers where client_id = '${CL}'`);
        expect(made).toEqual({ name: "Hotel Phoenicia", kind: "company" });
        await db.query(`select set_config('app.customer_link', 'on', true)`);
        expect(await db.fails(`insert into public.as_customers (name, client_id) values ('Twin', '${CL}')`)).toMatch(/duplicate key|unique/);
      },
    );
    await withSetup(`${setup} insert into public.clients (id, name, created_by) values ('${CL2}', 'Mater Dei', '${USERS.admin}');`, USERS.tech1, async (db) => {
      await db.query(`update public.as_customers set client_id = '${CL2}' where id = '${DEV}'`);
      expect((await db.query<Row>(`select client_id from public.as_customers where id = '${DEV}'`))[0].client_id).toBeNull();
    });
  });

  it("projects: managers pick from the one list (names only) and add customers; the project record is made once", async () => {
    await withSetup(setup, USERS.manager, async (db) => {
      // The manager doesn't use Aftersales, but has the CRM module (0076): Clients & sites, and the names to pick from.
      expect((await db.query(`select 1 from public.as_customers`)).length).toBeGreaterThan(0);
      expect((await db.query(`select 1 from public.as_tickets`)).length).toBe(0);
      expect((await db.query<Row>(`select name from public.customer_options()`)).map((r) => r.name)).toContain("Solair Developments");
      const [{ c1 }] = await db.query<Row>(`select public.customer_client('${DEV}') as c1`);
      const [{ c2 }] = await db.query<Row>(`select public.customer_client('${DEV}') as c2`);
      expect(c1).toBe(c2);
      expect((await db.query<Row>(`select name from public.clients where id = '${c1}'`))[0].name).toBe("Solair Developments");
      const [added] = await db.query<Row>(`select * from public.add_customer('Mark Borg', 'person')`);
      await db.query("reset role");
      expect((await db.query<Row>(`select kind, client_id from public.as_customers where id = '${added.customer_id}'`))[0]).toEqual({ kind: "person", client_id: added.client_id });
    });
    await withSetup(setup, USERS.basic, async (db) => {
      expect((await db.query(`select 1 from public.customer_options()`)).length).toBe(0);
      expect(await db.fails(`select public.customer_client('${DEV}')`)).toMatch(/can't choose customers/);
      expect(await db.fails(`select * from public.add_customer('X')`)).toMatch(/can't add customers/);
      expect((await db.query(`select 1 from public.as_project_options()`)).length).toBe(0);
    });
    await withSetup(setup, USERS.tech1, async (db) => {
      // Aftersales users see every project's name for "Original project", member or not.
      expect((await db.query<Row>(`select id from public.as_project_options()`)).map((r) => r.id)).toEqual(expect.arrayContaining([PROJECTS.valletta, PROJECTS.mosta]));
    });
  });

  it("flat sold: the site moves to the new owner; the developer never sees the new owner's tickets", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      const [{ owner }] = await db.query<Row>(`select public.as_site_sold('${S1}', null, 'Maria Camilleri', 'person', 'maria@example.test', '+356 9900 0000', '2027-01-15') as owner`);
      const [site] = await db.query<Row>(`select customer_id, previous_customer_id, owner_since::text as since, project_id from public.as_sites where id = '${S1}'`);
      expect(site).toEqual({ customer_id: owner, previous_customer_id: DEV, since: "2027-01-15", project_id: PROJECTS.valletta });
      expect((await db.query<Row>(`select kind from public.as_customers where id = '${owner}'`))[0].kind).toBe("person");
      expect((await db.query(`select 1 from public.as_contacts where customer_id = '${owner}' and email = 'maria@example.test'`)).length).toBe(1);
      // The email of someone else's contact can't be reused; the owner can't be "sold" to again.
      expect(await db.fails(`select public.as_site_sold('${S1}', null, 'Joe again', 'person', 'joe@solair.test')`)).toMatch(/already a contact of Solair Developments/);
      expect(await db.fails(`select public.as_site_sold('${S1}', '${owner}')`)).toMatch(/already the owner/);
      // The owner reports a fault on the flat.
      await db.query(`insert into public.as_tickets (number, subject, customer_id, site_id, created_by) values (9702, 'Intercom not working', '${owner}', '${S1}', auth.uid())`);
      await db.query("reset role");
      const [{ n }] = await db.query<Row>(`select count(*)::int as n from public.audit_log where entity = 'site' and action = 'sold'`);
      expect(n).toBe(1);
    });
    // The developer's portal (sharing on): only their own ticket from before the sale, and the flat is gone from their sites.
    await withSetup(`${setup} select set_config('app.customer_link', '', false);`, USERS.tech1, async (db) => {
      await db.query(`select public.as_site_sold('${S1}', null, 'Maria Camilleri')`);
      await db.query(`insert into public.as_tickets (number, subject, customer_id, site_id, created_by) select 9702, 'Intercom not working', customer_id, id, auth.uid() from public.as_sites where id = '${S1}'`);
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${JOE}","role":"authenticated"}', true)`);
      expect(((await db.query<Row>("select public.portal_tickets() as t"))[0].t as Row[]).map((t) => t.number)).toEqual([9701]);
      expect(((await db.query<Row>("select public.portal_me() as m"))[0].m as { sites: unknown[] }).sites).toEqual([]);
    });
    await withSetup(setup, USERS.basic, async (db) => {
      expect(await db.fails(`select public.as_site_sold('${S1}', null, 'Someone')`)).toMatch(/can't change who owns a site/);
    });
  });
});

describe("Search everywhere (0071)", () => {
  type Row = Record<string, unknown>;
  const grant = (u: string, level: string) =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
  const C1 = "70000000-0000-4000-8000-0000000071c1";
  const setup = `${grant(USERS.tech1, "agent")}
    insert into public.as_customers (id, name, phone) values ('${C1}', 'Żammit Developments', '+356 7912 3456'), (gen_random_uuid(), 'Solair Owners Association', null);
    insert into public.as_sites (customer_id, name) values ('${C1}', 'Solair – Flat 5');
    insert into public.as_contacts (customer_id, name, email) values ('${C1}', 'Anna Borg', 'anna@zammit.test');
    insert into public.as_tickets (number, subject, customer_id, created_by) values (9811, 'Intercom not ringing', '${C1}', '${USERS.admin}');`;
  const find = async (db: { query: <X>(s: string) => Promise<X[]> }, q: string) =>
    db.query<Row>(`select kind, title, link from public.search_all('${q.replace(/'/g, "''")}')`);

  it("tickets by number or words; customers ignoring accents, capitals and small typos; phones", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      for (const q of ["9811", "OGT-9811", "ogt 9811"]) expect((await find(db, q))[0]).toMatchObject({ kind: "ticket", link: "/aftersales/tickets/9811" });
      expect((await find(db, "intercom")).map((r) => r.kind)).toContain("ticket");
      expect((await find(db, "zammit")).find((r) => r.kind === "customer")).toMatchObject({ title: "Żammit Developments", link: `/aftersales/customers/${C1}` });
      expect((await find(db, "Solar Owners")).some((r) => r.kind === "customer" && r.title === "Solair Owners Association")).toBe(true);
      expect((await find(db, "flat 5")).find((r) => r.kind === "site")).toMatchObject({ link: `/aftersales/customers/${C1}` });
      expect((await find(db, "anna@zam")).some((r) => r.kind === "contact")).toBe(true);
      expect((await find(db, "79123456")).some((r) => r.kind === "customer")).toBe(true);
      expect(await find(db, "x")).toEqual([]);
      expect(await find(db, "100%_")).toEqual([]);
    });
  });

  it("only finds what you can open: projects and tasks you're on; no Aftersales without access", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      const kinds = (rows: Row[]) => rows.map((r) => `${r.kind}:${r.title}`);
      expect(kinds(await find(db, "partition"))).toContain("task:Partition walls");
      expect(kinds(await find(db, "mounting rails"))).not.toContain("task:Mounting rails"); // Mosta: not a member
      expect(kinds(await find(db, "VAL-001"))[0]).toBe("project:VAL-001 – Valletta Office Fit-out");
      expect(kinds(await find(db, "mosta")).some((k) => k.startsWith("project:"))).toBe(false);
    });
    await withSetup(setup, USERS.basic, async (db) => {
      expect(await find(db, "9811")).toEqual([]);
      expect(await find(db, "zammit")).toEqual([]);
      expect(await find(db, "anna")).toEqual([]);
    });
    await withSetup(setup, USERS.manager, async (db) => {
      // A manager without Aftersales: projects and tasks, customers through the CRM module (0076), but no tickets.
      const rows = await find(db, "mounting rails");
      expect(rows.some((r) => r.kind === "task")).toBe(true);
      expect((await find(db, "9811")).some((r) => r.kind === "ticket")).toBe(false);
    });
  });
});

describe("Templates (0074)", () => {
  const T = {
    techTask: "74000000-0000-4000-8000-000000000001",
    coTask: "74000000-0000-4000-8000-000000000002",
    coProject: "74000000-0000-4000-8000-000000000003",
    coDaily: "74000000-0000-4000-8000-000000000004",
    oldCo: "74000000-0000-4000-8000-000000000005",
  };
  const ins = (id: string, kind: string, scope: string, owner: string, name: string, extra = "") =>
    `insert into public.templates (id, kind, scope, owner_id, name, body${extra ? ", archived_at" : ""}) values ('${id}', '${kind}', '${scope}', '${owner}', '${name}', '{}'${extra ? `, ${extra}` : ""});`;
  const setup = [
    ins(T.techTask, "task", "personal", USERS.tech1, "My snags"),
    ins(T.coTask, "task", "company", USERS.manager, "Commissioning check"),
    ins(T.coProject, "project", "company", USERS.manager, "Office fit-out"),
    ins(T.coDaily, "daily_update", "company", USERS.manager, "Standard day"),
    ins(T.oldCo, "task", "company", USERS.manager, "Old list", "now()"),
  ].join("\n");
  const names = async (db: { query: <X>(s: string) => Promise<X[]> }) =>
    (await db.query<{ name: string }>("select name from public.templates order by name")).map((r) => r.name);

  it("personal templates are private; company ones are seen by whoever can make that record", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      // No project templates (technicians can't create projects); no archived company ones.
      expect(await names(db)).toEqual(["Commissioning check", "My snags", "Standard day"]);
    });
    await withSetup(setup, USERS.tech2, async (db) => {
      expect(await names(db)).toEqual(["Commissioning check", "Standard day"]);
    });
    await withSetup(setup, USERS.manager, async (db) => {
      // Managers see archived company templates (to restore them) but never someone's personal one.
      expect(await names(db)).toEqual(["Commissioning check", "Office fit-out", "Old list", "Standard day"]);
    });
    await withSetup(setup, USERS.basic, async (db) => {
      expect(await names(db)).toEqual([]);
    });
    await withSetup(setup, USERS.pending, async (db) => {
      expect(await names(db)).toEqual([]);
    });
  });

  it("only managers/admins make or change company templates; staff make their own", async () => {
    await withSetup(setup, USERS.tech1, async (db) => {
      expect(await db.fails(ins("74000000-0000-4000-8000-0000000000a1", "task", "company", USERS.tech1, "Mine for all"))).toMatch(/row-level security/);
      expect(await db.fails(ins("74000000-0000-4000-8000-0000000000a2", "project", "personal", USERS.tech1, "Proj"))).toMatch(/row-level security/);
      expect(await db.fails(ins("74000000-0000-4000-8000-0000000000a3", "task", "personal", USERS.tech2, "As someone else"))).toMatch(/row-level security/);
      await db.query(ins("74000000-0000-4000-8000-0000000000a4", "material_request", "personal", USERS.tech1, "Cable kit"));
      await db.query(`update public.templates set name = 'Hacked' where id in ('${T.coTask}', '${T.coDaily}')`);
      expect(await names(db)).not.toContain("Hacked");
    });
    await withSetup(setup, USERS.manager, async (db) => {
      await db.query(`update public.templates set name = 'Snags (edited)' where id = '${T.techTask}'`); // not theirs: no rows
      await db.query(`update public.templates set archived_at = now() where id = '${T.coTask}'`);
      await db.query(`update public.templates set archived_at = null where id = '${T.oldCo}'`);
      expect(await db.query("select name, archived_at is null as live from public.templates where scope = 'company' and kind = 'task' order by name")).toEqual([
        { name: "Commissioning check", live: false },
        { name: "Old list", live: true },
      ]);
    });
    await withSetup(setup, USERS.basic, async (db) => {
      expect(await db.fails(ins("74000000-0000-4000-8000-0000000000a5", "task", "personal", USERS.basic, "Basic"))).toMatch(/row-level security/);
    });
  });

  it("no deleting, no moving between personal/company, and no customer/site/project/date/photos stored", async () => {
    await withSetup(setup, USERS.admin, async (db) => {
      expect(await db.fails(`delete from public.templates where id = '${T.coTask}'`)).toMatch(/permission denied/);
      expect(await db.fails(`update public.templates set scope = 'personal' where id = '${T.coTask}'`)).toMatch(/duplicate it instead/);
      expect(await db.fails(`update public.templates set kind = 'ticket' where id = '${T.coTask}'`)).toMatch(/duplicate it instead/);
      for (const key of ["customer_id", "site_id", "contact_id", "asset_id", "project_id", "work_date", "needed_by", "photos", "signature"])
        expect(await db.fails(`insert into public.templates (kind, scope, owner_id, name, body) values ('ticket', 'company', '${USERS.admin}', 'Leak ${key}', '{"${key}": "x"}')`)).toMatch(/templates_no_record_keys/);
      // Same name twice in the same place (a double tap) is refused.
      expect(await db.fails(ins("74000000-0000-4000-8000-0000000000a6", "task", "company", USERS.admin, " commissioning CHECK "))).toMatch(/templates_company_name/);
    });
  });

  it("ticket templates need Aftersales access; Aftersales managers run the company ones", async () => {
    const grant = (u: string, level: string) => `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', 'aftersales', '${level}', '${USERS.admin}');`;
    const s = `${setup}\n${grant(USERS.tech1, "agent")}${grant(USERS.tech2, "manager")}\n${ins("74000000-0000-4000-8000-0000000000b1", "ticket", "company", USERS.admin, "No heating")}`;
    await withSetup(s, USERS.tech1, async (db) => {
      expect(await names(db)).toContain("No heating");
      expect(await db.fails(ins("74000000-0000-4000-8000-0000000000b2", "ticket", "company", USERS.tech1, "Agent co"))).toMatch(/row-level security/);
      await db.query(ins("74000000-0000-4000-8000-0000000000b3", "ticket", "personal", USERS.tech1, "My leak"));
    });
    await withSetup(s, USERS.tech2, async (db) => {
      await db.query(ins("74000000-0000-4000-8000-0000000000b4", "ticket", "company", USERS.tech2, "Aftersales manager co"));
      expect(await db.fails(ins("74000000-0000-4000-8000-0000000000b5", "task", "company", USERS.tech2, "Not for tasks"))).toMatch(/row-level security/);
    });
    await withSetup(s, USERS.manager, async (db) => {
      expect(await names(db)).not.toContain("No heating"); // no Aftersales access
    });
  });
});

// ---------------------------------------------------------------------------
describe("Access rights foundation (0075)", () => {
  const TO = "00000000-0000-4000-8000-0000000000e1"; // tender-only specialist
  const EX = "00000000-0000-4000-8000-0000000000e2"; // external / JV
  const TENDER = "75000000-0000-4000-8000-000000000001";
  const OTHER_TENDER = "75000000-0000-4000-8000-000000000002";
  const CUSTOMER = "75000000-0000-4000-8000-0000000000c1";
  const people = `
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${TO}', 'tara@specialist.test', '{"full_name":"Tara Tender"}'),
      ('${EX}', 'ed@jv-partner.test', '{"full_name":"Ed External"}');
    update public.profiles set status = 'active', account_kind = 'tender_only' where id = '${TO}';
    update public.profiles set status = 'active', account_kind = 'external' where id = '${EX}';
    insert into public.tenders (id, reference, title, created_by) values
      ('${TENDER}', 'T-75-1', 'Fire alarm tender', '${USERS.admin}'), ('${OTHER_TENDER}', 'T-75-2', 'Other tender', '${USERS.admin}');`;
  const world = `${people}
    insert into public.as_customers (id, name, created_by) values ('${CUSTOMER}', 'Solair Owners Assoc.', '${USERS.admin}');
    insert into public.products (name, unit, category) values ('Plasterboard', 'sheets', 'Drylining');
    insert into public.templates (kind, scope, owner_id, name) values ('task', 'company', '${USERS.admin}', 'Snag walk');
    insert into public.banner_messages (body, created_by) values ('for everyone', '${USERS.admin}');
    insert into public.general_tasks (title, created_by) values ('Chase tender docs', '${USERS.manager}');
    insert into storage.objects (bucket_id, name, owner_id) values
      ('avatars', '${USERS.tech1}/a.jpg', '${USERS.tech1}'), ('branding', 'logo.png', '${USERS.admin}'),
      ('aftersales', 'tickets/x/a.pdf', '${USERS.admin}'), ('project-files', '${PROJECTS.valletta}/a.pdf', '${USERS.admin}'),
      ('chat-files', 'x/a.jpg', '${USERS.admin}');`;
  const grant = (user: string, scope: string, id: string, extra = "", perm = "tender.view") =>
    `insert into public.access_grants (user_id, permission, scope_type, scope_id, reason${extra ? ", " + extra.split("=")[0] : ""}) values ('${user}', '${perm}', '${scope}', '${id}', 'Works on it'${extra ? ", " + extra.split("=")[1] : ""});`;
  const can = async (db: { query: (s: string) => Promise<Record<string, unknown>[]> }, ctx: object, perm = "tender.view") =>
    (await db.query(`select public.access_can('${perm}', '${JSON.stringify(ctx)}'::jsonb) as ok`))[0].ok;

  it("tender-only and external people read nothing of Orion: staff, clients, contacts, projects, Aftersales, chats, banners, products, templates, files, settings", async () => {
    for (const who of [TO, EX]) {
      await withSetup(world, who, async (db) => {
        expect(await db.query("select id from public.profiles")).toEqual([{ id: who }]);
        for (const t of ["clients", "projects", "tasks", "daily_updates", "messages", "channels", "material_requests", "general_tasks",
          "as_customers", "as_contacts", "as_sites", "as_tickets", "as_bookings", "products", "templates", "banner_messages",
          "announcements", "app_settings", "module_access", "ta_employees", "ta_punches", "project_members", "storage.objects"])
          expect(await count(db, `select 1 from ${t.includes(".") ? t : "public." + t}`), t).toBe(0);
        expect(await count(db, "select * from public.client_contacts()")).toBe(0);
        expect(await count(db, "select * from public.search_all('harbour', 10)")).toBe(0);
        expect(await count(db, "select * from public.search_all('valletta', 10)")).toBe(0);
        expect(await db.fails(`select public.open_direct_chat('${USERS.tech1}')`)).toMatch(/Not allowed/);
        expect(await db.fails("insert into public.personal_notes (user_id, body) values (auth.uid(), 'x')")).toMatch(/row-level security|violates/);
        expect(await can(db, { tender: TENDER })).toBe(false);
      });
    }
  });

  it("staff read staff only; client contact details only for managers, administrators and Aftersales users", async () => {
    await withSetup(world, USERS.tech1, async (db) => {
      const ids = (await db.query<{ id: string }>("select id from public.profiles")).map((r) => r.id);
      expect(ids).toContain(USERS.manager);
      expect(ids).not.toContain(TO);
      expect(ids).not.toContain(EX);
      expect(await db.query("select email from public.profiles where id = $1", [USERS.manager])).toHaveLength(1); // staff still see staff email / phone
      expect(await count(db, "select id, name, logo_path from public.clients")).toBe(2); // names for project pages
      for (const col of ["contact_name", "contact_email", "contact_phone", "notes", "*"])
        expect(await db.fails(`select ${col} from public.clients`)).toMatch(/permission denied/);
      expect(await count(db, "select * from public.client_contacts()")).toBe(0);
      expect(await db.fails(`select public.open_direct_chat('${TO}')`)).toMatch(/isn't active/);
    });
    await withSetup(world, USERS.manager, async (db) => {
      expect(await db.query("select contact_email from public.client_contacts() order by contact_email")).toEqual([
        { contact_email: "claire@harbour.example" }, { contact_email: "joseph@sunrise.example" }]);
      // Managers still add and edit clients (the contact details can be written).
      expect(await db.fails("insert into public.clients (name, contact_email) values ('New Co', 'a@new.example')")).toBeNull();
    });
    const aftersales = `${world} insert into public.module_access (user_id, module, level, granted_by) values ('${USERS.tech2}', 'aftersales', 'agent', '${USERS.admin}');`;
    await withSetup(aftersales, USERS.tech2, async (db) => {
      expect(await count(db, "select * from public.client_contacts()")).toBe(2);
    });
    await withSetup(world, USERS.admin, async (db) => {
      expect(await count(db, `select 1 from public.profiles where id in ('${TO}', '${EX}')`)).toBe(2);
    });
  });

  it("nobody — manager or administrator — adds tender-only / external people to projects, tasks, visits, chats, announcements, modules or T&A", async () => {
    const booking = "75000000-0000-4000-8000-0000000000b1";
    const s = `${world}
      insert into public.as_tickets (id, subject, customer_id, created_by) values ('75000000-0000-4000-8000-0000000000b2', 'Panel', '${CUSTOMER}', '${USERS.admin}');
      insert into public.as_bookings (id, ticket_id, starts_at, ends_at, created_by) values ('${booking}', '75000000-0000-4000-8000-0000000000b2', now(), now() + interval '1 hour', '${USERS.admin}');
      insert into public.announcements (id, title, body, created_by) values ('75000000-0000-4000-8000-0000000000a1', 'Hi', 'All', '${USERS.admin}');`;
    await withSetup(s, USERS.admin, async (db) => {
      const no = /Tender-only and external people can't be added here/;
      expect(await db.fails(`insert into public.project_members (project_id, user_id) values ('${PROJECTS.valletta}', '${TO}')`)).toMatch(no);
      expect(await db.fails(`insert into public.task_assignees (task_id, user_id) values ('${TASKS.vallettaPartitions}', '${EX}')`)).toMatch(no);
      expect(await db.fails(`insert into public.general_task_assignees (task_id, user_id) select id, '${TO}' from public.general_tasks limit 1`)).toMatch(no);
      expect(await db.fails(`insert into public.as_booking_people (booking_id, user_id) values ('${booking}', '${TO}')`)).toMatch(no);
      expect(await db.fails(`insert into public.module_access (user_id, module, level, granted_by) values ('${TO}', 'aftersales', 'agent', '${USERS.admin}')`)).toMatch(no);
      expect(await db.fails(`insert into public.ta_employees (user_id) values ('${EX}')`)).toMatch(no);
      expect(await db.fails(`select public.open_direct_chat('${EX}')`)).toMatch(/isn't active/);
      // Staff are still added as before.
      expect(await db.fails(`insert into public.project_members (project_id, user_id) values ('${PROJECTS.mosta}', '${USERS.tech1}')`)).toBeNull();
    });
    // Not even with the service key (announcements are sent by a database function).
    await expect(withSetup(`${s} insert into public.announcement_recipients (announcement_id, user_id) values ('75000000-0000-4000-8000-0000000000a1', '${TO}');`, USERS.admin, async () => {})).rejects.toThrow(/can't be added here/);
    await expect(withSetup(`${s} insert into public.project_members (project_id, user_id) values ('${PROJECTS.valletta}', '${EX}');`, USERS.admin, async () => {})).rejects.toThrow(/can't be added here/);
  });

  it("only administrators change the account type; tender-only / external people are never managers; notifications only about their access", async () => {
    await withSetup(people, USERS.manager, async (db) => {
      await db.query(`select 1`);
      expect(await db.fails(`update public.profiles set account_kind = 'tender_only' where id = '${USERS.manager}'`)).toMatch(/Only an administrator/);
    });
    await withSetup(people, TO, async (db) => {
      expect(await db.fails(`update public.profiles set account_kind = 'staff' where id = '${TO}'`)).toMatch(/Only an administrator/);
      await db.query(`update public.profiles set first_name = 'Tara Maria' where id = '${TO}'`); // own name still fine
    });
    await withSetup(people, USERS.admin, async (db) => {
      expect(await db.fails(`update public.profiles set role = 'manager' where id = '${TO}'`)).toMatch(/profiles_non_staff_basic/);
      expect(await db.fails(`update public.profiles set account_kind = 'external' where id = '${USERS.admin}'`)).toMatch(/own administrator access/);
      await db.query(`update public.profiles set account_kind = 'external' where id = '${USERS.basic}'`);
      expect(await db.query("select changes -> 'account_kind' as c from public.audit_log where entity = 'user' and entity_id = $1 and changes ? 'account_kind'", [USERS.basic])).toEqual([
        { c: ["staff", "external"] }]);
    });
    await withSetup(`${people}
      select app.notify('${TO}', 'task_assigned', 'Task', 'x', '/x', null, null, '${USERS.admin}');
      select app.notify('${TO}', 'access_expiring', 'Ends soon', 'x', '/tenders', null, null, '${USERS.admin}');`, TO, async (db) => {
      expect(await db.query("select type from public.notifications")).toEqual([{ type: "access_expiring" }]);
      expect(await db.fails("insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (auth.uid(), 'https://push.example/t', 'k', 'a')")).toBeNull();
    });
  });

  it("Aftersales and Time & Attendance access changes are in the audit log", async () => {
    await withSetup("", USERS.admin, async (db) => {
      await db.query(`insert into public.module_access (user_id, module, level, granted_by) values ('${USERS.tech1}', 'attendance', 'agent', '${USERS.admin}')`);
      await db.query(`update public.module_access set level = 'manager' where user_id = '${USERS.tech1}'`);
      await db.query(`delete from public.module_access where user_id = '${USERS.tech1}'`);
      expect(await db.query("select action, title from public.audit_log where entity = 'module access' order by created_at, action")).toEqual([
        { action: "created", title: "Tom Tech · Time & Attendance (uses it)".replace("Tom Tech", (await db.query<{ n: string }>(`select app.person_name('${USERS.tech1}') as n`))[0].n) },
        { action: "deleted", title: expect.stringContaining("removed") },
        { action: "updated", title: expect.stringContaining("Time & Attendance") },
      ]);
    });
  });

  it("only administrators give, change or take away access — directly or by any side door — and never delete history", async () => {
    const team = "75000000-0000-4000-8000-0000000000d1";
    const s = `${people} insert into public.access_teams (id, name) values ('${team}', 'Fire tenders');
      ${grant(USERS.manager, "module", "tenders")}`;
    await withSetup(s, USERS.manager, async (db) => {
      expect(await db.fails(grant(USERS.manager, "tender", TENDER, "", "pricing.edit"))).toMatch(/row-level security|Only an administrator/);
      expect(await db.fails(grant(TO, "tender", TENDER))).toMatch(/row-level security|Only an administrator/);
      expect(await db.fails("insert into public.access_teams (name) values ('Mine')")).toMatch(/row-level security|Only an administrator/);
      expect(await db.fails(`insert into public.access_team_members (team_id, user_id) values ('${team}', '${USERS.manager}')`)).toMatch(/row-level security|Only an administrator/);
      expect(await count(db, "select 1 from public.access_grants")).toBe(1); // sees their own
      await db.query("update public.access_grants set expires_at = null, max_value = null"); // no rows allowed to change
      expect(await db.query("select revoked_at from public.access_grants")).toEqual([{ revoked_at: null }]);
      expect(await db.fails("delete from public.access_grants")).toMatch(/permission denied/);
      expect(await db.fails(`select public.access_decide_request('${TENDER}', true)`)).toMatch(/Only an administrator/);
      expect(await db.fails("select public.access_expiry_run()")).toMatch(/permission denied/);
      expect(await db.fails(`update public.profiles set role = 'admin' where id = '${USERS.manager}'`)).toMatch(/Only an administrator/);
      expect(await db.fails(`insert into public.module_access (user_id, module, level, granted_by) values ('${USERS.manager}', 'aftersales', 'manager', '${USERS.manager}')`)).toMatch(/row-level security/);
    });
    await withSetup(s, USERS.admin, async (db) => {
      expect(await db.fails("delete from public.access_grants")).toMatch(/permission denied/);
      expect(await db.fails("delete from public.access_teams")).toMatch(/permission denied/);
      // Who / what / where can't be edited — revoke and give a new one.
      expect(await db.fails("update public.access_grants set permission = 'pricing.edit'")).toMatch(/Revoke this access/);
      expect(await db.fails("update public.access_grants set revoked_at = now()")).toMatch(/Write why/);
    });
  });

  it("tender-only / external: only the tender granted, always with an end date (90 days); revoke and expiry stop access at once; all audited", async () => {
    await withSetup(people, USERS.admin, async (db) => {
      await db.query(grant(TO, "tender", TENDER));
      expect(await db.query(`select (expires_at between now() + interval '89 days' and now() + interval '91 days') as d90, granted_by from public.access_grants where user_id = '${TO}'`)).toEqual([{ d90: true, granted_by: USERS.admin }]);
      expect(await db.fails(`update public.access_grants set expires_at = null where user_id = '${TO}'`)).toMatch(/needs an end date/);
      // A wider scope alone isn't enough for them (they must also be on the tender — Part C).
      await db.query(grant(EX, "module", "tenders"));
      expect(await db.fails(grant(TO, "tender", "not-a-uuid"))).toMatch(/That tender doesn.t exist/);
      expect(await db.fails(grant(TO, "module", "crm"))).toMatch(/Unknown module/);
      expect(await db.fails(grant(TO, "client", TENDER))).toMatch(/client doesn't exist/);
    });
    const s = `${people} ${grant(TO, "tender", TENDER)} ${grant(EX, "module", "tenders")}`;
    await withSetup(s, TO, async (db) => {
      expect(await can(db, { tender: TENDER })).toBe(true);
      expect(await can(db, { tender: OTHER_TENDER })).toBe(false);
      expect(await can(db, { tender: TENDER }, "pricing.view")).toBe(false); // pricing only by its own grant
      expect(await count(db, "select 1 from public.access_grants")).toBe(1);
    });
    await withSetup(s, EX, async (db) => {
      expect(await can(db, { tender: TENDER })).toBe(false);
    });
    // Revoked: no access from that moment; the audit log has both.
    await withSetup(`${s} update public.access_grants set revoked_at = now(), revoke_reason = 'Left the job' where user_id = '${TO}';`, TO, async (db) => {
      expect(await can(db, { tender: TENDER })).toBe(false);
    });
    await withSetup(`${s} update public.access_grants set revoked_at = now(), revoke_reason = 'Left the job' where user_id = '${TO}';`, USERS.admin, async (db) => {
      expect(await db.query("select action from public.audit_log where entity = 'access grant' and title like 'Tara%' order by created_at, action")).toEqual([
        { action: "created" }, { action: "revoked" }]);
      expect(await db.fails(`update public.access_grants set revoked_at = null where user_id = '${TO}'`)).toMatch(/was revoked/);
    });
    // Ended (the time passed): no access even before the nightly job runs.
    await withSetup(`${s} update public.access_grants set expires_at = now() - interval '1 minute' where user_id = '${TO}';`, TO, async (db) => {
      expect(await can(db, { tender: TENDER })).toBe(false);
    });
  });

  it("staff: grants by module / client / project / team, value limits in euro excl. VAT, administrators always", async () => {
    const team = "75000000-0000-4000-8000-0000000000d1";
    const harbour = CUSTOMER; // a client in Clients & sites (0076: client grants use the customer id)
    const s = `insert into public.as_customers (id, name, created_by) values ('${CUSTOMER}', 'Harbour Hotel', '${USERS.admin}');
      insert into public.access_teams (id, name) values ('${team}', 'Core tender team');
      insert into public.access_team_members (team_id, user_id) values ('${team}', '${USERS.tech1}');
      insert into public.access_grants (team_id, permission, scope_type, scope_id, reason) values ('${team}', 'tender.view', 'module', 'tenders', 'Core team');
      ${grant(USERS.manager, "client", harbour, "max_value=100000")}
      ${grant(USERS.tech2, "project", PROJECTS.mosta)}`;
    await withSetup(s, USERS.manager, async (db) => {
      expect(await can(db, { tender: TENDER, client: harbour, value: 50000 })).toBe(true);
      expect(await can(db, { tender: TENDER, client: harbour, value: 150000 })).toBe(false);
      expect(await can(db, { tender: TENDER, client: harbour })).toBe(false); // value unknown = not covered
      expect(await can(db, { tender: TENDER, client: "10000000-0000-4000-8000-000000000002", value: 1 })).toBe(false);
    });
    await withSetup(s, USERS.tech1, async (db) => {
      expect(await can(db, { tender: TENDER })).toBe(true); // through the team
      expect(await can(db, { tender: TENDER }, "tender.edit")).toBe(false);
    });
    await withSetup(`${s} update public.access_team_members set expires_at = now() - interval '1 minute';`, USERS.tech1, async (db) => {
      expect(await can(db, { tender: TENDER })).toBe(false);
    });
    await withSetup(`${s} update public.access_teams set archived_at = now();`, USERS.tech1, async (db) => {
      expect(await can(db, { tender: TENDER })).toBe(false);
    });
    await withSetup(s, USERS.tech2, async (db) => {
      expect(await can(db, { tender: TENDER, project: PROJECTS.mosta })).toBe(true);
      expect(await can(db, { tender: TENDER, project: PROJECTS.valletta })).toBe(false);
    });
    await withSetup(s, USERS.basic, async (db) => {
      expect(await can(db, { tender: TENDER })).toBe(false);
    });
    await withSetup(s, USERS.admin, async (db) => {
      expect(await can(db, { tender: OTHER_TENDER, value: 9e9 }, "discount.approve")).toBe(true);
    });
  });

  it("managers ask for access; administrators are told; only an administrator approves or rejects; the one who asked is told", async () => {
    const R = "75000000-0000-4000-8000-0000000000f1";
    const ask = `${people} insert into public.access_requests (id, requested_by, for_user, permissions, scope_type, scope_id, reason, status)
      values ('${R}', '${USERS.manager}', '${TO}', '{tender.view,tender.edit,tender.view}', 'tender', '${TENDER}', 'Fire specialist for this tender', 'pending');`;
    await withSetup(people, USERS.manager, async (db) => {
      await db.query(`insert into public.access_requests (id, requested_by, for_user, permissions, scope_type, scope_id, reason, status)
        values ('${R}', '${USERS.admin}', '${TO}', '{tender.view}', 'tender', '${TENDER}', 'Fire specialist', 'approved')`);
      expect(await db.query("select requested_by, status from public.access_requests")).toEqual([{ requested_by: USERS.manager, status: "pending" }]);
      expect(await db.fails(`update public.access_requests set status = 'approved' where id = '${R}'`)).toMatch(/Only an administrator decides/);
      await db.query(`update public.access_requests set status = 'withdrawn' where id = '${R}'`);
    });
    await withSetup(people, USERS.tech1, async (db) => {
      expect(await db.fails(`insert into public.access_requests (requested_by, for_user, permissions, scope_type, scope_id, reason) values ('${USERS.tech1}', '${USERS.tech1}', '{tender.view}', 'module', 'tenders', 'Let me in')`)).toMatch(/row-level security|Only managers/);
    });
    await withSetup(ask, USERS.admin, async (db) => {
      expect(await db.query("select status, permissions from public.access_requests")).toEqual([{ status: "pending", permissions: ["tender.edit", "tender.view"] }]);
      expect(await db.query("select type, link from public.notifications where user_id = $1", [USERS.admin])).toEqual([{ type: "access_request", link: "/admin/access?tab=requests" }]);
      const made = (await db.query<{ ids: string[] }>(`select public.access_decide_request('${R}', true, 'OK for 30 days', now() + interval '30 days') as ids`))[0].ids;
      expect(made).toHaveLength(2);
      expect(await db.query("select permission, request_id from public.access_grants order by permission")).toEqual([
        { permission: "tender.edit", request_id: R }, { permission: "tender.view", request_id: R }]);
      expect(await db.query("select status, decided_by from public.access_requests")).toEqual([{ status: "approved", decided_by: USERS.admin }]);
      expect(await db.fails(`select public.access_decide_request('${R}', false)`)).toMatch(/already decided/);
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true)`); // now the manager who asked
      expect(await db.query("select type, title from public.notifications")).toEqual([{ type: "access_decision", title: "Access for Tara Tender approved" }]);
    });
    await withSetup(ask, USERS.admin, async (db) => {
      await db.query(`select public.access_decide_request('${R}', false, 'Use the core team')`);
      expect(await count(db, "select 1 from public.access_grants")).toBe(0);
      await db.query(`select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true)`);
      expect(await db.query("select title, body from public.notifications")).toEqual([{ title: "Access for Tara Tender not approved", body: "Use the core team" }]);
    });
  });

  it("the nightly job reminds 7 days before, records the end once, and only runs with the service key", async () => {
    const s = `${people} ${grant(TO, "tender", TENDER, "expires_at=now() + interval '3 days'")} ${grant(USERS.manager, "module", "tenders")}
      ${grant(USERS.tech1, "module", "tenders", "expires_at=now() + interval '1 hour'")}
      update public.access_grants set expires_at = now() - interval '1 minute' where user_id = '${USERS.tech1}';
      select public.access_expiry_run();`;
    await withSetup(s, USERS.admin, async (db) => {
      expect(await db.query("select type from public.notifications where user_id = $1 order by type", [USERS.admin])).toEqual([{ type: "access_expired" }, { type: "access_expiring" }]);
      expect(await db.query("select action from public.audit_log where entity = 'access grant' and action = 'expired'")).toHaveLength(1);
    });
    await withSetup(`${s} select public.access_expiry_run();`, TO, async (db) => {
      expect(await db.query("select type from public.notifications")).toEqual([{ type: "access_expiring" }]); // once, not twice
    });
  });
});

// ---------------------------------------------------------------------------
describe("CRM base (0076)", () => {
  type Row = Record<string, unknown>;
  const TO = "00000000-0000-4000-8000-0000000000e1";
  const EX = "00000000-0000-4000-8000-0000000000e2";
  const ACME = "76000000-0000-4000-8000-0000000000a1";
  const ACME2 = "76000000-0000-4000-8000-0000000000a2"; // the same company typed twice
  const GROUP = "76000000-0000-4000-8000-0000000000a3";
  const SITE = "76000000-0000-4000-8000-0000000000b1";
  const SITE2 = "76000000-0000-4000-8000-0000000000b2";
  const K1 = "76000000-0000-4000-8000-0000000000c1";
  const K2 = "76000000-0000-4000-8000-0000000000c2";
  const K3 = "76000000-0000-4000-8000-0000000000c3"; // ACME2's contact
  const NOTE = "76000000-0000-4000-8000-0000000000d1";
  const grantModule = (u: string, level: string, m = "crm") =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', '${m}', '${level}', '${USERS.admin}');`;
  const people = `
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${TO}', 'tara@specialist.test', '{"full_name":"Tara Tender"}'), ('${EX}', 'ed@jv-partner.test', '{"full_name":"Ed External"}');
    update public.profiles set status = 'active', account_kind = 'tender_only' where id = '${TO}';
    update public.profiles set status = 'active', account_kind = 'external' where id = '${EX}';`;
  const world = `${people}
    insert into public.as_customers (id, name, phone, created_by) values
      ('${ACME}', 'Żammit Engineering Ltd', '+356 2123 4567', '${USERS.admin}'),
      ('${ACME2}', 'Zammit Engineering Limited', '21234567', '${USERS.admin}'),
      ('${GROUP}', 'Zammit Group', null, '${USERS.admin}');
    insert into public.as_contacts (id, customer_id, name, email, phone) values
      ('${K1}', '${ACME}', 'Maria', 'maria@zammit-eng.test', null),
      ('${K2}', '${ACME}', 'Nobody Reachable', null, null),
      ('${K3}', '${ACME2}', 'Karl', 'karl@zammit-eng.test', null);
    insert into public.as_sites (id, customer_id, name) values ('${SITE}', '${ACME}', 'Marsa yard'), ('${SITE2}', '${ACME2}', 'Qormi store');
    insert into public.as_tickets (number, subject, customer_id, site_id, created_by) values
      (9761, 'Gate motor fault', '${ACME}', '${SITE}', '${USERS.admin}'), (9762, 'Alarm panel beeping', '${ACME2}', '${SITE2}', '${USERS.admin}');
    insert into public.crm_activities (id, kind, customer_id, subject, body, created_by) values
      ('${NOTE}', 'call', '${ACME}', 'Asked about a CCTV upgrade', 'Wants 8 cameras', '${USERS.manager}');`;

  it("CRM is its own module: administrators manage, managers work, others only when given it; Aftersales alone doesn't give it", async () => {
    const lvl = async (db: { query: (s: string) => Promise<Row[]> }) => (await db.query("select app.crm_level() as l"))[0].l;
    await withSetup(world, USERS.admin, async (db) => expect(await lvl(db)).toBe("manager"));
    await withSetup(world, USERS.manager, async (db) => {
      expect(await lvl(db)).toBe("agent");
      expect(await count(db, "select 1 from public.as_customers")).toBeGreaterThanOrEqual(3); // no Aftersales needed
      expect(await count(db, "select 1 from public.crm_categories")).toBe(12);
      expect(await count(db, "select 1 from public.as_tickets")).toBe(0); // tickets stay Aftersales-only
    });
    await withSetup(`${world} ${grantModule(USERS.manager, "manager")}`, USERS.manager, async (db) => expect(await lvl(db)).toBe("manager"));
    await withSetup(world, USERS.tech1, async (db) => {
      expect(await lvl(db)).toBeNull();
      for (const t of ["as_customers", "as_contacts", "as_sites", "crm_activities", "crm_categories", "as_site_contacts", "crm_merges"])
        expect(await count(db, `select 1 from public.${t}`), t).toBe(0);
      expect(await count(db, `select * from public.crm_timeline('${ACME}')`)).toBe(0);
      expect(await count(db, "select * from public.crm_data_quality()")).toBe(0);
      expect(await count(db, "select * from public.crm_duplicate_candidates()")).toBe(0);
    });
    await withSetup(`${world} ${grantModule(USERS.tech1, "agent", "aftersales")}`, USERS.tech1, async (db) => {
      expect(await lvl(db)).toBeNull();
      expect(await count(db, "select 1 from public.crm_activities")).toBe(0);
    });
    await withSetup(`${world} ${grantModule(USERS.tech1, "viewer")}`, USERS.tech1, async (db) => {
      expect(await lvl(db)).toBe("viewer");
      expect(await count(db, "select 1 from public.crm_activities")).toBe(1);
      expect(await db.fails(`update public.as_customers set phone = '1' where id = '${ACME}'`)).toBeNull();
      expect(await count(db, `select 1 from public.as_customers where id = '${ACME}' and phone = '1'`)).toBe(0); // read-only: nothing changed
      expect(await db.fails(`insert into public.crm_activities (kind, customer_id, subject) values ('note', '${ACME}', 'x')`)).toMatch(/row-level security/);
    });
    // Tender-only / external: no CRM, and it can't be given to them.
    for (const who of [TO, EX]) {
      await withSetup(world, who, async (db) => {
        expect(await lvl(db)).toBeNull();
        for (const t of ["as_customers", "as_contacts", "as_sites", "crm_activities", "crm_categories", "as_site_contacts", "crm_not_duplicates", "crm_merges"])
          expect(await count(db, `select 1 from public.${t}`), t).toBe(0);
        expect(await count(db, `select * from public.crm_timeline('${ACME}')`)).toBe(0);
        expect(await count(db, "select * from public.search_all('zammit', 10)")).toBe(0);
        expect(await db.fails(`select public.crm_merge_customers('${ACME}', '${ACME2}', 'same company')`)).toMatch(/Only CRM managers/);
      });
    }
    await withSetup(`${people}`, USERS.admin, async (db) => {
      expect(await db.fails(`insert into public.module_access (user_id, module, level) values ('${TO}', 'crm', 'viewer')`)).toMatch(/Tender-only and external/);
    });
  });

  it("account details: only CRM users change them; tags tidied; owner is staff; no group loops", async () => {
    await withSetup(`${world} ${grantModule(USERS.tech1, "agent", "aftersales")}`, USERS.tech1, async (db) => {
      expect(await db.fails(`update public.as_customers set notes = 'Gate code 1234' where id = '${ACME}'`)).toBeNull(); // Aftersales keeps its edits
      expect(await db.fails(`update public.as_customers set status = 'dormant' where id = '${ACME}'`)).toMatch(/Only CRM users/);
      expect(await db.fails(`insert into public.as_customers (name, account_type) values ('New one', 'client')`)).toMatch(/Only CRM users/);
    });
    await withSetup(world, USERS.manager, async (db) => {
      await db.query(`update public.as_customers set account_type = 'developer', tags = '{" VIP ", "vip", "", "Sliema"}', owner_id = '${USERS.manager}',
        parent_id = '${GROUP}', vat_no = 'mt 1234 5678', email = ' Info@Zammit.test ' where id = '${ACME}'`);
      const [c] = await db.query<Row>(`select tags, vat_no, email from public.as_customers where id = '${ACME}'`);
      expect(c).toEqual({ tags: ["VIP", "Sliema"], vat_no: "MT12345678", email: "info@zammit.test" });
      expect(await db.fails(`update public.as_customers set owner_id = '${TO}' where id = '${ACME}'`)).toMatch(/someone with CRM|Tender-only and external/);
      expect(await db.fails(`update public.as_customers set owner_id = '${USERS.tech1}' where id = '${ACME}'`)).toMatch(/The owner must be someone with CRM/); // staff, but no CRM
      expect(await db.fails(`update public.as_customers set parent_id = '${ACME}' where id = '${GROUP}'`)).toMatch(/own group/);
      expect(await db.fails(`update public.as_customers set merged_into_id = '${GROUP}' where id = '${ACME2}'`)).toMatch(/Use Merge/);
      await db.query("reset role");
      const [log] = await db.query<Row>(`select changes from public.audit_log where entity = 'client' and entity_id = '${ACME}' order by created_at desc limit 1`);
      expect(Object.keys(log.changes as object).sort()).toEqual(["account_type", "email", "owner_id", "parent_id", "tags", "vat_no"]);
    });
  });

  it("contacts: one primary per client, consent time kept, site contacts only from the same client (and dropped when the site is sold)", async () => {
    await withSetup(world, USERS.manager, async (db) => {
      await db.query(`update public.as_contacts set is_primary = true, role = 'decision_maker', job_title = 'MD', marketing_consent = true, consent_source = 'written' where id = '${K1}'`);
      expect(await db.fails(`update public.as_contacts set is_primary = true where id = '${K2}'`)).toMatch(/duplicate key|unique/);
      const [k] = await db.query<Row>(`select consent_at is not null as has from public.as_contacts where id = '${K1}'`);
      expect(k.has).toBe(true);
      await db.query(`update public.as_contacts set marketing_consent = false where id = '${K1}'`);
      expect((await db.query<Row>(`select consent_at, consent_source from public.as_contacts where id = '${K1}'`))[0]).toEqual({ consent_at: null, consent_source: null });
      await db.query(`insert into public.as_site_contacts (site_id, contact_id, role, created_by) values ('${SITE}', '${K1}', 'caretaker', auth.uid())`);
      expect(await db.fails(`insert into public.as_site_contacts (site_id, contact_id, created_by) values ('${SITE}', '${K3}', auth.uid())`)).toMatch(/this client's contacts/);
      await db.query(`update public.as_sites set customer_id = '${ACME2}' where id = '${SITE}'`);
      expect(await count(db, `select 1 from public.as_site_contacts where site_id = '${SITE}'`)).toBe(0);
    });
  });

  it("follow-ups: given to staff only, the person is told, and the timeline shows each person only what they can open", async () => {
    await withSetup(world, USERS.manager, async (db) => {
      expect(await db.fails(`insert into public.crm_activities (kind, customer_id, subject, due_at, assigned_to, created_by) values ('follow_up', '${ACME}', 'x', now(), '${TO}', auth.uid())`)).toMatch(/Tender-only and external/);
      expect(await db.fails(`insert into public.crm_activities (kind, customer_id, subject, created_by) values ('follow_up', '${ACME}', 'no date', auth.uid())`)).toMatch(/crm_activities_follow_up_due/);
      // Only to someone who can open it: a technician without CRM can't be given one.
      expect(await db.fails(`insert into public.crm_activities (kind, customer_id, subject, due_at, assigned_to, created_by) values ('follow_up', '${ACME}', 'x', now(), '${USERS.tech1}', auth.uid())`)).toMatch(/someone with CRM/);
      const picks = (await db.query<Row>("select p from public.crm_people() p")).map((r) => r.p);
      expect(picks.sort()).toEqual([USERS.admin, USERS.manager].sort());
      expect(await db.fails(`insert into public.crm_activities (kind, customer_id, contact_id, subject, created_by) values ('note', '${ACME}', '${K3}', 'x', auth.uid())`)).toMatch(/this client's contacts/);
      await db.query(`insert into public.crm_activities (kind, customer_id, subject, due_at, assigned_to, created_by) values ('follow_up', '${ACME}', 'Send CCTV quote', now() + interval '1 day', '${USERS.admin}', auth.uid())`);
      await db.query(`update public.crm_activities set customer_id = '${ACME2}' where id = '${NOTE}'`);
      expect((await db.query<Row>(`select customer_id from public.crm_activities where id = '${NOTE}'`))[0].customer_id).toBe(ACME); // only a merge moves it
      // The timeline: the call, the follow-up — no tickets without Aftersales.
      const kinds = (await db.query<Row>(`select kind from public.crm_timeline('${ACME}')`)).map((r) => r.kind);
      expect(kinds.sort()).toEqual(["call", "follow_up"]);
      await db.query("reset role");
      const [n] = await db.query<Row>(`select title, link from public.notifications where user_id = '${USERS.admin}' and type = 'crm_follow_up'`);
      expect(n).toEqual({ title: "Mark Borg gave you a follow-up: Send CCTV quote", link: `/clients/${ACME}#timeline` });
    });
    await withSetup(`${world} ${grantModule(USERS.manager, "agent", "aftersales")}`, USERS.manager, async (db) => {
      const kinds = (await db.query<Row>(`select kind from public.crm_timeline('${ACME}')`)).map((r) => r.kind);
      expect(kinds).toContain("ticket");
      expect(kinds).toContain("call");
    });
    // Only the author, the assignee or a CRM manager changes or deletes one; deleting is audited.
    await withSetup(`${world} ${grantModule(USERS.tech1, "agent", "aftersales")}`, USERS.tech1, async (db) => {
      expect(await db.query<Row>("select p from public.crm_people() p")).toEqual([]); // no CRM: nobody listed
    });
    await withSetup(`${world} ${grantModule(USERS.tech1, "agent")}`, USERS.tech1, async (db) => {
      expect((await db.query<Row>("select p from public.crm_people() p")).map((r) => r.p)).toContain(USERS.tech1); // given CRM: can be picked
      expect(await db.query(`update public.crm_activities set subject = 'changed' where id = '${NOTE}' returning id`)).toEqual([]);
      expect(await db.query(`delete from public.crm_activities where id = '${NOTE}' returning id`)).toEqual([]);
    });
    await withSetup(world, USERS.admin, async (db) => {
      await db.query(`delete from public.crm_activities where id = '${NOTE}'`);
      const [log] = await db.query<Row>(`select action, title from public.audit_log where entity = 'crm activity' order by created_at desc limit 1`);
      expect(log).toEqual({ action: "deleted", title: "Asked about a CCTV upgrade" });
    });
  });

  it("duplicates: found by name (accents ignored), phone and email domain; 'not a duplicate' hides the pair", async () => {
    await withSetup(world, USERS.manager, async (db) => {
      const [d] = await db.query<Row>("select a, b, reasons from public.crm_duplicate_candidates() where b_name like 'Zam%Limited' or a_name like 'Zam%Limited'");
      expect(d.reasons).toEqual(["Similar name", "Same phone", "Same email domain"]);
      const dq = await db.query<Row>("select kind, title from public.crm_data_quality()");
      expect(dq.map((r) => r.kind)).toEqual(expect.arrayContaining(["no_contact", "no_owner", "no_type", "contact_unreachable", "duplicate"]));
      expect(dq.find((r) => r.kind === "contact_unreachable")?.title).toBe("Nobody Reachable");
      expect(await db.fails(`insert into public.crm_not_duplicates (a, b) values ('${ACME}', '${ACME2}')`)).toMatch(/row-level security/); // agents can't
    });
    await withSetup(world, USERS.admin, async (db) => {
      await db.query(`insert into public.crm_not_duplicates (a, b) values ('${ACME}', '${ACME2}')`);
      expect(await count(db, `select 1 from public.crm_duplicate_candidates() where '${ACME}' in (a, b) and '${ACME2}' in (a, b)`)).toBe(0);
    });
  });

  it("merge: CRM managers only, with a reason; everything moves, nothing is deleted, it's audited, and Undo puts it back", async () => {
    await withSetup(world, USERS.manager, async (db) => {
      expect(await db.fails(`select public.crm_merge_customers('${ACME}', '${ACME2}', 'same')`)).toMatch(/Only CRM managers/);
    });
    await withSetup(`${world} update public.as_customers set vat_no = 'MT999' where id = '${ACME2}';`, USERS.admin, async (db) => {
      expect(await db.fails(`select public.crm_merge_customers('${ACME}', '${ACME}', 'same')`)).toMatch(/two different/);
      expect(await db.fails(`select public.crm_merge_customers('${ACME}', '${ACME2}', '')`)).toMatch(/Write why/);
      const [{ id }] = await db.query<{ id: string }>(`select public.crm_merge_customers('${ACME}', '${ACME2}', 'Typed twice by the office') as id`);
      const at = async (sql: string) => (await db.query<Row>(sql))[0];
      expect(await at(`select customer_id from public.as_contacts where id = '${K3}'`)).toEqual({ customer_id: ACME });
      expect(await at(`select customer_id from public.as_sites where id = '${SITE2}'`)).toEqual({ customer_id: ACME });
      expect(await at(`select customer_id from public.as_tickets where number = 9762`)).toEqual({ customer_id: ACME });
      expect(await at(`select vat_no from public.as_customers where id = '${ACME}'`)).toEqual({ vat_no: "MT999" }); // blank filled in
      expect(await at(`select merged_into_id, status from public.as_customers where id = '${ACME2}'`)).toEqual({ merged_into_id: ACME, status: "archived" });
      expect(await count(db, `select 1 from public.customer_options() where id = '${ACME2}'`)).toBe(0);
      expect(await count(db, `select 1 from public.crm_duplicate_candidates() where '${ACME2}' in (a, b)`)).toBe(0);
      expect(await db.fails(`select public.crm_merge_customers('${GROUP}', '${ACME2}', 'again')`)).toMatch(/already been merged/);
      const [log] = await db.query<Row>(`select changes from public.audit_log where entity = 'client' and action = 'merged'`);
      expect(log.changes).toMatchObject({ merged: "Zammit Engineering Limited", reason: "Typed twice by the office", moved: { contacts: 1, sites: 1, tickets: 1 } });
      // A new contact added after the merge stays with the kept client when it's undone.
      await db.query(`insert into public.as_contacts (customer_id, name) values ('${ACME}', 'Added later')`);
      await db.query(`select public.crm_unmerge_customers('${id}', 'They are two companies after all')`);
      expect(await at(`select customer_id from public.as_contacts where id = '${K3}'`)).toEqual({ customer_id: ACME2 });
      expect(await at(`select customer_id from public.as_tickets where number = 9762`)).toEqual({ customer_id: ACME2 });
      expect(await at(`select customer_id from public.as_contacts where name = 'Added later'`)).toEqual({ customer_id: ACME });
      expect(await at(`select vat_no from public.as_customers where id = '${ACME}'`)).toEqual({ vat_no: null });
      expect(await at(`select merged_into_id, status from public.as_customers where id = '${ACME2}'`)).toEqual({ merged_into_id: null, status: "active" });
      expect(await db.fails(`select public.crm_unmerge_customers('${id}', 'again please')`)).toMatch(/already been undone/);
      expect((await db.query<Row>(`select action from public.audit_log where entity = 'client' and action in ('merged', 'unmerged') order by created_at`)).length).toBe(2);
    });
  });

  it("merging moves the project-client record and its projects; access rights scope to the client and to real categories", async () => {
    const CL = "76000000-0000-4000-8000-0000000000f1";
    const s = `${world} insert into public.clients (id, name, created_by) values ('${CL}', 'Zammit Eng (projects)', '${USERS.admin}');
      update public.projects set client_id = '${CL}' where id = '${PROJECTS.mosta}';`;
    await withSetup(s, USERS.admin, async (db) => {
      await db.query("reset role");
      const [{ cust }] = await db.query<{ cust: string }>(`select id as cust from public.as_customers where client_id = '${CL}'`);
      await db.query(`set local role authenticated`);
      await db.query(`select public.crm_merge_customers('${ACME}', '${cust}', 'Project record for the same company')`);
      expect((await db.query<Row>(`select client_id from public.as_customers where id = '${ACME}'`))[0].client_id).toBe(CL);
      const kinds = (await db.query<Row>(`select kind from public.crm_timeline('${ACME}')`)).map((r) => r.kind);
      expect(kinds).toContain("project");
      // Access rights: a client grant names the client; merged ones and the old record are refused; categories must exist.
      const g = (scope: string, id: string) =>
        `insert into public.access_grants (user_id, permission, scope_type, scope_id, reason) values ('${USERS.manager}', 'tender.view', '${scope}', '${id}', 'Works on it')`;
      expect(await db.fails(g("client", ACME))).toBeNull();
      expect(await db.fails(g("client", cust))).toMatch(/client doesn't exist/);
      expect(await db.fails(g("client", CL))).toMatch(/client doesn't exist/);
      expect(await db.fails(g("category", "cctv"))).toBeNull();
      expect(await db.fails(g("category", "cctvv"))).toMatch(/category doesn't exist/);
    });
  });

  it("categories: seeded 12, administrators set owners (staff only); nobody deletes one", async () => {
    await withSetup(world, USERS.manager, async (db) => {
      expect(await db.query(`update public.crm_categories set owner_id = auth.uid() where id = 'cctv' returning id`)).toEqual([]);
    });
    await withSetup(world, USERS.admin, async (db) => {
      await db.query(`update public.crm_categories set owner_id = '${USERS.manager}', backup_id = '${USERS.tech1}' where id = 'cctv'`);
      expect(await db.fails(`update public.crm_categories set approver_id = '${EX}' where id = 'cctv'`)).toMatch(/Tender-only and external/);
      expect(await db.query(`delete from public.crm_categories where id = 'cctv' returning id`)).toEqual([]);
      expect(await count(db, "select 1 from public.crm_categories")).toBe(12);
      const [log] = await db.query<Row>(`select entity, title from public.audit_log where entity = 'crm category' order by created_at desc limit 1`);
      expect(log).toEqual({ entity: "crm category", title: "CCTV" });
    });
  });
});

// ---------------------------------------------------------------------------
describe("Opportunities and pipeline (0077)", () => {
  type Row = Record<string, unknown>;
  const TO = "00000000-0000-4000-8000-0000000000e1";
  const ACME = "77000000-0000-4000-8000-0000000000a1";
  const SITE = "77000000-0000-4000-8000-0000000000b1";
  const TEAM = "77000000-0000-4000-8000-0000000000f1";
  const O1 = "77000000-0000-4000-8000-000000000001"; // CCTV, Acme, admin's, €20,000
  const O2 = "77000000-0000-4000-8000-000000000002"; // fire alarm, team, admin's, €80,000
  const O3 = "77000000-0000-4000-8000-000000000003"; // the manager's lead: a prospect, no client yet
  const grantModule = (u: string, level: string, m = "crm") =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', '${m}', '${level}', '${USERS.admin}');`;
  const grant = (u: string, perm: string, type: string, id: string, max = "null") =>
    `insert into public.access_grants (user_id, permission, scope_type, scope_id, max_value, reason) values ('${u}', '${perm}', '${type}', '${id}', ${max}, 'Works on it');`;
  const world = `
    insert into auth.users (id, email, raw_user_meta_data) values ('${TO}', 'tara@specialist.test', '{"full_name":"Tara Tender"}');
    update public.profiles set status = 'active', account_kind = 'tender_only' where id = '${TO}';
    insert into public.as_customers (id, name, created_by) values ('${ACME}', 'Acme Hotels', '${USERS.admin}');
    insert into public.as_sites (id, customer_id, name) values ('${SITE}', '${ACME}', 'Sliema hotel');
    insert into public.access_teams (id, name) values ('${TEAM}', 'Fire team');
    insert into public.access_team_members (team_id, user_id) values ('${TEAM}', '${USERS.tech2}');
    insert into public.crm_opportunities (id, number, title, category_id, customer_id, site_id, owner_id, team_id, created_by, published_estimate) values
      ('${O1}', 7701, 'CCTV upgrade 40 cameras', 'cctv', '${ACME}', '${SITE}', '${USERS.admin}', null, '${USERS.admin}', 25000),
      ('${O2}', 7702, 'Fire alarm replacement', 'fire_alarm', '${ACME}', null, '${USERS.admin}', '${TEAM}', '${USERS.admin}', null);
    insert into public.crm_opportunities (id, number, title, prospect_name, prospect_contact, prospect_email, owner_id, created_by) values
      ('${O3}', 7703, 'New hotel ELV package', 'Seaview Hotel Ltd', 'Anna Borg', 'anna@seaview.test', '${USERS.manager}', '${USERS.manager}');
    insert into public.crm_opportunity_pricing (opportunity_id, value, cost) values ('${O1}', 20000, 15000), ('${O2}', 80000, 60000), ('${O3}', 5000, null);`;
  const ids = async (db: { query: <T = Row>(s: string) => Promise<T[]> }, sql: string) => (await db.query<Row>(sql)).map((r) => Object.values(r)[0] as string).sort();

  it("who sees an opportunity: administrators all; others their own, their team's, their category's, or by grant (scope and value limit)", async () => {
    await withSetup(world, USERS.admin, async (db) => expect(await ids(db, "select id from public.crm_opportunities")).toEqual([O1, O2, O3]));
    await withSetup(world, USERS.manager, async (db) => {
      expect(await ids(db, "select id from public.crm_opportunities")).toEqual([O3]); // a CRM agent: only their own
      expect(await count(db, "select 1 from public.crm_opportunity_events where opportunity_id in ('" + O1 + "', '" + O2 + "')")).toBe(0);
    });
    await withSetup(`${world} ${grant(USERS.manager, "opportunity.view", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await ids(db, "select id from public.crm_opportunities")).toEqual([O1, O3]);
    });
    await withSetup(`${world} ${grant(USERS.manager, "opportunity.view", "module", "opportunities", "50000")}`, USERS.manager, async (db) => {
      expect(await ids(db, "select id from public.crm_opportunities")).toEqual([O1, O3]); // €80,000 is over the limit
    });
    await withSetup(`${world} ${grant(USERS.manager, "opportunity.view", "client", ACME)}`, USERS.manager, async (db) => {
      expect(await ids(db, "select id from public.crm_opportunities")).toEqual([O1, O2, O3]);
    });
    await withSetup(`${world} update public.crm_categories set owner_id = '${USERS.manager}' where id = 'fire_alarm';`, USERS.manager, async (db) => {
      expect(await ids(db, "select id from public.crm_opportunities")).toEqual([O2, O3]); // the category's owner
    });
    // The team: with CRM, tech2 sees the team's opportunity; without CRM, nothing.
    await withSetup(`${world} ${grantModule(USERS.tech2, "agent")}`, USERS.tech2, async (db) => {
      expect(await ids(db, "select id from public.crm_opportunities")).toEqual([O2]);
    });
    await withSetup(world, USERS.tech2, async (db) => expect(await count(db, "select 1 from public.crm_opportunities")).toBe(0));
    // Tender-only / external: no CRM, so nothing — even with a grant.
    await withSetup(`${world} ${grant(TO, "opportunity.view", "module", "opportunities")}`, TO, async (db) => {
      expect(await count(db, "select 1 from public.crm_opportunities")).toBe(0);
      expect(await count(db, "select 1 from public.crm_opportunity_pricing")).toBe(0);
      expect(await count(db, "select 1 from public.search_all('hotel', 20) where kind = 'opportunity'")).toBe(0);
    });
  });

  it("pricing: only with a pricing grant (the owner too), within its scope and value limit; forecast sums only what you may see", async () => {
    await withSetup(world, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.crm_opportunity_pricing")).toBe(0); // their own lead: no grant, no price
      expect(await db.fails(`insert into public.crm_opportunity_pricing (opportunity_id, value) values ('${O3}', 1)`)).toMatch(/row-level security|duplicate key/);
    });
    const viewer = `${world} ${grant(USERS.manager, "opportunity.view", "module", "opportunities")} ${grant(USERS.manager, "pricing.view", "category", "cctv")}`;
    await withSetup(viewer, USERS.manager, async (db) => {
      const rows = await db.query<Row>("select opportunity_id, value, margin from public.crm_opportunity_pricing");
      expect(rows).toEqual([{ opportunity_id: O1, value: "20000.00", margin: "5000.00" }]);
      // The forecast: sum of values this person may see, weighted by probability (O1 is a lead: 10%).
      const [f] = await db.query<Row>(`select sum(p.value)::text as total, sum(p.value * o.probability / 100.0)::numeric(14,2)::text as weighted
        from public.crm_opportunities o join public.crm_opportunity_pricing p on p.opportunity_id = o.id`);
      expect(f).toEqual({ total: "20000.00", weighted: "2000.00" });
      // The published tender estimate isn't internal pricing: everyone who sees the opportunity sees it.
      expect((await db.query<Row>(`select published_estimate from public.crm_opportunities where id = '${O1}'`))[0].published_estimate).toBe("25000.00");
      // No price anywhere else: timeline, search, events, notifications.
      const tl = JSON.stringify(await db.query(`select * from public.crm_timeline('${ACME}')`));
      expect(tl).toContain("OPP-7702");
      expect(tl).not.toMatch(/80000|60000/);
      expect(JSON.stringify(await db.query("select * from public.search_all('fire alarm', 20)"))).not.toMatch(/80000/);
      expect(await db.query(`update public.crm_opportunity_pricing set value = 1 where opportunity_id = '${O1}' returning 1`)).toEqual([]); // view only
    });
    await withSetup(`${world} ${grant(USERS.manager, "opportunity.view", "module", "opportunities")} ${grant(USERS.manager, "pricing.view", "module", "opportunities", "10000")}`, USERS.manager, async (db) => {
      expect(await ids(db, "select opportunity_id from public.crm_opportunity_pricing")).toEqual([O3]); // only the €5,000 one
    });
    // Editing and approving discounts: pricing.edit changes, only discount.approve approves; a new discount needs approving again.
    const editor = `${viewer} ${grant(USERS.manager, "pricing.edit", "category", "cctv")}`;
    await withSetup(editor, USERS.manager, async (db) => {
      await db.query(`update public.crm_opportunity_pricing set discount_pct = 5, approval = 'requested' where opportunity_id = '${O1}'`);
      expect(await db.fails(`update public.crm_opportunity_pricing set approval = 'approved' where opportunity_id = '${O1}'`)).toMatch(/approve discounts/);
      expect(await count(db, "select * from public.crm_discount_requests()")).toBe(0);
    });
    await withSetup(`${editor} update public.crm_opportunity_pricing set discount_pct = 5, approval = 'requested' where opportunity_id = '${O1}';
      ${grant(USERS.manager, "discount.approve", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await ids(db, "select * from public.crm_discount_requests()")).toEqual([O1]);
      await db.query(`update public.crm_opportunity_pricing set approval = 'approved' where opportunity_id = '${O1}'`);
      expect((await db.query<Row>(`select approval, approved_by from public.crm_opportunity_pricing where opportunity_id = '${O1}'`))[0]).toEqual({ approval: "approved", approved_by: USERS.manager });
      await db.query(`update public.crm_opportunity_pricing set discount_pct = 8 where opportunity_id = '${O1}'`);
      expect((await db.query<Row>(`select approval from public.crm_opportunity_pricing where opportunity_id = '${O1}'`))[0].approval).toBe("requested");
      await db.query("reset role");
      const log = await db.query<Row>(`select changes from public.audit_log where entity = 'opportunity pricing' and entity_id = '${O1}' order by created_at`);
      expect(log.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("changing: owner, team, CRM manager or opportunity.edit; stages are audited; won/lost need a reason; reopen", async () => {
    await withSetup(`${world} ${grant(USERS.manager, "opportunity.view", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await db.query(`update public.crm_opportunities set title = 'x' where id = '${O1}' returning id`)).toEqual([]); // sees, can't change
      // Their own: stage moves set the probability and leave a trail.
      await db.query(`update public.crm_opportunities set stage = 'quote' where id = '${O3}'`);
      expect((await db.query<Row>(`select probability from public.crm_opportunities where id = '${O3}'`))[0].probability).toBe(60);
      expect(await db.fails(`update public.crm_opportunities set stage = 'won' where id = '${O3}'`)).toMatch(/crm_opportunities_outcome/);
      expect(await db.fails(`update public.crm_opportunities set stage = 'lost', outcome_reason = 'relationship' where id = '${O3}'`)).toMatch(/crm_opportunities_outcome/);
      await db.query(`update public.crm_opportunities set stage = 'lost', outcome_reason = 'lost_to_competitor', outcome_note = 'Went with a cheaper bid' where id = '${O3}'`);
      const [lost] = await db.query<Row>(`select probability, closed_at is not null as closed, closed_by from public.crm_opportunities where id = '${O3}'`);
      expect(lost).toEqual({ probability: 0, closed: true, closed_by: USERS.manager });
      await db.query(`update public.crm_opportunities set stage = 'negotiation' where id = '${O3}'`); // reopen
      const [re] = await db.query<Row>(`select probability, closed_at, outcome_reason from public.crm_opportunities where id = '${O3}'`);
      expect(re).toEqual({ probability: 80, closed_at: null, outcome_reason: null });
      expect((await db.query<Row>(`select kind from public.crm_opportunity_events where opportunity_id = '${O3}'`)).map((r) => r.kind).sort())
        .toEqual(["created", "lost", "reopened", "stage"]);
      expect(await db.fails(`insert into public.crm_opportunities (title, created_by) values ('Nobody', auth.uid())`)).toMatch(/crm_opportunities_who/);
      expect(await db.fails(`insert into public.crm_opportunities (title, prospect_name, stage, created_by) values ('x', 'y', 'won', auth.uid())`)).toMatch(/mark it won or lost/);
      expect(await db.fails(`update public.crm_opportunities set owner_id = '${USERS.tech1}' where id = '${O3}'`)).toMatch(/someone with CRM/);
      expect(await db.fails(`update public.crm_opportunities set project_id = '${PROJECTS.mosta}' where id = '${O3}'`)).toMatch(/Use Convert/);
      expect(await db.fails(`delete from public.crm_opportunities where id = '${O3}'`)).toBeNull();
      expect(await count(db, `select 1 from public.crm_opportunities where id = '${O3}'`)).toBe(1); // only administrators delete
      await db.query("reset role");
      const audit = await db.query<Row>(`select action from public.audit_log where entity = 'opportunity' and entity_id = '${O3}'`);
      expect(audit.length).toBeGreaterThanOrEqual(4);
    });
    await withSetup(`${world} ${grant(USERS.manager, "opportunity.view", "category", "cctv")} ${grant(USERS.manager, "opportunity.edit", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await db.query(`update public.crm_opportunities set next_action = 'Send the quote', next_action_at = now() where id = '${O1}' returning id`)).toHaveLength(1);
    });
    await withSetup(`${world} ${grantModule(USERS.tech2, "agent")}`, USERS.tech2, async (db) => {
      expect(await db.query(`update public.crm_opportunities set stage = 'survey' where id = '${O2}' returning id`)).toHaveLength(1); // its team
    });
    // Given to someone: they're told — without any price.
    await withSetup(world, USERS.admin, async (db) => {
      await db.query(`update public.crm_opportunities set owner_id = '${USERS.manager}' where id = '${O2}'`);
      await db.query("reset role");
      const [n] = await db.query<Row>(`select title, body, link from public.notifications where user_id = '${USERS.manager}' and type = 'crm_opportunity' and link like '%${O2}'`);
      expect(n).toEqual({ title: "Ada Azzopardi gave you an opportunity: OPP-7702 · Fire alarm replacement", body: "Acme Hotels · Lead", link: `/crm/opportunities/${O2}` });
    });
  });

  it("convert a won opportunity once: client, site, project and ticket linked; never twice", async () => {
    const won = `${world} update public.crm_opportunities set stage = 'won', outcome_reason = 'relationship' where id = '${O3}';`;
    await withSetup(world, USERS.manager, async (db) => {
      expect(await db.fails(`select public.crm_convert_opportunity('${O3}', null, '{"name":"x"}')`)).toMatch(/Only a won opportunity/);
    });
    await withSetup(won, USERS.manager, async (db) => {
      const [r] = await db.query<{ r: Row }>(`select public.crm_convert_opportunity('${O3}', '{"name":"Seaview, St Julian''s"}', '{"name":"Seaview Hotel ELV","code":"SVH-01"}') as r`);
      const made = r.r as { customer_id: string; site_id: string; project_id: string; ticket_id: string | null };
      expect(made.ticket_id).toBeNull();
      const [o] = await db.query<Row>(`select customer_id, site_id, contact_id is not null as contact, project_id, converted_at is not null as converted from public.crm_opportunities where id = '${O3}'`);
      expect(o).toEqual({ customer_id: made.customer_id, site_id: made.site_id, contact: true, project_id: made.project_id, converted: true });
      const [c] = await db.query<Row>(`select c.name, (select count(*)::int from public.as_contacts k where k.customer_id = c.id and k.email = 'anna@seaview.test') as contacts,
          (select p.client_id = c.client_id from public.projects p where p.id = '${made.project_id}') as same_client,
          (select count(*)::int from public.groups g where g.project_id = '${made.project_id}') as groups
        from public.as_customers c where c.id = '${made.customer_id}'`);
      expect(c).toEqual({ name: "Seaview Hotel Ltd", contacts: 1, same_client: true, groups: 3 });
      expect(await db.fails(`select public.crm_convert_opportunity('${O3}', null, '{"name":"Again"}')`)).toMatch(/already converted into a project/);
      expect(await db.fails(`select public.crm_convert_opportunity('${O3}', '{"name":"Again"}')`)).toMatch(/already has a site/);
      expect(await db.fails(`select public.crm_convert_opportunity('${O3}', null, null, '{"subject":"Install"}')`)).toMatch(/row-level security|permission/); // no Aftersales
      expect(await db.fails(`update public.crm_opportunities set stage = 'quote' where id = '${O3}'`)).toMatch(/can't be reopened/);
      expect(await count(db, `select 1 from public.projects where name = 'Seaview Hotel ELV'`)).toBe(1);
      expect(await count(db, `select 1 from public.crm_opportunity_events where opportunity_id = '${O3}' and kind = 'converted'`)).toBe(1);
    });
    await withSetup(`${won} ${grantModule(USERS.manager, "agent", "aftersales")}`, USERS.manager, async (db) => {
      await db.query(`select public.crm_convert_opportunity('${O3}', null, null, '{"subject":"Install the ELV system"}')`);
      expect(await db.fails(`select public.crm_convert_opportunity('${O3}', null, null, '{"subject":"Again"}')`)).toMatch(/already converted into a ticket/);
      expect(await count(db, "select 1 from public.as_tickets where subject = 'Install the ELV system'")).toBe(1);
    });
    // Someone who can't change it can't convert it.
    await withSetup(`${world} update public.crm_opportunities set stage = 'won', outcome_reason = 'price' where id = '${O1}';
      ${grant(USERS.manager, "opportunity.view", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await db.fails(`select public.crm_convert_opportunity('${O1}', null, '{"name":"x"}')`)).toMatch(/doesn't exist, or you can't change it/);
    });
  });

  it("search, export and access rights: only what you may see; every export audited", async () => {
    await withSetup(world, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.search_all('OPP-7701', 20) where kind = 'opportunity'")).toBe(0);
      expect((await db.query<Row>("select title, link from public.search_all('OPP-7703', 20) where kind = 'opportunity'"))[0])
        .toEqual({ title: "OPP-7703 · New hotel ELV package", link: `/crm/opportunities/${O3}` });
      expect(await db.fails(`select public.crm_opportunity_export(array['${O1}', '${O3}']::uuid[])`)).toMatch(/can't export/);
    });
    await withSetup(world, USERS.tech1, async (db) => {
      expect(await count(db, "select 1 from public.search_all('hotel', 20) where kind = 'opportunity'")).toBe(0);
      expect(await db.fails(`select public.crm_opportunity_export(array['${O1}']::uuid[])`)).toMatch(/don't have CRM/);
    });
    await withSetup(`${world} ${grant(USERS.manager, "opportunity.view", "module", "opportunities")} ${grant(USERS.manager, "opportunity.export", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await ids(db, `select public.crm_opportunity_export(array['${O1}', '${O2}']::uuid[], false)`)).toEqual([O1]);
      await db.query("reset role");
      const [a] = await db.query<Row>("select action, changes from public.audit_log where entity = 'opportunity export' order by created_at desc limit 1");
      expect(a.action).toBe("exported");
      expect(a.changes).toMatchObject({ count: 1, asked: 2, pricing: false });
    });
    await withSetup(world, USERS.admin, async (db) => {
      expect(await ids(db, `select public.crm_opportunity_export(array['${O1}', '${O2}', '${O3}']::uuid[], true)`)).toEqual([O1, O2, O3]);
      await db.query(`insert into public.access_grants (user_id, permission, scope_type, scope_id, reason) values ('${USERS.manager}', 'opportunity.view', 'module', 'opportunities', 'Sales lead')`);
      expect(await db.fails(`insert into public.access_grants (user_id, permission, scope_type, scope_id, reason) values ('${USERS.manager}', 'opportunity.view', 'module', 'invoices', 'Sales lead')`)).toMatch(/Unknown module/);
      await db.query(`delete from public.crm_opportunities where id = '${O2}'`);
      await db.query("reset role");
      expect(await count(db, "select 1 from public.audit_log where entity = 'opportunity' and action = 'deleted'")).toBe(1);
    });
  });
});

describe("Tender Inbox (0078)", () => {
  type Row = Record<string, unknown>;
  const TO = "00000000-0000-4000-8000-0000000000e1"; // tender-only specialist
  const EX = "00000000-0000-4000-8000-0000000000e2"; // external
  const T1 = "78000000-0000-4000-8000-000000000001"; // CCTV, €30,000 published
  const T2 = "78000000-0000-4000-8000-000000000002"; // fire alarm, €200,000 published
  const F1 = "78000000-0000-4000-8000-0000000000f1";
  const grant = (u: string, perm: string, type: string, id: string, max = "null") =>
    `insert into public.access_grants (user_id, permission, scope_type, scope_id, max_value, reason) values ('${u}', '${perm}', '${type}', '${id}', ${max}, 'Works on it');`;
  const grants = (u: string, perms: string[], type: string, id: string) => perms.map((p) => grant(u, p, type, id)).join("\n");
  const world = `
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${TO}', 'tara@specialist.test', '{"full_name":"Tara Tender"}'), ('${EX}', 'eric@partner.test', '{"full_name":"Eric External"}');
    update public.profiles set status = 'active', account_kind = 'tender_only' where id = '${TO}';
    update public.profiles set status = 'active', account_kind = 'external' where id = '${EX}';
    update public.crm_categories set owner_id = '${USERS.manager}', approver_id = '${USERS.admin}' where id = 'cctv';
    insert into public.tenders (id, number, source, reference, authority, title, category_id, published_estimate, submission_deadline, clarification_deadline, created_by) values
      ('${T1}', 7801, 'epps', 'CT 2027/001', 'Ministry for Health', 'CCTV at Mater Dei car park', 'cctv', 30000, now() + interval '20 days', now() + interval '10 days', '${USERS.admin}'),
      ('${T2}', 7802, 'epps', 'CT 2027/002', 'Transport Malta', 'Fire alarm at the Valletta terminus', 'fire_alarm', 200000, now() + interval '2 days', null, '${USERS.admin}');
    insert into public.tender_contacts (tender_id, name, email) values ('${T1}', 'Maria Vella', 'maria@health.test'), ('${T2}', 'Joe Borg', 'joe@tm.test');
    insert into public.tender_pricing (tender_id, bid_price, cost) values ('${T1}', 27500, 21000), ('${T2}', 180000, 150000);
    insert into public.tender_notes (tender_id, body, author_id) values ('${T2}', 'Partner quote expected Friday', '${USERS.admin}');
    insert into public.tender_files (id, tender_id, storage_path, file_name, uploaded_by) values ('${F1}', '${T1}', '${T1}/spec.pdf', 'spec.pdf', '${USERS.admin}');`;
  const ids = async (db: { query: <T = Row>(s: string) => Promise<T[]> }, sql: string) => (await db.query<Row>(sql)).map((r) => Object.values(r)[0] as string).sort();
  const everything = "select id from public.tenders";

  it("who sees a tender: administrators all; staff by grant (scope and value limit); tender-only / external only what they're on", async () => {
    await withSetup(world, USERS.admin, async (db) => expect(await ids(db, everything)).toEqual([T1, T2]));
    // Routed to the manager (the category's owner) — but without a grant they still see nothing.
    for (const u of [USERS.manager, USERS.tech1, USERS.basic, TO, EX]) {
      await withSetup(world, u, async (db) => {
        expect(await count(db, everything), u).toBe(0);
        for (const t of ["tender_contacts", "tender_pricing", "tender_notes", "tender_files", "tender_events", "tender_people", "tender_tasks"]) {
          expect(await count(db, `select 1 from public.${t}`), `${u} ${t}`).toBe(0);
        }
        expect(await count(db, "select 1 from public.search_all('fire alarm', 20) where kind = 'tender'")).toBe(0);
      });
    }
    await withSetup(world, USERS.pending, async (db) => expect(await count(db, everything)).toBe(0));
    await withSetup(`${world} ${grant(USERS.manager, "tender.view", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await ids(db, everything)).toEqual([T1]);
      expect(await ids(db, "select tender_id from public.tender_contacts")).toEqual([T1]);
    });
    await withSetup(`${world} ${grant(USERS.tech1, "tender.view", "module", "tenders", "100000")}`, USERS.tech1, async (db) => {
      expect(await ids(db, everything)).toEqual([T1]); // €200,000 is over the limit
    });
    await withSetup(`${world} ${grant(USERS.tech1, "tender.view", "tender", T2)}`, USERS.tech1, async (db) => expect(await ids(db, everything)).toEqual([T2]));
    // Tender-only: a category grant alone shows nothing; put on the tender, just that one.
    await withSetup(`${world} ${grant(TO, "tender.view", "category", "cctv")}`, TO, async (db) => expect(await count(db, everything)).toBe(0));
    await withSetup(`${world} ${grant(TO, "tender.view", "category", "cctv")}
      insert into public.tender_people (tender_id, user_id, added_by) values ('${T1}', '${TO}', '${USERS.admin}');`, TO, async (db) => {
      expect(await ids(db, everything)).toEqual([T1]);
      expect(await ids(db, "select tender_id from public.tender_contacts")).toEqual([T1]);
      expect(await count(db, "select 1 from public.tender_pricing")).toBe(0); // no pricing grant
      expect(await count(db, "select 1 from public.crm_opportunities")).toBe(0);
      expect(await count(db, "select 1 from public.as_customers")).toBe(0);
      expect(await count(db, "select 1 from public.profiles where id <> auth.uid()")).toBe(0);
      expect(await ids(db, "select id from public.search_all('CT 2027', 20) where kind = 'tender'")).toEqual([T1]);
      // Their tender's people by name (they can't read profiles).
      expect((await db.query<Row>(`select name, role from public.tender_people_list('${T1}') order by role`)).map((r) => r.role)).toEqual(["approver", "member", "owner"]);
      expect(await count(db, `select 1 from public.tender_people_list('${T2}')`)).toBe(0);
    });
    // External, given one tender by name.
    await withSetup(`${world} ${grant(EX, "tender.view", "tender", T2)}`, EX, async (db) => {
      expect(await ids(db, everything)).toEqual([T2]);
      expect(await ids(db, "select tender_id from public.tender_notes")).toEqual([T2]);
      expect(await db.fails(`insert into public.tender_people (tender_id, user_id, added_by) values ('${T2}', '${EX}', auth.uid())`)).toMatch(/row-level security/);
    });
  });

  it("assigning: administrators or tender.assign, and only people whose own access already covers the tender", async () => {
    const mgr = `${world} ${grants(USERS.manager, ["tender.view", "tender.assign"], "category", "cctv")}`;
    await withSetup(`${mgr} ${grant(TO, "tender.view", "category", "fire_alarm")}`, USERS.manager, async (db) => {
      expect(await count(db, `select 1 from public.tender_assignable_people('${T1}') where id = '${TO}'`)).toBe(0);
      expect(await db.fails(`insert into public.tender_people (tender_id, user_id, added_by) values ('${T1}', '${TO}', auth.uid())`)).toMatch(/row-level security/);
    });
    await withSetup(`${mgr} ${grant(TO, "tender.view", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await count(db, `select 1 from public.tender_assignable_people('${T1}') where id = '${TO}'`)).toBe(1);
      await db.query(`insert into public.tender_people (tender_id, user_id, added_by) values ('${T1}', '${TO}', auth.uid())`);
      // Not on a tender outside their own assign scope.
      expect(await db.fails(`insert into public.tender_people (tender_id, user_id, added_by) values ('${T2}', '${TO}', auth.uid())`)).toMatch(/row-level security/);
      expect(await count(db, `select 1 from public.tender_assignable_people('${T2}')`)).toBe(0);
      // They may re-route it (tender.assign); someone who only edits may not (below).
      expect(await db.fails(`update public.tenders set backup_id = '${USERS.admin}' where id = '${T1}'`)).toBeNull();
      await db.query("reset role");
      const [n] = await db.query<Row>(`select type, title, link from public.notifications where user_id = '${TO}'`);
      expect(n).toEqual({ type: "tender_assigned", title: "Mark Borg added you to a tender: CT 2027/001", link: `/tenders/${T1}` });
      expect(await count(db, `select 1 from public.audit_log where entity = 'tender person' and entity_id = '${T1}'`)).toBe(1);
    });
    await withSetup(`${world} ${grants(USERS.tech1, ["tender.view", "tender.edit"], "category", "cctv")}`, USERS.tech1, async (db) => {
      expect(await db.fails(`update public.tenders set owner_id = '${USERS.tech1}' where id = '${T1}'`)).toMatch(/who it's routed to/);
      expect(await db.query(`update public.tenders set fit_reason = 'Our core CCTV work' where id = '${T1}' returning id`)).toHaveLength(1);
    });
    // A tender-only person can't be made an owner, and can't be handed a task on a tender they can't see.
    await withSetup(world, USERS.admin, async (db) => {
      expect(await db.fails(`update public.tenders set owner_id = '${TO}' where id = '${T1}'`)).toMatch(/Tender-only and external people can't/);
      expect(await db.fails(`insert into public.tender_tasks (tender_id, title, assignee_id, created_by) values ('${T1}', 'Check', '${USERS.tech1}', auth.uid())`)).toMatch(/can't see this tender/);
    });
    await withSetup(`${world} update public.tenders set id = id where false;`, USERS.admin, async (db) => {
      expect(await db.fails(`insert into public.access_grants (user_id, permission, scope_type, scope_id, reason) values ('${TO}', 'tender.view', 'tender', '78000000-0000-4000-8000-0000000000ff', 'x')`)).toMatch(/tender doesn't exist/);
    });
  });

  it("routing: a new tender in a category goes to its owner, backup, approver and team — only those whose access covers it hear about it", async () => {
    await withSetup(`${world} ${grant(USERS.manager, "tender.view", "category", "cctv")}`, USERS.admin, async (db) => {
      await db.query(`insert into public.tenders (source, reference, title, category_id, created_by) values ('epps', 'CT 2027/050', 'CCTV at the airport', 'cctv', auth.uid())`);
      const [t] = await db.query<Row>("select owner_id, approver_id, status, ref_key from public.tenders where reference = 'CT 2027/050'");
      expect(t).toEqual({ owner_id: USERS.manager, approver_id: USERS.admin, status: "new", ref_key: "ct2027/050" });
      await db.query("reset role");
      expect(await count(db, `select 1 from public.notifications where user_id = '${USERS.manager}' and type = 'tender_new'`)).toBe(1); // T1 arrived before their grant
      expect(await db.fails(`insert into public.tenders (source, reference, title, created_by) values ('epps', 'ct 2027/050 ', 'Again', '${USERS.admin}')`)).toMatch(/tenders_source_ref_key/);
    });
    await withSetup(world, USERS.admin, async (db) => {
      await db.query("reset role");
      expect(await count(db, `select 1 from public.notifications where user_id = '${USERS.manager}'`)).toBe(0); // routed, but no grant
    });
  });

  it("import: preview writes nothing; new, updated (what changed), unchanged, cancelled; never twice; within the importer's scope", async () => {
    const rows = JSON.stringify([
      { reference: "CT 2027/010", title: "CCTV at Gozo hospital", category: "CCTV", estimate: "€ 48,500", deadline: "10/03/2027 12:00", url: "https://www.etenders.gov.mt/x" },
      { reference: "ct 2027/001", submission_deadline: "2027-03-20 10:00", estimate: "31000" },
      { reference: "CT 2027/010", title: "Twice in the list" },
      { reference: "", title: "No reference" },
      { reference: "CT 2027/011", title: "Bad date", deadline: "next week" },
    ]).replace(/'/g, "''");
    await withSetup(world, USERS.admin, async (db) => {
      const preview = await db.query<Row>(`select row_no, action, tender_id, message from public.tender_import_preview('${rows}'::jsonb, 'epps')`);
      expect(preview.map((r) => r.action)).toEqual(["new", "updated", "error", "error", "error"]);
      expect(preview[1].tender_id).toBe(T1);
      expect(preview[2].message).toMatch(/twice/);
      expect(await count(db, "select 1 from public.tenders")).toBe(2); // nothing written
      const done = await db.query<Row>(`select action, changes from public.tender_import('${rows}'::jsonb, 'epps', 'upload', 'epps.csv')`);
      expect(done.map((r) => r.action)).toEqual(["new", "updated", "error", "error", "error"]);
      expect(Object.keys(done[1].changes as object).sort()).toEqual(["published_estimate", "submission_deadline"]);
      const [g] = await db.query<Row>("select category_id, published_estimate, (submission_deadline at time zone 'Europe/Malta')::text as due from public.tenders where reference = 'CT 2027/010'");
      expect(g).toEqual({ category_id: "cctv", published_estimate: "48500.00", due: "2027-03-10 12:00:00" });
      const [t1] = await db.query<Row>(`select title, update_count, changed_fields ? 'submission_deadline' as changed from public.tenders where id = '${T1}'`);
      expect(t1).toEqual({ title: "CCTV at Mater Dei car park", update_count: 1, changed: true }); // an empty title didn't wipe it
      // The same list again: nothing new.
      expect((await db.query<Row>(`select action from public.tender_import('${rows}'::jsonb, 'epps')`)).map((r) => r.action)).toEqual(["unchanged", "unchanged", "error", "error", "error"]);
      expect(await count(db, "select 1 from public.tenders")).toBe(3);
      await db.query(`select public.tender_watch('${T1}')`);
      expect(await db.query(`select action from public.tender_import('[{"reference":"CT 2027/001","status":"Cancelled"}]'::jsonb, 'epps')`)).toEqual([{ action: "cancelled" }]);
      await db.query("reset role");
      const [imp] = await db.query<Row>("select added, updated, errors, via, file_name from public.tender_imports order by created_at limit 1");
      expect(imp).toEqual({ added: 1, updated: 1, errors: 3, via: "upload", file_name: "epps.csv" });
      expect(await count(db, "select 1 from public.audit_log where entity = 'tender import'")).toBe(3);
      expect((await db.query<Row>(`select kind from public.tender_events where tender_id = '${T1}'`)).map((r) => r.kind).sort())
        .toEqual(["cancelled", "created", "file_added", "updated", "watched"]);
      expect(await count(db, `select 1 from public.tender_events where tender_id = '${T1}' and kind = 'cancelled'`)).toBe(1);
    });
    // The manager (owner of CCTV, who watches T1 with a grant) hears about the update and the cancellation.
    await withSetup(`${world} ${grant(USERS.manager, "tender.view", "category", "cctv")} insert into public.tender_watchers values ('${T1}', '${USERS.manager}');`, USERS.admin, async (db) => {
      await db.query(`select * from public.tender_import('[{"reference":"CT 2027/001","clarifications":"2027-03-01 12:00"}]'::jsonb, 'epps')`);
      await db.query(`select * from public.tender_import('[{"reference":"CT 2027/001","cancelled":"yes"}]'::jsonb, 'epps')`);
      await db.query("reset role");
      expect((await db.query<Row>(`select type from public.notifications where user_id = '${USERS.manager}' and type like 'tender_%' and type <> 'tender_new'`)).map((r) => r.type).sort())
        .toEqual(["tender_cancelled", "tender_updated"]); // one transaction: the same time, so no order
    });
    // A manager with tender.create for CCTV: CCTV yes, fire alarm no. Tender-only can't import at all.
    await withSetup(`${world} ${grant(USERS.manager, "tender.create", "category", "cctv")}`, USERS.manager, async (db) => {
      const r = await db.query<Row>(`select action, message from public.tender_import('[{"reference":"A1","title":"CCTV","category":"cctv"},{"reference":"A2","title":"Fire","category":"fire_alarm"},{"reference":"CT 2027/002","estimate":"1"}]'::jsonb, 'epps')`);
      expect(r.map((x) => x.action)).toEqual(["new", "error", "error"]);
      expect(String(r[1].message)).toMatch(/can't add tenders in Fire/);
      expect(String(r[2].message)).toMatch(/can't change this tender/);
    });
    await withSetup(`${world} ${grant(TO, "tender.create", "module", "tenders")}`, TO, async (db) => {
      expect(await db.fails(`select * from public.tender_import('[{"reference":"A1","title":"x"}]'::jsonb)`)).toMatch(/Only Orion staff/);
      expect(await db.fails(`insert into public.tenders (source, reference, title, created_by) values ('manual', 'X', 'x', auth.uid())`)).toMatch(/row-level security/);
    });
  });

  it("accept makes exactly one opportunity and six tasks; a second Accept is refused; status only through the buttons", async () => {
    const decider = `${world} ${grants(USERS.manager, ["tender.view", "tender.accept_reject", "tender.edit"], "category", "cctv")}`;
    await withSetup(`${world} ${grant(USERS.manager, "tender.view", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await db.fails(`select public.tender_accept('${T1}')`)).toMatch(/can't accept or reject/);
      expect(await db.fails(`select public.tender_accept('${T2}')`)).toMatch(/doesn't exist/);
    });
    await withSetup(decider, USERS.manager, async (db) => {
      expect(await db.fails(`update public.tenders set status = 'accepted' where id = '${T1}'`)).toMatch(/Use Accept/);
      const [r] = await db.query<Row>(`select public.tender_accept('${T1}') as opp`);
      expect(await db.fails(`select public.tender_accept('${T1}')`)).toMatch(/already accepted — OPP-/);
      const [o] = await db.query<Row>(`select source, category_id, published_estimate, prospect_name, owner_id from public.crm_opportunities where id = '${r.opp}'`);
      expect(o).toEqual({ source: "tender", category_id: "cctv", published_estimate: "30000.00", prospect_name: "Ministry for Health", owner_id: USERS.manager });
      expect(await count(db, "select 1 from public.crm_opportunity_pricing")).toBe(0); // the published estimate isn't a bid price
      const tasks = await db.query<Row>(`select kind, assignee_id from public.tender_tasks where tender_id = '${T1}' order by position`);
      expect(tasks.map((t) => t.kind)).toEqual(["documents", "clarifications", "site_visit", "pricing", "approval", "submission"]);
      expect(tasks[4].assignee_id).toBe(USERS.admin); // the category's approver
      const [t] = await db.query<Row>(`select status, opportunity_id from public.tenders where id = '${T1}'`);
      expect(t).toEqual({ status: "accepted", opportunity_id: r.opp });
      expect(await db.fails(`select public.tender_reject('${T1}', 'too_small')`)).toMatch(/Only a New or Watching/);
      // Ticking: the internal approval needs tender.approve.
      const [ap] = await db.query<Row>(`select id from public.tender_tasks where tender_id = '${T1}' and kind = 'approval'`);
      expect(await db.fails(`select public.tender_task_done('${ap.id}')`)).toMatch(/approve tenders/);
      const [dl] = await db.query<Row>(`select id from public.tender_tasks where tender_id = '${T1}' and kind = 'documents'`);
      await db.query(`select public.tender_task_done('${dl.id}')`);
      await db.query("reset role");
      expect(await count(db, "select 1 from public.crm_opportunities where source = 'tender'")).toBe(1);
    });
    // Two Accepts at once: the row lock makes the second one see the first.
    await withSetup(`${decider} select set_config('request.jwt.claims', '{"sub":"${USERS.manager}","role":"authenticated"}', true); select public.tender_accept('${T1}');`, USERS.manager, async (db) => {
      expect(await db.fails(`select public.tender_accept('${T1}')`)).toMatch(/already accepted/);
      expect(await count(db, "select 1 from public.crm_opportunities where source = 'tender'")).toBe(1);
      expect(await count(db, `select 1 from public.tender_tasks where tender_id = '${T1}'`)).toBe(6);
    });
    // Accept needs CRM: a tender-only person with the grant can't.
    await withSetup(`${world} ${grants(TO, ["tender.view", "tender.accept_reject"], "category", "cctv")}
      insert into public.tender_people (tender_id, user_id, added_by) values ('${T1}', '${TO}', '${USERS.admin}');`, TO, async (db) => {
      expect(await db.fails(`select public.tender_accept('${T1}')`)).toMatch(/you need CRM/);
    });
    // Won: the opportunity follows. (0079: "submitted" needs its receipt — tender_submit, tested in 24D.)
    await withSetup(`${decider} ${grants(USERS.manager, ["tender.submit", "tender.outcome"], "category", "cctv")}`, USERS.manager, async (db) => {
      const [r] = await db.query<Row>(`select public.tender_accept('${T1}') as opp`);
      expect(await db.fails(`select public.tender_set_status('${T1}', 'submitted')`)).toMatch(/Record the submission/);
      expect(await db.fails(`select public.tender_set_status('${T1}', 'won')`)).toMatch(/Choose why/);
      await db.query(`select public.tender_set_status('${T1}', 'won', 'price', 'Lowest compliant bid')`);
      expect((await db.query<Row>(`select stage, outcome_reason from public.crm_opportunities where id = '${r.opp}'`))[0]).toEqual({ stage: "won", outcome_reason: "price" });
    });
  });

  it("reject needs a reason; watch follows updates; back to New", async () => {
    const decider = `${world} ${grants(USERS.manager, ["tender.view", "tender.accept_reject"], "category", "cctv")}`;
    await withSetup(decider, USERS.manager, async (db) => {
      expect(await db.fails(`select public.tender_reject('${T1}', null)`)).toMatch(/Choose why/);
      expect(await db.fails(`select public.tender_reject('${T1}', 'because')`)).toMatch(/Choose why/);
      await db.query(`select public.tender_watch('${T1}')`);
      expect((await db.query<Row>(`select status from public.tenders where id = '${T1}'`))[0].status).toBe("watch");
      expect(await count(db, `select 1 from public.tender_watchers where tender_id = '${T1}' and user_id = auth.uid()`)).toBe(1);
      await db.query(`select public.tender_reject('${T1}', 'no_capacity', 'Team fully booked in March')`);
      expect((await db.query<Row>(`select status, reject_reason, decision_note from public.tenders where id = '${T1}'`))[0])
        .toEqual({ status: "rejected", reject_reason: "no_capacity", decision_note: "Team fully booked in March" });
      await db.query(`select public.tender_set_status('${T1}', 'new')`);
      expect((await db.query<Row>(`select status, reject_reason from public.tenders where id = '${T1}'`))[0]).toEqual({ status: "new", reject_reason: null });
    });
    // Watching without the right to decide: follows, the status stays New.
    await withSetup(`${world} ${grant(USERS.tech1, "tender.view", "category", "cctv")}`, USERS.tech1, async (db) => {
      await db.query(`select public.tender_watch('${T1}')`);
      expect((await db.query<Row>(`select status from public.tenders where id = '${T1}'`))[0].status).toBe("new");
      await db.query(`select public.tender_watch('${T1}', false)`);
      expect(await count(db, "select 1 from public.tender_watchers")).toBe(0);
      expect(await db.fails(`select public.tender_watch('${T2}')`)).toMatch(/doesn't exist/);
    });
  });

  it("pricing only with a pricing grant; files download only through the checked, audited function", async () => {
    const viewer = `${world} ${grant(USERS.manager, "tender.view", "module", "tenders")}`;
    await withSetup(viewer, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.tender_pricing")).toBe(0);
      expect(JSON.stringify(await db.query("select * from public.search_all('CT 2027', 20)"))).not.toMatch(/27500|180000/);
      expect(await db.fails(`select * from public.tender_file_download('${F1}')`)).toMatch(/can't download/);
      expect((await db.query<Row>(`select pricing_view, download from public.tender_rights(array['${T1}']::uuid[])`))[0]).toEqual({ pricing_view: false, download: false });
    });
    await withSetup(`${viewer} ${grant(USERS.manager, "pricing.view", "category", "cctv")} ${grant(USERS.manager, "tender.download", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await db.query<Row>("select tender_id, margin from public.tender_pricing")).toEqual([{ tender_id: T1, margin: "6500.00" }]);
      expect(await db.query(`update public.tender_pricing set bid_price = 1 where tender_id = '${T1}' returning 1`)).toEqual([]); // view only
      expect(await db.query<Row>(`select storage_path, file_name from public.tender_file_download('${F1}')`)).toEqual([{ storage_path: `${T1}/spec.pdf`, file_name: "spec.pdf" }]);
      // No direct read of the bucket at all.
      expect(await count(db, "select 1 from storage.objects where bucket_id = 'tenders'")).toBe(0);
      await db.query("reset role");
      const [a] = await db.query<Row>(`select action, actor_id from public.audit_log where entity = 'tender file' and action = 'downloaded'`);
      expect(a).toEqual({ action: "downloaded", actor_id: USERS.manager });
    });
    await withSetup(`${world} ${grants(USERS.manager, ["tender.view", "pricing.view", "pricing.edit"], "category", "cctv")}`, USERS.manager, async (db) => {
      await db.query(`update public.tender_pricing set bid_price = 29000 where tender_id = '${T1}'`);
      await db.query("reset role");
      expect(await count(db, "select 1 from public.audit_log where entity = 'tender pricing' and action = 'updated'")).toBe(1);
    });
    // Tender-only on the tender with a download grant: their tender's file, not pricing.
    await withSetup(`${world} ${grants(TO, ["tender.view", "tender.download"], "category", "cctv")}
      insert into public.tender_people (tender_id, user_id, added_by) values ('${T1}', '${TO}', '${USERS.admin}');`, TO, async (db) => {
      expect(await count(db, `select 1 from public.tender_file_download('${F1}')`)).toBe(1);
      expect(await count(db, "select 1 from public.tender_pricing")).toBe(0);
    });
  });

  it("deadline alerts: once a day, only to people who may see the tender; tender-only people hear only about theirs", async () => {
    const setup = `${world} ${grant(USERS.manager, "tender.view", "module", "tenders")} ${grant(TO, "tender.view", "tender", T2)}
      insert into public.tender_people (tender_id, user_id, added_by) values ('${T2}', '${TO}', '${USERS.admin}');
      update public.tenders set owner_id = '${USERS.manager}' where id = '${T2}';`;
    await withSetup(setup, USERS.admin, async (db) => {
      await db.query("reset role");
      const n1 = (await db.query<Row>("select public.tender_deadline_run() as n"))[0].n as number;
      expect(n1).toBeGreaterThan(0);
      expect((await db.query<Row>("select public.tender_deadline_run() as n"))[0].n).toBe(0); // not again today
      const got = await db.query<Row>(`select user_id, title from public.notifications where type = 'tender_deadline' order by user_id`);
      expect(got.map((r) => r.user_id).sort()).toEqual([USERS.manager, TO].sort());
      expect(String(got[0].title)).toMatch(/Accept or reject: CT 2027\/002/);
      // Tender-only people get tender notices, never others.
      await db.query(`select app.notify('${TO}', 'task_assigned', 'x', 'y', '/tasks', null, null, '${USERS.admin}')`);
      expect(await count(db, `select 1 from public.notifications where user_id = '${TO}' and type = 'task_assigned'`)).toBe(0);
    });
    await withSetup(setup, USERS.admin, async (db) => {
      expect(await db.fails("select public.tender_deadline_run()")).toMatch(/permission denied/);
    });
  });

  it("feed token: write-only, the service role only; revoked or stale tokens are refused", async () => {
    const hash = "a".repeat(64);
    const setup = `${world} insert into public.tender_import_tokens (name, token_hash, source, created_by) values ('Scott''s feed', '${hash}', 'epps', '${USERS.admin}');`;
    await withSetup(setup, USERS.admin, async (db) => {
      expect(await db.fails(`select public.tender_import_token('${hash}', '[]'::jsonb)`)).toMatch(/permission denied/);
      expect(await count(db, "select 1 from public.tender_import_tokens")).toBe(1); // administrators manage them
      await db.query("reset role");
      await db.query("set local role service_role");
      const [r] = await db.query<Row>(`select public.tender_import_token('${hash}', '[{"reference":"CT 2027/020","title":"CCTV feed tender","category":"cctv"},{"reference":"CT 2027/001","estimate":"32000"}]'::jsonb) as r`);
      expect(r.r).toMatchObject({ total: 2, new: 1, updated: 1, errors: 0 });
      expect(await db.fails(`select public.tender_import_token('${"b".repeat(64)}', '[]'::jsonb)`)).toMatch(/Token not valid/);
      await db.query("reset role");
      await db.query("update public.tender_import_tokens set revoked_at = now()");
      await db.query("set local role service_role");
      expect(await db.fails(`select public.tender_import_token('${hash}', '[]'::jsonb)`)).toMatch(/Token not valid/);
    });
    await withSetup(setup, USERS.manager, async (db) => expect(await count(db, "select 1 from public.tender_import_tokens")).toBe(0));
  });
});

describe("Tender workflow (0079)", () => {
  type Row = Record<string, unknown>;
  const TO = "00000000-0000-4000-8000-0000000000e1"; // tender-only specialist (Orion-internal)
  const EX = "00000000-0000-4000-8000-0000000000e2"; // external (JV partner)
  const T1 = "79000000-0000-4000-8000-000000000001"; // CCTV
  const T2 = "79000000-0000-4000-8000-000000000002"; // fire alarm
  const F1 = "79000000-0000-4000-8000-0000000000f1"; // internal file on T1
  const F2 = "79000000-0000-4000-8000-0000000000f2"; // shared file on T1
  const grant = (u: string, perm: string, type: string, id: string) =>
    `insert into public.access_grants (user_id, permission, scope_type, scope_id, reason) values ('${u}', '${perm}', '${type}', '${id}', 'Works on it');`;
  const grants = (u: string, perms: string[], type: string, id: string) => perms.map((p) => grant(u, p, type, id)).join("\n");
  const as = (u: string) => `select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const world = `
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${TO}', 'tara@specialist.test', '{"full_name":"Tara Tender"}'), ('${EX}', 'eric@partner.test', '{"full_name":"Eric External"}');
    update public.profiles set status = 'active', account_kind = 'tender_only' where id = '${TO}';
    update public.profiles set status = 'active', account_kind = 'external' where id = '${EX}';
    update public.crm_categories set owner_id = '${USERS.manager}', approver_id = '${USERS.manager}' where id = 'cctv';
    insert into public.tenders (id, number, source, reference, authority, title, category_id, published_estimate, submission_deadline, clarification_deadline, created_by) values
      ('${T1}', 7901, 'epps', 'CT 2027/001', 'Ministry for Health', 'CCTV at Mater Dei car park', 'cctv', 30000, now() + interval '20 days', now() + interval '10 days', '${USERS.admin}'),
      ('${T2}', 7902, 'epps', 'CT 2027/002', 'Transport Malta', 'Fire alarm at the Valletta terminus', 'fire_alarm', 200000, now() + interval '2 days', null, '${USERS.admin}');
    insert into public.tender_pricing (tender_id, bid_price, cost) values ('${T1}', 27500, 21000), ('${T2}', 180000, 150000);
    insert into public.tender_files (id, tender_id, storage_path, file_name, uploaded_by, visibility) values
      ('${F1}', '${T1}', '${T1}/pricing-notes.pdf', 'pricing-notes.pdf', '${USERS.admin}', 'internal'),
      ('${F2}', '${T1}', '${T1}/spec.pdf', 'spec.pdf', '${USERS.admin}', 'shared');
    ${grants(TO, ["tender.view", "tender.download"], "category", "cctv")}
    ${grants(EX, ["tender.view", "tender.download"], "tender", T1)}
    insert into public.tender_people (tender_id, user_id, added_by) values ('${T1}', '${TO}', '${USERS.admin}'), ('${T1}', '${EX}', '${USERS.admin}');`;
  const mgr = (perms: string[]) => `${world} ${grants(USERS.manager, ["tender.view", ...perms], "category", "cctv")}`;
  const ids = async (db: { query: <T = Row>(s: string) => Promise<T[]> }, sql: string) => (await db.query<Row>(sql)).map((r) => Object.values(r)[0] as string).sort();

  it("messages: internal vs shared with partners; mentions only of people who can see it; attachments keep the message's visibility", async () => {
    await withSetup(mgr(["tender.edit"]), USERS.manager, async (db) => {
      const [m1] = await db.query<Row>(`insert into public.tender_messages (tender_id, body, visibility, mentions) values ('${T1}', 'Our margin target is 20%', 'internal', array['${TO}']::uuid[]) returning id, author_id`);
      expect(m1.author_id).toBe(USERS.manager);
      expect(await db.fails(`insert into public.tender_messages (tender_id, body, visibility, mentions) values ('${T1}', 'Eric, see this', 'internal', array['${EX}']::uuid[])`)).toMatch(/Eric External can't see this message/);
      await db.query(`insert into public.tender_messages (tender_id, body, visibility, mentions) values ('${T1}', 'Eric — the site visit is on Monday', 'shared', array['${EX}']::uuid[])`);
      expect(await ids(db, `select id from public.tender_message_people('${T1}', 'internal')`)).toEqual([USERS.manager, TO].sort());
      expect(await ids(db, `select id from public.tender_message_people('${T1}', 'shared')`)).toEqual([USERS.manager, TO, EX].sort());
      expect(await count(db, `select 1 from public.tender_message_people('${T2}', 'shared')`)).toBe(0); // not their tender
      // Writing as someone else, or as a copied note, is refused.
      expect(await db.fails(`insert into public.tender_messages (tender_id, body, author_id) values ('${T1}', 'x', '${USERS.admin}')`)).toMatch(/row-level security/);
      expect(await db.fails(`insert into public.tender_messages (tender_id, body, from_note) values ('${T1}', 'x', gen_random_uuid())`)).toMatch(/row-level security/);
      await db.query("reset role");
      expect((await db.query<Row>(`select user_id, type from public.notifications where type = 'tender_mention' order by user_id`)).map((r) => r.user_id)).toEqual([TO, EX].sort());
    });
    const posted = `${mgr([])}
      insert into public.tender_messages (tender_id, body, visibility, author_id) values ('${T1}', 'Internal: our price', 'internal', '${USERS.manager}'), ('${T1}', 'Shared: site visit Monday', 'shared', '${USERS.manager}');
      insert into public.tender_events (tender_id, kind, detail) values ('${T1}', 'checklist', '{"item":"Bill of quantities","done":true}'), ('${T1}', 'outcome', '{"to":"lost"}'),
        ('${T1}', 'file_added', '{"file":"pricing-notes.pdf"}'), ('${T1}', 'signed_off', '{"on":true}');`;
    // The JV partner: shared messages and shared files only; their own messages are always shared.
    await withSetup(posted, EX, async (db) => {
      expect((await db.query<Row>("select body from public.tender_messages")).map((r) => r.body)).toEqual(["Shared: site visit Monday"]);
      expect(await ids(db, "select id from public.tender_files")).toEqual([F2]);
      expect(await db.fails(`select * from public.tender_file_download('${F1}')`)).toMatch(/doesn't exist/);
      expect(await count(db, `select 1 from public.tender_file_download('${F2}')`)).toBe(1);
      expect(await count(db, `select 1 from public.tender_message_people('${T1}', 'internal')`)).toBe(0);
      const [m] = await db.query<Row>(`insert into public.tender_messages (tender_id, body, visibility) values ('${T1}', 'Our quote for the cabling', 'internal') returning id, visibility`);
      expect(m.visibility).toBe("shared");
      await db.query(`insert into public.tender_files (tender_id, storage_path, file_name, uploaded_by, message_id, visibility) values ('${T1}', '${T1}/m/${m.id}/quote.pdf', 'quote.pdf', auth.uid(), '${m.id}', 'shared')`);
      expect(await db.fails(`insert into public.tender_files (tender_id, storage_path, file_name, uploaded_by, message_id, visibility) values ('${T1}', '${T1}/m/${m.id}/x.pdf', 'x.pdf', auth.uid(), '${m.id}', 'internal')`)).toMatch(/row-level security/);
      expect(await db.fails(`insert into public.tender_files (tender_id, storage_path, file_name, uploaded_by) values ('${T1}', '${T1}/loose.pdf', 'loose.pdf', auth.uid(), 'shared')`)).not.toBeNull();
      // Internal work is not theirs.
      for (const t of ["tender_clarifications", "tender_checklist_items", "tender_submissions", "tender_outcomes", "tender_checklist_templates"]) {
        expect(await count(db, `select 1 from public.${t}`), t).toBe(0);
      }
      expect((await db.query<Row>(`select internal from public.tender_rights(array['${T1}']::uuid[])`))[0].internal).toBe(false);
      // Their history: shared messages only — no internal message, checklist, sign-off, outcome or internal file names.
      const kinds = (await db.query<Row>("select kind, detail ->> 'visibility' as v from public.tender_events")).map((r) => `${r.kind}:${r.v ?? ""}`);
      expect(kinds).toContain("message:shared");
      expect(kinds).not.toContain("message:internal");
      expect(kinds.filter((k) => /^(checklist|signed_off|submitted|outcome|converted|exported|file_added|file_downloaded|accepted):/.test(k))).toEqual([]);
      // Someone else's message can't be deleted.
      expect(await db.query("delete from public.tender_messages where author_id <> auth.uid() returning id")).toEqual([]);
    });
    // The tender-only specialist is Orion-internal: both messages and both files.
    await withSetup(posted, TO, async (db) => {
      expect(await count(db, "select 1 from public.tender_messages")).toBe(2);
      expect(await count(db, "select 1 from public.tender_events where kind in ('checklist', 'outcome', 'signed_off')")).toBe(3);
      expect(await count(db, "select 1 from public.tender_events where detail ->> 'file' = 'pricing-notes.pdf'")).toBeGreaterThan(0);
      expect(await ids(db, "select id from public.tender_files")).toEqual([F1, F2].sort());
      expect(await count(db, "select 1 from public.tender_pricing")).toBe(0);
    });
    // Someone who doesn't see the tender: nothing, and nothing to mention.
    await withSetup(posted, USERS.tech1, async (db) => {
      expect(await count(db, "select 1 from public.tender_messages")).toBe(0);
      expect(await count(db, `select 1 from public.tender_message_people('${T1}', 'shared')`)).toBe(0);
    });
  });

  it("clarifications: numbered, the tender's deadline by default, owners who can see it, answered needs an answer, alerts", async () => {
    await withSetup(`${mgr(["tender.edit"])} ${grant(USERS.tech1, "tender.view", "category", "cctv")}`, USERS.manager, async (db) => {
      const [q1] = await db.query<Row>(`insert into public.tender_clarifications (tender_id, question, owner_id) values ('${T1}', 'Is the existing cabling reusable?', '${USERS.tech1}') returning number, deadline = (select clarification_deadline from public.tenders where id = '${T1}') as same`);
      expect(q1).toEqual({ number: 1, same: true });
      const [q2] = await db.query<Row>(`insert into public.tender_clarifications (tender_id, question) values ('${T1}', 'Which VMS brand?') returning number`);
      expect(q2.number).toBe(2);
      expect(await db.fails(`insert into public.tender_clarifications (tender_id, question, owner_id) values ('${T1}', 'x', '${EX}')`)).toMatch(/can't see this tender's internal work/);
      expect(await db.fails(`update public.tender_clarifications set status = 'answered' where number = 2`)).toMatch(/Write the answer/);
      await db.query("reset role");
      expect(await count(db, `select 1 from public.notifications where user_id = '${USERS.tech1}' and type = 'tender_clarification'`)).toBe(1);
      expect(await count(db, "select 1 from public.audit_log where entity = 'tender clarification'")).toBe(2);
    });
    const asked = `${mgr(["tender.edit"])} ${grant(USERS.tech1, "tender.view", "category", "cctv")}
      insert into public.tender_clarifications (tender_id, question, owner_id, status) values ('${T1}', 'Is the cabling reusable?', '${USERS.tech1}', 'asked');`;
    // The owner (not an editor) answers it; can't add one.
    await withSetup(asked, USERS.tech1, async (db) => {
      const [r] = await db.query<Row>(`update public.tender_clarifications set answer = 'Yes, Cat6 throughout', status = 'answered' returning asked_at is not null as asked, answered_at is not null as answered`);
      expect(r).toEqual({ asked: true, answered: true });
      expect(await db.fails(`insert into public.tender_clarifications (tender_id, question) values ('${T1}', 'x')`)).toMatch(/row-level security/);
    });
    // Tender-only specialist on it sees it (internal); the partner doesn't.
    await withSetup(asked, TO, async (db) => expect(await count(db, "select 1 from public.tender_clarifications")).toBe(1));
    // Not asked yet, two days before its deadline: the owner is told, once a day.
    await withSetup(`${asked} select set_config('app.tender_decide', 'on', true); update public.tenders set status = 'watch' where id = '${T1}';
      insert into public.tender_clarifications (tender_id, question, owner_id, deadline) values ('${T1}', 'Warranty period?', '${USERS.tech1}', now() + interval '1 day');`, USERS.admin, async (db) => {
      await db.query("reset role");
      const before = await count(db, `select 1 from public.notifications where user_id = '${USERS.tech1}' and title like 'Ask by%'`);
      await db.query("select public.tender_deadline_run()");
      await db.query("select public.tender_deadline_run()");
      expect((await count(db, `select 1 from public.notifications where user_id = '${USERS.tech1}' and title like 'Ask by%'`)) - before).toBe(1);
    });
  });

  it("checklist, sign-off and submission: required items, the named approver, the receipt reference and time", async () => {
    const team = mgr(["tender.edit", "tender.accept_reject", "tender.approve", "tender.submit"]);
    await withSetup(team, USERS.manager, async (db) => {
      const [r] = await db.query<Row>(`select public.tender_accept('${T1}') as opp`);
      // The duplicate in My Work: Accept no longer sets the opportunity's next action.
      expect((await db.query<Row>(`select next_action from public.crm_opportunities where id = '${r.opp}'`))[0].next_action).toBeNull();
      expect(await count(db, `select 1 from public.tender_checklist_items where tender_id = '${T1}'`)).toBe(8);
      expect(await db.query<Row>(`select public.tender_checklist_apply('${T1}') as n`)).toEqual([{ n: 0 }]); // never twice
      expect(await db.fails(`select public.tender_sign_off('${T1}')`)).toMatch(/Tick the required checklist items first: ESPD completed/);
      expect(await db.fails(`select public.tender_submit('${T1}', 'EPPS-1')`)).toMatch(/needs its sign-off/);
      expect(await db.fails(`select public.tender_checklist_tick(id, true, '${F1}') from public.tender_checklist_items where tender_id = '${T1}' and position = 1`)).toBeNull();
      expect(await db.fails(`select public.tender_checklist_tick(id, true, gen_random_uuid()) from public.tender_checklist_items where tender_id = '${T1}' and position = 2`)).toMatch(/isn't on this tender/);
      await db.query(`select public.tender_checklist_tick(id) from public.tender_checklist_items where tender_id = '${T1}' and required`);
      await db.query(`select public.tender_sign_off('${T1}', 'Checked against the clarifications')`);
      expect((await db.query<Row>(`select done_at is not null as done from public.tender_tasks where tender_id = '${T1}' and kind = 'approval'`))[0].done).toBe(true);
      expect(await db.fails(`select public.tender_checklist_tick(id, false) from public.tender_checklist_items where tender_id = '${T1}' and position = 1`)).toMatch(/undo the sign-off first/);
      expect(await db.fails(`select public.tender_submit('${T1}', '  ')`)).toMatch(/receipt reference/);
      expect(await db.fails(`select public.tender_submit('${T1}', 'EPPS-1', now() + interval '1 day')`)).toMatch(/can't be in the future/);
      await db.query(`select public.tender_submit('${T1}', 'EPPS-2027-00123', now() - interval '5 minutes', 'Uploaded all lots')`);
      expect((await db.query<Row>(`select status from public.tenders where id = '${T1}'`))[0].status).toBe("submitted");
      expect((await db.query<Row>(`select receipt_reference, signed_off_by from public.tender_submissions where tender_id = '${T1}'`))[0])
        .toEqual({ receipt_reference: "EPPS-2027-00123", signed_off_by: USERS.manager });
      expect((await db.query<Row>(`select done_at is not null as done from public.tender_tasks where tender_id = '${T1}' and kind = 'submission'`))[0].done).toBe(true);
      expect(await db.fails(`select public.tender_checklist_tick(id) from public.tender_checklist_items where tender_id = '${T1}' and not required limit 1`)).toMatch(/checklist is closed/);
      await db.query("reset role");
      expect((await db.query<Row>("select action from public.audit_log where entity = 'tender submission' order by created_at")).map((a) => a.action)).toEqual(["signed off", "submitted"]);
      // The sign-off and the receipt are told to Orion people on the tender — never to the external partner.
      expect(await count(db, `select 1 from public.notifications where user_id = '${TO}' and type = 'tender_status' and body like '%EPPS-2027-00123%'`)).toBe(1);
      expect(await count(db, `select 1 from public.notifications where user_id = '${EX}' and (body like '%EPPS%' or title like 'Bid signed off%')`)).toBe(0);
    });
    // A named approver: someone else with tender.approve can't sign off; no approve right at all can't either.
    const accepted = `${team} ${as(USERS.manager)} select public.tender_accept('${T1}');
      update public.tender_checklist_items set done_at = now() where tender_id = '${T1}';`;
    await withSetup(`${accepted} ${grants(USERS.tech1, ["tender.view", "tender.approve"], "category", "cctv")}`, USERS.tech1, async (db) => {
      expect(await db.fails(`select public.tender_sign_off('${T1}')`)).toMatch(/Only its approver \(Mark Borg\)/);
    });
    await withSetup(accepted, TO, async (db) => {
      expect(await count(db, `select 1 from public.tender_checklist_items where tender_id = '${T1}'`)).toBe(8); // internal: sees it
      expect(await db.fails(`select public.tender_sign_off('${T1}')`)).toMatch(/approve tenders/);
      expect(await db.fails(`select public.tender_checklist_tick(id) from public.tender_checklist_items limit 1`)).toMatch(/can't change this tender/);
    });
    await withSetup(accepted, EX, async (db) => expect(await db.fails(`select public.tender_sign_off('${T1}')`)).toMatch(/doesn't exist/));
    // Templates: administrators only.
    await withSetup(world, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.tender_checklist_templates")).toBe(1);
      expect(await db.fails("insert into public.tender_checklist_templates (name) values ('Mine')")).toMatch(/row-level security/);
    });
    await withSetup(world, USERS.admin, async (db) => {
      const [t] = await db.query<Row>("insert into public.tender_checklist_templates (name, category_id) values ('CCTV tenders', 'cctv') returning id");
      await db.query(`insert into public.tender_checklist_template_items (template_id, title) values ('${t.id}', 'Camera schedule')`);
      await db.query(`select public.tender_accept('${T1}')`);
      expect(await db.query<Row>(`select title from public.tender_checklist_items where tender_id = '${T1}'`)).toEqual([{ title: "Camera schedule" }]); // the category's own
    });
  });

  it("outcome: won / lost / no bid with the reason, competitor, winning price and lessons — internal only; a won tender converts", async () => {
    const accepted = `${mgr(["tender.accept_reject", "tender.outcome"])} ${as(USERS.manager)} select public.tender_accept('${T1}');`;
    await withSetup(accepted, USERS.manager, async (db) => {
      expect(await db.fails(`select public.tender_record_outcome('${T1}', 'no_bid', 'price')`)).toMatch(/Choose why/);
      await db.query(`select public.tender_record_outcome('${T1}', 'no_bid', 'no_capacity', 'Both teams booked')`);
      const [o] = await db.query<Row>(`select o.stage, o.outcome_reason, o.outcome_note from public.crm_opportunities o join public.tenders t on t.opportunity_id = o.id where t.id = '${T1}'`);
      expect(o).toEqual({ stage: "lost", outcome_reason: "other", outcome_note: "No bid — no capacity: Both teams booked" });
      expect((await db.query<Row>(`select status from public.tenders where id = '${T1}'`))[0].status).toBe("no_bid");
    });
    await withSetup(accepted, USERS.manager, async (db) => {
      await db.query(`select public.tender_record_outcome('${T1}', 'lost', 'lost_to_competitor', null, 'Bright Security Ltd', 26100, 'Our cabling price was 12% high')`);
      await db.query(`select public.tender_record_outcome('${T1}', 'lost', 'lost_to_competitor', null, 'Bright Security Ltd', 26100, 'Cabling 12% high; bid the cameras separately next time')`);
      expect((await db.query<Row>(`select competitor, winning_price, lessons from public.tender_outcomes where tender_id = '${T1}'`))[0])
        .toEqual({ competitor: "Bright Security Ltd", winning_price: "26100.00", lessons: "Cabling 12% high; bid the cameras separately next time" });
      expect(await db.fails(`select public.tender_record_outcome('${T1}', 'won', 'price')`)).toMatch(/Only an accepted or submitted tender/);
      await db.query("reset role");
      expect((await db.query<Row>("select action from public.audit_log where entity = 'tender outcome' order by created_at")).map((a) => a.action)).toEqual(["recorded", "updated"]);
    });
    const lost = `${accepted} select public.tender_record_outcome('${T1}', 'lost', 'price', null, 'Bright Security Ltd', 26100, 'Too high');`;
    await withSetup(lost, EX, async (db) => expect(await count(db, "select 1 from public.tender_outcomes")).toBe(0));
    await withSetup(lost, TO, async (db) => expect(await count(db, "select 1 from public.tender_outcomes")).toBe(1));
    // Without the outcome right.
    await withSetup(`${mgr(["tender.accept_reject"])} ${as(USERS.manager)} select public.tender_accept('${T1}');`, USERS.manager, async (db) => {
      expect(await db.fails(`select public.tender_record_outcome('${T1}', 'won', 'price')`)).toMatch(/can't record this tender's outcome/);
    });
    // Won → client, site, project and a maintenance plan, linked to the tender; never twice.
    await withSetup(world, USERS.admin, async (db) => {
      await db.query(`select public.tender_accept('${T1}')`);
      expect(await db.fails(`select public.tender_convert('${T1}', null, '{"name": "x"}')`)).toMatch(/Only a won tender/);
      await db.query(`select public.tender_record_outcome('${T1}', 'won', 'price', 'Lowest compliant bid')`);
      const [r] = await db.query<Row>(`select public.tender_convert('${T1}', '{"name": "Mater Dei car park"}', '{"name": "Mater Dei CCTV"}', null, '{"every_unit": "months", "every_count": "6"}') as r`);
      const made = r.r as Record<string, string>;
      const [t] = await db.query<Row>(`select customer_id, project_id, maint_plan_id from public.tenders where id = '${T1}'`);
      expect(t).toEqual({ customer_id: made.customer_id, project_id: made.project_id, maint_plan_id: made.maint_plan_id });
      expect((await db.query<Row>(`select every_unit, every_count, site_id from public.as_maint_plans where id = '${made.maint_plan_id}'`))[0]).toEqual({ every_unit: "months", every_count: 6, site_id: made.site_id });
      expect(await db.fails(`select public.tender_convert('${T1}', null, '{"name": "Again"}')`)).toMatch(/already converted into a project/);
      expect(await db.fails(`select public.tender_convert('${T1}', null, null, null, '{}')`)).toMatch(/already has a maintenance plan/);
      expect(await count(db, `select 1 from public.tender_events where tender_id = '${T1}' and kind = 'converted'`)).toBe(1);
    });
  });

  it("exports: only tenders you may export, pricing only where granted, always audited", async () => {
    const viewer = `${world} ${grant(USERS.manager, "tender.view", "module", "tenders")}`;
    await withSetup(viewer, USERS.manager, async (db) => {
      expect(await db.fails(`select * from public.tender_export_log(array['${T1}', '${T2}']::uuid[], 'csv')`)).toMatch(/can't export these tenders/);
    });
    await withSetup(`${viewer} ${grants(USERS.manager, ["tender.export", "pricing.view"], "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await db.fails(`select * from public.tender_export_log(array['${T1}']::uuid[], 'xlsx')`)).toMatch(/CSV or PDF/);
      expect(await db.query<Row>(`select * from public.tender_export_log(array['${T1}', '${T2}']::uuid[], 'csv')`)).toEqual([{ id: T1, pricing: true, internal: true }]);
      expect((await db.query<Row>("select inbox.export from (select public.tender_inbox_rights() -> 'export' as export) inbox"))[0].export).toBe(true);
      await db.query("reset role");
      const [a] = await db.query<Row>("select action, title, changes from public.audit_log where entity = 'tender export'");
      expect(a).toEqual({ action: "exported", title: "1 tender · CSV", changes: { format: "csv", what: "list", count: 1, with_pricing: 1, left_out: 1 } });
      expect(await count(db, `select 1 from public.tender_events where tender_id = '${T1}' and kind = 'exported'`)).toBe(1);
    });
    await withSetup(`${world} ${grant(EX, "tender.export", "tender", T1)}`, EX, async (db) => {
      expect(await db.query<Row>(`select * from public.tender_export_log(array['${T1}', '${T2}']::uuid[], 'pdf', 'tender')`)).toEqual([{ id: T1, pricing: false, internal: false }]);
    });
  });

  it("search: the start of a tender number, and references typed with other separators — still only tenders you see", async () => {
    await withSetup(world, USERS.admin, async (db) => {
      expect(await ids(db, "select id from public.search_all('TND-79', 20) where kind = 'tender'")).toEqual([T1, T2]);
      expect(await ids(db, "select id from public.search_all('2027-001', 20) where kind = 'tender'")).toEqual([T1]);
    });
    await withSetup(world, TO, async (db) => expect(await ids(db, "select id from public.search_all('TND-79', 20) where kind = 'tender'")).toEqual([T1]));
    await withSetup(world, USERS.tech1, async (db) => expect(await count(db, "select 1 from public.search_all('TND-79', 20) where kind = 'tender'")).toBe(0));
  });
});

// ---------------------------------------------------------------------------
describe("Quotes, step 1: quotes, revisions and the builder (0080)", () => {
  type Row = Record<string, unknown>;
  const TO = "00000000-0000-4000-8000-0000000000e1";
  const ACME = "80000000-0000-4000-8000-0000000000a1";
  const OTHER = "80000000-0000-4000-8000-0000000000a2";
  const SITE = "80000000-0000-4000-8000-0000000000b1";
  const OTHER_SITE = "80000000-0000-4000-8000-0000000000b2";
  const TEAM = "80000000-0000-4000-8000-0000000000f1";
  const O1 = "80000000-0000-4000-8000-000000000001"; // admin's CCTV at Acme, €20,000
  const O2 = "80000000-0000-4000-8000-000000000002"; // fire team's, €80,000
  const O3 = "80000000-0000-4000-8000-000000000003"; // the manager's own lead, €5,000
  const L1 = "80000000-0000-4000-8000-00000000c001";
  const L2 = "80000000-0000-4000-8000-00000000c002";
  const L3 = "80000000-0000-4000-8000-00000000c003";
  const claims = (u: string) => `select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const grantModule = (u: string, level: string, m = "crm") =>
    `insert into public.module_access (user_id, module, level, granted_by) values ('${u}', '${m}', '${level}', '${USERS.admin}');`;
  const grant = (u: string, perm: string, type: string, id: string, max = "null") =>
    `insert into public.access_grants (user_id, permission, scope_type, scope_id, max_value, reason) values ('${u}', '${perm}', '${type}', '${id}', ${max}, 'Quotes');`;
  const world = `
    insert into auth.users (id, email, raw_user_meta_data) values ('${TO}', 'tara@specialist.test', '{"full_name":"Tara Tender"}');
    update public.profiles set status = 'active', account_kind = 'tender_only' where id = '${TO}';
    insert into public.as_customers (id, name, created_by) values ('${ACME}', 'Acme Hotels', '${USERS.admin}'), ('${OTHER}', 'Other Ltd', '${USERS.admin}');
    insert into public.as_sites (id, customer_id, name) values ('${SITE}', '${ACME}', 'Sliema hotel'), ('${OTHER_SITE}', '${OTHER}', 'Elsewhere');
    insert into public.access_teams (id, name) values ('${TEAM}', 'Fire team');
    insert into public.crm_opportunities (id, number, title, category_id, customer_id, site_id, owner_id, team_id, created_by) values
      ('${O1}', 8001, 'CCTV upgrade 40 cameras', 'cctv', '${ACME}', '${SITE}', '${USERS.admin}', null, '${USERS.admin}'),
      ('${O2}', 8002, 'Fire alarm replacement', 'fire_alarm', '${ACME}', null, '${USERS.admin}', '${TEAM}', '${USERS.admin}');
    insert into public.crm_opportunities (id, number, title, prospect_name, owner_id, created_by) values
      ('${O3}', 8003, 'New hotel ELV package', 'Seaview Hotel Ltd', '${USERS.manager}', '${USERS.manager}');
    insert into public.crm_opportunity_pricing (opportunity_id, value, cost) values ('${O1}', 20000, 15000), ('${O2}', 80000, 60000), ('${O3}', 5000, null);
    select setval('public.quote_number_seq', 8100, true);
    ${claims(USERS.admin)}
    select public.quote_create('${O1}');
    ${claims(USERS.manager)}
    select public.quote_create('${O3}');
    ${claims(USERS.admin)}
    do $$ declare r uuid; s uuid; begin
      select q.current_revision_id into r from public.quotes q where q.number = 8101;
      select id into s from public.quote_sections where revision_id = r;
      perform public.quote_save(r, 1, jsonb_build_object('lines', jsonb_build_array(
        jsonb_build_object('id', '${L1}', 'section_id', s, 'position', 0, 'kind', 'material', 'description', 'Camera 4MP', 'qty', 40, 'unit', 'pcs',
                           'unit_sell', 250, 'discount_pct', 5, 'unit_cost', 180, 'supplier', 'Hikvision'),
        jsonb_build_object('id', '${L2}', 'section_id', s, 'position', 1, 'kind', 'labour', 'description', 'Install and commission', 'qty', 80, 'unit', 'h',
                           'unit_sell', 35, 'vat_code', 'R7', 'unit_cost', 22),
        jsonb_build_object('id', '${L3}', 'section_id', s, 'position', 2, 'kind', 'note', 'description', 'Cabling by others'))));
    end $$;`;
  const rev = (n: number) => `(select current_revision_id from public.quotes where number = ${n})`;
  const nums = async (db: { query: <T = Row>(s: string) => Promise<T[]> }) => (await db.query<Row>("select number from public.quotes order by 1")).map((r) => r.number);

  it("who sees a quote: exactly who sees its opportunity — never staff without CRM, tender-only or external", async () => {
    await withSetup(world, USERS.admin, async (db) => expect(await nums(db)).toEqual([8101, 8102]));
    await withSetup(world, USERS.manager, async (db) => {
      expect(await nums(db)).toEqual([8102]); // a CRM agent: their own opportunity's quote only
      expect(await count(db, `select 1 from public.quote_lines where revision_id = ${rev(8101)}`)).toBe(0);
    });
    await withSetup(`${world} ${grant(USERS.manager, "opportunity.view", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await nums(db)).toEqual([8101, 8102]);
      expect(await count(db, `select 1 from public.quote_lines where revision_id = ${rev(8101)}`)).toBe(3);
    });
    await withSetup(world, USERS.tech2, async (db) => {
      for (const t of ["quotes", "quote_revisions", "quote_lines", "quote_line_prices", "quote_line_costs", "quote_events", "vat_rates"]) {
        expect(await count(db, `select 1 from public.${t}`), t).toBe(0);
      }
      expect(await count(db, "select 1 from public.search_quotes('camera', 20)")).toBe(0);
      expect((await db.query<Row>(`select public.quote_totals(${rev(8101)}) as t`))[0].t).toBeNull();
    });
    // Tender-only / external: no CRM, so nothing — even with every grant.
    const all = ["opportunity.view", "pricing.view", "cost.view", "quote.edit"].map((p) => grant(TO, p, "module", p === "opportunity.view" ? "opportunities" : "quotes")).join(" ");
    await withSetup(`${world} ${all}`, TO, async (db) => {
      for (const t of ["quotes", "quote_lines", "quote_line_prices", "quote_line_costs", "quote_milestones"]) expect(await count(db, `select 1 from public.${t}`), t).toBe(0);
      expect(await count(db, `select 1 from public.quote_summaries(array(select id from public.quotes))`)).toBe(0);
      expect((await db.query<Row>(`select public.quote_totals(${rev(8101)}) as t`))[0].t).toBeNull();
      expect(await db.fails(`select public.quote_create('${O1}')`)).toMatch(/doesn't exist/);
    });
  });

  it("customer prices need pricing.view, costs cost.view — within scope and value limit; the totals follow", async () => {
    const seen = `${world} ${grant(USERS.manager, "opportunity.view", "category", "cctv")}`;
    const totals = async (db: { query: <T = Row>(s: string) => Promise<T[]> }) =>
      ((await db.query<Row>(`select public.quote_totals(${rev(8101)}) as t`))[0].t as { pricing: boolean; cost: boolean; options: Row[] });
    await withSetup(seen, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.quote_line_prices")).toBe(0);
      expect(await count(db, "select 1 from public.quote_line_costs")).toBe(0);
      const t = await totals(db);
      expect(t).toMatchObject({ pricing: false, cost: false });
      expect(t.options[0]).toMatchObject({ lines: 2, sell_excl: null, sell_incl: null, cost: null, margin: null });
      expect(await db.query<Row>(`select sell_excl, pricing_view from public.quote_summaries(array(select id from public.quotes where number = 8101))`)).toEqual([{ sell_excl: null, pricing_view: false }]);
    });
    await withSetup(`${seen} ${grant(USERS.manager, "pricing.view", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.quote_line_prices")).toBe(2);
      expect(await count(db, "select 1 from public.quote_line_costs")).toBe(0);
      const t = await totals(db);
      expect(t).toMatchObject({ pricing: true, cost: false });
      // 40 × €250 − 5% = €9,500 at 18%; 80 h × €35 = €2,800 at 7%; VAT per rate, rounded to the cent.
      expect(t.options[0]).toMatchObject({ sell_excl: 12300, vat_total: 1906, sell_incl: 14206, cost: null, margin: null, max_discount: 5 });
      expect(t.options[0].vat).toEqual([
        { code: "S18", rate: 18, kind: "standard", base: 9500, vat: 1710 },
        { code: "R7", rate: 7, kind: "reduced", base: 2800, vat: 196 },
      ]);
    });
    await withSetup(`${seen} ${grant(USERS.manager, "pricing.view", "category", "cctv")} ${grant(USERS.manager, "cost.view", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.quote_line_costs")).toBe(2);
      expect((await totals(db)).options[0]).toMatchObject({ cost: 8960, margin: 3340, margin_pct: 27.2 });
    });
    // Cost without price: the cost, but no margin (it would give the price away).
    await withSetup(`${seen} ${grant(USERS.manager, "cost.view", "category", "cctv")}`, USERS.manager, async (db) => {
      expect((await totals(db)).options[0]).toMatchObject({ sell_excl: null, cost: 8960, margin: null });
    });
    // The value limit is the opportunity's value (€20,000): a €10,000 limit doesn't cover it.
    await withSetup(`${seen} ${grant(USERS.manager, "pricing.view", "module", "opportunities", "10000")}`, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.quote_line_prices")).toBe(0);
    });
    // "All quotes" covers quotes (and the opportunity's own scopes do too).
    await withSetup(`${seen} ${grant(USERS.manager, "pricing.view", "module", "quotes")}`, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.quote_line_prices")).toBe(2);
      expect(await count(db, "select 1 from public.crm_opportunity_pricing")).toBe(0); // …but not the opportunities' own pricing
      // Search never shows a price.
      const s = JSON.stringify(await db.query("select * from public.search_quotes('QUO-8101', 20)"));
      expect(s).toContain("QUO-8101 · CCTV upgrade 40 cameras");
      expect(s).not.toMatch(/250|12300|14206/);
    });
  });

  it("changes only through the quote functions, by people who may change the quote; money keys need their grants", async () => {
    const own = `(select current_revision_id from public.quotes where number = 8102)`;
    const sec = `(select id from public.quote_sections where revision_id = ${own} limit 1)`;
    const line = (extra: string) =>
      `select public.quote_save(${own}, (select version from public.quote_revisions where id = ${own}), jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('id', '80000000-0000-4000-8000-00000000d001', 'section_id', ${sec}, 'description', 'Intercom', 'qty', 2${extra}))))`;
    await withSetup(`${world} ${grant(USERS.manager, "opportunity.view", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await db.fails(`insert into public.quote_lines (id, quote_id, revision_id, section_id) select gen_random_uuid(), quote_id, revision_id, id from public.quote_sections limit 1`)).toMatch(/permission denied/);
      expect(await db.fails("update public.quotes set title = 'x'")).toMatch(/permission denied/);
      expect(await db.fails(`select public.quote_save(${rev(8101)}, 2, '{"lines": []}')`)).toMatch(/can't change this quote/); // sees it, may not change it
      expect(await db.fails(line(""))).toBeNull(); // their own: the work and quantities, no money
      expect(await db.fails(line(", 'unit_sell', 100"))).toMatch(/needs a pricing grant/);
      expect(await db.fails(line(", 'unit_cost', 60"))).toMatch(/cost grant/);
      expect(await db.fails(`select public.quote_save(${own}, 1, '{}')`)).toMatch(/Someone else changed this quote \(Mark/); // stale version
      expect(await db.fails(`select public.quote_create('${O2}')`)).toMatch(/doesn't exist/);
    });
    await withSetup(`${world} ${grant(USERS.manager, "pricing.edit", "module", "quotes")} ${grant(USERS.manager, "pricing.view", "module", "quotes")}`, USERS.manager, async (db) => {
      expect(await db.fails(line(", 'unit_sell', 100, 'discount_pct', 12.5"))).toBeNull();
      expect(await db.query<Row>("select unit_sell, discount_pct from public.quote_line_prices")).toEqual([{ unit_sell: "100.00", discount_pct: "12.50" }]);
      // Leaving the price keys out keeps the price.
      expect(await db.fails(line(""))).toBeNull();
      expect(await db.query<Row>("select unit_sell from public.quote_line_prices")).toEqual([{ unit_sell: "100.00" }]);
    });
    // A CRM viewer reads, never changes or adds.
    await withSetup(`${world} ${grantModule(USERS.tech1, "viewer")} ${grant(USERS.tech1, "opportunity.view", "module", "opportunities")} ${grant(USERS.tech1, "quote.edit", "module", "quotes")}`, USERS.tech1, async (db) => {
      expect(await nums(db)).toEqual([8101, 8102]);
      expect(await db.fails(`select public.quote_save(${rev(8101)}, 2, '{}')`)).toMatch(/can't change this quote/);
      expect(await db.fails(`select public.quote_create('${O1}')`)).toMatch(/can't add a quote/);
    });
    // quote.edit lets a CRM agent change a quote they only see.
    await withSetup(`${world} ${grant(USERS.manager, "opportunity.view", "category", "cctv")} ${grant(USERS.manager, "quote.edit", "category", "cctv")}`, USERS.manager, async (db) => {
      expect(await db.fails(`select public.quote_save(${rev(8101)}, 2, '{"revision": {"intro": "Dear Sir"}}')`)).toBeNull();
    });
  });

  it("a locked revision never changes; New revision copies everything (money included) and becomes the draft", async () => {
    await withSetup(world, USERS.admin, async (db) => {
      const [{ id: q }] = await db.query<Row>("select id from public.quotes where number = 8101");
      const [{ a }] = await db.query<Row>(`select current_revision_id as a from public.quotes where id = '${q}'`);
      await db.query(`select public.quote_new_revision('${q}', 'Fewer cameras')`);
      expect(await db.query<Row>(`select rev, status, frozen_at is not null as locked from public.quote_revisions where quote_id = '${q}' order by seq`)).toEqual([
        { rev: "A", status: "superseded", locked: true },
        { rev: "B", status: "draft", locked: false },
      ]);
      const b = `(select current_revision_id from public.quotes where id = '${q}')`;
      expect(await count(db, `select 1 from public.quote_lines where revision_id = ${b}`)).toBe(3);
      expect(await count(db, `select 1 from public.quote_line_prices where revision_id = ${b}`)).toBe(2);
      expect(await count(db, `select 1 from public.quote_line_costs where revision_id = ${b}`)).toBe(2);
      expect(((await db.query<Row>(`select public.quote_totals(${b}) as t`))[0].t as { options: Row[] }).options[0].sell_excl).toBe(12300);
      expect(await db.fails(`select public.quote_save('${a}', 2, '{"lines": []}')`)).toMatch(/Revision A is locked/);
      await db.query("reset role"); // even the database owner can't change it
      expect(await db.fails(`update public.quote_lines set qty = 1 where revision_id = '${a}'`)).toMatch(/locked/);
      expect(await db.fails(`delete from public.quote_line_prices where revision_id = '${a}'`)).toMatch(/locked/);
      expect(await db.fails(`update public.quote_revisions set intro = 'x' where id = '${a}'`)).toMatch(/locked/);
      expect(await db.fails(`delete from public.quotes where id = '${q}'`)).toMatch(/locked revision — withdraw it instead/);
    });
  });

  it("from a client: the opportunity is made at stage Quote; a closed opportunity can't be quoted; withdraw and reopen", async () => {
    await withSetup(world, USERS.manager, async (db) => {
      const [{ q }] = await db.query<Row>(`select public.quote_create_for_client('${ACME}', 'Intercom upgrade', '${SITE}') as q`);
      const [o] = await db.query<Row>(`select o.stage, o.owner_id, o.customer_id, o.site_id from public.quotes x join public.crm_opportunities o on o.id = x.opportunity_id where x.id = '${q}'`);
      expect(o).toEqual({ stage: "quote", owner_id: USERS.manager, customer_id: ACME, site_id: SITE });
      expect(await db.fails(`select public.quote_create_for_client('${ACME}', 'Wrong site', '${OTHER_SITE}')`)).toMatch(/isn't this client's/);
      expect(await db.fails(`select public.quote_set_status('${q}', 'withdrawn', 'Client went elsewhere')`)).toBeNull();
      expect(await db.fails(`select public.quote_save((select current_revision_id from public.quotes where id = '${q}'), 1, '{}')`)).toMatch(/withdrawn — reopen/);
      expect(await db.fails(`select public.quote_set_status('${q}', 'accepted')`)).toMatch(/withdrawn or reopened/);
      expect(await db.fails(`select public.quote_set_status('${q}', 'draft')`)).toBeNull();
      expect(await db.query<Row>(`select kind from public.quote_events where quote_id = '${q}' order by kind`)).toEqual([{ kind: "created" }, { kind: "reopened" }, { kind: "withdrawn" }]);
    });
    await withSetup(`${world} update public.crm_opportunities set stage = 'lost', outcome_reason = 'price' where id = '${O2}';`, USERS.admin, async (db) => {
      expect(await db.fails(`select public.quote_create('${O2}')`)).toMatch(/closed — reopen it to quote/);
    });
    await withSetup(world, USERS.tech2, async (db) => expect(await db.fails(`select public.quote_create_for_client('${ACME}', 'x')`)).toMatch(/can't add quotes/));
  });

  it("VAT rates and thresholds: CRM reads, administrators change (audited); history and audit never hold amounts", async () => {
    await withSetup(world, USERS.manager, async (db) => {
      expect((await db.query<Row>("select code from public.vat_rates order by position")).map((r) => r.code)).toEqual(["S18", "R7", "R5", "Z0", "EX", "RC"]);
      expect(await db.query<Row>("select max_discount_pct, min_margin_pct, approval_above_value from public.quote_thresholds")).toEqual([
        { max_discount_pct: "10.00", min_margin_pct: "20.00", approval_above_value: "50000.00" },
      ]);
      expect(await db.query("update public.vat_rates set rate = 1 where code = 'S18' returning 1")).toEqual([]);
    });
    await withSetup(world, USERS.admin, async (db) => {
      await db.query("update public.quote_thresholds set max_discount_pct = 12");
      expect(await db.fails("update public.vat_rates set rate = 5 where code = 'EX'")).toMatch(/vat_rates_no_tax/);
      await db.query("reset role");
      expect(await count(db, "select 1 from public.audit_log where entity = 'quote threshold'")).toBe(1);
      const audit = JSON.stringify(await db.query("select title, changes from public.audit_log where entity in ('quote', 'quote revision')"));
      expect(audit).toContain("QUO-8101");
      expect(audit).not.toMatch(/250|12300|180|8960/);
      expect(JSON.stringify(await db.query("select * from public.quote_events"))).not.toMatch(/250|12300|180/);
    });
  });
});

describe("Quotes, step 2: approval, company details, sending and the client's link (0081)", () => {
  type Row = Record<string, unknown>;
  type Q = { query: <T = Row>(s: string, p?: unknown[]) => Promise<T[]>; fails: (s: string, p?: unknown[]) => Promise<string | null> };
  const TO = "00000000-0000-4000-8000-0000000000e1";
  const ACME = "81000000-0000-4000-8000-0000000000a1";
  const O1 = "81000000-0000-4000-8000-000000000001"; // admin's CCTV lead at Acme
  const claims = (u: string) => `select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const grant = (u: string, perm: string, type = "category", id = "cctv") =>
    `insert into public.access_grants (user_id, permission, scope_type, scope_id, reason) values ('${u}', '${perm}', '${type}', '${id}', 'Quotes 2');`;
  const rev = `(select current_revision_id from public.quotes where number = 8201)`;
  const world = `
    insert into auth.users (id, email, raw_user_meta_data) values ('${TO}', 'tara@specialist.test', '{"full_name":"Tara Tender"}');
    update public.profiles set status = 'active', account_kind = 'tender_only' where id = '${TO}';
    insert into public.as_customers (id, name, address, created_by) values ('${ACME}', 'Acme Hotels', 'Sliema', '${USERS.admin}');
    insert into public.crm_opportunities (id, number, title, category_id, customer_id, owner_id, stage, created_by) values
      ('${O1}', 8201, 'CCTV upgrade 40 cameras', 'cctv', '${ACME}', '${USERS.admin}', 'enquiry', '${USERS.admin}');
    select setval('public.quote_number_seq', 8200, true);
    ${claims(USERS.admin)}
    select public.quote_create('${O1}');
    do $$ declare r uuid; s uuid; begin
      select q.current_revision_id into r from public.quotes q where q.number = 8201;
      select id into s from public.quote_sections where revision_id = r;
      perform public.quote_save(r, 1, jsonb_build_object('lines', jsonb_build_array(
        jsonb_build_object('id', gen_random_uuid(), 'section_id', s, 'position', 0, 'kind', 'material', 'description', 'Camera 4MP', 'qty', 40, 'unit', 'pcs',
                           'unit_sell', 250, 'discount_pct', 5, 'unit_cost', 180, 'supplier', 'Hikvision'),
        jsonb_build_object('id', gen_random_uuid(), 'section_id', s, 'position', 1, 'kind', 'labour', 'description', 'Install', 'qty', 80, 'unit', 'h',
                           'unit_sell', 35, 'vat_code', 'R7', 'unit_cost', 22))));
    end $$;
    -- Provisional thresholds tightened so this quote needs approving (its 5% discount is over 4%).
    update public.quote_thresholds set max_discount_pct = 4 where category_id is null;`;
  const seesCctv = `${grant(USERS.manager, "opportunity.view")} ${grant(USERS.manager, "pricing.view")}`;
  const approver = `${seesCctv} ${grant(USERS.manager, "quote.approve")}`;
  const ready = `
    update public.company_settings set registered_name = 'Test Company Ltd', vat_number = 'MT-TEST', address = 'Test address', details_confirmed_at = now(), vat_signed_off_at = now();
    update public.company_settings set sending_enabled = true;`;
  const version = async (db: Q) => Number((await db.query<Row>(`select version from public.quote_revisions where id = ${rev}`))[0].version);
  const wf = async (db: Q) => (await db.query<Row>(`select public.quote_workflow(${rev}) as w`))[0].w as Row;
  // Sent by the admin (the server makes and stores the PDF between the two steps).
  const send = `
    ${claims(USERS.admin)}
    do $$ declare p jsonb; begin
      p := public.quote_send_prepare(${rev});
      perform public.quote_send_commit(${rev}, p ->> 'hash', (p ->> 'quote_id') || '/sent/A.pdf', repeat('a', 64), 1000, 'email', 'Jo', 'jo@acme.test', 'Hello', current_date + 3);
    end $$;`;
  const approved = `${world} ${approver}
    ${claims(USERS.admin)}
    select public.quote_request_approval(${rev}, (select version from public.quote_revisions where id = ${rev}), 'Please check');
    ${claims(USERS.manager)}
    select public.quote_decide_approval((select id from public.quote_approvals where status = 'pending'), 'approved', null);`;

  it("approval: the rules decide, nobody approves their own, approvers are told without amounts, and it's locked while waiting", async () => {
    await withSetup(world, USERS.admin, async (db) => {
      expect((await wf(db)).reasons).toEqual(["discount"]);
      // Only the admin could approve — and they're asking.
      expect(await db.fails(`select public.quote_request_approval(${rev}, ${await version(db)}, null)`)).toMatch(/Nobody else may approve/);
    });
    // quote.approve without seeing the prices isn't enough.
    await withSetup(`${world} ${grant(USERS.manager, "opportunity.view")} ${grant(USERS.manager, "quote.approve")}`, USERS.admin, async (db) => {
      expect(await db.fails(`select public.quote_request_approval(${rev}, ${await version(db)}, null)`)).toMatch(/Nobody else may approve/);
    });
    await withSetup(`${world} ${approver}`, USERS.admin, async (db) => {
      expect(await db.fails(`select public.quote_request_approval(${rev}, ${(await version(db)) - 1}, null)`)).toMatch(/Someone else changed/);
      await db.query(`select public.quote_request_approval(${rev}, ${await version(db)}, 'Please check')`);
      expect((await db.query<Row>(`select status from public.quote_revisions where id = ${rev}`))[0].status).toBe("pending_approval");
      // Locked while waiting: the builder, and direct changes.
      expect(await db.fails(`select public.quote_save(${rev}, ${await version(db)}, '{"revision":{"intro":"x"}}')`)).toMatch(/waiting for approval/);
      expect(await db.fails(`select public.quote_decide_approval((select id from public.quote_approvals), 'approved', null)`)).toMatch(/someone else must decide/);
      expect((await wf(db)).self_approval).toBe(true);
      await db.query("reset role");
      const n = await db.query<Row>("select user_id, title, body from public.notifications where type = 'quote_approval'");
      expect(n).toEqual([{ user_id: USERS.manager, title: "Ada Azzopardi asks you to approve QUO-8201 rev A", body: "CCTV upgrade 40 cameras · discount over the limit" }]);
      expect(`${n[0].title} ${n[0].body}`.replace("QUO-8201", "")).not.toMatch(/€|\d{3,}/);
      expect(await db.fails(`update public.quote_revisions set intro = 'sneaky' where id = ${rev}`)).toMatch(/waiting for approval/);
      expect(await db.fails(`update public.quote_lines set description = 'sneaky' where revision_id = ${rev}`)).toMatch(/locked/);
    });
    const waiting = `${world} ${approver} ${claims(USERS.admin)} select public.quote_request_approval(${rev}, (select version from public.quote_revisions where id = ${rev}), null);`;
    await withSetup(waiting, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.quote_approvals_waiting()")).toBe(1);
      const a = "(select id from public.quote_approvals where status = 'pending')";
      expect(await db.fails(`select public.quote_decide_approval(${a}, 'rejected', ' ')`)).toMatch(/Say why/);
      await db.query(`select public.quote_decide_approval(${a}, 'changes_requested', 'Discount too high')`);
      expect((await db.query<Row>(`select status from public.quote_revisions where id = ${rev}`))[0].status).toBe("draft");
      expect(await count(db, "select 1 from public.quote_approvals_waiting()")).toBe(0);
    });
    // Whoever changed the revision can't approve it, even with the right: they aren't asked, and it isn't in their Inbox.
    await withSetup(`${world} ${approver} ${grant(USERS.manager, "quote.edit")} ${grant(USERS.manager, "pricing.edit")}
      ${claims(USERS.manager)} select public.quote_save(${rev}, (select version from public.quote_revisions where id = ${rev}), '{"revision":{"intro":"Hello"}}');`, USERS.admin, async (db) => {
      expect(await db.fails(`select public.quote_request_approval(${rev}, ${await version(db)}, null)`)).toMatch(/Nobody else may approve/);
    });
    // Approved → still locked; back to draft needs approving again.
    await withSetup(approved, USERS.admin, async (db) => {
      expect((await wf(db)).status).toBe("approved");
      await db.query("reset role");
      expect((await db.query<Row>("select user_id, title from public.notifications where type = 'quote_decision'"))).toEqual([{ user_id: USERS.admin, title: "Mark Borg approved QUO-8201 rev A" }]);
      await db.query("set local role authenticated");
      await db.query(`select public.quote_back_to_draft(${rev}, 'One more line')`);
      expect((await wf(db)).blockers).toContain("It needs approving first");
    });
  });

  it("company details: administrators only; sending stays off until confirmed and the VAT is signed off; changes turn it off", async () => {
    await withSetup(`${world} ${seesCctv}`, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.company_settings")).toBe(1); // CRM reads them (they're on the PDF)
      expect(await db.query("update public.company_settings set registered_name = 'Mine' returning id")).toEqual([]);
    });
    await withSetup(world, USERS.tech2, async (db) => expect(await count(db, "select 1 from public.company_settings")).toBe(0));
    await withSetup(world, USERS.admin, async (db) => {
      // Not confirmed yet: it stays off.
      await db.query("update public.company_settings set sending_enabled = true");
      expect((await db.query<Row>("select sending_enabled from public.company_settings"))[0].sending_enabled).toBe(false);
      await db.query("reset role");
      expect(await db.fails("update public.company_settings set sending_enabled = true, details_confirmed_at = now(), vat_signed_off_at = now()")).toMatch(/company_settings_sending/);
      await db.query("set local role authenticated");
      await db.query(ready);
      expect((await db.query<Row>("select sending_enabled, details_confirmed_by, vat_signed_off_by from public.company_settings"))[0]).toEqual({ sending_enabled: true, details_confirmed_by: USERS.admin, vat_signed_off_by: USERS.admin });
      await db.query("update public.company_settings set bank_iban = 'MT00TEST'");
      expect((await db.query<Row>("select sending_enabled, details_confirmed_at from public.company_settings"))[0]).toEqual({ sending_enabled: false, details_confirmed_at: null });
      await db.query(ready);
      await db.query("update public.vat_rates set label = label || ' ' where code = 'R7'");
      expect((await db.query<Row>("select sending_enabled, vat_signed_off_at from public.company_settings"))[0]).toEqual({ sending_enabled: false, vat_signed_off_at: null });
      await db.query("reset role");
      expect(await count(db, "select 1 from public.audit_log where entity = 'company settings'")).toBeGreaterThan(2);
    });
  });

  it("sending: quote.send and the prices; a sent revision is locked for good; the pipeline follows; the link token stays secret", async () => {
    await withSetup(`${approved} ${ready}`, USERS.manager, async (db) => {
      expect((await wf(db)).blockers).toContain("You don't have permission to send quotes (Send quotes)");
      expect(await db.fails(`select public.quote_send_prepare(${rev})`)).toMatch(/permission to send/);
    });
    await withSetup(approved, USERS.admin, async (db) => {
      expect(await db.fails(`select public.quote_send_prepare(${rev})`)).toMatch(/Sending is turned off/);
    });
    await withSetup(`${approved} ${ready}`, USERS.admin, async (db) => {
      const p = (await db.query<Row>(`select public.quote_send_prepare(${rev}) as p`))[0].p as { hash: string; quote_id: string; doc: Row };
      expect(JSON.stringify(p.doc)).not.toMatch(/cost|supplier|Hikvision|margin/i);
      expect(await db.fails(`select public.quote_send_commit(${rev}, $1, $2, $3, 10, 'link')`, [p.hash.replace(/./, "0"), `${p.quote_id}/sent/A.pdf`, "a".repeat(64)])).toMatch(/changed while the PDF/);
      expect(await db.fails(`select public.quote_send_commit(${rev}, $1, $2, $3, 10, 'link')`, [p.hash, `${p.quote_id}/files/A.pdf`, "a".repeat(64)])).toMatch(/right place/);
      expect(await db.fails(`select public.quote_send_commit(${rev}, $1, $2, $3, 10, 'email', 'Jo', 'not-an-email')`, [p.hash, `${p.quote_id}/sent/A.pdf`, "a".repeat(64)])).toMatch(/email address/);
    });
    await withSetup(`${approved} ${ready} ${send}`, USERS.admin, async (db) => {
      expect((await db.query<Row>(`select status, frozen_at is not null as locked from public.quote_revisions where id = ${rev}`))[0]).toEqual({ status: "sent", locked: true });
      expect((await db.query<Row>("select status from public.quotes where number = 8201"))[0].status).toBe("sent");
      // Pipeline: Enquiry → Quoted, value from the Base option, next action to chase it.
      expect((await db.query<Row>(`select o.stage, o.next_action, p.value::float, p.cost::float from public.crm_opportunities o join public.crm_opportunity_pricing p on p.opportunity_id = o.id where o.id = '${O1}'`))[0])
        .toEqual({ stage: "quote", next_action: "Chase QUO-8201 rev A with the client", value: 12300, cost: 8960 });
      expect(await db.fails(`select public.quote_save(${rev}, ${await version(db)}, '{"revision":{"intro":"x"}}')`)).toMatch(/locked/);
      expect(await db.fails(`select public.quote_send_prepare(${rev})`)).toMatch(/already sent/);
      expect(await db.fails("select token from public.quote_links")).toMatch(/permission denied/);
      expect((await db.query<Row>(`select public.quote_link_token(${rev}) as t`))[0].t).toMatch(/^[0-9a-f]{48}$/);
      await db.query("reset role");
      for (const sql of [`update public.quote_revisions set intro = 'x' where id = ${rev}`, "update public.quote_sent_docs set pdf_sha256 = repeat('b', 64)", "delete from public.quote_sent_docs", "update public.quote_links set token = repeat('c', 48)", "delete from public.quotes where number = 8201"]) {
        expect(await db.fails(sql), sql).toMatch(/locked|can't be changed|only be turned off|withdraw it instead/);
      }
      expect(await count(db, "select 1 from public.audit_log where entity = 'quote' and action = 'sent'")).toBe(1);
      // A new revision starts from the sent one, which stays as sent.
      await db.query(`${claims(USERS.admin)} select public.quote_new_revision((select id from public.quotes where number = 8201), 'Client asked')`);
      expect(await db.query<Row>("select r.rev, r.status from public.quote_revisions r join public.quotes q on q.id = r.quote_id where q.number = 8201 order by r.seq")).toEqual([{ rev: "A", status: "sent" }, { rev: "B", status: "draft" }]);
    });
    // What was sent carries prices: pricing.view. The token: only people who may send.
    await withSetup(`${approved} ${ready} ${send}`, USERS.manager, async (db) => {
      expect(await count(db, "select 1 from public.quote_sent_docs")).toBe(1);
      expect(await count(db, "select 1 from public.quote_links")).toBe(1);
      expect((await db.query<Row>(`select public.quote_link_token(${rev}) as t`))[0].t).toBeNull();
      expect(await db.fails(`select public.quote_share(${rev}, 'link')`)).toMatch(/permission to send/);
    });
    await withSetup(`${approved} ${ready} ${send} ${grant(USERS.manager, "opportunity.view")}`, USERS.manager, async (db) => {
      await db.query("reset role");
      await db.query(`delete from public.access_grants where user_id = '${USERS.manager}' and permission = 'pricing.view'`);
      await db.query("set local role authenticated");
      expect(await count(db, "select 1 from public.quote_sent_docs")).toBe(0);
      expect(await count(db, "select 1 from public.quote_line_prices")).toBe(0);
    });
  });

  it("the client's link: exactly what was sent, never a cost; views counted, the owner told once; withdrawn or turned off shows nothing", async () => {
    const token = async (db: Q) => {
      await db.query("reset role");
      const t = (await db.query<Row>("select token from public.quote_links"))[0].token as string;
      return t;
    };
    await withSetup(`${approved} ${ready} ${send}`, USERS.admin, async (db) => {
      const t = await token(db);
      await db.query("set local role anon");
      await db.query(`select set_config('request.jwt.claims', '{"role":"anon"}', true)`);
      for (const tbl of ["quotes", "quote_lines", "quote_line_prices", "quote_sent_docs", "company_settings"]) {
        expect(await db.fails(`select 1 from public.${tbl}`), tbl).toMatch(/permission denied/);
      }
      const open = (await db.query<Row>("select public.quote_link_open($1, true) as o", [t]))[0].o as Row;
      expect(JSON.stringify(open)).not.toMatch(/cost|supplier|Hikvision|margin/i);
      expect(open).toMatchObject({ expired: false, replaced_by: null, files: [] });
      expect((open.doc as Row).options).toHaveLength(1);
      await db.query("select public.quote_link_open($1, true)", [t]);
      expect((await db.query<Row>("select public.quote_link_open($1, true) as o", ["0".repeat(48)]))[0].o).toBeNull();
      expect((await db.query<Row>("select public.quote_link_open($1, true) as o", ["not-a-token"]))[0].o).toBeNull();
      expect(await db.query<Row>("select file_name from public.quote_link_file($1, null)", [t])).toEqual([{ file_name: "QUO-8201-A.pdf" }]);
      await db.query("reset role");
      expect((await db.query<Row>("select view_count, first_viewed_at is not null as seen from public.quote_links"))[0]).toEqual({ view_count: 2, seen: true });
      expect(await db.query<Row>("select user_id, title from public.notifications where type = 'quote_viewed'")).toEqual([{ user_id: USERS.admin, title: "The client opened QUO-8201 rev A" }]);
      // Withdrawn: only a notice (0082 says so; nothing before it), never the quote. Reopened: back. Turned off: nothing.
      await db.query(`${claims(USERS.admin)} set local role authenticated`);
      await db.query("select public.quote_set_status((select id from public.quotes where number = 8201), 'withdrawn', null)");
      const gone = (await db.query<Row>("select public.quote_link_open($1, false) as o", [t]))[0].o;
      expect(gone === null || JSON.stringify(Object.keys(gone as object).sort()) === JSON.stringify(["ref", "rev", "title", "withdrawn"])).toBe(true);
      expect((await db.query<Row>(`select next_action from public.crm_opportunities where id = '${O1}'`))[0].next_action).toBe("QUO-8201 was withdrawn — decide the next step");
      await db.query("select public.quote_set_status((select id from public.quotes where number = 8201), 'draft', null)");
      expect((await db.query<Row>("select status from public.quotes where number = 8201"))[0].status).toBe("sent");
      expect((await db.query<Row>("select public.quote_link_open($1, false) as o", [t]))[0].o).not.toBeNull();
      await db.query(`select public.quote_link_revoke(${rev})`);
      expect((await db.query<Row>("select public.quote_link_open($1, false) as o", [t]))[0].o).toBeNull();
    });
  });

  it("attachments: editors add them to a draft; only customer-visible ones reach the link; downloads are logged", async () => {
    await withSetup(`${world} ${seesCctv}`, USERS.manager, async (db) => {
      expect(await db.fails(`insert into storage.objects (bucket_id, name) values ('quotes', (select id from public.quotes where number = 8201) || '/files/x.pdf')`)).toMatch(/row-level security/);
      expect(await db.fails(`select public.quote_attachment_add(${rev}, (select id from public.quotes where number = 8201) || '/files/x.pdf', 'x.pdf')`)).toMatch(/can't change/);
    });
    await withSetup(world, USERS.admin, async (db) => {
      const q = (await db.query<Row>("select id from public.quotes where number = 8201"))[0].id as string;
      await db.query(`insert into storage.objects (bucket_id, name) values ('quotes', '${q}/files/plan.pdf')`);
      expect(await db.fails(`select public.quote_attachment_add(${rev}, 'elsewhere/files/plan.pdf', 'plan.pdf')`)).toMatch(/isn't this quote's/);
      await db.query(`select public.quote_attachment_add(${rev}, '${q}/files/plan.pdf', 'Drawing.pdf', 'drawing', 1000, true)`);
      await db.query(`select public.quote_attachment_add(${rev}, '${q}/files/internal.pdf', 'Supplier quote.pdf', 'other', 1000, false)`);
      expect(await db.query<Row>(`select file_name from public.quote_attachment_download((select id from public.quote_attachments where name = 'Drawing.pdf'))`)).toEqual([{ file_name: "Drawing.pdf" }]);
      await db.query("reset role");
      expect(await count(db, "select 1 from public.audit_log where entity = 'quote file' and action = 'downloaded'")).toBe(1);
      expect(((await db.query<Row>(`select app.quote_customer_doc(${rev}) as d`))[0].d as { attachments: Row[] }).attachments).toEqual([{ name: "Drawing.pdf", kind: "drawing", size: 1000 }]);
    });
    await withSetup(world, USERS.tech2, async (db) => {
      expect(await count(db, "select 1 from public.quote_attachments")).toBe(0);
      expect(await db.query("select * from public.quote_attachment_download(gen_random_uuid())")).toEqual([]);
    });
  });

  it("tender-only / external and staff without CRM: no quote, workflow, PDF, approval or link — even with every grant", async () => {
    const all = ["opportunity.view", "pricing.view", "cost.view", "quote.edit", "quote.approve", "quote.send", "quote.export"]
      .map((p) => grant(TO, p, "module", p === "opportunity.view" ? "opportunities" : "quotes")).join(" ");
    for (const u of [TO, USERS.tech2]) {
      await withSetup(`${approved} ${ready} ${send} ${all}`, u, async (db) => {
        expect((await wf(db)), u).toBeNull();
        expect(await count(db, "select 1 from public.quote_approvals_waiting()")).toBe(0);
        expect((await db.query<Row>(`select public.quote_link_token(${rev}) as t`))[0].t).toBeNull();
        expect(await db.fails(`select public.quote_pdf_doc(${rev})`)).toMatch(/doesn't exist/);
        expect(await db.fails(`select public.quote_share(${rev}, 'link')`)).toMatch(/doesn't exist/);
        for (const t of ["quote_approvals", "quote_sent_docs", "quote_links", "quote_sends", "quote_terms_library"]) expect(await count(db, `select 1 from public.${t}`), t).toBe(0);
      });
    }
  });
});

describe("Quotes, step 3: the client answers on their link (0082)", () => {
  type Row = Record<string, unknown>;
  type Q = { query: <T = Row>(s: string, p?: unknown[]) => Promise<T[]>; fails: (s: string, p?: unknown[]) => Promise<string | null> };
  const TO = "00000000-0000-4000-8000-0000000000e1";
  const ACME = "82000000-0000-4000-8000-0000000000a1";
  const O1 = "82000000-0000-4000-8000-000000000001";
  const claims = (u: string) => `select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const grant = (u: string, perm: string) =>
    `insert into public.access_grants (user_id, permission, scope_type, scope_id, reason) values ('${u}', '${perm}', 'category', 'cctv', 'Quotes 3');`;
  const token = `(select token from public.quote_links where revoked_at is null order by created_at desc limit 1)`;
  // A quote with a base price and an optional add-on, sent by email to jo@acme.test (no approval needed).
  const sent = `
    insert into auth.users (id, email, raw_user_meta_data) values ('${TO}', 'tara@specialist.test', '{"full_name":"Tara Tender"}');
    update public.profiles set status = 'active', account_kind = 'tender_only' where id = '${TO}';
    insert into public.as_customers (id, name, address, created_by) values ('${ACME}', 'Acme Hotels', 'Sliema', '${USERS.admin}');
    insert into public.crm_opportunities (id, number, title, category_id, customer_id, owner_id, stage, created_by) values
      ('${O1}', 8301, 'CCTV upgrade 40 cameras', 'cctv', '${ACME}', '${USERS.admin}', 'enquiry', '${USERS.admin}');
    select setval('public.quote_number_seq', 8300, true);
    update public.company_settings set registered_name = 'Test Company Ltd', vat_number = 'MT-TEST', address = 'Test address', details_confirmed_at = now(), vat_signed_off_at = now();
    update public.company_settings set sending_enabled = true;
    ${claims(USERS.admin)}
    select public.quote_create('${O1}');
    do $$ declare r uuid; s uuid; o1 uuid; o2 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); begin
      select q.current_revision_id into r from public.quotes q where q.number = 8301;
      select id, option_id into s, o1 from public.quote_sections where revision_id = r;
      perform public.quote_save(r, 1, jsonb_build_object(
        'options', jsonb_build_array(jsonb_build_object('id', o1, 'label', 'Base', 'kind', 'base', 'position', 0),
                                     jsonb_build_object('id', o2, 'label', 'Extra storage', 'kind', 'optional', 'position', 1)),
        'sections', jsonb_build_array(jsonb_build_object('id', s, 'option_id', o1, 'title', 'Cameras', 'position', 0),
                                      jsonb_build_object('id', s2, 'option_id', o2, 'title', 'Storage', 'position', 0)),
        'lines', jsonb_build_array(
          jsonb_build_object('id', gen_random_uuid(), 'section_id', s, 'position', 0, 'kind', 'material', 'description', 'Camera 4MP', 'qty', 40, 'unit', 'pcs',
                             'unit_sell', 250, 'unit_cost', 180, 'supplier', 'Hikvision'),
          jsonb_build_object('id', gen_random_uuid(), 'section_id', s2, 'position', 0, 'kind', 'material', 'description', 'Disk 16 TB', 'qty', 4, 'unit', 'pcs',
                             'unit_sell', 500, 'unit_cost', 300))));
    end $$;
    do $$ declare p jsonb; r uuid := (select current_revision_id from public.quotes where number = 8301); begin
      p := public.quote_send_prepare(r);
      perform public.quote_send_commit(r, p ->> 'hash', (p ->> 'quote_id') || '/sent/A.pdf', repeat('a', 64), 1000, 'email', 'Jo', 'jo@acme.test', 'Hello', current_date + 3);
    end $$;`;
  const asServer = async (db: Q) => {
    await db.query("reset role");
    await db.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
    await db.query("set local role service_role");
  };
  const start = async (db: Q, kind: string, options: string, msg = "null") =>
    (await db.query<Row>(`select public.quote_response_start(${token}, '${kind}', '${options}', 'Jo Client', 0, ${msg}, '10.0.0.1', 'Test browser') as s`))[0].s as Row;
  const confirm = async (db: Q, s: Row, code = String(s.code)) =>
    (await db.query<Row>(`select public.quote_response_confirm(${token}, '${s.code_id}', '${code}', '10.0.0.2', 'Test browser 2') as c`))[0].c as Row;
  const opened = async (db: Q) => (await db.query<Row>(`select public.quote_link_open(${token}, false) as o`))[0].o as Row;

  it("only the server makes and checks codes; nobody reads answers or codes directly; the link shows masked addresses", async () => {
    await withSetup(sent, USERS.admin, async (db) => {
      for (const role of ["anon", "authenticated"]) {
        await db.query("reset role");
        await db.query(`set local role ${role}`);
        expect(await db.fails(`select public.quote_response_start(${token}, 'accepted', '{0}', 'Jo Client', 0)`)).toMatch(/permission denied/);
        expect(await db.fails(`select public.quote_response_confirm(${token}, gen_random_uuid(), '123456')`)).toMatch(/permission denied/);
        expect(await db.fails("select * from public.quote_responses")).toMatch(/permission denied/);
        expect(await db.fails("select * from public.quote_response_codes")).toMatch(/permission denied/);
      }
      await db.query("reset role");
      const t = (await db.query<Row>(`select ${token} as t`))[0].t;
      await db.query("set local role anon");
      const o = (await db.query<Row>(`select public.quote_link_open($1, false) as o`, [t]))[0].o as Row;
      expect(o.respond).toMatchObject({ open: true, emails: ["j•••o@acme.test"], last: null });
      expect(JSON.stringify(o)).not.toMatch(/jo@acme\.test|unit_cost|Hikvision|"cost"|margin/);
      // Only a valid token: anything else is nothing.
      expect((await db.query<Row>(`select public.quote_link_open($1, false) as o`, ["0".repeat(48)]))[0].o).toBeNull();
    });
  });

  it("accept: the code must match (5 tries, 15 minutes), the answer is kept for good with the totals sent, and staff hear without amounts", async () => {
    await withSetup(`${sent} ${grant(USERS.manager, "opportunity.view")}`, USERS.admin, async (db) => {
      await asServer(db);
      // Choices are checked against what was sent.
      expect(await db.fails(`select public.quote_response_start(${token}, 'accepted', '{1}', 'Jo Client', 0)`)).toMatch(/base price or an alternative/);
      expect(await db.fails(`select public.quote_response_start(${token}, 'accepted', '{7}', 'Jo Client', 0)`)).toMatch(/Choose from the options/);
      expect(await db.fails(`select public.quote_response_start(${token}, 'accepted', '{0}', 'J', 0)`)).toMatch(/full name/);
      expect(await db.fails(`select public.quote_response_start(${token}, 'accepted', '{0}', 'Jo Client', 3)`)).toMatch(/where to send the code/);
      expect(await db.fails(`select public.quote_response_start(${token}, 'changes_requested', '{}', 'Jo Client', 0, ' ')`)).toMatch(/what you'd like changed/);
      const s = await start(db, "accepted", "{0,1}");
      expect(s).toMatchObject({ email: "jo@acme.test", masked: "j•••o@acme.test", ref: "QUO-8301", rev: "A" });
      expect(String(s.code)).toMatch(/^\d{6}$/);
      const wrong = String(s.code) === "000000" ? "111111" : "000000";
      expect(await confirm(db, s, wrong)).toMatchObject({ ok: false, left: 4 });
      // A new code replaces the old one.
      const s2 = await start(db, "accepted", "{0,1}");
      expect(await confirm(db, s)).toMatchObject({ ok: false, again: true });
      for (let i = 0; i < 4; i++) await confirm(db, s2, wrong);
      expect(await confirm(db, s2, wrong)).toMatchObject({ ok: false, again: true, reason: "Too many wrong tries — ask for a new code" });
      expect(await confirm(db, s2)).toMatchObject({ ok: false, again: true });
      // Expired.
      const s3 = await start(db, "accepted", "{0,1}");
      await db.query("reset role");
      await db.query(`update public.quote_response_codes set expires_at = now() - interval '1 minute' where id = '${s3.code_id}'`);
      await asServer(db);
      expect(await confirm(db, s3)).toMatchObject({ ok: false, reason: "That code has expired — ask for a new one" });
      // Five codes an hour per link (three so far).
      await start(db, "accepted", "{0,1}");
      await start(db, "accepted", "{0,1}");
      expect(await db.fails(`select public.quote_response_start(${token}, 'accepted', '{0}', 'Jo Client', 0)`)).toMatch(/Too many codes/);
      await db.query("reset role");
      await db.query("delete from public.quote_response_codes");
      await asServer(db);
      const ok = await confirm(db, await start(db, "accepted", "{0,1}"));
      expect(ok).toMatchObject({ ok: true, kind: "accepted", options: ["Base", "Extra storage"], sell_excl: 12000, vat_total: 2160, sell_incl: 14160 });
      // Final: no second answer.
      expect(await db.fails(`select public.quote_response_start(${token}, 'declined', '{}', 'Jo Client', 0)`)).toMatch(/already answered/);

      await db.query("reset role");
      const r = (await db.query<Row>("select kind, rev, sell_excl::float as e, signer_name, signer_email, ip, user_agent, pdf_sha256, jsonb_array_length(options) as n from public.quote_responses"))[0];
      expect(r).toEqual({ kind: "accepted", rev: "A", e: 12000, signer_name: "Jo Client", signer_email: "jo@acme.test", ip: "10.0.0.2", user_agent: "Test browser 2", pdf_sha256: "a".repeat(64), n: 2 });
      expect(await db.fails("update public.quote_responses set signer_name = 'Someone else'")).toMatch(/can't be changed or deleted/);
      expect(await db.fails("delete from public.quote_responses")).toMatch(/can't be changed or deleted/);
      expect((await db.query<Row>("select status, client_response from public.quotes where number = 8301"))[0]).toEqual({ status: "sent", client_response: "accepted" });
      expect((await db.query<Row>(`select stage, next_action from public.crm_opportunities where id = '${O1}'`))[0]).toEqual({ stage: "negotiation", next_action: "Client accepted QUO-8301 rev A — mark it won and convert" });
      expect((await db.query<Row>(`select value::float as v from public.crm_opportunity_pricing where opportunity_id = '${O1}'`))[0].v).toBe(12000);
      const n = await db.query<Row>("select user_id, title, body from public.notifications where type = 'quote_response'");
      expect(n).toEqual([{ user_id: USERS.admin, title: "The client accepted QUO-8301 rev A", body: "CCTV upgrade 40 cameras · Jo Client · Base + Extra storage" }]);
      expect(await count(db, "select 1 from public.quote_events where kind = 'client_accepted'")).toBe(1);
      expect((await db.query<Row>("select actor_name, action from public.audit_log where entity = 'quote' and action = 'accepted'"))[0]).toEqual({ actor_name: "Client · Jo Client", action: "accepted" });
      // Nobody (not even an administrator) marks a quote answered by hand, and an accepted quote gets no new revision.
      expect(await db.fails("update public.quotes set client_response = null where number = 8301")).toMatch(/Only the client/);
      await db.query("set local role authenticated");
      await db.query(claims(USERS.admin));
      await db.fails("update public.quotes set client_response = null where number = 8301");
      expect((await db.query<Row>("select client_response from public.quotes where number = 8301"))[0].client_response).toBe("accepted");
      expect(await db.fails("select public.quote_new_revision((select id from public.quotes where number = 8301), null)")).toMatch(/was accepted by the client/);
      // Staff read it: amounts with pricing.view; evidence for people who may change the quote.
      const mine = (await db.query<Row>("select public.quote_responses_for((select id from public.quotes where number = 8301)) as r"))[0].r as Row[];
      expect(mine[0]).toMatchObject({ kind: "accepted", sell_excl: 12000, ip: "10.0.0.2" });
      await db.query(claims(USERS.manager));
      const theirs = (await db.query<Row>("select public.quote_responses_for((select id from public.quotes where number = 8301)) as r"))[0].r as Row[];
      expect(theirs[0]).toMatchObject({ kind: "accepted", name: "Jo Client" });
      expect(JSON.stringify(theirs)).not.toMatch(/sell_|vat_total|12000|"ip"|user_agent/);
      await db.query(claims(TO));
      expect((await db.query<Row>("select public.quote_responses_for((select id from public.quotes where number = 8301)) as r"))[0].r).toEqual([]);
      await db.query(claims(USERS.tech1));
      expect((await db.query<Row>("select public.quote_responses_for((select id from public.quotes where number = 8301)) as r"))[0].r).toEqual([]);
    });
  });

  it("ask for changes, then accept; decline is final; withdrawn, expired and replaced links can't be answered", async () => {
    await withSetup(sent, USERS.admin, async (db) => {
      await asServer(db);
      expect(await confirm(db, await start(db, "changes_requested", "{0}", "'Four more cameras please'"))).toMatchObject({ ok: true, kind: "changes_requested" });
      await db.query("reset role");
      expect((await db.query<Row>(`select stage, next_action from public.crm_opportunities where id = '${O1}'`))[0]).toEqual({ stage: "negotiation", next_action: "Client asked for changes to QUO-8301 rev A — make a new revision" });
      expect((await db.query<Row>("select body from public.notifications where type = 'quote_response'"))[0].body).toBe("CCTV upgrade 40 cameras · Jo Client · Four more cameras please");
      expect(((await opened(db)).respond as Row)).toMatchObject({ open: true, last: { kind: "changes_requested", message: "Four more cameras please" } });
      await asServer(db);
      expect(await confirm(db, await start(db, "declined", "{}", "'Too expensive'"))).toMatchObject({ ok: true, kind: "declined" });
      await db.query("reset role");
      expect(((await opened(db)).respond as Row)).toMatchObject({ open: false, why: "This quotation was already answered", last: { kind: "declined" } });
      expect((await db.query<Row>(`select next_action from public.crm_opportunities where id = '${O1}'`))[0].next_action).toBe("Client declined QUO-8301 rev A — ask why, revise or mark it lost");
    });
    // A newer revision sent: the old link can't be answered (and the quote's answer is cleared).
    await withSetup(sent, USERS.admin, async (db) => {
      await db.query("reset role");
      const oldToken = (await db.query<Row>(`select ${token} as t`))[0].t as string;
      await db.query("set local role authenticated");
      await db.query(claims(USERS.admin));
      await db.query(`select public.quote_new_revision((select id from public.quotes where number = 8301), 'More cameras')`);
      await db.query(`do $$ declare p jsonb; r uuid := (select current_revision_id from public.quotes where number = 8301); begin
        p := public.quote_send_prepare(r);
        perform public.quote_send_commit(r, p ->> 'hash', (p ->> 'quote_id') || '/sent/B.pdf', repeat('b', 64), 1000, 'email', 'Jo', 'jo@acme.test', 'Hello', null);
      end $$;`);
      await asServer(db);
      expect(await db.fails(`select public.quote_response_start('${oldToken}', 'accepted', '{0}', 'Jo Client', 0)`)).toMatch(/newer version/);
    });
    // Expired, or withdrawn (the link then says so, without prices).
    await withSetup(`${sent} set local session_replication_role = replica;
      update public.quote_revisions set valid_until = current_date - 1 where id = (select sent_revision_id from public.quotes where number = 8301);
      set local session_replication_role = origin;`, USERS.admin, async (db) => {
      await asServer(db);
      expect(await db.fails(`select public.quote_response_start(${token}, 'accepted', '{0}', 'Jo Client', 0)`)).toMatch(/expired/);
    });
    await withSetup(`${sent} ${claims(USERS.admin)} select public.quote_set_status((select id from public.quotes where number = 8301), 'withdrawn', null);`, USERS.admin, async (db) => {
      await db.query("reset role");
      const o = await opened(db);
      expect(o).toEqual({ withdrawn: true, ref: "QUO-8301", rev: "A", title: "CCTV upgrade 40 cameras" });
      await asServer(db);
      expect(await db.fails(`select public.quote_response_start(${token}, 'accepted', '{0}', 'Jo Client', 0)`)).toMatch(/withdrawn/);
    });
  });
});

// ---------------------------------------------------------------------------
describe("Quotes, step 4: win, convert, milestones and variations (0083)", () => {
  type Row = Record<string, unknown>;
  type Q = { query: <T = Row>(s: string, p?: unknown[]) => Promise<T[]>; fails: (s: string, p?: unknown[]) => Promise<string | null> };
  const TO = "00000000-0000-4000-8000-0000000000e1";
  const ACME = "83000000-0000-4000-8000-0000000000a1";
  const O1 = "83000000-0000-4000-8000-000000000001";
  const O2 = "83000000-0000-4000-8000-000000000002";
  const claims = (u: string) => `select set_config('request.jwt.claims', '{"sub":"${u}","role":"authenticated"}', true);`;
  const grant = (u: string, perm: string) =>
    `insert into public.access_grants (user_id, permission, scope_type, scope_id, reason) values ('${u}', '${perm}', 'category', 'cctv', 'Quotes 4');`;
  const Q1 = `(select id from public.quotes where number = 8401)`;
  const tokenOf = (n: number) =>
    `(select l.token from public.quote_links l join public.quotes q on q.id = l.quote_id where q.number = ${n} and l.revoked_at is null order by l.created_at desc limit 1)`;
  // Build, then send by email: a base (40 cameras) and an add-on (4 disks), 3 milestones splitting 100 %.
  const build = (n: number, extra = true) => `
    do $$ declare r uuid; s uuid; o1 uuid; o2 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); begin
      select q.current_revision_id into r from public.quotes q where q.number = ${n};
      select id, option_id into s, o1 from public.quote_sections where revision_id = r;
      perform public.quote_save(r, 1, jsonb_build_object(
        'options', jsonb_build_array(jsonb_build_object('id', o1, 'label', 'Base', 'kind', 'base', 'position', 0)${extra ? ", jsonb_build_object('id', o2, 'label', 'Extra storage', 'kind', 'optional', 'position', 1)" : ""}),
        'sections', jsonb_build_array(jsonb_build_object('id', s, 'option_id', o1, 'title', 'Cameras', 'position', 0)${extra ? ", jsonb_build_object('id', s2, 'option_id', o2, 'title', 'Storage', 'position', 0)" : ""}),
        'lines', jsonb_build_array(
          jsonb_build_object('id', gen_random_uuid(), 'section_id', s, 'position', 0, 'kind', 'material', 'description', 'Camera 4MP', 'qty', ${extra ? 40 : 4}, 'unit', 'pcs',
                             'unit_sell', 250, 'unit_cost', 180, 'supplier', 'Hikvision'),
          jsonb_build_object('id', gen_random_uuid(), 'section_id', s, 'position', 1, 'kind', 'labour', 'description', 'Installation', 'qty', 10, 'unit', 'h',
                             'unit_sell', 0, 'unit_cost', 0)${extra ? ", jsonb_build_object('id', gen_random_uuid(), 'section_id', s2, 'position', 0, 'kind', 'material', 'description', 'Disk 16 TB', 'qty', 4, 'unit', 'pcs', 'unit_sell', 500, 'unit_cost', 300)" : ""}),
        'milestones', jsonb_build_array(
          jsonb_build_object('id', gen_random_uuid(), 'position', 0, 'label', 'Deposit', 'pct', 33.33, 'trigger', 'on_acceptance'),
          jsonb_build_object('id', gen_random_uuid(), 'position', 1, 'label', 'Delivery', 'pct', 33.33, 'trigger', 'on_date', 'due_date', '2027-01-01'),
          jsonb_build_object('id', gen_random_uuid(), 'position', 2, 'label', 'Completion', 'pct', 33.34, 'trigger', 'on_completion'))));
    end $$;
    do $$ declare p jsonb; r uuid := (select current_revision_id from public.quotes where number = ${n}); begin
      p := public.quote_send_prepare(r);
      perform public.quote_send_commit(r, p ->> 'hash', (p ->> 'quote_id') || '/sent/' || r || '.pdf', repeat('a', 64), 1000, 'email', 'Jo', 'jo@acme.test', 'Hello', current_date + 3);
    end $$;`;
  const world = `
    insert into auth.users (id, email, raw_user_meta_data) values ('${TO}', 'tara@specialist.test', '{"full_name":"Tara Tender"}');
    update public.profiles set status = 'active', account_kind = 'tender_only' where id = '${TO}';
    insert into public.as_customers (id, name, address, created_by) values ('${ACME}', 'Acme Hotels', 'Sliema', '${USERS.admin}');
    insert into public.crm_opportunities (id, number, title, category_id, customer_id, owner_id, stage, created_by) values
      ('${O1}', 8401, 'CCTV upgrade 40 cameras', 'cctv', '${ACME}', '${USERS.admin}', 'enquiry', '${USERS.admin}'),
      ('${O2}', 8402, 'Access control', 'cctv', '${ACME}', '${USERS.admin}', 'enquiry', '${USERS.admin}');
    select setval('public.quote_number_seq', 8400, true);
    update public.company_settings set registered_name = 'Test Company Ltd', vat_number = 'MT-TEST', address = 'Test address', details_confirmed_at = now(), vat_signed_off_at = now();
    update public.company_settings set sending_enabled = true;
    ${claims(USERS.admin)}
    select public.quote_create('${O1}');
    ${build(8401)}
    select public.quote_create('${O1}', 'Second try');
    ${build(8402, false)}
    select public.quote_create('${O2}');
    ${build(8403, false)}
    ${grant(USERS.manager, "opportunity.view")}`;
  const asServer = async (db: Q) => {
    await db.query("reset role");
    await db.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
    await db.query("set local role service_role");
  };
  const as = async (db: Q, u: string) => {
    await db.query("reset role");
    await db.query(claims(u));
    await db.query("set local role authenticated");
  };
  const accept = async (db: Q, n: number, options: string) => {
    await asServer(db);
    const s = (await db.query<Row>(`select public.quote_response_start(${tokenOf(n)}, 'accepted', '${options}', 'Jo Client', 0, null, '10.0.0.1', 'Test') as s`))[0].s as Row;
    const c = (await db.query<Row>(`select public.quote_response_confirm(${tokenOf(n)}, '${s.code_id}', '${s.code}', '10.0.0.2', 'Test') as c`))[0].c as Row;
    expect(c).toMatchObject({ ok: true });
  };
  const linkOpen = async (db: Q, n: number) => {
    await db.query("reset role");
    const tok = (await db.query<Row>(`select ${tokenOf(n)} as t`))[0].t;
    await db.query("set local role anon");
    return (await db.query<Row>("select public.quote_link_open($1, false) as o", [tok]))[0].o as Row;
  };
  const contract = async (db: Q, n = 8401) =>
    (await db.query<Row>(`select public.quote_contract_for((select id from public.quotes where number = ${n})) as c`))[0].c as Row & {
      milestones: Row[];
      variations: Row[];
      drafts: Row[];
      money?: { original: Row; current: Row };
      rights: Row;
    };
  const materials = `(select array_agg(l.id order by l.position) from public.quote_lines l join public.quotes q on q.sent_revision_id = l.revision_id where q.number = 8401 and l.kind = 'material')`;

  it("confirm win & convert: only an accepted quote, with a reason, by people who may change it — once; the project gets a draft without money", async () => {
    await withSetup(world, USERS.admin, async (db) => {
      expect(await db.fails(`select public.quote_win_convert(${Q1}, 'price')`)).toMatch(/Only a quote the client accepted/);
      await accept(db, 8401, "{0,1}");
      // Not the people who can't change it.
      for (const u of [USERS.manager, USERS.tech1, TO]) {
        await as(db, u);
        expect(await db.fails(`select public.quote_win_convert(${Q1}, 'price')`), u).toMatch(/can't confirm the win|doesn't exist/);
        expect(await db.fails(`select public.quote_contract_make(${Q1}, 'price')`), u).toMatch(/can't confirm the win|doesn't exist/);
      }
      await as(db, USERS.admin);
      expect(await db.fails(`select public.quote_win_convert(${Q1}, null)`)).toMatch(/Choose why we won/);
      expect(await db.fails(`select public.quote_win_convert(${Q1}, 'price', null, null, '{"name":"X"}'::jsonb, null, '${PROJECTS.valletta}')`)).toMatch(/not both/);
      const r = (await db.query<Row>(
        `select public.quote_win_convert(${Q1}, 'relationship', 'Signed order', '{"name":"Main building"}'::jsonb, null, null, '${PROJECTS.valletta}',
           '{"title":"CCTV service","every_months":12}'::jsonb, ${materials}) as r`,
      ))[0].r as Row;
      expect(r).toMatchObject({ project_id: PROJECTS.valletta, customer_id: ACME });
      expect(r.maint_plan_id).toBeTruthy();
      expect(r.draft_id).toBeTruthy();
      expect((await db.query<Row>(`select stage, outcome_reason, outcome_note, project_id, site_id is not null as site, converted_at is not null as conv from public.crm_opportunities where id = '${O1}'`))[0])
        .toEqual({ stage: "won", outcome_reason: "relationship", outcome_note: "Signed order", project_id: PROJECTS.valletta, site: true, conv: true });
      expect((await db.query<Row>(`select value from public.crm_opportunity_pricing where opportunity_id = '${O1}'`))[0].value).toBe("12000.00");
      expect((await db.query<Row>(`select every_unit, every_count, project_id from public.as_maint_plans where id = '${r.maint_plan_id}'`))[0])
        .toEqual({ every_unit: "months", every_count: 12, project_id: PROJECTS.valletta });
      // Once.
      expect(await db.fails(`select public.quote_win_convert(${Q1}, 'price')`)).toMatch(/already converted/);
      expect(await db.fails(`select public.quote_contract_finish('${(await contract(db)).id}', ${materials})`)).toMatch(/already put in a draft/);
      // Another quote of the same opportunity can't be won too, and its link stops taking answers.
      expect(await linkOpen(db, 8402)).toMatchObject({ respond: { open: false, why: "This quotation is no longer open — please contact us" } });
      await asServer(db);
      expect(await db.fails(`select public.quote_response_start(${tokenOf(8402)}, 'accepted', '{0}', 'Jo Client', 0)`)).toMatch(/no longer open/);
      // Nobody reads the tables directly.
      await as(db, USERS.admin);
      for (const t of ["quote_contracts", "quote_contract_changes", "quote_contract_milestones", "quote_material_drafts"]) {
        expect(await db.fails(`select 1 from public.${t}`), t).toMatch(/permission denied/);
      }
      // The draft: names and quantities of the accepted options' materials — no labour, prices, costs or suppliers.
      await as(db, USERS.tech1);
      const drafts = (await db.query<Row>(`select public.project_material_drafts('${PROJECTS.valletta}') as d`))[0].d as Row[];
      expect(drafts).toHaveLength(1);
      expect(drafts[0].items).toEqual([
        { name: "Camera 4MP", quantity: 40, unit: "pcs" },
        { name: "Disk 16 TB", quantity: 4, unit: "pcs" },
      ]);
      expect(JSON.stringify(drafts)).not.toMatch(/250|180|500|300|Hikvision|cost|sell|price/i);
      expect((await db.query<Row>(`select public.quote_contract_for(${Q1}) as c`))[0].c).toBeNull();
      await db.query(`select public.material_draft_close('${r.draft_id}')`);
      expect((await db.query<Row>(`select public.project_material_drafts('${PROJECTS.valletta}') as d`))[0].d).toEqual([]);
      await as(db, USERS.tech2);
      expect((await db.query<Row>(`select public.project_material_drafts('${PROJECTS.valletta}') as d`))[0].d).toEqual([]);
      expect(await db.fails(`select public.material_draft_close('${r.draft_id}')`)).toMatch(/doesn't exist/);
      // A manager who sees the opportunity but not prices: the contract without amounts, and no changes.
      await as(db, USERS.manager);
      const c = await contract(db);
      expect(c).toMatchObject({ ref: "QUO-8401", rev: "A", options: ["Base", "Extra storage"], rights: { manage: false, export: false } });
      expect(c.money).toBeUndefined();
      expect(JSON.stringify(c)).not.toMatch(/"excl"|"incl"|"vat"|12000|14160/);
      await as(db, TO);
      expect((await db.query<Row>(`select public.quote_contract_for(${Q1}) as c`))[0].c).toBeNull();
      expect((await db.query<Row>(`select public.project_material_drafts('${PROJECTS.valletta}') as d`))[0].d).toEqual([]);
    });
  });

  it("milestones: the accepted total split to the cent; Ready / Invoiced need the rights and an invoice number; export needs prices and is recorded", async () => {
    await withSetup(world, USERS.admin, async (db) => {
      await accept(db, 8401, "{0,1}");
      await as(db, USERS.admin);
      await db.query(`select public.quote_win_convert(${Q1}, 'price', null, null, null, null, '${PROJECTS.valletta}')`);
      const c = await contract(db);
      expect(c.money).toEqual({ original: { excl: 12000, vat: 2160, incl: 14160 }, current: { excl: 12000, vat: 2160, incl: 14160 } });
      expect(c.milestones.map((m) => [m.label, m.pct, m.excl, m.incl, m.status, m.due ?? false])).toEqual([
        ["Deposit", 33.33, 3999.6, 4719.53, "ready", false],
        ["Delivery", 33.33, 3999.6, 4719.53, "pending", true],
        ["Completion", 33.34, 4000.8, 4720.94, "pending", false],
      ]);
      const [m1, m2] = c.milestones.map((m) => String(m.id));
      expect(await db.fails(`select public.quote_milestone_set('${m1}', 'invoiced')`)).toMatch(/invoice number/);
      expect(await db.fails(`select public.quote_milestone_set('${m1}', 'paid')`)).toMatch(/Choose/);
      await db.query(`select public.quote_milestone_set('${m1}', 'invoiced', 'INV-0042')`);
      await db.query(`select public.quote_milestone_set('${m2}', 'ready')`);
      expect((await contract(db)).milestones.map((m) => [m.status, m.invoice_ref ?? null])).toEqual([["invoiced", "INV-0042"], ["ready", null], ["pending", null]]);
      expect(await db.query<Row>(`select kind, detail ->> 'to' as to from public.quote_events where kind = 'milestone' order by created_at`)).toEqual([
        { kind: "milestone", to: "invoiced" },
        { kind: "milestone", to: "ready" },
      ]);
      const rows = (await db.query<Row>(`select public.quote_milestones_export('${c.id}') as r`))[0].r as Row[];
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject({ quote: "QUO-8401", client: "Acme Hotels", milestone: "Deposit", status: "invoiced", invoice_ref: "INV-0042", excl: 3999.6 });
      expect(JSON.stringify(rows)).not.toMatch(/cost|Hikvision|margin/i);
      expect(await db.query<Row>("select action, entity from public.audit_log where entity = 'quote milestones'")).toEqual([{ action: "exported", entity: "quote milestones" }]);
      // Without prices, or without the right to change it: refused.
      await as(db, USERS.manager);
      expect(await db.fails(`select public.quote_milestone_set('${m2}', 'pending')`)).toMatch(/can't change milestones/);
      expect(await db.fails(`select public.quote_milestones_export('${c.id}')`)).toMatch(/can't export/);
      await as(db, USERS.tech1);
      expect(await db.fails(`select public.quote_milestone_set('${m2}', 'pending')`)).toMatch(/doesn't exist/);
      expect(await db.fails(`select public.quote_milestones_export('${c.id}')`)).toMatch(/doesn't exist/);
      // What was agreed can't be changed or deleted.
      await db.query("reset role");
      expect(await db.fails(`update public.quote_contracts set sell_excl = 1 where id = '${c.id}'`)).toMatch(/can't be changed/);
      expect(await db.fails(`delete from public.quote_contracts where id = '${c.id}'`)).toMatch(/can't be deleted/);
    });
  });

  it("variations: VO-1 goes through the usual quote steps; accepted adds to the contract and the opportunity; a lost opportunity stops answers", async () => {
    await withSetup(world, USERS.admin, async (db) => {
      await accept(db, 8401, "{0}");
      await as(db, USERS.admin);
      expect(await db.fails(`select public.quote_variation_create(${Q1})`)).toMatch(/Confirm the win first/);
      await db.query(`select public.quote_win_convert(${Q1}, 'price', null, null, null, null, '${PROJECTS.valletta}')`);
      expect((await contract(db)).money?.current).toEqual({ excl: 10000, vat: 1800, incl: 11800 });
      // New quotes on a won opportunity are variations.
      expect(await db.fails(`select public.quote_create('${O1}')`)).toMatch(/closed/);
      await as(db, USERS.manager);
      expect(await db.fails(`select public.quote_variation_create(${Q1})`)).toMatch(/can't add a variation/);
      await as(db, USERS.admin);
      const vo = (await db.query<Row>(`select public.quote_variation_create(${Q1}) as v`))[0].v as string;
      expect((await db.query<Row>(`select number, title, variation_no, opportunity_id, customer_id from public.quotes where id = '${vo}'`))[0])
        .toEqual({ number: 8404, title: "VO-1 to QUO-8401: CCTV upgrade 40 cameras", variation_no: 1, opportunity_id: O1, customer_id: ACME });
      // The variation is built and sent like any quote.
      await db.query("reset role");
      await db.query(build(8404, false));
      await db.query(claims(USERS.admin));
      await accept(db, 8404, "{0}");
      await as(db, USERS.admin);
      const c = await contract(db);
      expect(c.money?.current).toEqual({ excl: 11000, vat: 1980, incl: 12980 });
      expect(c.variations).toEqual([{ quote_id: vo, vo: "VO-1", ref: "QUO-8404", title: "VO-1 to QUO-8401: CCTV upgrade 40 cameras", status: "sent", sent: true, answer: "accepted", excl: 1000 }]);
      expect(c.milestones.map((m) => m.label)).toEqual(["Deposit", "Delivery", "Completion", "VO-1 · Deposit", "VO-1 · Delivery", "VO-1 · Completion"]);
      expect((await db.query<Row>(`select value from public.crm_opportunity_pricing where opportunity_id = '${O1}'`))[0].value).toBe("11000.00");
      expect((await db.query<Row>(`select next_action from public.crm_opportunities where id = '${O1}'`))[0].next_action).toBe("Client accepted VO-1 (QUO-8404) — plan the extra work");
      // The variation's own contract view is the original's.
      expect((await contract(db, 8404)).id).toBe(c.id);
      // VO-2: the client declines — nothing added.
      const vo2 = (await db.query<Row>(`select public.quote_variation_create(${Q1}) as v`))[0].v as string;
      await db.query("reset role");
      await db.query(build((await db.query<Row>(`select number from public.quotes where id = '${vo2}'`))[0].number as number, false));
      await asServer(db);
      const n2 = (await db.query<Row>(`select number from public.quotes where id = '${vo2}'`))[0].number as number;
      const s = (await db.query<Row>(`select public.quote_response_start(${tokenOf(n2)}, 'declined', '{}', 'Jo Client', 0, 'Not now') as s`))[0].s as Row;
      await db.query(`select public.quote_response_confirm(${tokenOf(n2)}, '${s.code_id}', '${s.code}')`);
      await as(db, USERS.admin);
      expect((await contract(db)).money?.current).toEqual({ excl: 11000, vat: 1980, incl: 12980 });
      expect((await db.query<Row>(`select next_action from public.crm_opportunities where id = '${O1}'`))[0].next_action).toMatch(/^Client declined VO-2/);
      // Marked lost: its quote's link stops taking answers and the history says so.
      await db.query(`update public.crm_opportunities set stage = 'lost', outcome_reason = 'price' where id = '${O2}'`);
      expect((await db.query<Row>(`select count(*)::int as n from public.quote_events e join public.quotes q on q.id = e.quote_id where q.number = 8403 and e.kind = 'closed'`))[0].n).toBe(1);
      expect(await linkOpen(db, 8403)).toMatchObject({ respond: { open: false, why: "This quotation is no longer open — please contact us" } });
      // Reopened: answers again.
      await as(db, USERS.admin);
      await db.query(`update public.crm_opportunities set stage = 'quote' where id = '${O2}'`);
      expect(await linkOpen(db, 8403)).toMatchObject({ respond: { open: true } });
    });
  });
});
