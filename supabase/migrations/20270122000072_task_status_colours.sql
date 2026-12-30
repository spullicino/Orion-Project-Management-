-- =====================================================================
-- Orion Projects — 0072 Default task status colours (approved by Shawn)
--
-- The same colours mean the same thing everywhere (lib/status.ts):
--   "Working on it"  #f59e0b (orange/amber) → #3b82f6 (blue: under way)
--   "Stuck"          #ef4444 (red)          → #f59e0b (amber: needs attention)
--
-- Only rows that still have BOTH the default name AND the default colour
-- (exact text match, as 0002 created them) are changed. A project that
-- renamed the status or picked another colour keeps it. Names, order,
-- "done" flags, Kanban columns, the auto-move rules (0054, by name) and
-- tasks are not touched.
--
-- Every changed row is recorded in app.status_label_recolour_0072, so it
-- can be undone exactly. ROLLBACK (run in the SQL Editor):
--
--   -- 1. Put back the colours this update changed (unless someone has
--   --    picked a different colour since).
--   update public.status_labels l set color = b.old_color
--     from app.status_label_recolour_0072 b
--    where l.id = b.label_id and l.color = b.new_color;
--   -- 2. New projects: the old defaults again.
--   create or replace function app.default_task_statuses()
--   returns table (name text, color text, "position" integer, is_done boolean)
--   language sql immutable set search_path = '' as $f$
--     values ('Not started', '#94a3b8', 0, false), ('Working on it', '#f59e0b', 1, false),
--            ('Stuck', '#ef4444', 2, false), ('Done', '#22c55e', 3, true)
--   $f$;
--
-- (The same rollback is in supabase/rollbacks/20270122000072_task_status_colours.sql.)
-- =====================================================================

-- The four statuses a new project starts with — one place, used by the trigger below.
create or replace function app.default_task_statuses()
returns table (name text, color text, "position" integer, is_done boolean)
language sql immutable set search_path = '' as $$
  values ('Not started', '#94a3b8', 0, false), ('Working on it', '#3b82f6', 1, false),
         ('Stuck', '#f59e0b', 2, false), ('Done', '#22c55e', 3, true)
$$;

-- New project → creator becomes member, default status labels (as in 0002, colours from above).
create or replace function app.handle_new_project()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    insert into public.project_members (project_id, user_id, added_by)
    values (new.id, auth.uid(), auth.uid()) on conflict do nothing;
  end if;
  insert into public.status_labels (project_id, name, color, position, is_done)
  select new.id, d.name, d.color, d.position, d.is_done from app.default_task_statuses() d;
  return new;
end;
$$;

-- What this update changed (for an exact undo). Nobody reads it through the app.
create table if not exists app.status_label_recolour_0072 (
  label_id   uuid primary key,
  old_color  text not null,
  new_color  text not null,
  changed_at timestamptz not null default now()
);
alter table app.status_label_recolour_0072 enable row level security;
revoke all on app.status_label_recolour_0072 from public, anon, authenticated;

-- Recolour rows still on the old defaults (exact name + exact colour). Returns how many changed.
create or replace function app.recolour_default_task_statuses()
returns integer
language plpgsql
set search_path = ''
as $$
declare n integer;
begin
  with changed as (
    update public.status_labels l
       set color = m.new_color
      from (values ('Working on it', '#f59e0b', '#3b82f6'), ('Stuck', '#ef4444', '#f59e0b')) as m(name, old_color, new_color)
     where l.name = m.name and l.color = m.old_color
    returning l.id, m.old_color, m.new_color
  )
  insert into app.status_label_recolour_0072 (label_id, old_color, new_color)
  select id, old_color, new_color from changed
  on conflict (label_id) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function app.recolour_default_task_statuses() from public, anon, authenticated;

select app.recolour_default_task_statuses();
