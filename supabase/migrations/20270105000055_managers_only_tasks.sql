-- =====================================================================
-- 0055 · "Managers only" tasks
--   A task can be set to Managers only (e.g. "Payment claim"): only the
--   project's managers and the administrators see it — on the Board, Gantt,
--   Calendar, My Tasks, in notifications, chat task links, its comments,
--   files, checklist and history. Technicians and basic users on the project
--   don't, and the client never does (it's always internal too).
--   Only managers and administrators can be given such a task. Repeats and
--   copies stay managers only.
-- Needs 0016 (internal tasks), 0047, 0052 and 0054.
-- =====================================================================

alter table public.tasks add column if not exists managers_only boolean not null default false;

-- Does this person manage the project? (For someone other than the signed-in user.)
create or replace function app.user_manages_project(p_user uuid, p_project uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles pr
    where pr.id = p_user and pr.status = 'active'
      and (pr.role = 'admin'
           or (pr.role = 'manager' and (
                 exists (select 1 from public.project_members m where m.project_id = p_project and m.user_id = p_user)
                 or exists (select 1 from public.projects p where p.id = p_project and (p.is_template or p.created_by = p_user)))))
  )
$$;

-- Can the signed-in user see this task?
create or replace function app.can_see_task(p_task uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tasks t
    where t.id = p_task and app.can_view_project(t.project_id)
      and (not t.managers_only or app.can_manage_project(t.project_id))
  )
$$;

-- A task that exists but is hidden from the signed-in user (files and history
-- of a task in the recycle bin keep following the project's rules).
create or replace function app.task_hidden(p_task uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.tasks t where t.id = p_task and t.managers_only and not app.can_manage_project(t.project_id))
$$;

revoke all on function app.user_manages_project(uuid, uuid), app.can_see_task(uuid), app.task_hidden(uuid) from public, anon;
grant execute on function app.user_manages_project(uuid, uuid), app.can_see_task(uuid), app.task_hidden(uuid) to authenticated, service_role;

-- Managers only is always internal; switching it on needs everyone on the task to be a manager.
create or replace function app.task_managers_only()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  who text;
begin
  -- Repeats keep the setting of the task they repeat.
  if tg_op = 'INSERT' and new.repeated_from is not null then
    new.managers_only := new.managers_only or coalesce((select t.managers_only from public.tasks t where t.id = new.repeated_from), false);
  end if;
  if new.managers_only then
    new.is_internal := true;
    if tg_op = 'UPDATE' and not old.managers_only then
      select string_agg(app.person_name(a.user_id), ', ') into who
      from public.task_assignees a where a.task_id = new.id and not app.user_manages_project(a.user_id, new.project_id);
      if who is not null then
        raise exception 'Take % off this task first — only managers and administrators can be on a managers-only task', who using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists tasks_managers_only on public.tasks;
create trigger tasks_managers_only before insert or update of managers_only, is_internal on public.tasks
  for each row execute function app.task_managers_only();

-- Only managers and administrators can be given a managers-only task.
create or replace function app.task_assignee_managers_only()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  t public.tasks%rowtype;
begin
  select * into t from public.tasks where id = new.task_id;
  if t.managers_only and not app.user_manages_project(new.user_id, t.project_id) then
    raise exception 'Only managers and administrators can be given a managers-only task' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists task_assignees_managers_only on public.task_assignees;
create trigger task_assignees_managers_only before insert on public.task_assignees
  for each row execute function app.task_assignee_managers_only();

-- ---------------------------------------------------------------------
-- Who can read what
-- ---------------------------------------------------------------------
drop policy if exists "tasks: read" on public.tasks;
create policy "tasks: read" on public.tasks
  for select to authenticated using (app.can_view_project(project_id) and (not managers_only or app.can_manage_project(project_id)));

drop policy if exists "assignees: read" on public.task_assignees;
create policy "assignees: read" on public.task_assignees
  for select to authenticated using (app.can_see_task(task_id));

drop policy if exists "deps: read" on public.task_dependencies;
create policy "deps: read" on public.task_dependencies
  for select to authenticated using (app.can_see_task(task_id) and app.can_see_task(depends_on_task_id));

drop policy if exists "checklist: read" on public.task_checklist_items;
create policy "checklist: read" on public.task_checklist_items
  for select to authenticated using (app.can_see_task(task_id));

drop policy if exists "comments: read" on public.comments;
create policy "comments: read" on public.comments
  for select to authenticated using (app.can_see_task(task_id));
drop policy if exists "comments: editor insert" on public.comments;
create policy "comments: editor insert" on public.comments
  for insert to authenticated with check (
    author_id = auth.uid() and app.can_edit_project(app.task_project(task_id)) and app.can_see_task(task_id)
  );
drop policy if exists "comments: author update" on public.comments;
create policy "comments: author update" on public.comments
  for update to authenticated using (author_id = auth.uid())
  with check (author_id = auth.uid() and app.can_edit_project(app.task_project(task_id)) and app.can_see_task(task_id));

drop policy if exists "attachments: read" on public.attachments;
create policy "attachments: read" on public.attachments
  for select to authenticated using (app.can_see_task(task_id));
drop policy if exists "attachments: comment author insert" on public.attachments;
create policy "attachments: comment author insert" on public.attachments
  for insert to authenticated with check (
    uploaded_by = auth.uid()
    and attachments.comment_id is not null
    and exists (
      select 1 from public.comments c
      where c.id = attachments.comment_id and c.author_id = auth.uid() and c.task_id = attachments.task_id
    )
    and app.can_edit_project(app.task_project(attachments.task_id))
    and app.can_see_task(attachments.task_id)
  );

drop policy if exists "activity: read" on public.activity_log;
create policy "activity: read" on public.activity_log
  for select to authenticated using (app.can_view_project(project_id) and (task_id is null or not app.task_hidden(task_id)));

-- Files of a hidden task: project-files/<project>/tasks/<task>/…
drop policy if exists "project files: read" on storage.objects;
create policy "project files: read" on storage.objects
  for select to authenticated
  using (bucket_id = 'project-files'
         and app.can_view_project(app.try_uuid(app.path_folder(name, 1)))
         and not (coalesce(app.path_folder(name, 2), '') = 'tasks' and app.task_hidden(app.try_uuid(app.path_folder(name, 3)))));

-- ---------------------------------------------------------------------
-- Functions that read tasks for the user
-- ---------------------------------------------------------------------

create or replace function app.notify(
  p_user uuid, p_type text, p_title text, p_body text, p_link text,
  p_project uuid default null, p_task uuid default null, p_actor uuid default auth.uid()
)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_user is null or p_user is not distinct from p_actor then
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_user and status = 'active') then
    return;
  end if;
  -- Managers-only tasks: only the project's managers and administrators hear about them.
  if p_task is not null and exists (
    select 1 from public.tasks t where t.id = p_task and t.managers_only and not app.user_manages_project(p_user, t.project_id)
  ) then
    return;
  end if;
  if exists (select 1 from public.notification_preferences np where np.user_id = p_user and (np.types ->> p_type) = 'false') then
    return;
  end if;
  insert into public.notifications (user_id, type, title, body, link, project_id, task_id, actor_id)
  values (p_user, p_type, left(p_title, 200), left(p_body, 1000), left(p_link, 500), p_project, p_task, p_actor);
end;
$$;

create or replace function public.task_comment_people(p_task uuid)
returns table (user_id uuid, first_name text, last_name text, email text)
language sql stable security definer
set search_path = ''
as $$
  select pr.id, pr.first_name, pr.last_name, pr.email::text
  from public.tasks t
  join lateral app.project_people(t.project_id) x on true
  join public.profiles pr on pr.id = x
  where t.id = p_task and app.can_see_task(t.id)
    and (not t.managers_only or app.user_manages_project(pr.id, t.project_id))
  order by pr.first_name, pr.last_name
$$;

-- Chat: a link to a task the reader can't see shows no task.
create or replace function app.message_json(m public.messages)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id, 'channel_id', m.channel_id, 'author_id', m.author_id, 'parent_id', m.parent_id,
    'body', case when m.deleted_at is null then m.body else '' end,
    'mentions', m.mentions, 'created_at', m.created_at, 'edited_at', m.edited_at, 'deleted', m.deleted_at is not null,
    'author', (select jsonb_build_object('first_name', pr.first_name, 'last_name', pr.last_name, 'email', pr.email, 'avatar_url', pr.avatar_url)
               from public.profiles pr where pr.id = m.author_id),
    'attachments', case when m.deleted_at is not null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'storage_path', a.storage_path, 'file_name', a.file_name, 'mime_type', a.mime_type,
                                          'size_bytes', a.size_bytes, 'width', a.width, 'height', a.height) order by a.created_at)
      from public.message_attachments a where a.message_id = m.id), '[]') end,
    'reactions', coalesce((
      select jsonb_agg(jsonb_build_object('emoji', r.emoji, 'count', r.n, 'mine', r.mine, 'names', r.names) order by r.first_at)
      from (
        select mr.emoji, count(*) as n, bool_or(mr.user_id = auth.uid()) as mine, min(mr.created_at) as first_at,
               jsonb_agg(trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, ''))) as names
        from public.message_reactions mr left join public.profiles pr on pr.id = mr.user_id
        where mr.message_id = m.id group by mr.emoji
      ) r), '[]'),
    'reply_count', (select count(*) from public.messages rp where rp.parent_id = m.id and rp.deleted_at is null),
    'last_reply_at', (select max(rp.created_at) from public.messages rp where rp.parent_id = m.id),
    'task', (select jsonb_build_object('id', t.id, 'title', t.title, 'project_id', t.project_id, 'completed', t.completed_at is not null)
             from public.tasks t where t.id = m.task_id and app.can_see_task(t.id))
  )
$$;

-- Copies keep Managers only (and only managers come along as owners).
create or replace function public.copy_task_to_projects(p_task uuid, p_targets jsonb)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  src public.tasks%rowtype;
  tgt record;
  shift integer;
  new_id uuid;
  first_status uuid;
  grp uuid;
  vals jsonb;
  result jsonb := '[]';
begin
  select * into src from public.tasks where id = p_task;
  if not found or not app.can_see_task(src.id) then
    raise exception 'Task not found';
  end if;
  if jsonb_typeof(p_targets) <> 'array' or jsonb_array_length(p_targets) = 0 or jsonb_array_length(p_targets) > 50 then
    raise exception 'Choose at least one project';
  end if;

  for tgt in
    select (x->>'project_id')::uuid as project_id, nullif(x->>'group_id', '')::uuid as group_id, nullif(x->>'due_date', '')::date as due_date
    from jsonb_array_elements(p_targets) x
  loop
    if not app.can_edit_tasks(tgt.project_id) then
      raise exception 'You can''t add tasks to one of the chosen projects' using errcode = '42501';
    end if;

    -- Group: the one chosen (must belong to that project), else same name, else the first.
    select g.id into grp from public.groups g where g.id = tgt.group_id and g.project_id = tgt.project_id;
    if grp is null then
      select g.id into grp from public.groups g
      where g.project_id = tgt.project_id
      order by (g.name = (select s.name from public.groups s where s.id = src.group_id)) desc, g.position, g.created_at
      limit 1;
    end if;
    if grp is null then
      if not app.can_manage_project(tgt.project_id) then
        raise exception 'One of the chosen projects has no groups yet — ask its manager to add one';
      end if;
      insert into public.groups (project_id, name, position) values (tgt.project_id, 'Tasks', 1) returning id into grp;
    end if;

    select s.id into first_status from public.status_labels s
    where s.project_id = tgt.project_id and not s.is_done order by s.position limit 1;

    -- Dates move together: the start keeps its distance from the due date.
    shift := case when tgt.due_date is not null and src.due_date is not null then tgt.due_date - src.due_date else 0 end;

    -- Extra columns: copy values into columns with the same name and type.
    select coalesce(jsonb_object_agg(tc.id::text, src.custom_values -> sc.id::text), '{}') into vals
    from public.project_columns sc
    join public.project_columns tc on tc.project_id = tgt.project_id and lower(tc.name) = lower(sc.name) and tc.kind = sc.kind
    where sc.project_id = src.project_id and src.custom_values ? sc.id::text and sc.kind <> 'file';

    insert into public.tasks (project_id, group_id, title, description, status_id, priority, start_date, due_date, position,
                              custom_values, internal_notes, created_by, repeat_rule, repeat_until, is_internal, managers_only)
    values (tgt.project_id, grp, src.title, src.description, first_status, src.priority,
            case when src.due_date is null and tgt.due_date is not null then null else src.start_date + shift end,
            coalesce(tgt.due_date, src.due_date),
            coalesce((select max(t.position) from public.tasks t where t.group_id = grp), 0) + 1,
            vals, src.internal_notes, auth.uid(), src.repeat_rule, src.repeat_until + shift, src.is_internal, src.managers_only)
    returning id into new_id;

    insert into public.task_checklist_items (task_id, title, is_done, position)
    select new_id, c.title, false, c.position from public.task_checklist_items c where c.task_id = src.id;

    -- Owners who are on the target project (technicians may only keep themselves).
    insert into public.task_assignees (task_id, user_id, assigned_by)
    select new_id, a.user_id, auth.uid()
    from public.task_assignees a
    join public.project_members m on m.project_id = tgt.project_id and m.user_id = a.user_id
    where a.task_id = src.id
      and (app.can_manage_project(tgt.project_id) or a.user_id = auth.uid())
      and (not src.managers_only or app.user_manages_project(a.user_id, tgt.project_id));

    result := result || jsonb_build_object('project_id', tgt.project_id, 'task_id', new_id);
  end loop;
  return result;
end;
$$;
