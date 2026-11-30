-- =====================================================================
-- Orion Projects — 0046 Time & Attendance stage 3: daily hours per
-- project, approval, and punch correction requests
--
--  * Each person's day is split into lines: a project, an Aftersales
--    ticket or another job, with start, finish and break. The app drafts
--    it from the punches; a Time & Attendance manager (or administrator)
--    adjusts it and approves it. Status: working, absent or public holiday
--    (leave comes from the Leave tab).
--  * Once approved the day is locked: changing it again needs a reason and
--    goes to the audit log.
--  * Employees ask for a punch to be corrected ("I forgot to punch out at
--    17:00"); a manager approves (the punch is added) or not. Both are told.
-- All writes go through the functions below. Needs 0045.
-- =====================================================================

create table public.ta_days (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  day         date not null,
  status      text not null default 'working' check (status in ('working', 'absent', 'holiday')),
  note        text check (char_length(note) <= 1000),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  primary key (user_id, day)
);

create table public.ta_day_lines (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  day         date not null,
  kind        text not null check (kind in ('project', 'ticket', 'other')),
  project_id  uuid references public.projects (id) on delete set null,
  ticket_id   uuid references public.as_tickets (id) on delete set null,
  label       text check (char_length(label) <= 200),     -- other job / service call / notes
  start_time  time not null,
  end_time    time not null,
  break_min   integer not null default 0 check (break_min between 0 and 600),
  minutes     integer not null check (minutes between 0 and 1440),
  position    smallint not null default 0,
  foreign key (user_id, day) references public.ta_days (user_id, day) on delete cascade
);
create index ta_day_lines_day_idx on public.ta_day_lines (user_id, day);
create index ta_day_lines_project_idx on public.ta_day_lines (project_id, day) where project_id is not null;

create table public.ta_punch_requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  kind          text not null check (kind in ('in', 'out')),
  at            timestamptz not null,
  reason        text not null check (char_length(trim(reason)) between 3 and 300),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by    uuid references public.profiles (id) on delete set null,
  decided_at    timestamptz,
  decision_note text check (char_length(decision_note) <= 300),
  punch_id      uuid references public.ta_punches (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index ta_punch_requests_pending_idx on public.ta_punch_requests (created_at) where status = 'pending';

alter table public.ta_days enable row level security;
alter table public.ta_day_lines enable row level security;
alter table public.ta_punch_requests enable row level security;
create policy "ta days: own or managers/HR read" on public.ta_days for select to authenticated
  using ((user_id = auth.uid() and app.has_module('attendance')) or app.can_see_all_attendance());
create policy "ta day lines: own or managers/HR read" on public.ta_day_lines for select to authenticated
  using ((user_id = auth.uid() and app.has_module('attendance')) or app.can_see_all_attendance());
create policy "ta punch requests: own or managers/HR read" on public.ta_punch_requests for select to authenticated
  using ((user_id = auth.uid() and app.has_module('attendance')) or app.can_see_all_attendance());
revoke all on public.ta_days, public.ta_day_lines, public.ta_punch_requests from public, anon, authenticated;
grant select on public.ta_days, public.ta_day_lines, public.ta_punch_requests to authenticated;
grant all on public.ta_days, public.ta_day_lines, public.ta_punch_requests to service_role;

-- ---------------------------------------------------------------------
-- Save and approve a day: status, lines and an optional note.
-- p_lines: [{kind, project_id, ticket_id, label, start, end, break_min}]
-- Changing an already approved day needs p_reason (kept in the audit log).
-- ---------------------------------------------------------------------
create or replace function public.ta_approve_day(
  p_user uuid,
  p_day date,
  p_status text,
  p_lines jsonb,
  p_note text default null,
  p_reason text default null
)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  existing public.ta_days%rowtype;
  l jsonb;
  s time;
  e time;
  brk integer;
  mins integer;
  total integer := 0;
  i integer := 0;
  k text;
begin
  if not app.is_module_manager('attendance') then
    raise exception 'Only Time & Attendance managers and administrators approve hours' using errcode = '42501';
  end if;
  if not app.ta_has_attendance(p_user) then
    raise exception 'That person doesn''t have Time & Attendance' using errcode = 'P0001';
  end if;
  if p_status not in ('working', 'absent', 'holiday') then raise exception 'Invalid status' using errcode = 'P0001'; end if;
  if p_day > (now() at time zone 'Europe/Malta')::date then raise exception 'That day hasn''t happened yet' using errcode = 'P0001'; end if;
  if jsonb_typeof(coalesce(p_lines, '[]')) <> 'array' or jsonb_array_length(coalesce(p_lines, '[]')) > 30 then
    raise exception 'Invalid lines' using errcode = 'P0001';
  end if;

  select * into existing from public.ta_days where user_id = p_user and day = p_day for update;
  if existing.approved_at is not null and nullif(trim(p_reason), '') is null then
    raise exception 'This day is already approved — write why it''s being changed' using errcode = 'P0001';
  end if;

  insert into public.ta_days (user_id, day, status, note, approved_by, approved_at)
  values (p_user, p_day, p_status, nullif(left(trim(p_note), 1000), ''), auth.uid(), now())
  on conflict (user_id, day) do update set status = excluded.status, note = excluded.note, approved_by = excluded.approved_by, approved_at = excluded.approved_at;
  delete from public.ta_day_lines where user_id = p_user and day = p_day;

  if p_status = 'working' then
    for l in select * from jsonb_array_elements(coalesce(p_lines, '[]')) loop
      k := l ->> 'kind';
      if k not in ('project', 'ticket', 'other') then raise exception 'Invalid line' using errcode = 'P0001'; end if;
      if k = 'project' and (l ->> 'project_id') is null then raise exception 'Choose the project on each project line' using errcode = 'P0001'; end if;
      if k = 'ticket' and (l ->> 'ticket_id') is null then raise exception 'Choose the ticket on each ticket line' using errcode = 'P0001'; end if;
      if k = 'other' and nullif(trim(l ->> 'label'), '') is null then raise exception 'Write what the other job was' using errcode = 'P0001'; end if;
      s := (l ->> 'start')::time;
      e := (l ->> 'end')::time;
      brk := coalesce((l ->> 'break_min')::integer, 0);
      -- A finish before the start means past midnight.
      mins := (extract(epoch from (e - s))::integer / 60 + 1440) % 1440 - brk;
      if mins <= 0 then raise exception 'Each line needs a finish after its start (and less break than that)' using errcode = 'P0001'; end if;
      total := total + mins;
      insert into public.ta_day_lines (user_id, day, kind, project_id, ticket_id, label, start_time, end_time, break_min, minutes, position)
      values (p_user, p_day, k,
              case when k = 'project' then (l ->> 'project_id')::uuid end,
              case when k = 'ticket' then (l ->> 'ticket_id')::uuid end,
              nullif(left(trim(l ->> 'label'), 200), ''), s, e, brk, mins, i);
      i := i + 1;
    end loop;
    if total > 1440 then raise exception 'More than 24 hours in one day' using errcode = 'P0001'; end if;
  end if;

  if existing.approved_at is not null then
    perform app.audit('updated', 'hours', null, null,
      app.person_name(p_user) || ' · hours on ' || to_char(p_day, 'FMDD Mon YYYY') || ' changed',
      jsonb_build_object('reason', trim(p_reason), 'hours', round(total / 60.0, 2), 'status', p_status));
  end if;
  return total;
end;
$$;

-- Back to "not approved" (with a reason).
create or replace function public.ta_reopen_day(p_user uuid, p_day date, p_reason text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not app.is_module_manager('attendance') then
    raise exception 'Only Time & Attendance managers and administrators approve hours' using errcode = '42501';
  end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Write why' using errcode = 'P0001'; end if;
  delete from public.ta_days where user_id = p_user and day = p_day;
  if found then
    perform app.audit('updated', 'hours', null, null, app.person_name(p_user) || ' · hours on ' || to_char(p_day, 'FMDD Mon YYYY') || ' un-approved',
      jsonb_build_object('reason', trim(p_reason)));
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Punch correction requests
-- ---------------------------------------------------------------------
create or replace function public.ta_request_punch_fix(p_kind text, p_at timestamptz, p_reason text)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  rid uuid;
  u uuid;
begin
  if me is null or not app.has_module('attendance') then
    raise exception 'You don''t have Time & Attendance' using errcode = '42501';
  end if;
  if p_kind not in ('in', 'out') then raise exception 'Invalid punch' using errcode = 'P0001'; end if;
  if p_at is null or p_at > now() + interval '1 minute' or p_at < now() - interval '62 days' then
    raise exception 'Choose a time in the last two months' using errcode = 'P0001';
  end if;
  if nullif(trim(p_reason), '') is null or char_length(trim(p_reason)) < 3 then
    raise exception 'Write what happened' using errcode = 'P0001';
  end if;
  insert into public.ta_punch_requests (user_id, kind, at, reason) values (me, p_kind, p_at, left(trim(p_reason), 300)) returning id into rid;
  for u in select x from app.module_people('attendance', true) x where x <> me loop
    perform app.notify(u, 'attendance.fix', app.person_name(me) || ' asked for a punch correction',
      'Punch ' || p_kind || ' at ' || to_char(p_at at time zone 'Europe/Malta', 'HH24:MI on FMDD Mon') || ' · “' || left(trim(p_reason), 120) || '”',
      '/attendance/days?fix=' || rid, null, null, me);
  end loop;
  return rid;
end;
$$;

create or replace function public.ta_decide_punch_fix(p_request uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.ta_punch_requests%rowtype;
  pid uuid;
begin
  if not app.is_module_manager('attendance') then
    raise exception 'Only Time & Attendance managers and administrators approve corrections' using errcode = '42501';
  end if;
  select * into r from public.ta_punch_requests where id = p_request for update;
  if not found then raise exception 'Request not found' using errcode = 'P0001'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been dealt with' using errcode = 'P0001'; end if;
  if p_approve then
    -- Added as a manager's punch (the guard trigger records who and writes the audit log).
    insert into public.ta_punches (user_id, kind, at, source, edit_reason)
    values (r.user_id, r.kind, r.at, 'manager', left('Asked for: ' || r.reason, 300))
    returning id into pid;
  end if;
  update public.ta_punch_requests
     set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(left(trim(p_note), 300), ''), punch_id = pid
   where id = p_request;
  perform app.notify(r.user_id, 'attendance.fix',
    'Your punch correction was ' || case when p_approve then 'approved' else 'not approved' end,
    'Punch ' || r.kind || ' at ' || to_char(r.at at time zone 'Europe/Malta', 'HH24:MI on FMDD Mon') || coalesce(' · “' || nullif(trim(p_note), '') || '”', ''),
    '/attendance', null, null, auth.uid());
end;
$$;

create or replace function public.ta_cancel_punch_fix(p_request uuid)
returns void
language sql volatile security definer
set search_path = ''
as $$
  update public.ta_punch_requests set status = 'cancelled' where id = p_request and user_id = auth.uid() and status = 'pending'
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'ta_approve_day(uuid, date, text, jsonb, text, text)', 'ta_reopen_day(uuid, date, text)',
    'ta_request_punch_fix(text, timestamptz, text)', 'ta_decide_punch_fix(uuid, boolean, text)', 'ta_cancel_punch_fix(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
