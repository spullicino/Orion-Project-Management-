-- =====================================================================
-- Orion Projects — 0073 Material requests made from a daily update (approved by Shawn)
--
-- The Daily Update form has a "Materials needed" section. Each time it's
-- used, a normal material request is created (same rules, numbering and
-- workflow as one made in Materials). This column records which update it
-- came from, so the update shows "Material request #N" and the request
-- shows "From the daily update of …".
--
-- * Nullable: every existing request stays as it is (no link).
-- * If the update is deleted, the request stays; only the link is cleared.
-- * The link must stay inside one project, and point at an update written
--   by the person who made the request (or be set by a project manager).
-- * Who can see / add / change requests is not changed (same RLS).
--
-- The phone sends a request made from an update through
-- create_material_request_for_daily(): the same create_material_request()
-- as always, plus the link, in one transaction (safe to repeat offline).
--
-- ROLLBACK (run in the SQL Editor):
--   drop function if exists public.create_material_request_for_daily(uuid, uuid, uuid, date, boolean, text, jsonb);
--   drop trigger if exists material_requests_daily_link on public.material_requests;
--   drop function if exists app.material_daily_link_check();
--   alter table public.material_requests drop column if exists daily_update_id;
-- =====================================================================

alter table public.material_requests
  add column if not exists daily_update_id uuid references public.daily_updates (id) on delete set null;

create index if not exists material_requests_daily_idx
  on public.material_requests (daily_update_id) where daily_update_id is not null;

create or replace function app.material_daily_link_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.daily_update_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.daily_update_id is not distinct from old.daily_update_id then
    return new;
  end if;
  if not exists (
    select 1 from public.daily_updates d
    where d.id = new.daily_update_id
      and d.project_id = new.project_id
      and (d.author_id = new.requested_by or app.can_manage_project(new.project_id))
  ) then
    raise exception 'A material request can only be linked to a daily update on the same project, by the same person';
  end if;
  return new;
end;
$$;

create trigger material_requests_daily_link
  before insert or update of daily_update_id on public.material_requests
  for each row execute function app.material_daily_link_check();

-- Create (or find, on an offline retry) the request and link it to the update.
create or replace function public.create_material_request_for_daily(
  p_id uuid, p_project uuid, p_daily_update uuid, p_needed_by date, p_urgent boolean, p_note text, p_items jsonb
)
returns jsonb
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  r jsonb;
begin
  r := public.create_material_request(p_id, p_project, p_needed_by, p_urgent, p_note, p_items, null);
  update public.material_requests
     set daily_update_id = p_daily_update
   where id = p_id and daily_update_id is null and status = 'requested';
  return r || jsonb_build_object('daily_update_id', (select daily_update_id from public.material_requests where id = p_id));
end;
$$;

revoke all on function public.create_material_request_for_daily(uuid, uuid, uuid, date, boolean, text, jsonb) from public, anon;
grant execute on function public.create_material_request_for_daily(uuid, uuid, uuid, date, boolean, text, jsonb) to authenticated;
revoke all on function app.material_daily_link_check() from public, anon;
