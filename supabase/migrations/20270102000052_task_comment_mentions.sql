-- =====================================================================
-- 0052 · @mentions in task comments (project tasks and General tasks)
--   Type @ in a comment to tag someone. They're notified with a link to the
--   task, even if they aren't assigned to it. Only people who can open the
--   task can be tagged: a project's members and the administrators; for a
--   General task, its creator, the people it's given to and the administrators.
-- Needs 0026 (General tasks) and 0038 (app.project_people).
-- =====================================================================

alter table public.comments
  add column if not exists mentions uuid[] not null default '{}' check (cardinality(mentions) <= 50);
alter table public.general_task_comments
  add column if not exists mentions uuid[] not null default '{}' check (cardinality(mentions) <= 50);

-- People who can be tagged on a project task (only for people who can see it).
create or replace function public.task_comment_people(p_task uuid)
returns table (user_id uuid, first_name text, last_name text, email text)
language sql stable security definer
set search_path = ''
as $$
  select pr.id, pr.first_name, pr.last_name, pr.email::text
  from public.tasks t
  join lateral app.project_people(t.project_id) x on true
  join public.profiles pr on pr.id = x
  where t.id = p_task and app.can_view_project(t.project_id)
  order by pr.first_name, pr.last_name
$$;

-- People who can open a General task.
create or replace function app.general_task_people(p_task uuid)
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select t.created_by from public.general_tasks t join public.profiles pr on pr.id = t.created_by
  where t.id = p_task and pr.status = 'active'
  union
  select a.user_id from public.general_task_assignees a join public.profiles pr on pr.id = a.user_id
  where a.task_id = p_task and pr.status = 'active'
  union
  select pr.id from public.profiles pr where pr.role = 'admin' and pr.status = 'active'
$$;

create or replace function public.general_task_comment_people(p_task uuid)
returns table (user_id uuid, first_name text, last_name text, email text)
language sql stable security definer
set search_path = ''
as $$
  select pr.id, pr.first_name, pr.last_name, pr.email::text
  from app.general_task_people(p_task) x
  join public.profiles pr on pr.id = x
  where app.can_see_general_task(p_task)
  order by pr.first_name, pr.last_name
$$;

revoke all on function public.task_comment_people(uuid) from public, anon;
grant execute on function public.task_comment_people(uuid) to authenticated;
revoke all on function public.general_task_comment_people(uuid) from public, anon;
grant execute on function public.general_task_comment_people(uuid) to authenticated;
revoke all on function app.general_task_people(uuid) from public, anon;

-- Comment on a project task → tagged people ("mentioned you"), then assignees and earlier commenters.
create or replace function app.on_task_comment()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  t public.tasks%rowtype;
  u uuid;
  tagged uuid[] := '{}';
  link text;
  body text := case when new.body = '📎' then 'Attached a file' else left(new.body, 200) end;
begin
  select * into t from public.tasks where id = new.task_id;
  link := '/projects/' || t.project_id || '/board?task=' || t.id;
  for u in
    select distinct m from unnest(coalesce(new.mentions, '{}')) m
    where m in (select app.project_people(t.project_id)) and m is distinct from new.author_id
  loop
    perform app.notify(u, 'mention', app.person_name(new.author_id) || ' mentioned you on “' || t.title || '”', body, link, t.project_id, t.id, new.author_id);
    tagged := tagged || u;
  end loop;
  for u in
    select user_id from public.task_assignees where task_id = new.task_id
    union select author_id from public.comments where task_id = new.task_id and id <> new.id and author_id is not null
  loop
    continue when u = any (tagged);
    perform app.notify(u, 'task.comment', app.person_name(new.author_id) || ' commented on “' || t.title || '”',
      body, link, t.project_id, t.id, new.author_id);
  end loop;
  return new;
end;
$$;

-- Comment on a General task → tagged people, then the creator and the people it's given to.
create or replace function app.general_task_commented()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  t public.general_tasks%rowtype;
  u uuid;
  tagged uuid[] := '{}';
  link text;
begin
  select * into t from public.general_tasks where id = new.task_id;
  link := '/my-tasks?general=' || t.id;
  for u in
    select distinct m from unnest(coalesce(new.mentions, '{}')) m
    where m in (select app.general_task_people(t.id)) and m is distinct from new.author_id
  loop
    perform app.notify(u, 'mention', app.person_name(new.author_id) || ' mentioned you on ' || t.title, left(new.body, 300), link, null, null, new.author_id);
    tagged := tagged || u;
  end loop;
  for u in
    select t.created_by where t.created_by is not null
    union
    select a.user_id from public.general_task_assignees a where a.task_id = t.id
  loop
    continue when u = any (tagged);
    perform app.notify(u, 'task.comment', app.person_name(new.author_id) || ' commented on ' || t.title,
      left(new.body, 300), link, null, null, new.author_id);
  end loop;
  return null;
end;
$$;
