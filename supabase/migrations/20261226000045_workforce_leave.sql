-- =====================================================================
-- Orion Projects — 0045 Time & Attendance stage 2: leave
--
--  * Employees apply for leave (managers/administrators can apply for
--    someone): full days, a half day (morning/afternoon) or some hours.
--    Days the person doesn't work and Malta public holidays are skipped.
--  * Time & Attendance managers and administrators approve some or all of
--    the days, or reject, with a comment. Everyone involved is notified.
--  * Employees cancel a request while it's pending, or before it starts.
--  * Balance per calendar year: allowance (employee details, default 192 h)
--    + adjustments (e.g. the opening balance, by administrators/HR, with a
--    reason) − approved leave of types that come off annual leave.
--  * A certificate (e.g. sick) can be added to a request.
--  * Nobody is reminded to post a daily update on a day they're on leave.
-- All writes go through the functions below. Needs 0044.
-- =====================================================================

create table public.ta_leave_requests (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  type_id         uuid not null references public.ta_leave_types (id),
  start_date      date not null,
  end_date        date not null,
  unit            text not null default 'day' check (unit in ('day', 'half_am', 'half_pm', 'hours')),
  note            text check (char_length(note) <= 1000),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'partly_approved', 'rejected', 'cancelled')),
  requested_by    uuid references public.profiles (id) on delete set null,
  decided_by      uuid references public.profiles (id) on delete set null,
  decided_at      timestamptz,
  decision_note   text check (char_length(decision_note) <= 1000),
  certificate_path text,
  certificate_name text check (char_length(certificate_name) <= 255),
  created_at      timestamptz not null default now(),
  check (end_date >= start_date and end_date <= start_date + 366)
);
create index ta_leave_requests_user_idx on public.ta_leave_requests (user_id, start_date desc);
create index ta_leave_requests_pending_idx on public.ta_leave_requests (created_at) where status = 'pending';

-- One row per working day of a request.
create table public.ta_leave_days (
  request_id uuid not null references public.ta_leave_requests (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  day        date not null,
  hours      numeric(5, 2) not null check (hours > 0 and hours <= 24),
  status     text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  primary key (request_id, day)
);
create index ta_leave_days_user_day_idx on public.ta_leave_days (user_id, day);

-- Balance changes by administrators/HR: e.g. the leave already taken before using the app.
create table public.ta_leave_adjustments (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  year       smallint not null check (year between 2000 and 2100),
  hours      numeric(6, 2) not null check (hours <> 0 and hours between -1000 and 1000),
  reason     text not null check (char_length(trim(reason)) between 3 and 300),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index ta_leave_adjustments_user_idx on public.ta_leave_adjustments (user_id, year);

alter table public.ta_leave_requests enable row level security;
alter table public.ta_leave_days enable row level security;
alter table public.ta_leave_adjustments enable row level security;
create policy "ta leave: own or managers/HR read" on public.ta_leave_requests for select to authenticated
  using ((user_id = auth.uid() and app.has_module('attendance')) or app.can_see_all_attendance());
create policy "ta leave days: own or managers/HR read" on public.ta_leave_days for select to authenticated
  using ((user_id = auth.uid() and app.has_module('attendance')) or app.can_see_all_attendance());
create policy "ta leave adjustments: own or managers/HR read" on public.ta_leave_adjustments for select to authenticated
  using ((user_id = auth.uid() and app.has_module('attendance')) or app.can_see_all_attendance());
create policy "ta leave adjustments: HR add" on public.ta_leave_adjustments for insert to authenticated
  with check (app.is_hr() and created_by = auth.uid());
revoke all on public.ta_leave_requests, public.ta_leave_days, public.ta_leave_adjustments from public, anon, authenticated;
grant select on public.ta_leave_requests, public.ta_leave_days to authenticated;
grant select, insert on public.ta_leave_adjustments to authenticated;
grant all on public.ta_leave_requests, public.ta_leave_days, public.ta_leave_adjustments to service_role;

-- Malta public holidays (kept with Aftersales) are also needed by Time & Attendance.
drop policy if exists "as holidays: attendance read" on public.as_holidays;
create policy "as holidays: attendance read" on public.as_holidays for select to authenticated using (app.has_module('attendance'));

-- Balance changes go to the audit log.
create or replace function app.ta_leave_adjustment_audit()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform app.audit('created', 'leave', new.id, null,
    app.person_name(new.user_id) || ' · leave balance ' || case when new.hours > 0 then '+' else '' end || new.hours || ' h (' || new.year || ')',
    jsonb_build_object('reason', new.reason));
  return new;
end;
$$;
create trigger ta_leave_adjustments_audit after insert on public.ta_leave_adjustments
  for each row execute function app.ta_leave_adjustment_audit();

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
-- An employee's normal hours per day and working days (defaults: 8 h, Mon–Fri).
create or replace function app.ta_schedule(p_user uuid, out daily_hours numeric, out work_days smallint[])
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select e.daily_hours from public.ta_employees e where e.user_id = p_user), 8),
         coalesce((select e.work_days from public.ta_employees e where e.user_id = p_user), '{1,2,3,4,5}'::smallint[])
$$;

create or replace function app.ta_has_attendance(p_user uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.status = 'active'
                 and (p.role = 'admin' or exists (select 1 from public.module_access a where a.user_id = p_user and a.module = 'attendance')))
$$;

-- "8 Dec 2026" / "7–9 Dec 2026"
create or replace function app.ta_dates_label(p_from date, p_to date)
returns text
language sql immutable
set search_path = ''
as $$
  select case when p_from = p_to then to_char(p_from, 'FMDD Mon YYYY')
              else to_char(p_from, 'FMDD Mon') || ' – ' || to_char(p_to, 'FMDD Mon YYYY') end
$$;

-- ---------------------------------------------------------------------
-- Apply for leave
-- ---------------------------------------------------------------------
create or replace function public.ta_request_leave(
  p_user uuid,
  p_type uuid,
  p_from date,
  p_to date,
  p_unit text default 'day',
  p_hours numeric default null,
  p_note text default null
)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  sched record;
  t public.ta_leave_types%rowtype;
  per_day numeric;
  req uuid;
  d date;
  n integer := 0;
  clash date;
  who text;
  u uuid;
begin
  if me is null or not app.has_module('attendance') then
    raise exception 'You don''t have Time & Attendance' using errcode = '42501';
  end if;
  if p_user is null then p_user := me; end if;
  if p_user <> me and not app.is_module_manager('attendance') then
    raise exception 'Only managers can apply for someone else' using errcode = '42501';
  end if;
  if not app.ta_has_attendance(p_user) then
    raise exception 'That person doesn''t have Time & Attendance' using errcode = 'P0001';
  end if;
  select * into t from public.ta_leave_types where id = p_type and active;
  if not found then raise exception 'Choose the type of leave' using errcode = 'P0001'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Check the dates' using errcode = 'P0001'; end if;
  if p_to > p_from + 366 then raise exception 'Leave can be at most a year at a time' using errcode = 'P0001'; end if;
  if p_unit not in ('day', 'half_am', 'half_pm', 'hours') then raise exception 'Invalid choice' using errcode = 'P0001'; end if;
  if p_unit <> 'day' and p_to <> p_from then raise exception 'A half day or hours is for one date' using errcode = 'P0001'; end if;

  select * into sched from app.ta_schedule(p_user);
  per_day := case p_unit
    when 'day' then sched.daily_hours
    when 'hours' then p_hours
    else round(sched.daily_hours / 2, 2)
  end;
  if per_day is null or per_day <= 0 or per_day > sched.daily_hours then
    raise exception 'Hours must be between 0 and %', sched.daily_hours using errcode = 'P0001';
  end if;

  -- Already on leave (or asked) for one of these days?
  select ld.day into clash
  from public.ta_leave_days ld
  join generate_series(p_from, p_to, interval '1 day') g(x) on ld.day = g.x::date
  where ld.user_id = p_user and ld.status in ('pending', 'approved')
  group by ld.day
  having sum(ld.hours) + per_day > sched.daily_hours
  limit 1;
  if clash is not null then
    raise exception 'There''s already leave on %', to_char(clash, 'FMDD Mon YYYY') using errcode = 'P0001';
  end if;

  insert into public.ta_leave_requests (user_id, type_id, start_date, end_date, unit, note, requested_by)
  values (p_user, p_type, p_from, p_to, p_unit, nullif(left(trim(p_note), 1000), ''), me)
  returning id into req;

  for d in select g::date from generate_series(p_from, p_to, interval '1 day') g loop
    continue when not (extract(isodow from d)::smallint = any (sched.work_days));
    continue when exists (select 1 from public.as_holidays h where h.day = d);
    insert into public.ta_leave_days (request_id, user_id, day, hours) values (req, p_user, d, per_day);
    n := n + 1;
  end loop;
  if n = 0 then
    raise exception 'Those dates have no working days (weekends and public holidays are skipped)' using errcode = 'P0001';
  end if;

  -- Tell the approvers (Time & Attendance managers and administrators).
  who := app.person_name(p_user);
  for u in select x from app.module_people('attendance', true) x where x <> me loop
    perform app.notify(u, 'leave.request', who || ' asked for ' || lower(t.name),
      app.ta_dates_label(p_from, p_to) || case when p_user <> me then ' · added by ' || app.person_name(me) else '' end,
      '/attendance/leave?review=' || req, null, null, me);
  end loop;
  return req;
end;
$$;

-- ---------------------------------------------------------------------
-- Approve some or all days, or reject
-- ---------------------------------------------------------------------
create or replace function public.ta_decide_leave(p_request uuid, p_approve date[], p_note text default null)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.ta_leave_requests%rowtype;
  t public.ta_leave_types%rowtype;
  total integer;
  ok integer;
  st text;
begin
  if not app.is_module_manager('attendance') then
    raise exception 'Only Time & Attendance managers and administrators approve leave' using errcode = '42501';
  end if;
  select * into r from public.ta_leave_requests where id = p_request for update;
  if not found then raise exception 'Request not found' using errcode = 'P0001'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been dealt with' using errcode = 'P0001'; end if;

  update public.ta_leave_days set status = case when day = any (coalesce(p_approve, '{}')) then 'approved' else 'rejected' end
  where request_id = p_request and status = 'pending';
  select count(*), count(*) filter (where status = 'approved') into total, ok from public.ta_leave_days where request_id = p_request;
  st := case when ok = 0 then 'rejected' when ok = total then 'approved' else 'partly_approved' end;
  update public.ta_leave_requests
     set status = st, decided_by = auth.uid(), decided_at = now(), decision_note = nullif(left(trim(p_note), 1000), '')
   where id = p_request;

  select * into t from public.ta_leave_types where id = r.type_id;
  perform app.notify(r.user_id, 'leave.decision',
    'Your ' || lower(t.name) || ' was ' || case st when 'approved' then 'approved' when 'rejected' then 'not approved' else 'approved for ' || ok || ' of ' || total || ' days' end,
    app.ta_dates_label(r.start_date, r.end_date) || coalesce(' · “' || nullif(trim(p_note), '') || '”', ''),
    '/attendance/leave', null, null, auth.uid());
  perform app.audit(case when ok = 0 then 'rejected' else 'approved' end, 'leave', r.id, null,
    app.person_name(r.user_id) || ' · ' || t.name || ' · ' || app.ta_dates_label(r.start_date, r.end_date),
    jsonb_strip_nulls(jsonb_build_object('days_approved', ok, 'days', total, 'note', nullif(trim(p_note), ''))));
  return st;
end;
$$;

-- ---------------------------------------------------------------------
-- Cancel: the employee while pending or before it starts; managers any time
-- ---------------------------------------------------------------------
create or replace function public.ta_cancel_leave(p_request uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.ta_leave_requests%rowtype;
  t public.ta_leave_types%rowtype;
  me uuid := auth.uid();
  manager boolean := app.is_module_manager('attendance');
  u uuid;
begin
  select * into r from public.ta_leave_requests where id = p_request for update;
  if not found or not (r.user_id = me or manager) or not app.has_module('attendance') then
    raise exception 'Request not found' using errcode = 'P0001';
  end if;
  if r.status in ('cancelled', 'rejected') then return; end if;
  if not manager and r.status <> 'pending' and r.start_date <= (now() at time zone 'Europe/Malta')::date then
    raise exception 'This leave has already started — ask your manager to change it' using errcode = 'P0001';
  end if;
  update public.ta_leave_days set status = 'cancelled' where request_id = p_request and status in ('pending', 'approved');
  update public.ta_leave_requests set status = 'cancelled' where id = p_request;
  select * into t from public.ta_leave_types where id = r.type_id;
  if r.user_id = me then
    -- The approvers are told if they had already approved it.
    if r.status <> 'pending' then
      for u in select x from app.module_people('attendance', true) x where x <> me loop
        perform app.notify(u, 'leave.request', app.person_name(me) || ' cancelled their ' || lower(t.name),
          app.ta_dates_label(r.start_date, r.end_date), '/attendance/leave', null, null, me);
      end loop;
    end if;
  else
    perform app.notify(r.user_id, 'leave.decision', 'Your ' || lower(t.name) || ' was cancelled',
      app.ta_dates_label(r.start_date, r.end_date) || ' · by ' || app.person_name(me), '/attendance/leave', null, null, me);
  end if;
  perform app.audit('cancelled', 'leave', r.id, null, app.person_name(r.user_id) || ' · ' || t.name || ' · ' || app.ta_dates_label(r.start_date, r.end_date), '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- A certificate on a request (file in the leave-files bucket)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('leave-files', 'leave-files', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'])
on conflict (id) do nothing;

-- <user_id>/<request_id>/<file>: the person themselves, or managers/HR.
create or replace function app.can_see_leave_file(p_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.ta_leave_requests r
    where r.id = app.try_uuid(app.path_folder(p_name, 2)) and r.user_id = app.try_uuid(app.path_folder(p_name, 1))
      and ((r.user_id = auth.uid() and app.has_module('attendance')) or app.can_see_all_attendance())
  )
$$;
create or replace function app.can_add_leave_file(p_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.ta_leave_requests r
    where r.id = app.try_uuid(app.path_folder(p_name, 2)) and r.user_id = app.try_uuid(app.path_folder(p_name, 1))
      and r.status <> 'cancelled'
      and ((r.user_id = auth.uid() and app.has_module('attendance')) or app.is_module_manager('attendance'))
  )
$$;
create policy "leave files: read" on storage.objects for select to authenticated
  using (bucket_id = 'leave-files' and app.can_see_leave_file(name));
create policy "leave files: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'leave-files' and app.can_add_leave_file(name));
create policy "leave files: replace" on storage.objects for update to authenticated
  using (bucket_id = 'leave-files' and app.can_add_leave_file(name));

create or replace function public.ta_attach_certificate(p_request uuid, p_path text, p_name text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare r public.ta_leave_requests%rowtype;
begin
  select * into r from public.ta_leave_requests where id = p_request;
  if not found or not ((r.user_id = auth.uid() and app.has_module('attendance')) or app.is_module_manager('attendance')) then
    raise exception 'Request not found' using errcode = 'P0001';
  end if;
  if p_path is null or p_path not like r.user_id || '/' || r.id || '/%' then
    raise exception 'Invalid file' using errcode = 'P0001';
  end if;
  update public.ta_leave_requests set certificate_path = p_path, certificate_name = left(p_name, 255) where id = p_request;
end;
$$;

-- ---------------------------------------------------------------------
-- Balance for a year (hours): allowance + adjustments − approved annual leave
-- ---------------------------------------------------------------------
create or replace function public.ta_leave_balance(p_user uuid, p_year integer)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  allowance numeric;
  adj numeric;
  taken numeric;
  booked numeric;
  pending numeric;
  today date := (now() at time zone 'Europe/Malta')::date;
  daily numeric;
begin
  if not ((p_user = auth.uid() and app.has_module('attendance')) or app.can_see_all_attendance()) then
    return null;
  end if;
  allowance := coalesce((select e.annual_leave_hours from public.ta_employees e where e.user_id = p_user), 192);
  daily := (select s.daily_hours from app.ta_schedule(p_user) s);
  adj := coalesce((select sum(a.hours) from public.ta_leave_adjustments a where a.user_id = p_user and a.year = p_year), 0);
  select coalesce(sum(ld.hours) filter (where ld.status = 'approved' and ld.day <= today), 0),
         coalesce(sum(ld.hours) filter (where ld.status = 'approved' and ld.day > today), 0),
         coalesce(sum(ld.hours) filter (where ld.status = 'pending'), 0)
    into taken, booked, pending
  from public.ta_leave_days ld
  join public.ta_leave_requests r on r.id = ld.request_id
  join public.ta_leave_types t on t.id = r.type_id
  where ld.user_id = p_user and t.deducts_annual and extract(year from ld.day) = p_year;
  return jsonb_build_object(
    'year', p_year, 'allowance', allowance, 'adjustments', adj, 'taken', taken, 'booked', booked, 'pending', pending,
    'remaining', allowance + adj - taken - booked, 'daily_hours', daily);
end;
$$;

-- People on (approved) leave on a day — for "Who's in".
create or replace function public.ta_on_leave(p_day date default null)
returns table (user_id uuid, type_name text, color text, hours numeric)
language sql stable security definer
set search_path = ''
as $$
  select ld.user_id, t.name, t.color, sum(ld.hours)
  from public.ta_leave_days ld
  join public.ta_leave_requests r on r.id = ld.request_id
  join public.ta_leave_types t on t.id = r.type_id
  where ld.day = coalesce(p_day, (now() at time zone 'Europe/Malta')::date) and ld.status = 'approved'
    and ((ld.user_id = auth.uid() and app.has_module('attendance')) or app.can_see_all_attendance())
  group by ld.user_id, t.name, t.color
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'ta_request_leave(uuid, uuid, date, date, text, numeric, text)', 'ta_decide_leave(uuid, date[], text)',
    'ta_cancel_leave(uuid)', 'ta_attach_certificate(uuid, text, text)', 'ta_leave_balance(uuid, integer)', 'ta_on_leave(date)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- No daily update reminder on a day someone is on leave
-- ---------------------------------------------------------------------
create or replace function public.queue_daily_update_reminders(p_now timestamptz default now())
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  s        public.app_settings%rowtype;
  local_ts timestamp := p_now at time zone 'Europe/Malta';
  today    date := (p_now at time zone 'Europe/Malta')::date;
  n        integer := 0;
  r        record;
begin
  update public.app_settings set reminder_checked_at = p_now where id returning * into s;

  if not s.daily_reminder_enabled
     or s.daily_reminder_sent_on is not distinct from today
     or not (extract(isodow from today)::smallint = any (s.daily_update_weekdays))
     or local_ts::time < s.daily_reminder_time
     or local_ts::time > s.daily_reminder_time + interval '3 hours' then
    return 0;
  end if;

  update public.app_settings set daily_reminder_sent_on = today where id;

  for r in
    select pr.id
    from public.profiles pr
    where pr.role = 'technician' and pr.status = 'active'
      and exists (
        select 1 from public.project_members pm
        join public.projects p on p.id = pm.project_id
        where pm.user_id = pr.id and p.status = 'active' and not p.is_template
      )
      and not exists (
        select 1 from public.daily_updates du where du.author_id = pr.id and du.work_date = today
      )
      -- On approved leave today (Time & Attendance).
      and not exists (
        select 1 from public.ta_leave_days ld where ld.user_id = pr.id and ld.day = today and ld.status = 'approved'
      )
  loop
    perform app.notify(
      r.id, 'daily.reminder',
      'Time to post today''s daily update',
      'What did you do today? Add a few words and photos — it only takes a minute.',
      '/daily-update', null, null, null
    );
    n := n + 1;
  end loop;
  return n;
end;
$$;
