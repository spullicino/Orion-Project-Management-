-- =====================================================================
-- 0058 · Leave: administrators and managers adjust leave for others
--   • Adding leave for someone can be approved at once ("Approve now"):
--     the employee is told it was added and approved.
--   • Approved (or waiting) leave can be changed: cancel some of its days,
--     or change the type, dates or how much. The days are checked again
--     and the employee is told. Everything is in the audit log.
-- Who: Time & Attendance managers and administrators (as for approving).
-- Needs 0045.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Apply for leave, now with "approve now" for managers.
-- ---------------------------------------------------------------------
drop function if exists public.ta_request_leave(uuid, uuid, date, date, text, numeric, text);

create or replace function public.ta_request_leave(
  p_user uuid,
  p_type uuid,
  p_from date,
  p_to date,
  p_unit text default 'day',
  p_hours numeric default null,
  p_note text default null,
  p_approve boolean default false
)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  manager boolean := app.is_module_manager('attendance');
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
  if p_user <> me and not manager then
    raise exception 'Only managers can apply for someone else' using errcode = '42501';
  end if;
  -- Approving straight away: managers for someone else; administrators also for themselves.
  if coalesce(p_approve, false) and not (manager and (p_user <> me or app.is_admin())) then
    raise exception 'Only managers can approve leave straight away' using errcode = '42501';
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
    insert into public.ta_leave_days (request_id, user_id, day, hours, status)
    values (req, p_user, d, per_day, case when p_approve then 'approved' else 'pending' end);
    n := n + 1;
  end loop;
  if n = 0 then
    raise exception 'Those dates have no working days (weekends and public holidays are skipped)' using errcode = 'P0001';
  end if;

  who := app.person_name(p_user);
  if p_approve then
    update public.ta_leave_requests set status = 'approved', decided_by = me, decided_at = now() where id = req;
    if p_user <> me then
      perform app.notify(p_user, 'leave.decision',
        app.person_name(me) || ' added your ' || lower(t.name) || ' (approved)',
        app.ta_dates_label(p_from, p_to), '/attendance/leave', null, null, me);
    end if;
    perform app.audit('approved', 'leave', req, null,
      who || ' · ' || t.name || ' · ' || app.ta_dates_label(p_from, p_to),
      jsonb_build_object('added_by_manager', true, 'days', n, 'days_approved', n));
  else
    -- Tell the approvers (Time & Attendance managers and administrators).
    for u in select x from app.module_people('attendance', true) x where x <> me loop
      perform app.notify(u, 'leave.request', who || ' asked for ' || lower(t.name),
        app.ta_dates_label(p_from, p_to) || case when p_user <> me then ' · added by ' || app.person_name(me) else '' end,
        '/attendance/leave?review=' || req, null, null, me);
    end loop;
  end if;
  return req;
end;
$$;

-- ---------------------------------------------------------------------
-- After days change: the request's status from its days.
-- ---------------------------------------------------------------------
create or replace function app.ta_leave_restatus(p_request uuid)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  a integer;
  p integer;
  rj integer;
  st text;
begin
  select count(*) filter (where status = 'approved'), count(*) filter (where status = 'pending'), count(*) filter (where status = 'rejected')
    into a, p, rj
  from public.ta_leave_days where request_id = p_request;
  st := case when a = 0 and p = 0 then 'cancelled' when p > 0 then 'pending' when rj > 0 then 'partly_approved' else 'approved' end;
  update public.ta_leave_requests set status = st,
    start_date = coalesce((select min(day) from public.ta_leave_days where request_id = p_request and status in ('approved', 'pending')), start_date),
    end_date = coalesce((select max(day) from public.ta_leave_days where request_id = p_request and status in ('approved', 'pending')), end_date)
  where id = p_request;
  return st;
end;
$$;
revoke all on function app.ta_leave_restatus(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Cancel some days of a request (e.g. they came back early).
-- ---------------------------------------------------------------------
create or replace function public.ta_cancel_leave_days(p_request uuid, p_days date[], p_reason text default null)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.ta_leave_requests%rowtype;
  t public.ta_leave_types%rowtype;
  me uuid := auth.uid();
  n integer;
  st text;
  label text;
begin
  if not app.is_module_manager('attendance') then
    raise exception 'Only Time & Attendance managers and administrators change leave' using errcode = '42501';
  end if;
  select * into r from public.ta_leave_requests where id = p_request for update;
  if not found then raise exception 'Request not found' using errcode = 'P0001'; end if;
  if r.status in ('cancelled', 'rejected') then raise exception 'This leave was cancelled or not approved' using errcode = 'P0001'; end if;

  update public.ta_leave_days set status = 'cancelled'
  where request_id = p_request and status in ('pending', 'approved') and day = any (coalesce(p_days, '{}'));
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Choose the days to cancel' using errcode = 'P0001'; end if;
  st := app.ta_leave_restatus(p_request);

  select * into t from public.ta_leave_types where id = r.type_id;
  select string_agg(to_char(x, 'Dy FMDD Mon'), ', ' order by x) into label from unnest(p_days) x;
  if r.user_id <> me then
    perform app.notify(r.user_id, 'leave.decision',
      case when st = 'cancelled' then 'Your ' || lower(t.name) || ' was cancelled' else n || ' day' || case when n = 1 then '' else 's' end || ' of your ' || lower(t.name) || ' cancelled' end,
      left(label, 300) || ' · by ' || app.person_name(me) || coalesce(' · “' || nullif(trim(p_reason), '') || '”', ''),
      '/attendance/leave', null, null, me);
  end if;
  perform app.audit('updated', 'leave', r.id, null,
    app.person_name(r.user_id) || ' · ' || t.name || ' · ' || n || ' day(s) cancelled',
    jsonb_strip_nulls(jsonb_build_object('days_cancelled', p_days, 'reason', nullif(trim(p_reason), ''))));
  return st;
end;
$$;

-- ---------------------------------------------------------------------
-- Change a request: type, dates, how much. Days are worked out again;
-- approved leave stays approved, waiting leave stays waiting.
-- ---------------------------------------------------------------------
create or replace function public.ta_change_leave(
  p_request uuid,
  p_type uuid,
  p_from date,
  p_to date,
  p_unit text default 'day',
  p_hours numeric default null,
  p_reason text default null
)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.ta_leave_requests%rowtype;
  t_old public.ta_leave_types%rowtype;
  t public.ta_leave_types%rowtype;
  me uuid := auth.uid();
  sched record;
  per_day numeric;
  d date;
  n integer := 0;
  clash date;
  day_status text;
  st text;
  before_label text;
begin
  if not app.is_module_manager('attendance') then
    raise exception 'Only Time & Attendance managers and administrators change leave' using errcode = '42501';
  end if;
  select * into r from public.ta_leave_requests where id = p_request for update;
  if not found then raise exception 'Request not found' using errcode = 'P0001'; end if;
  if r.status in ('cancelled', 'rejected') then raise exception 'This leave was cancelled or not approved' using errcode = 'P0001'; end if;
  select * into t from public.ta_leave_types where id = p_type and (active or id = r.type_id);
  if not found then raise exception 'Choose the type of leave' using errcode = 'P0001'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Check the dates' using errcode = 'P0001'; end if;
  if p_to > p_from + 366 then raise exception 'Leave can be at most a year at a time' using errcode = 'P0001'; end if;
  if p_unit not in ('day', 'half_am', 'half_pm', 'hours') then raise exception 'Invalid choice' using errcode = 'P0001'; end if;
  if p_unit <> 'day' and p_to <> p_from then raise exception 'A half day or hours is for one date' using errcode = 'P0001'; end if;

  select * into sched from app.ta_schedule(r.user_id);
  per_day := case p_unit when 'day' then sched.daily_hours when 'hours' then p_hours else round(sched.daily_hours / 2, 2) end;
  if per_day is null or per_day <= 0 or per_day > sched.daily_hours then
    raise exception 'Hours must be between 0 and %', sched.daily_hours using errcode = 'P0001';
  end if;

  -- Other leave on the new days (not counting this request).
  select ld.day into clash
  from public.ta_leave_days ld
  join generate_series(p_from, p_to, interval '1 day') g(x) on ld.day = g.x::date
  where ld.user_id = r.user_id and ld.request_id <> r.id and ld.status in ('pending', 'approved')
  group by ld.day
  having sum(ld.hours) + per_day > sched.daily_hours
  limit 1;
  if clash is not null then
    raise exception 'There''s already other leave on %', to_char(clash, 'FMDD Mon YYYY') using errcode = 'P0001';
  end if;

  select * into t_old from public.ta_leave_types where id = r.type_id;
  before_label := t_old.name || ' · ' || app.ta_dates_label(r.start_date, r.end_date);
  day_status := case when r.status = 'pending' then 'pending' else 'approved' end;

  delete from public.ta_leave_days where request_id = r.id;
  for d in select g::date from generate_series(p_from, p_to, interval '1 day') g loop
    continue when not (extract(isodow from d)::smallint = any (sched.work_days));
    continue when exists (select 1 from public.as_holidays h where h.day = d);
    insert into public.ta_leave_days (request_id, user_id, day, hours, status) values (r.id, r.user_id, d, per_day, day_status);
    n := n + 1;
  end loop;
  if n = 0 then
    raise exception 'Those dates have no working days (weekends and public holidays are skipped)' using errcode = 'P0001';
  end if;

  update public.ta_leave_requests
     set type_id = p_type, start_date = p_from, end_date = p_to, unit = p_unit,
         decided_by = case when status = 'pending' then decided_by else me end,
         decided_at = case when status = 'pending' then decided_at else now() end
   where id = r.id;
  st := app.ta_leave_restatus(r.id);

  if r.user_id <> me then
    perform app.notify(r.user_id, 'leave.decision', 'Your leave was changed',
      before_label || ' → ' || t.name || ' · ' || app.ta_dates_label(p_from, p_to) || ' · by ' || app.person_name(me)
        || coalesce(' · “' || nullif(trim(p_reason), '') || '”', ''),
      '/attendance/leave', null, null, me);
  end if;
  perform app.audit('updated', 'leave', r.id, null,
    app.person_name(r.user_id) || ' · ' || t.name || ' · ' || app.ta_dates_label(p_from, p_to),
    jsonb_strip_nulls(jsonb_build_object('before', before_label, 'unit', p_unit, 'days', n, 'reason', nullif(trim(p_reason), ''))));
  return st;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'ta_request_leave(uuid, uuid, date, date, text, numeric, text, boolean)',
    'ta_cancel_leave_days(uuid, date[], text)',
    'ta_change_leave(uuid, uuid, date, date, text, numeric, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
