-- =====================================================================
-- 0060 · Nudge on task comments, "Waiting for a reply", automatic reminders
--   • On your own comment that nobody has answered yet, tap Nudge: the people
--     you @tagged (or, if you tagged nobody, the people the task is given to)
--     get "<you> is waiting for your reply on …". At most once a day.
--   • When you post, choose "Remind them if there's no reply in 1 day / 2 days
--     / 1 week": the reminder job (every ~15 minutes) nudges them once for you.
--   • Home → "Waiting for a reply": your comments nobody has answered yet
--     (ones that tag someone, or with a nudge or reminder), last 30 days.
--   A later comment on the same task by anyone else counts as the reply.
--   Works on project tasks and General tasks.
-- Needs 0026 (General tasks), 0052 (@mentions) and 0055 (managers-only tasks).
-- =====================================================================

create table public.comment_followups (
  id                 uuid primary key default gen_random_uuid(),
  task_comment_id    uuid unique references public.comments (id) on delete cascade,
  general_comment_id uuid unique references public.general_task_comments (id) on delete cascade,
  author_id          uuid not null references public.profiles (id) on delete cascade,
  remind_at          timestamptz,           -- automatic nudge if still no reply by then
  auto_sent_at       timestamptz,           -- when the automatic nudge went (or was dropped: answered / task done)
  nudged_at          timestamptz,           -- last nudge by hand
  nudge_count        smallint not null default 0,
  done_at            timestamptz,           -- "Stop waiting" (off the Home card)
  created_at         timestamptz not null default now(),
  check ((task_comment_id is null) <> (general_comment_id is null))
);
create index comment_followups_due_idx on public.comment_followups (remind_at) where auto_sent_at is null and done_at is null;
create index comment_followups_author_idx on public.comment_followups (author_id);

alter table public.comment_followups enable row level security;
revoke all on public.comment_followups from public, anon, authenticated;
grant select on public.comment_followups to authenticated;
grant all on public.comment_followups to service_role;
-- Whoever can see the comment sees that it was nudged. Changes only through the functions below.
create policy "comment followups: read with the comment" on public.comment_followups
  for select to authenticated using (
    (task_comment_id is not null and exists (select 1 from public.comments c where c.id = task_comment_id))
    or (general_comment_id is not null and exists (select 1 from public.general_task_comments c where c.id = general_comment_id))
  );

-- One comment, from either kind of task.
create or replace function app.comment_ctx(p_comment uuid)
returns table (
  kind text, task_id uuid, project_id uuid, project_name text, task_title text,
  author_id uuid, body text, created_at timestamptz, mentions uuid[], task_done boolean, link text
)
language sql stable security definer
set search_path = ''
as $$
  select 'task', t.id, t.project_id, p.name, t.title, c.author_id, c.body, c.created_at, coalesce(c.mentions, '{}'),
         t.completed_at is not null, '/projects/' || t.project_id || '/board?task=' || t.id
  from public.comments c join public.tasks t on t.id = c.task_id join public.projects p on p.id = t.project_id
  where c.id = p_comment
  union all
  select 'general', g.id, null, null, g.title, c.author_id, c.body, c.created_at, coalesce(c.mentions, '{}'),
         g.status = 'done' or g.completed_at is not null, '/my-tasks?general=' || g.id
  from public.general_task_comments c join public.general_tasks g on g.id = c.task_id
  where c.id = p_comment
$$;

-- Answered: someone else commented on the same task afterwards.
create or replace function app.comment_answered(p_comment uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.comments c join public.comments r on r.task_id = c.task_id
    where c.id = p_comment and r.created_at > c.created_at and r.author_id is distinct from c.author_id
  ) or exists (
    select 1 from public.general_task_comments c join public.general_task_comments r on r.task_id = c.task_id
    where c.id = p_comment and r.created_at > c.created_at and r.author_id is not null and r.author_id is distinct from c.author_id
  )
$$;

-- Who a nudge goes to: the people tagged (who can open the task), else the people the task is given to.
create or replace function app.comment_nudge_people(p_comment uuid)
returns setof uuid
language plpgsql stable security definer
set search_path = ''
as $$
declare
  x record;
  found_any boolean := false;
  u uuid;
begin
  select * into x from app.comment_ctx(p_comment);
  if x.task_id is null then return; end if;
  for u in
    select distinct m from unnest(x.mentions) m
    where m is distinct from x.author_id
      and case when x.kind = 'task' then m in (select app.project_people(x.project_id)) else m in (select app.general_task_people(x.task_id)) end
  loop
    found_any := true;
    return next u;
  end loop;
  if found_any then return; end if;
  if x.kind = 'task' then
    return query select a.user_id from public.task_assignees a where a.task_id = x.task_id and a.user_id is distinct from x.author_id;
  else
    return query
      select a.user_id from public.general_task_assignees a where a.task_id = x.task_id and a.user_id is distinct from x.author_id
      union
      select g.created_by from public.general_tasks g where g.id = x.task_id and g.created_by is not null and g.created_by is distinct from x.author_id;
  end if;
end;
$$;

-- The follow-up row for a comment (made when first needed).
create or replace function app.comment_followup(p_comment uuid)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  x record;
  fid uuid;
begin
  select * into x from app.comment_ctx(p_comment);
  if x.task_id is null or x.author_id is null then return null; end if;
  insert into public.comment_followups (task_comment_id, general_comment_id, author_id)
  values (case when x.kind = 'task' then p_comment end, case when x.kind = 'general' then p_comment end, x.author_id)
  on conflict do nothing;
  select id into fid from public.comment_followups where task_comment_id = p_comment or general_comment_id = p_comment;
  return fid;
end;
$$;

-- Send the nudge (by hand or automatic) and record it. Returns how many people were told.
create or replace function app.comment_nudge_send(p_comment uuid, p_auto boolean)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  x record;
  u uuid;
  n integer := 0;
  who text;
  excerpt text;
  fid uuid;
begin
  select * into x from app.comment_ctx(p_comment);
  if x.task_id is null or x.author_id is null then return 0; end if;
  who := app.person_name(x.author_id);
  excerpt := case when x.body = '📎' then 'A file' else left(x.body, 200) end;
  for u in select * from app.comment_nudge_people(p_comment) loop
    perform app.notify(u, 'comment.nudge',
      who || case when p_auto then ' is still waiting for your reply on “' else ' is waiting for your reply on “' end || x.task_title || '”',
      excerpt, x.link, x.project_id, case when x.kind = 'task' then x.task_id end, x.author_id);
    n := n + 1;
  end loop;
  fid := app.comment_followup(p_comment);
  update public.comment_followups
     set nudged_at = case when p_auto then nudged_at else now() end,
         nudge_count = nudge_count + case when p_auto then 0 else 1 end,
         auto_sent_at = case when p_auto then now() else auto_sent_at end
   where id = fid;
  return n;
end;
$$;

-- Checks shared by the actions below: it's your comment, you can still open the task. Returns when it was written.
create or replace function app.comment_mine(p_comment uuid)
returns timestamptz
language plpgsql stable security definer
set search_path = ''
as $$
declare
  x record;
begin
  select * into x from app.comment_ctx(p_comment);
  if x.task_id is null
     or not (case when x.kind = 'task' then app.can_see_task(x.task_id) else app.can_see_general_task(x.task_id) end) then
    raise exception 'Comment not found' using errcode = 'P0002';
  end if;
  if x.author_id is distinct from auth.uid() then
    raise exception 'You can only nudge about your own comments' using errcode = '42501';
  end if;
  return x.created_at;
end;
$$;

-- Nudge by hand. Returns how many people were told.
create or replace function public.comment_nudge(p_comment uuid)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  f public.comment_followups%rowtype;
  fid uuid;
begin
  perform app.comment_mine(p_comment);
  if app.comment_answered(p_comment) then
    raise exception 'Someone has already replied' using errcode = '22023';
  end if;
  select * into f from public.comment_followups where task_comment_id = p_comment or general_comment_id = p_comment;
  if greatest(f.nudged_at, f.auto_sent_at) > now() - interval '20 hours' then
    raise exception 'You already nudged about this today — try again tomorrow' using errcode = '22023';
  end if;
  if not exists (select 1 from app.comment_nudge_people(p_comment)) then
    raise exception 'Nobody to nudge — tag someone with @ in the comment, or give the task to someone' using errcode = '22023';
  end if;
  fid := app.comment_followup(p_comment);
  update public.comment_followups set done_at = null where id = fid;
  return app.comment_nudge_send(p_comment, false);
end;
$$;

-- "Remind them if there's no reply in N days" (null or 0 = no reminder).
create or replace function public.comment_set_reminder(p_comment uuid, p_days integer)
returns timestamptz
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  written timestamptz;
  due timestamptz;
  fid uuid;
begin
  written := app.comment_mine(p_comment);
  if p_days is not null and p_days not between 0 and 30 then
    raise exception 'Choose between 1 and 30 days' using errcode = '22023';
  end if;
  due := case when coalesce(p_days, 0) > 0 then written + make_interval(days => p_days) end;
  fid := app.comment_followup(p_comment);
  update public.comment_followups
     set remind_at = due, auto_sent_at = null, done_at = null
   where id = fid;
  return due;
end;
$$;

-- "Stop waiting": off the Home card, and no automatic reminder.
create or replace function public.comment_stop_waiting(p_comment uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  fid uuid;
begin
  perform app.comment_mine(p_comment);
  fid := app.comment_followup(p_comment);
  update public.comment_followups set done_at = now() where id = fid;
end;
$$;

-- Home → "Waiting for a reply": my unanswered comments from the last 30 days
-- that tag someone or have a nudge or reminder, on tasks that aren't done.
create or replace function public.my_waiting_comments()
returns table (
  comment_id uuid, kind text, task_id uuid, task_title text, project_id uuid, project_name text,
  body text, created_at timestamptz, link text, people text,
  nudged_at timestamptz, nudge_count smallint, remind_at timestamptz, auto_sent_at timestamptz
)
language sql stable security definer
set search_path = ''
as $$
  with mine as (
    select c.id from public.comments c
    where c.author_id = auth.uid() and c.created_at > now() - interval '30 days' and app.can_see_task(c.task_id)
    union all
    select c.id from public.general_task_comments c
    where c.author_id = auth.uid() and c.created_at > now() - interval '30 days' and app.can_see_general_task(c.task_id)
  )
  select m.id, x.kind, x.task_id, x.task_title, x.project_id, x.project_name, x.body, x.created_at, x.link,
         (select string_agg(app.person_name(u), ', ' order by app.person_name(u)) from app.comment_nudge_people(m.id) u),
         f.nudged_at, coalesce(f.nudge_count, 0)::smallint, f.remind_at, f.auto_sent_at
  from mine m
  cross join lateral app.comment_ctx(m.id) x
  left join public.comment_followups f on f.task_comment_id = m.id or f.general_comment_id = m.id
  where app.is_active()
    and not x.task_done
    and f.done_at is null
    and (cardinality(x.mentions) > 0 or f.remind_at is not null or f.nudge_count > 0)
    and not app.comment_answered(m.id)
  order by x.created_at
  limit 50
$$;

-- Reminder job (every ~15 minutes): the automatic nudges that are due. Server only.
create or replace function public.queue_comment_reminders()
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  f public.comment_followups%rowtype;
  cid uuid;
  x record;
  n integer := 0;
begin
  for f in
    select * from public.comment_followups
    where remind_at <= now() and auto_sent_at is null and done_at is null
    order by remind_at
    limit 200
    for update skip locked
  loop
    cid := coalesce(f.task_comment_id, f.general_comment_id);
    select * into x from app.comment_ctx(cid);
    if x.task_id is null or x.task_done or app.comment_answered(cid) then
      update public.comment_followups set auto_sent_at = now() where id = f.id; -- not needed any more
      continue;
    end if;
    if app.comment_nudge_send(cid, true) > 0 then n := n + 1; end if;
  end loop;
  return n;
end;
$$;

revoke all on function app.comment_ctx(uuid), app.comment_answered(uuid), app.comment_nudge_people(uuid),
  app.comment_followup(uuid), app.comment_nudge_send(uuid, boolean), app.comment_mine(uuid) from public, anon, authenticated;
revoke all on function public.comment_nudge(uuid), public.comment_set_reminder(uuid, integer),
  public.comment_stop_waiting(uuid), public.my_waiting_comments() from public, anon;
grant execute on function public.comment_nudge(uuid), public.comment_set_reminder(uuid, integer),
  public.comment_stop_waiting(uuid), public.my_waiting_comments() to authenticated;
revoke all on function public.queue_comment_reminders() from public, anon, authenticated;
grant execute on function public.queue_comment_reminders() to service_role;
