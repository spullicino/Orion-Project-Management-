-- Undo migration 20270122000072_task_status_colours.sql (run in the Supabase SQL Editor).
-- NOT a migration: it lives outside supabase/migrations on purpose.

-- 1. Put back the colours that migration changed — only rows still on the colour it set
--    (if someone has picked another colour since, theirs is kept).
update public.status_labels l set color = b.old_color
  from app.status_label_recolour_0072 b
 where l.id = b.label_id and l.color = b.new_color;

-- 2. New projects start with the old defaults again.
create or replace function app.default_task_statuses()
returns table (name text, color text, "position" integer, is_done boolean)
language sql immutable set search_path = '' as $$
  values ('Not started', '#94a3b8', 0, false), ('Working on it', '#f59e0b', 1, false),
         ('Stuck', '#ef4444', 2, false), ('Done', '#22c55e', 3, true)
$$;

-- 3. (Optional, once you're sure) forget what was changed:
-- drop table app.status_label_recolour_0072;
