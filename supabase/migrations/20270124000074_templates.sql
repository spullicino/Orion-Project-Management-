-- Prompt 21: reusable templates (project, task, ticket, daily update, material request).
-- One new table. Nothing existing is changed. Rollback at the bottom.

create table public.templates (
  id          uuid primary key default gen_random_uuid(),   -- the app sends its own id, so a retry can't save twice
  kind        text not null check (kind in ('project', 'task', 'ticket', 'daily_update', 'material_request')),
  scope       text not null check (scope in ('personal', 'company')),
  owner_id    uuid not null references public.profiles(id) on delete cascade,  -- who made it (only they see a personal one)
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  note        text check (char_length(note) <= 500),
  body        jsonb not null default '{}'::jsonb check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 200000),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  -- Never store who/where/when in a template: those are always chosen when it's used.
  constraint templates_no_record_keys check (not (body ?| array[
    'customer_id', 'client_id', 'site_id', 'contact_id', 'asset_id', 'equipment_id', 'project_id',
    'work_date', 'needed_by', 'author_id', 'photos', 'files', 'comments', 'signature'
  ]))
);

create index templates_picker on public.templates (kind, scope) where archived_at is null;
create index templates_owner on public.templates (owner_id);
-- Same name twice in the same place is refused (double tap on "Save as template").
create unique index templates_company_name on public.templates (kind, lower(btrim(name))) where scope = 'company' and archived_at is null;
create unique index templates_personal_name on public.templates (owner_id, kind, lower(btrim(name))) where scope = 'personal' and archived_at is null;

-- Who may make that kind of record at all (same rules the create screens use).
create or replace function app.can_use_template_kind(p_kind text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select app.is_active() and case p_kind
    when 'project'          then app.is_manager_or_above()
    when 'task'             then app.current_role() in ('technician', 'manager', 'admin')
    when 'ticket'           then app.has_module('aftersales')
    when 'daily_update'     then app.can_post_daily()
    when 'material_request' then app.current_role() in ('technician', 'manager', 'admin')
    else false end
$$;

-- Company templates are run by managers/admins (and Aftersales managers for ticket templates).
create or replace function app.can_manage_company_template(p_kind text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select app.is_active() and app.can_use_template_kind(p_kind)
     and (app.is_manager_or_above() or (p_kind = 'ticket' and app.is_module_manager('aftersales')))
$$;

-- kind, scope and owner never change after saving; updated_at/by are kept up to date.
create or replace function app.templates_guard()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.kind is distinct from old.kind or new.scope is distinct from old.scope or new.owner_id is distinct from old.owner_id then
    raise exception 'A template''s type, owner and personal/company setting can''t be changed — duplicate it instead' using errcode = '42501';
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
create trigger templates_guard before update on public.templates for each row execute function app.templates_guard();

alter table public.templates enable row level security;

create policy templates_select on public.templates for select to authenticated using (
  app.can_use_template_kind(kind) and (
    (scope = 'personal' and owner_id = auth.uid())
    or (scope = 'company' and (archived_at is null or app.can_manage_company_template(kind)))
  ));

create policy templates_insert on public.templates for insert to authenticated with check (
  owner_id = auth.uid() and archived_at is null and (
    (scope = 'personal' and app.can_use_template_kind(kind))
    or (scope = 'company' and app.can_manage_company_template(kind))
  ));

create policy templates_update on public.templates for update to authenticated
  using ((scope = 'personal' and owner_id = auth.uid() and app.can_use_template_kind(kind))
      or (scope = 'company' and app.can_manage_company_template(kind)))
  with check ((scope = 'personal' and owner_id = auth.uid() and app.can_use_template_kind(kind))
      or (scope = 'company' and app.can_manage_company_template(kind)));

-- No delete: templates are archived (hidden from pickers), records made from them are untouched.
grant select, insert, update on public.templates to authenticated;
revoke delete on public.templates from authenticated, anon;

-- ROLLBACK (only if needed; removes the templates themselves, nothing else):
--   drop table if exists public.templates;
--   drop function if exists app.templates_guard();
--   drop function if exists app.can_manage_company_template(text);
--   drop function if exists app.can_use_template_kind(text);
