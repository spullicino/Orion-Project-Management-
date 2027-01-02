-- Prompt 23B: access-rights foundation (Parts A and B). Needs Shawn's approval before it is run in production.
--
-- Part A — account type. Every profile gets account_kind: 'staff' (everyone today), 'tender_only' or 'external'.
--   * app.is_active() and app.current_role() now answer only for active STAFF accounts. Every existing rule,
--     module check and role check goes through these two, so tender-only and external accounts are denied
--     everywhere by default, and nothing changes for staff (all current users are staff).
--   * Staff read only staff profiles; client contact details (contact name, email, phone, notes) are read only
--     by managers, administrators and Aftersales users, through public.client_contacts().
--   * Non-staff can't be added to projects, tasks, general tasks, visits, bookings, announcements, modules,
--     Time & Attendance or private chats, and only get access-rights notifications.
--   * Module access changes (Aftersales, Time & Attendance) and account-type changes go in the audit log.
-- Part B — teams, team members, grants and access requests, with one permission check: app.user_can().
--   * Only administrators give, change or take away access (row rules + triggers; no deleting history).
--   * Managers request access; the requester is told when it's approved or rejected.
--   * Tender-only / external grants always have an end date (90 days unless chosen).
--   * public.access_expiry_run() (daily cron) reminds 7 days before and records expiry on the day.
--     Access stops the moment a grant ends or is revoked (the check reads the time, not the job).
-- Rollback at the bottom.

-- ============================================================== Part A: account type

alter table public.profiles add column account_kind text not null default 'staff'
  check (account_kind in ('staff', 'tender_only', 'external'));
-- Tender-only and external people are never managers or administrators.
alter table public.profiles add constraint profiles_non_staff_basic check (account_kind = 'staff' or role = 'basic');
create index profiles_account_kind on public.profiles (account_kind) where account_kind <> 'staff';

-- Any signed-in, approved account (staff or not): own notifications, own profile, push.
create or replace function app.is_account_active()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active')
$$;

-- An approved STAFF account. app.is_active() keeps its name so every existing rule now means "active staff".
create or replace function app.is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.account_kind = 'staff')
$$;

create or replace function app.is_active()
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_staff()
$$;

-- Role only for staff: tender-only / external accounts have no role anywhere (projects, modules, admin…).
create or replace function app.current_role()
returns public.app_role language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.account_kind = 'staff'
$$;

create or replace function app.is_active_user(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.status = 'active')
$$;

create or replace function app.is_staff_user(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.account_kind = 'staff')
$$;

-- Only administrators change someone's account type (as with level, status and email).
create or replace function app.guard_profile_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if app.is_service_role() or app.is_admin() then
    -- An admin can't demote or deactivate themselves (prevents lock-out).
    if not app.is_service_role() and new.id = auth.uid()
       and (new.role <> 'admin' or new.status <> 'active' or new.account_kind <> 'staff') then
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
     or new.account_kind is distinct from old.account_kind
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at then
    raise exception 'Only an administrator can change level, status, account type or email'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function app.audit_profiles()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  d jsonb := app.diff(to_jsonb(old), to_jsonb(new), array['role', 'status', 'first_name', 'last_name', 'account_kind']);
begin
  if d <> '{}'::jsonb then
    perform app.audit('updated', 'user', new.id, null, coalesce(nullif(trim(new.first_name || ' ' || new.last_name), ''), new.email::text), d);
  end if;
  return null;
end;
$$;

-- Staff see staff: names, emails and phones of tender-only / external people stay with administrators.
drop policy "profiles: active users read active profiles" on public.profiles;
create policy "profiles: staff read active staff" on public.profiles for select to authenticated
  using (app.is_active() and status = 'active' and account_kind = 'staff');

-- Push on a phone works for every approved account (tender-only people get their own notifications).
drop policy "push: own" on public.push_subscriptions;
create policy "push: own" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and app.is_account_active());

-- Announcements: staff only (banners already go through app.is_active()).
drop policy "announcements: recipients read" on public.announcements;
create policy "announcements: recipients read" on public.announcements for select to authenticated
  using (app.is_active() and exists (select 1 from public.announcement_recipients r where r.announcement_id = announcements.id and r.user_id = auth.uid()));

-- Client contacts: the row (name, logo) stays readable by staff for project pages; the contact details are
-- column-protected and read through client_contacts() by managers, administrators and Aftersales users.
revoke select on public.clients from authenticated;
grant select (id, name, logo_path, created_by, created_at, updated_at) on public.clients to authenticated;

create or replace function public.client_contacts(p_ids uuid[] default null)
returns table (id uuid, contact_name text, contact_email text, contact_phone text, notes text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.contact_name, c.contact_email::text, c.contact_phone, c.notes
  from public.clients c
  where (app.is_manager_or_above() or app.has_module('aftersales'))
    and (p_ids is null or c.id = any (p_ids))
$$;
revoke all on function public.client_contacts(uuid[]) from public, anon;
grant execute on function public.client_contacts(uuid[]) to authenticated;

-- Private chats only between staff.
create or replace function public.open_direct_chat(p_user uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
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
  if not exists (select 1 from public.profiles where id = p_user and status = 'active' and account_kind = 'staff') then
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
$$;

create or replace function app.can_post_channel(p_channel uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      -- Both people must still be active staff.
      when c.type::text = 'direct' then app.is_active() and auth.uid() in (c.dm_user_a, c.dm_user_b)
        and exists (select 1 from public.profiles pr
                    where pr.id = case when c.dm_user_a = auth.uid() then c.dm_user_b else c.dm_user_a end
                      and pr.status = 'active' and pr.account_kind = 'staff')
      when c.type::text = 'general'    then app.is_manager_or_above()       -- announcements
      when c.type::text = 'management' then app.is_manager_or_above()
      when c.type::text = 'project'    then app.can_edit_project(c.project_id)
        or (app.current_role() = 'basic'
            and app.is_project_member(c.project_id)
            and (select s.basic_can_post_chat from public.app_settings s where s.id))
    end
    from public.channels c where c.id = p_channel and not c.archived
  ), false)
$$;

-- Nobody (managers or administrators) adds a tender-only / external person to staff work. Their work will
-- come only through access grants (and, later, tender assignments).
create or replace function app.staff_only_person()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who uuid := (to_jsonb(new) ->> coalesce(tg_argv[0], 'user_id'))::uuid;
begin
  if who is not null and not app.is_staff_user(who) then
    raise exception 'Tender-only and external people can''t be added here — give them access in Admin → Access rights'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger project_members_staff_only before insert or update of user_id on public.project_members
  for each row execute function app.staff_only_person();
create trigger task_assignees_staff_only before insert or update of user_id on public.task_assignees
  for each row execute function app.staff_only_person();
create trigger general_task_assignees_staff_only before insert or update of user_id on public.general_task_assignees
  for each row execute function app.staff_only_person();
create trigger as_booking_people_staff_only before insert or update of user_id on public.as_booking_people
  for each row execute function app.staff_only_person();
create trigger as_visit_people_staff_only before insert or update of user_id on public.as_visit_people
  for each row execute function app.staff_only_person();
create trigger announcement_recipients_staff_only before insert or update of user_id on public.announcement_recipients
  for each row execute function app.staff_only_person();
create trigger module_access_staff_only before insert or update of user_id on public.module_access
  for each row execute function app.staff_only_person();
create trigger ta_employees_staff_only before insert or update of user_id on public.ta_employees
  for each row execute function app.staff_only_person();
create trigger channels_dm_a_staff_only before insert or update of dm_user_a on public.channels
  for each row execute function app.staff_only_person('dm_user_a');
create trigger channels_dm_b_staff_only before insert or update of dm_user_b on public.channels
  for each row execute function app.staff_only_person('dm_user_b');

-- Notifications: tender-only / external people only hear about their own access (tenders come later).
create or replace function app.notify(p_user uuid, p_type text, p_title text, p_body text, p_link text,
  p_project uuid default null, p_task uuid default null, p_actor uuid default auth.uid())
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_user is not distinct from p_actor then
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_user and status = 'active') then
    return;
  end if;
  if not app.is_staff_user(p_user) and p_type not like 'access%' then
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

-- Aftersales and Time & Attendance access changes go in the audit log (they didn't before).
create or replace function app.audit_module_access()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.module_access;
  label text;
  lvl text;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  label := case r.module when 'aftersales' then 'Aftersales' when 'attendance' then 'Time & Attendance' else r.module end;
  lvl := case r.level when 'agent' then 'uses it' when 'viewer' then 'HR viewer' when 'manager' then 'manager' else r.level end;
  if tg_op = 'INSERT' then
    perform app.audit('created', 'module access', r.user_id, null, coalesce(app.person_name(r.user_id), 'Someone') || ' · ' || label || ' (' || lvl || ')',
      jsonb_build_object('module', r.module, 'level', jsonb_build_object('to', new.level)));
  elsif tg_op = 'UPDATE' then
    if new.level is distinct from old.level then
      perform app.audit('updated', 'module access', r.user_id, null, coalesce(app.person_name(r.user_id), 'Someone') || ' · ' || label,
        jsonb_build_object('module', r.module, 'level', jsonb_build_object('from', old.level, 'to', new.level)));
    end if;
  else
    perform app.audit('deleted', 'module access', r.user_id, null, coalesce(app.person_name(r.user_id), 'Someone') || ' · ' || label || ' removed',
      jsonb_build_object('module', r.module, 'level', jsonb_build_object('from', old.level)));
  end if;
  return null;
end;
$$;
create trigger module_access_audit after insert or update or delete on public.module_access
  for each row execute function app.audit_module_access();

-- ============================================================== Part B: access rights

create table public.access_teams (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  archived_at timestamptz
);
create unique index access_teams_name on public.access_teams (lower(btrim(name))) where archived_at is null;

create table public.access_team_members (
  team_id    uuid not null references public.access_teams(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  added_by   uuid references public.profiles(id) on delete set null,
  added_at   timestamptz not null default now(),
  expires_at timestamptz,
  primary key (team_id, user_id)
);
create index access_team_members_user on public.access_team_members (user_id);

-- The permissions (Part C's tenders use them; CRM / quotes add theirs later).
create or replace function app.access_permissions()
returns text[] language sql immutable set search_path = '' as $$
  select array['tender.view', 'tender.create', 'tender.edit', 'tender.approve', 'tender.delete', 'tender.export', 'tender.download',
               'pricing.view', 'pricing.edit', 'discount.approve',
               'tender.assign', 'tender.accept_reject', 'tender.submit', 'tender.outcome']
$$;

create table public.access_requests (
  id            uuid primary key default gen_random_uuid(),   -- the app sends its own id, so a retry can't ask twice
  requested_by  uuid not null references public.profiles(id) on delete cascade,
  for_user      uuid references public.profiles(id) on delete cascade,
  for_team      uuid references public.access_teams(id) on delete cascade,
  permissions   text[] not null check (cardinality(permissions) between 1 and 14 and permissions <@ app.access_permissions()),
  scope_type    text not null check (scope_type in ('module', 'category', 'team', 'client', 'project', 'tender')),
  scope_id      text not null check (char_length(btrim(scope_id)) between 1 and 200),
  max_value     numeric(14, 2) check (max_value >= 0),          -- euro, excluding VAT
  expires_at    timestamptz,
  reason        text not null check (char_length(btrim(reason)) between 3 and 500),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by    uuid references public.profiles(id) on delete set null,
  decided_at    timestamptz,
  decision_note text check (char_length(decision_note) <= 500),
  created_at    timestamptz not null default now(),
  constraint access_requests_one_subject check ((for_user is null) <> (for_team is null))
);
create index access_requests_pending on public.access_requests (created_at) where status = 'pending';
create index access_requests_by on public.access_requests (requested_by);

create table public.access_grants (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references public.profiles(id) on delete cascade,
  team_id       uuid references public.access_teams(id) on delete cascade,
  permission    text not null check (permission = any (app.access_permissions())),
  scope_type    text not null check (scope_type in ('module', 'category', 'team', 'client', 'project', 'tender')),
  scope_id      text not null check (char_length(btrim(scope_id)) between 1 and 200),
  max_value     numeric(14, 2) check (max_value >= 0),          -- euro, excluding VAT; null = no limit
  expires_at    timestamptz,
  reason        text not null check (char_length(btrim(reason)) between 3 and 500),
  request_id    uuid references public.access_requests(id) on delete set null,
  granted_by    uuid references public.profiles(id) on delete set null,
  granted_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  revoked_by    uuid references public.profiles(id) on delete set null,
  revoke_reason text check (char_length(revoke_reason) <= 500),
  reminded_at   timestamptz,   -- the "ends in 7 days" reminder was sent
  expired_noted_at timestamptz, -- the nightly job recorded that it ended
  constraint access_grants_one_subject check ((user_id is null) <> (team_id is null))
);
create index access_grants_user on public.access_grants (user_id, permission) where revoked_at is null;
create index access_grants_team on public.access_grants (team_id, permission) where revoked_at is null;
create index access_grants_scope on public.access_grants (scope_type, scope_id);

-- History is kept: grants, teams and requests are never deleted (revoke / archive / withdraw instead).
revoke delete, truncate on public.access_grants, public.access_teams, public.access_requests from authenticated;

create or replace function app.access_admin_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not (app.is_admin() or app.is_service_role()) then
    raise exception 'Only an administrator can give, change or take away access' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

-- A scope must name something real (tenders and categories arrive with Part C).
-- Runs with system rights: a manager asking for a team / client / project they can't see still gets a clear answer.
create or replace function app.access_check_scope(p_type text, p_id text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_type = 'module' and p_id not in ('tenders') then
    raise exception 'Unknown module for access: %', p_id using errcode = '22023';
  elsif p_type = 'team' and not exists (select 1 from public.access_teams t where t.id = app.try_uuid(p_id) and t.archived_at is null) then
    raise exception 'That team doesn''t exist' using errcode = '22023';
  elsif p_type = 'client' and not exists (select 1 from public.clients c where c.id = app.try_uuid(p_id)) then
    raise exception 'That client doesn''t exist' using errcode = '22023';
  elsif p_type = 'project' and not exists (select 1 from public.projects p where p.id = app.try_uuid(p_id)) then
    raise exception 'That project doesn''t exist' using errcode = '22023';
  elsif p_type = 'tender' and app.try_uuid(p_id) is null then
    raise exception 'A tender is chosen by its id' using errcode = '22023';
  end if;
end;
$$;

create or replace function app.access_grants_before()
returns trigger language plpgsql set search_path = '' as $$
declare
  non_staff boolean;
begin
  if not (app.is_admin() or app.is_service_role()) then
    raise exception 'Only an administrator can give, change or take away access' using errcode = '42501';
  end if;
  non_staff := new.user_id is not null and not app.is_staff_user(new.user_id);
  if tg_op = 'INSERT' then
    perform app.access_check_scope(new.scope_type, new.scope_id);
    new.granted_by := coalesce(auth.uid(), new.granted_by);
    new.granted_at := now();
    new.revoked_at := null; new.revoked_by := null; new.reminded_at := null; new.expired_noted_at := null;
    -- Tender-only / external access always ends (90 days unless chosen).
    if non_staff and new.expires_at is null then new.expires_at := now() + interval '90 days'; end if;
    if new.expires_at is not null and new.expires_at <= now() then
      raise exception 'The end date must be in the future' using errcode = '22023';
    end if;
    return new;
  end if;
  -- Who / what / where can't change: revoke and give a new one instead.
  if new.user_id is distinct from old.user_id or new.team_id is distinct from old.team_id
     or new.permission is distinct from old.permission or new.scope_type is distinct from old.scope_type
     or new.scope_id is distinct from old.scope_id or new.granted_by is distinct from old.granted_by
     or new.granted_at is distinct from old.granted_at or new.request_id is distinct from old.request_id then
    raise exception 'Revoke this access and give a new one instead' using errcode = '22023';
  end if;
  if old.revoked_at is not null then
    raise exception 'This access was revoked — give a new one instead' using errcode = '22023';
  end if;
  if new.revoked_at is not null then
    if nullif(btrim(coalesce(new.revoke_reason, '')), '') is null then
      raise exception 'Write why the access is taken away' using errcode = '22023';
    end if;
    new.revoked_at := now();
    new.revoked_by := coalesce(auth.uid(), new.revoked_by);
  end if;
  if non_staff and new.expires_at is null then
    raise exception 'Tender-only and external access needs an end date' using errcode = '22023';
  end if;
  if new.expires_at is distinct from old.expires_at then
    new.reminded_at := null;
    new.expired_noted_at := null;
  end if;
  return new;
end;
$$;
create trigger access_grants_before before insert or update on public.access_grants
  for each row execute function app.access_grants_before();

create or replace function app.access_team_members_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not (app.is_admin() or app.is_service_role()) then
    raise exception 'Only an administrator can give, change or take away access' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'INSERT' then
    new.added_by := coalesce(auth.uid(), new.added_by);
    new.added_at := now();
  end if;
  if not app.is_staff_user(new.user_id) then
    if new.expires_at is null then new.expires_at := now() + interval '90 days'; end if;
  end if;
  if tg_op = 'INSERT' and new.expires_at is not null and new.expires_at <= now() then
    raise exception 'The end date must be in the future' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger access_team_members_before before insert or update or delete on public.access_team_members
  for each row execute function app.access_team_members_before();
create trigger access_teams_admin_only before insert or update on public.access_teams
  for each row execute function app.access_admin_only();

-- Requests: managers and above ask; only an administrator decides; the one who asked may withdraw.
create or replace function app.access_requests_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.permissions := (select array_agg(distinct x order by x) from unnest(new.permissions) x);
  end if;
  if app.is_service_role() then return new; end if;
  if tg_op = 'INSERT' then
    if not app.is_manager_or_above() then
      raise exception 'Only managers and administrators ask for access' using errcode = '42501';
    end if;
    perform app.access_check_scope(new.scope_type, new.scope_id);
    if new.for_user is not null and not app.is_active_user(new.for_user) then
      raise exception 'That person isn''t active in the app' using errcode = '22023';
    end if;
    new.requested_by := auth.uid();
    new.status := 'pending';
    new.decided_by := null; new.decided_at := null; new.decision_note := null;
    new.created_at := now();
    return new;
  end if;
  if old.status <> 'pending' then
    raise exception 'This request was already decided' using errcode = '22023';
  end if;
  if new.requested_by is distinct from old.requested_by or new.for_user is distinct from old.for_user
     or new.for_team is distinct from old.for_team or new.created_at is distinct from old.created_at then
    raise exception 'Ask again instead of changing who it''s for' using errcode = '22023';
  end if;
  if app.is_admin() then
    if new.status in ('approved', 'rejected') then
      new.decided_by := auth.uid();
      new.decided_at := now();
    end if;
    return new;
  end if;
  -- The one who asked can only withdraw it, nothing else.
  if old.requested_by = auth.uid() and new.status = 'withdrawn'
     and new.permissions = old.permissions and new.scope_type = old.scope_type and new.scope_id = old.scope_id
     and new.max_value is not distinct from old.max_value and new.expires_at is not distinct from old.expires_at
     and new.reason = old.reason and new.decided_by is null and new.decision_note is null then
    return new;
  end if;
  raise exception 'Only an administrator decides access requests' using errcode = '42501';
end;
$$;
create trigger access_requests_before before insert or update on public.access_requests
  for each row execute function app.access_requests_before();

-- Tell administrators about a new request, and the one who asked about the answer.
create or replace function app.access_requests_after()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who text := coalesce(app.person_name(new.for_user), (select t.name from public.access_teams t where t.id = new.for_team), 'someone');
  a uuid;
begin
  if tg_op = 'INSERT' then
    perform app.audit('created', 'access request', new.id, null, 'Access asked for ' || who, jsonb_build_object('permissions', new.permissions, 'scope', new.scope_type || ':' || new.scope_id));
    for a in select pr.id from public.profiles pr where pr.role = 'admin' and pr.status = 'active' and pr.account_kind = 'staff' loop
      perform app.notify(a, 'access_request', 'Access asked for ' || who,
        coalesce(app.person_name(new.requested_by), 'A manager') || ': ' || array_to_string(new.permissions, ', ') || ' — ' || new.reason,
        '/admin/access?tab=requests', null, null, new.requested_by);
    end loop;
  elsif new.status is distinct from old.status then
    perform app.audit(new.status, 'access request', new.id, null, 'Access for ' || who || ' ' || new.status,
      jsonb_build_object('status', jsonb_build_object('from', old.status, 'to', new.status), 'note', new.decision_note));
    if new.status in ('approved', 'rejected') then
      perform app.notify(new.requested_by, 'access_decision',
        'Access for ' || who || case new.status when 'approved' then ' approved' else ' not approved' end,
        coalesce(new.decision_note, array_to_string(new.permissions, ', ')), '/access', null, null, new.decided_by);
    end if;
  end if;
  return null;
end;
$$;
create trigger access_requests_after after insert or update on public.access_requests
  for each row execute function app.access_requests_after();

-- Audit: every grant given, changed, revoked; every team and team change.
create or replace function app.access_subject_name(p_user uuid, p_team uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(app.person_name(p_user), (select 'Team ' || t.name from public.access_teams t where t.id = p_team), 'Someone')
$$;

create or replace function app.audit_access_grants()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  t text := app.access_subject_name(new.user_id, new.team_id) || ' · ' || new.permission || ' on ' || new.scope_type || ' ' || new.scope_id;
begin
  if tg_op = 'INSERT' then
    perform app.audit('created', 'access grant', new.id, null, t, jsonb_build_object('expires_at', new.expires_at, 'max_value', new.max_value, 'reason', new.reason));
  elsif new.revoked_at is not null and old.revoked_at is null then
    perform app.audit('revoked', 'access grant', new.id, null, t, jsonb_build_object('reason', new.revoke_reason));
  elsif new.expired_noted_at is not null and old.expired_noted_at is null then
    perform app.audit('expired', 'access grant', new.id, null, t, jsonb_build_object('expires_at', new.expires_at));
  elsif new.expires_at is distinct from old.expires_at or new.max_value is distinct from old.max_value or new.reason is distinct from old.reason then
    perform app.audit('updated', 'access grant', new.id, null, t, app.diff(to_jsonb(old), to_jsonb(new), array['expires_at', 'max_value', 'reason']));
  end if;
  return null;
end;
$$;
create trigger access_grants_audit after insert or update on public.access_grants
  for each row execute function app.audit_access_grants();

create or replace function app.audit_access_teams()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform app.audit('created', 'access team', new.id, null, 'Team ' || new.name, '{}'::jsonb);
  else
    perform app.audit(case when new.archived_at is not null and old.archived_at is null then 'archived' else 'updated' end, 'access team', new.id, null, 'Team ' || new.name,
      app.diff(to_jsonb(old), to_jsonb(new), array['name', 'description', 'archived_at']));
  end if;
  return null;
end;
$$;
create trigger access_teams_audit after insert or update on public.access_teams
  for each row execute function app.audit_access_teams();

create or replace function app.audit_access_team_members()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.access_team_members;
  t text;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  t := coalesce(app.person_name(r.user_id), 'Someone') || ' · team ' || coalesce((select name from public.access_teams where id = r.team_id), '?');
  if tg_op = 'INSERT' then
    perform app.audit('created', 'access team member', r.team_id, null, t, jsonb_build_object('expires_at', new.expires_at));
  elsif tg_op = 'UPDATE' then
    if new.expires_at is distinct from old.expires_at then
      perform app.audit('updated', 'access team member', r.team_id, null, t, jsonb_build_object('expires_at', jsonb_build_object('from', old.expires_at, 'to', new.expires_at)));
    end if;
  else
    perform app.audit('deleted', 'access team member', r.team_id, null, t, '{}'::jsonb);
  end if;
  return null;
end;
$$;
create trigger access_team_members_audit after insert or update or delete on public.access_team_members
  for each row execute function app.audit_access_team_members();

-- Row rules.
alter table public.access_teams enable row level security;
alter table public.access_team_members enable row level security;
alter table public.access_grants enable row level security;
alter table public.access_requests enable row level security;

create policy "access teams: admins all" on public.access_teams for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy "access teams: members read" on public.access_teams for select to authenticated
  using (exists (select 1 from public.access_team_members m where m.team_id = access_teams.id and m.user_id = auth.uid()));
create policy "access team members: admins all" on public.access_team_members for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy "access team members: own" on public.access_team_members for select to authenticated using (user_id = auth.uid());
create policy "access grants: admins all" on public.access_grants for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy "access grants: own read" on public.access_grants for select to authenticated
  using (app.is_account_active() and (user_id = auth.uid()
         or team_id in (select m.team_id from public.access_team_members m where m.user_id = auth.uid())));
create policy "access requests: admins all" on public.access_requests for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy "access requests: managers ask" on public.access_requests for insert to authenticated
  with check (app.is_manager_or_above() and requested_by = auth.uid());
create policy "access requests: own read" on public.access_requests for select to authenticated
  using (requested_by = auth.uid() and app.is_active());
create policy "access requests: own withdraw" on public.access_requests for update to authenticated
  using (requested_by = auth.uid() and app.is_manager_or_above()) with check (requested_by = auth.uid());

-- Part C replaces this with the tender's people list. Until then nobody is "assigned" to a tender.
create or replace function app.tender_assigned(p_user uuid, p_tender text)
returns boolean language sql stable set search_path = '' as $$
  select false
$$;

-- THE permission check. p_ctx says what the record is: {"tender": id, "category": "…", "team": id,
-- "client": id, "project": id, "value": euro excl. VAT, "module": "tenders"}.
--   * Administrators: always (they see every tender).
--   * Everyone else: only an explicit grant to them or to a team they're in, not revoked, not ended, whose
--     scope covers the record and whose value limit (if any) covers its value (unknown value = not covered).
--   * Tender-only / external people also need the tender itself: a grant for that one tender, or being
--     assigned to it inside their pre-approved scope (Part C).
create or replace function app.user_can(p_user uuid, p_permission text, p_ctx jsonb default '{}'::jsonb)
returns boolean language sql stable security definer set search_path = '' as $$
  with me as (
    select p.id, p.role, p.account_kind from public.profiles p where p.id = p_user and p.status = 'active'
  ),
  live as (
    select g.* from public.access_grants g
    where g.permission = p_permission and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
      and (g.user_id = p_user or g.team_id in (
        select m.team_id from public.access_team_members m join public.access_teams t on t.id = m.team_id
        where m.user_id = p_user and t.archived_at is null and (m.expires_at is null or m.expires_at > now())))
      and (case g.scope_type
             when 'module' then g.scope_id = coalesce(p_ctx ->> 'module', 'tenders')
             else g.scope_id = p_ctx ->> g.scope_type end)
      and (g.max_value is null or (jsonb_typeof(p_ctx -> 'value') = 'number' and (p_ctx ->> 'value')::numeric <= g.max_value))
  )
  select coalesce((
    select case
      when me.account_kind = 'staff' and me.role = 'admin' then true
      when me.account_kind = 'staff' then exists (select 1 from live)
      else p_ctx ? 'tender' and (
        exists (select 1 from live where live.scope_type = 'tender')
        or (exists (select 1 from live) and app.tender_assigned(p_user, p_ctx ->> 'tender')))
    end
    from me
  ), false)
$$;

create or replace function app.can(p_permission text, p_ctx jsonb default '{}'::jsonb)
returns boolean language sql stable set search_path = '' as $$
  select app.user_can(auth.uid(), p_permission, p_ctx)
$$;

-- For the server (and the screens): "may I?" — only ever about the signed-in person.
create or replace function public.access_can(p_permission text, p_ctx jsonb default '{}'::jsonb)
returns boolean language sql stable set search_path = '' as $$
  select app.can(p_permission, coalesce(p_ctx, '{}'::jsonb))
$$;
revoke all on function public.access_can(text, jsonb) from public, anon;
grant execute on function public.access_can(text, jsonb) to authenticated;

-- An administrator decides a request in one step: approve (grants made, linked to the request) or reject.
create or replace function public.access_decide_request(p_request uuid, p_approve boolean, p_note text default null,
  p_expires_at timestamptz default null, p_max_value numeric default null)
returns uuid[] language plpgsql security invoker set search_path = '' as $$
declare
  r public.access_requests;
  made uuid[] := '{}';
  g uuid;
  p text;
begin
  if not app.is_admin() then
    raise exception 'Only an administrator decides access requests' using errcode = '42501';
  end if;
  select * into r from public.access_requests where id = p_request for update;
  if not found then raise exception 'That request doesn''t exist' using errcode = 'P0002'; end if;
  if r.status <> 'pending' then raise exception 'This request was already decided' using errcode = '22023'; end if;
  if p_approve then
    foreach p in array r.permissions loop
      insert into public.access_grants (user_id, team_id, permission, scope_type, scope_id, max_value, expires_at, reason, request_id)
      values (r.for_user, r.for_team, p, r.scope_type, r.scope_id, coalesce(p_max_value, r.max_value), coalesce(p_expires_at, r.expires_at),
              left('Request: ' || r.reason, 500), r.id)
      returning id into g;
      made := made || g;
    end loop;
  end if;
  update public.access_requests set status = case when p_approve then 'approved' else 'rejected' end,
    decision_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_request;
  return made;
end;
$$;
revoke all on function public.access_decide_request(uuid, boolean, text, timestamptz, numeric) from public, anon;
grant execute on function public.access_decide_request(uuid, boolean, text, timestamptz, numeric) to authenticated;

-- Daily (cron, service key only): "ends in 7 days" reminders, and record grants that ended.
create or replace function public.access_expiry_run()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  g record;
  a uuid;
  reminded int := 0;
  ended int := 0;
  what text;
begin
  for g in select * from public.access_grants
    where revoked_at is null and reminded_at is null and expires_at > now() and expires_at <= now() + interval '7 days'
    for update skip locked loop
    what := app.access_subject_name(g.user_id, g.team_id) || ': ' || g.permission || ' ends ' || to_char(g.expires_at at time zone 'Europe/Malta', 'FMDD Mon YYYY');
    if g.user_id is not null then
      perform app.notify(g.user_id, 'access_expiring', 'Your access ends soon', what, '/tenders', null, null, null);
    end if;
    for a in select pr.id from public.profiles pr where pr.role = 'admin' and pr.status = 'active' and pr.account_kind = 'staff' loop
      perform app.notify(a, 'access_expiring', 'Access ends in 7 days or less', what, '/admin/access?tab=expiring', null, null, null);
    end loop;
    update public.access_grants set reminded_at = now() where id = g.id;
    reminded := reminded + 1;
  end loop;
  for g in select * from public.access_grants
    where revoked_at is null and expired_noted_at is null and expires_at <= now()
    for update skip locked loop
    what := app.access_subject_name(g.user_id, g.team_id) || ': ' || g.permission || ' on ' || g.scope_type || ' ' || g.scope_id;
    if g.user_id is not null then
      perform app.notify(g.user_id, 'access_expired', 'Some of your access has ended', what, '/tenders', null, null, null);
    end if;
    for a in select pr.id from public.profiles pr where pr.role = 'admin' and pr.status = 'active' and pr.account_kind = 'staff' loop
      perform app.notify(a, 'access_expired', 'Access ended', what, '/admin/access?tab=expiring', null, null, null);
    end loop;
    update public.access_grants set expired_noted_at = now() where id = g.id;
    ended := ended + 1;
  end loop;
  return jsonb_build_object('reminded', reminded, 'ended', ended);
end;
$$;
revoke all on function public.access_expiry_run() from public, anon, authenticated;
grant execute on function public.access_expiry_run() to service_role;

-- Access-rights history is kept for good (decision: "audit history retained long-term"). The nightly
-- clean-up still empties the 30-day recycle bin and drops other audit rows after 2 years, as before.
create or replace function public.cleanup_audit()
returns void
language sql volatile security definer
set search_path = ''
as $$
  delete from public.deleted_tasks where deleted_at < now() - interval '30 days';
  delete from public.audit_log
   where created_at < now() - interval '2 years'
     and entity not in ('access grant', 'access team', 'access team member', 'access request', 'module access', 'user');
$$;
revoke all on function public.cleanup_audit() from public, anon, authenticated;
grant execute on function public.cleanup_audit() to service_role;

grant select, insert, update on public.access_teams, public.access_grants, public.access_requests to authenticated;
grant select, insert, update, delete on public.access_team_members to authenticated;
grant all on public.access_teams, public.access_team_members, public.access_grants, public.access_requests to service_role;

-- ------------------------------------------------------------------ Rollback
-- supabase/rollbacks/20270125000075_access_rights.sql puts everything back exactly as it was after 0074
-- (tested: the schema after 0075 + rollback is identical to the schema after 0074).
