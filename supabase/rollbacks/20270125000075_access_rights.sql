-- Undo migration 20270125000075_access_rights.sql (run in the Supabase SQL Editor).
-- NOT a migration: it lives outside supabase/migrations on purpose.
--
-- What it does: removes access rights (teams, grants, requests and their history tables), the account type
-- and the staff-only checks, and puts every previous rule back exactly as it was before 0075 (the function
-- bodies below are copied from the database as it stood after migration 0074).
-- It refuses to run while any tender-only / external account exists: change them back to Staff (or remove
-- them) first, or they'd get staff access when the account type disappears.
-- Audit-log rows written while 0075 was live are kept.

begin;

do $$
begin
  if exists (select 1 from public.profiles where account_kind <> 'staff') then
    raise exception 'Tender-only / external accounts exist: make them Staff (or remove them) before undoing 0075';
  end if;
end $$;

-- 1. Access rights: functions, tables (grants, requests, team members, teams) and their triggers.
drop function if exists public.access_expiry_run();
drop function if exists public.access_decide_request(uuid, boolean, text, timestamptz, numeric);
drop function if exists public.access_can(text, jsonb);
drop function if exists app.can(text, jsonb);
drop function if exists app.user_can(uuid, text, jsonb);
drop function if exists app.tender_assigned(uuid, text);
drop table if exists public.access_grants, public.access_requests, public.access_team_members, public.access_teams;
drop function if exists app.access_requests_before(), app.access_requests_after(), app.access_grants_before(),
  app.access_team_members_before(), app.access_admin_only(), app.access_check_scope(text, text), app.audit_access_grants(),
  app.audit_access_teams(), app.audit_access_team_members(), app.access_subject_name(uuid, uuid), app.access_permissions();

-- 2. Module-access audit and the staff-only triggers.
drop trigger if exists module_access_audit on public.module_access;
drop function if exists app.audit_module_access();
drop trigger if exists project_members_staff_only on public.project_members;
drop trigger if exists task_assignees_staff_only on public.task_assignees;
drop trigger if exists general_task_assignees_staff_only on public.general_task_assignees;
drop trigger if exists as_booking_people_staff_only on public.as_booking_people;
drop trigger if exists as_visit_people_staff_only on public.as_visit_people;
drop trigger if exists announcement_recipients_staff_only on public.announcement_recipients;
drop trigger if exists module_access_staff_only on public.module_access;
drop trigger if exists ta_employees_staff_only on public.ta_employees;
drop trigger if exists channels_dm_a_staff_only on public.channels;
drop trigger if exists channels_dm_b_staff_only on public.channels;
drop function if exists app.staff_only_person();

-- 3. Client contact details readable again as before (and the contacts function goes).
drop function if exists public.client_contacts(uuid[]);
revoke select (id, name, logo_path, created_by, created_at, updated_at) on public.clients from authenticated;
grant select on public.clients to authenticated;

-- 4. The three policies 0075 changed, as they were.
drop policy if exists "profiles: staff read active staff" on public.profiles;
create policy "profiles: active users read active profiles" on public.profiles for select to authenticated
  using (app.is_active() and status = 'active');
drop policy if exists "push: own" on public.push_subscriptions;
create policy "push: own" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and app.is_active());
drop policy if exists "announcements: recipients read" on public.announcements;
create policy "announcements: recipients read" on public.announcements for select to authenticated
  using (exists (select 1 from public.announcement_recipients r where r.announcement_id = announcements.id and r.user_id = auth.uid()));

-- 5. The functions 0075 replaced, exactly as they were after 0074.
CREATE OR REPLACE FUNCTION app.audit_profiles()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d jsonb := app.diff(to_jsonb(old), to_jsonb(new), array['role', 'status', 'first_name', 'last_name']);
begin
  if d <> '{}'::jsonb then
    perform app.audit('updated', 'user', new.id, null, coalesce(nullif(trim(new.first_name || ' ' || new.last_name), ''), new.email::text), d);
  end if;
  return null;
end;
$function$
;
CREATE OR REPLACE FUNCTION app.can_post_channel(p_channel uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((
    select case
      -- Both people must still be active.
      when c.type::text = 'direct' then app.is_active() and auth.uid() in (c.dm_user_a, c.dm_user_b)
        and exists (select 1 from public.profiles pr
                    where pr.id = case when c.dm_user_a = auth.uid() then c.dm_user_b else c.dm_user_a end
                      and pr.status = 'active')
      when c.type::text = 'general'    then app.is_manager_or_above()       -- announcements
      when c.type::text = 'management' then app.is_manager_or_above()
      when c.type::text = 'project'    then app.can_edit_project(c.project_id)
        or (app.current_role() = 'basic'
            and app.is_project_member(c.project_id)
            and (select s.basic_can_post_chat from public.app_settings s where s.id))
    end
    from public.channels c where c.id = p_channel and not c.archived
  ), false)
$function$
;
CREATE OR REPLACE FUNCTION app."current_role"()
 RETURNS app_role
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.role from public.profiles p
  where p.id = auth.uid() and p.status = 'active'
$function$
;
CREATE OR REPLACE FUNCTION app.guard_profile_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if app.is_service_role() or app.is_admin() then
    -- An admin can't demote or deactivate themselves (prevents lock-out).
    if not app.is_service_role() and new.id = auth.uid()
       and (new.role <> 'admin' or new.status <> 'active') then
      raise exception 'You cannot remove your own administrator access'
        using errcode = '42501';
    end if;
    if new.status = 'active' and old.status <> 'active' then
      new.approved_at := now();
      new.approved_by := coalesce(auth.uid(), new.approved_by);
    end if;
    return new;
  end if;

  if new.role is distinct from old.role
     or new.status is distinct from old.status
     or new.email is distinct from old.email
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at then
    raise exception 'Only an administrator can change level, status or email'
      using errcode = '42501';
  end if;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION app.is_active()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active')
$function$
;
CREATE OR REPLACE FUNCTION app.notify(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_project uuid DEFAULT NULL::uuid, p_task uuid DEFAULT NULL::uuid, p_actor uuid DEFAULT auth.uid())
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
CREATE OR REPLACE FUNCTION public.cleanup_audit()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  delete from public.deleted_tasks where deleted_at < now() - interval '30 days';
  delete from public.audit_log where created_at < now() - interval '2 years';
$function$
;
CREATE OR REPLACE FUNCTION public.open_direct_chat(p_user uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid();
  a uuid;
  b uuid;
  found_id uuid;
begin
  if me is null or not app.is_active() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_user is null or p_user = me then
    raise exception 'Choose someone else to message' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and status = 'active') then
    raise exception 'That person isn''t active in the app' using errcode = 'P0001';
  end if;
  a := least(me, p_user);
  b := greatest(me, p_user);
  select id into found_id from public.channels where dm_user_a = a and dm_user_b = b;
  if found_id is not null then
    update public.channels set archived = false where id = found_id and archived;
    return found_id;
  end if;
  insert into public.channels (type, name, dm_user_a, dm_user_b, created_by)
  values ('direct', 'Private chat', a, b, me)
  on conflict do nothing
  returning id into found_id;
  if found_id is null then
    select id into found_id from public.channels where dm_user_a = a and dm_user_b = b;
  end if;
  return found_id;
end;
$function$
;

-- 6. The account-type helpers and column.
drop function if exists app.is_staff(), app.is_account_active(), app.is_staff_user(uuid), app.is_active_user(uuid);
alter table public.profiles drop constraint if exists profiles_non_staff_basic;
drop index if exists public.profiles_account_kind;
alter table public.profiles drop column if exists account_kind;

commit;
