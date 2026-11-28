-- =====================================================================
-- Orion Projects — 0040 Time & Attendance
--
-- A new module (Admin → Modules): only administrators at first; they give
-- each person "Employee" (punch in/out, see own hours) or "Manager" (also
-- who's in, timesheets, corrections, work locations, export) access.
--
-- 1. Work locations: a point and a radius (e.g. the office, a project site).
-- 2. Punches: in / out with the server's time and, if the phone allowed it,
--    where it was (position + accuracy). Each punch is marked "on site",
--    "away" (with how far from the nearest work location) or "no location".
--    The location is only taken when the person taps the button.
-- 3. Corrections by managers need a reason and go to the audit log.
-- 4. "Still punched in?" reminder after 12 hours (from /api/cron/reminders).
-- Needs 0033 (modules).
-- =====================================================================

alter table public.module_access drop constraint if exists module_access_module_check;
alter table public.module_access add constraint module_access_module_check check (module in ('aftersales', 'attendance'));

-- Straight-line distance in metres between two points (haversine).
create or replace function app.distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision
language sql immutable
set search_path = ''
as $$
  select 2 * 6371000 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))))
$$;

-- ---------------------------------------------------------------------
-- Work locations
-- ---------------------------------------------------------------------
create table public.ta_locations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(trim(name)) between 1 and 120),
  project_id uuid references public.projects (id) on delete set null,
  lat        double precision not null check (lat between -90 and 90),
  lng        double precision not null check (lng between -180 and 180),
  radius_m   integer not null default 150 check (radius_m between 20 and 5000),
  active     boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.ta_locations enable row level security;
create policy "ta locations: module read"    on public.ta_locations for select to authenticated using (app.has_module('attendance'));
create policy "ta locations: manager add"    on public.ta_locations for insert to authenticated with check (app.is_module_manager('attendance'));
create policy "ta locations: manager edit"   on public.ta_locations for update to authenticated using (app.is_module_manager('attendance')) with check (app.is_module_manager('attendance'));
create policy "ta locations: manager delete" on public.ta_locations for delete to authenticated using (app.is_module_manager('attendance'));
revoke all on public.ta_locations from public, anon;
grant select, insert, update, delete on public.ta_locations to authenticated;
grant all on public.ta_locations to service_role;

-- ---------------------------------------------------------------------
-- Punches
-- ---------------------------------------------------------------------
create table public.ta_punches (
  id            uuid primary key default gen_random_uuid(),
  seq           bigint generated always as identity, -- order of punches made at the same moment
  user_id       uuid not null references public.profiles (id) on delete cascade,
  kind          text not null check (kind in ('in', 'out')),
  at            timestamptz not null default now(),
  lat           double precision check (lat between -90 and 90),
  lng           double precision check (lng between -180 and 180),
  accuracy_m    real check (accuracy_m >= 0),
  -- Nearest work location when punched (name kept in case it's renamed or deleted).
  location_id   uuid references public.ta_locations (id) on delete set null,
  location_name text,
  distance_m    integer,
  place         text not null default 'no_location' check (place in ('on_site', 'away', 'no_location')),
  project_id    uuid references public.projects (id) on delete set null,
  note          text check (char_length(note) <= 500),
  -- app: tapped with signal · offline: tapped without signal, sent later · manager: added by a manager
  source        text not null default 'app' check (source in ('app', 'offline', 'manager')),
  client_ref    uuid unique,
  reminded_at   timestamptz,
  created_by    uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  edited_by     uuid references public.profiles (id) on delete set null,
  edited_at     timestamptz,
  edit_reason   text check (char_length(edit_reason) <= 300),
  original_at   timestamptz
);
create index ta_punches_user_at_idx on public.ta_punches (user_id, at desc);
create index ta_punches_at_idx on public.ta_punches (at);

alter table public.ta_punches enable row level security;
create policy "ta punches: own or manager read" on public.ta_punches for select to authenticated
  using ((user_id = auth.uid() and app.has_module('attendance')) or app.is_module_manager('attendance'));
-- People punch through public.ta_punch(); managers can add a missed punch (with a reason).
create policy "ta punches: manager add" on public.ta_punches for insert to authenticated
  with check (app.is_module_manager('attendance') and source = 'manager' and nullif(trim(edit_reason), '') is not null);
create policy "ta punches: manager edit" on public.ta_punches for update to authenticated
  using (app.is_module_manager('attendance')) with check (app.is_module_manager('attendance'));
create policy "ta punches: manager delete" on public.ta_punches for delete to authenticated
  using (app.is_module_manager('attendance'));
revoke all on public.ta_punches from public, anon;
grant select, insert, update, delete on public.ta_punches to authenticated;
grant all on public.ta_punches to service_role;

-- Corrections: a reason is required, who/when is recorded, and it goes to the audit log.
create or replace function app.ta_punch_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  who text;
begin
  if tg_op = 'INSERT' then
    who := app.person_name(new.user_id);
    new.created_by := auth.uid();
    new.edited_by := auth.uid();
    new.edited_at := now();
    perform app.audit('created', 'attendance', new.id, new.project_id,
      who || ' · punch ' || new.kind || ' added · ' || to_char(new.at at time zone 'Europe/Malta', 'DD/MM HH24:MI'),
      jsonb_build_object('reason', new.edit_reason));
    return new;
  end if;
  if tg_op = 'DELETE' then
    if auth.uid() is not null then
      perform app.audit('deleted', 'attendance', old.id, old.project_id,
        app.person_name(old.user_id) || ' · punch ' || old.kind || ' · ' || to_char(old.at at time zone 'Europe/Malta', 'DD/MM HH24:MI'), '{}'::jsonb);
    end if;
    return old;
  end if;
  -- UPDATE. The system (reminders) only stamps reminded_at.
  if auth.uid() is null then return new; end if;
  if new.user_id <> old.user_id then raise exception 'A punch can''t be moved to another person'; end if;
  if (new.at, new.kind, new.project_id, new.note) is not distinct from (old.at, old.kind, old.project_id, old.note) then
    return new;
  end if;
  if nullif(trim(new.edit_reason), '') is null or new.edit_reason is not distinct from old.edit_reason then
    raise exception 'Write why the punch is being changed' using errcode = '23514';
  end if;
  new.edited_by := auth.uid();
  new.edited_at := now();
  new.original_at := coalesce(old.original_at, old.at);
  perform app.audit('updated', 'attendance', new.id, new.project_id,
    app.person_name(new.user_id) || ' · punch ' || new.kind || ' · ' || to_char(new.at at time zone 'Europe/Malta', 'DD/MM HH24:MI'),
    jsonb_strip_nulls(jsonb_build_object(
      'time', case when new.at <> old.at then jsonb_build_array(to_char(old.at at time zone 'Europe/Malta', 'DD/MM HH24:MI'), to_char(new.at at time zone 'Europe/Malta', 'DD/MM HH24:MI')) end,
      'kind', case when new.kind <> old.kind then jsonb_build_array(old.kind, new.kind) end,
      'reason', new.edit_reason)));
  return new;
end;
$$;
-- The guard runs only for direct changes; public.ta_punch() sets app.ta_punching to skip it.
create trigger ta_punches_guard_ins before insert on public.ta_punches
  for each row when (current_setting('app.ta_punching', true) is distinct from '1') execute function app.ta_punch_guard();
create trigger ta_punches_guard_upd before update on public.ta_punches
  for each row execute function app.ta_punch_guard();
create trigger ta_punches_guard_del before delete on public.ta_punches
  for each row execute function app.ta_punch_guard();

-- ---------------------------------------------------------------------
-- Punch in / out (the only way people add their own punches)
-- ---------------------------------------------------------------------
create or replace function public.ta_punch(
  p_kind text,
  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy real default null,
  p_project uuid default null,
  p_note text default null,
  p_client_time timestamptz default null,
  p_client_ref uuid default null
)
returns public.ta_punches
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  t timestamptz := now();
  src text := 'app';
  last public.ta_punches;
  r public.ta_punches;
  loc_id uuid;
  loc_name text;
  loc_radius integer;
  dist double precision;
  place text := 'no_location';
begin
  if me is null or not app.has_module('attendance') then
    raise exception 'You don''t have Time & Attendance' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('in', 'out') then raise exception 'Invalid punch'; end if;

  -- Sent again by the phone (e.g. after no signal): already saved.
  if p_client_ref is not null then
    select * into r from public.ta_punches where client_ref = p_client_ref and user_id = me;
    if found then return r; end if;
  end if;

  -- Tapped without signal and sent later: keep when it was tapped, if believable.
  if p_client_time is not null and p_client_time < now() - interval '2 minutes' then
    if p_client_time < now() - interval '24 hours' then
      raise exception 'This punch is more than a day old — ask a manager to add it' using errcode = 'P0001';
    end if;
    t := p_client_time;
    src := 'offline';
  end if;

  select * into last from public.ta_punches where user_id = me order by at desc, seq desc limit 1;
  if last.id is not null and last.at > t then
    raise exception 'A later punch is already saved — ask a manager to fix it' using errcode = 'P0001';
  end if;
  if p_kind = 'in' and last.kind = 'in' then
    raise exception 'You''re already punched in (since %)', to_char(last.at at time zone 'Europe/Malta', 'HH24:MI DD/MM') using errcode = 'P0001';
  end if;
  if p_kind = 'out' and (last.id is null or last.kind = 'out') then
    raise exception 'You''re not punched in' using errcode = 'P0001';
  end if;

  if p_project is not null and not app.can_view_project(p_project) then p_project := null; end if;

  if p_lat is not null and p_lng is not null and p_lat between -90 and 90 and p_lng between -180 and 180 then
    select l.id, l.name, l.radius_m, app.distance_m(p_lat, p_lng, l.lat, l.lng)
      into loc_id, loc_name, loc_radius, dist
      from public.ta_locations l where l.active
      order by app.distance_m(p_lat, p_lng, l.lat, l.lng) limit 1;
    -- Phones are rarely exact: allow for the reported accuracy (up to 100 m).
    place := case when loc_id is not null and dist <= loc_radius + least(coalesce(p_accuracy, 0), 100) then 'on_site' else 'away' end;
  else
    p_lat := null; p_lng := null; p_accuracy := null;
  end if;

  perform set_config('app.ta_punching', '1', true);
  insert into public.ta_punches (user_id, kind, at, lat, lng, accuracy_m, location_id, location_name, distance_m, place, project_id, note, source, client_ref, created_by)
  values (me, p_kind, t, p_lat, p_lng, greatest(p_accuracy, 0), loc_id, loc_name, round(dist)::integer, place, p_project, nullif(left(trim(p_note), 500), ''), src, p_client_ref, me)
  returning * into r;
  perform set_config('app.ta_punching', '', true);
  return r;
end;
$$;
revoke all on function public.ta_punch(text, double precision, double precision, real, uuid, text, timestamptz, uuid) from public, anon;
grant execute on function public.ta_punch(text, double precision, double precision, real, uuid, text, timestamptz, uuid) to authenticated;

-- Each person's latest punch (managers: everyone with access; others: their own).
-- "Who's in now" = the ones whose latest punch is "in".
create or replace function public.ta_last_punches()
returns setof public.ta_punches
language sql stable
set search_path = ''
as $$
  select distinct on (p.user_id) p.* from public.ta_punches p order by p.user_id, p.at desc, p.seq desc
$$;
revoke all on function public.ta_last_punches() from public, anon;
grant execute on function public.ta_last_punches() to authenticated;

-- ---------------------------------------------------------------------
-- "Still punched in?" after 12 hours (every 15 minutes, from /api/cron/reminders)
-- ---------------------------------------------------------------------
create or replace function public.queue_attendance_reminders()
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  p record;
  sent integer := 0;
begin
  for p in
    select l.* from (select distinct on (x.user_id) x.* from public.ta_punches x order by x.user_id, x.at desc, x.seq desc) l
    where l.kind = 'in' and l.reminded_at is null and l.at < now() - interval '12 hours'
  loop
    perform app.notify(p.user_id, 'attendance.punch_out', 'Still punched in?',
      'You punched in at ' || to_char(p.at at time zone 'Europe/Malta', 'HH24:MI on DD/MM') || '. Punch out if you''ve finished — or ask a manager to fix it if you forgot.',
      '/attendance', null, null, null);
    update public.ta_punches set reminded_at = now() where id = p.id;
    sent := sent + 1;
  end loop;
  return sent;
end;
$$;
revoke all on function public.queue_attendance_reminders() from public, anon, authenticated;
grant execute on function public.queue_attendance_reminders() to service_role;
