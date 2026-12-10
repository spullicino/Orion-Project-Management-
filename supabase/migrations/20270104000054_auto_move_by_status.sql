-- =====================================================================
-- 0054 · Tasks move to the matching group when their status changes
--   Working on it → the "In progress" group
--   Done          → the "Done" group
--   Not started   → the "To do" group
--   Stuck (and other statuses) → stays where it is.
--   Reopening a done task (Done → Working on it) takes it back to In progress.
--   The task goes to the top of the group. A project without a group of that
--   name keeps its tasks where they are (e.g. projects split by phase).
--   Group names are matched ignoring capitals, emoji and punctuation:
--     In progress: "In progress", "Working on it", "Working", "Ongoing", "WIP"
--     Done:        "Done", "Completed", "Complete", "Finished"
--     To do:       "To do", "Todo", "Not started", "Backlog"
--   A repeating task's next copy no longer lands in Done: it goes to To do
--   (if there is one) or stays in the group the task was in.
-- Needs 0016 (repeating tasks).
-- =====================================================================

-- "✅ In-Progress " → "in progress"
create or replace function app.group_key(p_name text)
returns text
language sql immutable
set search_path = ''
as $$
  select trim(regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', ' ', 'g'), '\s+', ' ', 'g'))
$$;

-- Which kind of group a status belongs in: 'done', 'progress', 'todo' or null (don't move).
create or replace function app.status_stage(p_status uuid)
returns text
language sql stable security definer
set search_path = ''
as $$
  select case
    when s.is_done then 'done'
    when app.group_key(s.name) in ('working on it', 'in progress', 'working', 'ongoing', 'wip') then 'progress'
    when app.group_key(s.name) in ('not started', 'to do', 'todo', 'backlog') then 'todo'
  end
  from public.status_labels s where s.id = p_status
$$;

-- The project's group for that status (the first one, if several match), or null.
create or replace function app.auto_group_for(p_project uuid, p_status uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select g.id from public.groups g
  where g.project_id = p_project
    and app.group_key(g.name) = any (
      case app.status_stage(p_status)
        when 'done' then array['done', 'completed', 'complete', 'finished']
        when 'progress' then array['in progress', 'working on it', 'working', 'ongoing', 'wip']
        when 'todo' then array['to do', 'todo', 'not started', 'backlog']
        else array[]::text[]
      end)
  order by g.position, g.created_at
  limit 1
$$;

revoke all on function app.status_stage(uuid), app.auto_group_for(uuid, uuid) from public, anon;
grant execute on function app.group_key(text), app.status_stage(uuid), app.auto_group_for(uuid, uuid) to authenticated, service_role;

-- Status changed (and the task wasn't moved by hand in the same change) → move it.
create or replace function app.task_auto_group()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  if new.status_id is not distinct from old.status_id or new.group_id is distinct from old.group_id then
    return new;
  end if;
  target := app.auto_group_for(new.project_id, new.status_id);
  if target is not null and target <> new.group_id then
    new.group_id := target;
    new.position := coalesce((select min(t.position) from public.tasks t where t.group_id = target and t.id <> new.id), 1) - 1;
  end if;
  return new;
end;
$$;
drop trigger if exists tasks_auto_group on public.tasks;
create trigger tasks_auto_group before update of status_id on public.tasks
  for each row execute function app.task_auto_group();

-- Repeating tasks: the next one starts "not started", so it goes to To do (or stays put).
create or replace function app.repeat_task()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  today date := public.malta_today();
  base date;
  next_due date;
  next_start date;
  first_status uuid;
  new_id uuid;
  is_template boolean;
  next_group uuid;
  next_position double precision;
begin
  -- Only when it has just been completed, repeats, and hasn't already produced the next one.
  if new.repeat_rule is null or new.completed_at is null or old.completed_at is not null then
    return null;
  end if;
  if exists (select 1 from public.tasks x where x.repeated_from = new.id) then
    return null;
  end if;
  select p.is_template into is_template from public.projects p where p.id = new.project_id;
  if coalesce(is_template, false) then
    return null;
  end if;

  base := coalesce(new.due_date, new.start_date, today);
  next_due := app.next_repeat_date(base, new.repeat_rule);
  -- Finished late? Skip ahead so the next one isn't already overdue.
  while next_due < today loop
    next_due := app.next_repeat_date(next_due, new.repeat_rule);
  end loop;
  if new.repeat_until is not null and next_due > new.repeat_until then
    return null; -- the series has ended
  end if;
  -- Keep the same length (start → due) as before.
  next_start := case when new.start_date is not null then next_due - (coalesce(new.due_date, new.start_date) - new.start_date) end;

  select s.id into first_status from public.status_labels s
  where s.project_id = new.project_id and not s.is_done order by s.position limit 1;

  next_group := app.auto_group_for(new.project_id, first_status);
  if next_group is null then
    next_group := old.group_id;
    next_position := old.position + 0.001;
  else
    next_position := coalesce((select min(t.position) from public.tasks t where t.group_id = next_group), 1) - 1;
  end if;

  insert into public.tasks (project_id, group_id, title, description, status_id, priority, start_date, due_date,
                            position, custom_values, internal_notes, created_by, repeat_rule, repeat_until, repeated_from, is_internal)
  values (new.project_id, next_group, new.title, new.description, first_status, new.priority,
          -- Only a start date: the start moves. Otherwise the due date moves (start keeps its distance).
          case when new.due_date is null and new.start_date is not null then next_due else next_start end,
          case when new.due_date is null and new.start_date is not null then null else next_due end,
          next_position, new.custom_values, new.internal_notes, coalesce(auth.uid(), new.created_by),
          new.repeat_rule, new.repeat_until, new.id, new.is_internal)
  returning id into new_id;

  insert into public.task_checklist_items (task_id, title, is_done, position)
  select new_id, c.title, false, c.position from public.task_checklist_items c where c.task_id = new.id;

  -- Owners: assigned_by stays empty, which makes the notification say "Repeating task".
  insert into public.task_assignees (task_id, user_id, assigned_by)
  select new_id, a.user_id, null from public.task_assignees a where a.task_id = new.id;
  return null;
end;
$$;
