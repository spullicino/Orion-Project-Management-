-- =====================================================================
-- Orion Projects — 0043 Time & Attendance: punch matched to the chosen project's site
--
-- When someone chooses a project when punching in, the punch is also compared
-- with that project's own site(s) (work locations linked to the project):
-- "at the project site", "away from the project site" (with the distance) or
-- "the project has no site set". Punching out is checked against the same
-- project. Still allowed either way; managers see the flag.
--
-- Project managers can set their project's site from the project's Settings.
-- Needs 0040.
-- =====================================================================

alter table public.ta_punches
  add column if not exists project_place text check (project_place in ('at_project', 'away_from_project', 'no_project_location')),
  add column if not exists project_location_name text,
  add column if not exists project_distance_m integer;

-- Project managers can see and set their projects' sites (as well as Time & Attendance managers).
drop policy if exists "ta locations: module read" on public.ta_locations;
create policy "ta locations: module or project read" on public.ta_locations for select to authenticated
  using (app.has_module('attendance') or (project_id is not null and app.can_manage_project(project_id)));
drop policy if exists "ta locations: manager add" on public.ta_locations;
create policy "ta locations: manager add" on public.ta_locations for insert to authenticated
  with check (app.is_module_manager('attendance') or (project_id is not null and app.can_manage_project(project_id)));
drop policy if exists "ta locations: manager edit" on public.ta_locations;
create policy "ta locations: manager edit" on public.ta_locations for update to authenticated
  using (app.is_module_manager('attendance') or (project_id is not null and app.can_manage_project(project_id)))
  with check (app.is_module_manager('attendance') or (project_id is not null and app.can_manage_project(project_id)));
drop policy if exists "ta locations: manager delete" on public.ta_locations;
create policy "ta locations: manager delete" on public.ta_locations for delete to authenticated
  using (app.is_module_manager('attendance') or (project_id is not null and app.can_manage_project(project_id)));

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
  ploc_name text;
  ploc_radius integer;
  pdist double precision;
  pplace text;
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

  -- Punching out: the same project as the punch-in, so the finish is checked against that site too.
  if p_kind = 'out' and p_project is null then p_project := last.project_id; end if;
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

  -- A project was chosen: compare with that project's own site(s), not just any work location.
  if p_project is not null then
    if not exists (select 1 from public.ta_locations l where l.active and l.project_id = p_project) then
      pplace := 'no_project_location';
    elsif p_lat is not null then
      select l.name, l.radius_m, app.distance_m(p_lat, p_lng, l.lat, l.lng)
        into ploc_name, ploc_radius, pdist
        from public.ta_locations l where l.active and l.project_id = p_project
        order by app.distance_m(p_lat, p_lng, l.lat, l.lng) limit 1;
      pplace := case when pdist <= ploc_radius + least(coalesce(p_accuracy, 0), 100) then 'at_project' else 'away_from_project' end;
    end if;
  end if;

  perform set_config('app.ta_punching', '1', true);
  insert into public.ta_punches (user_id, kind, at, lat, lng, accuracy_m, location_id, location_name, distance_m, place, project_id, note, source, client_ref, created_by,
                                 project_place, project_location_name, project_distance_m)
  values (me, p_kind, t, p_lat, p_lng, greatest(p_accuracy, 0), loc_id, loc_name, round(dist)::integer, place, p_project, nullif(left(trim(p_note), 500), ''), src, p_client_ref, me,
          pplace, ploc_name, round(pdist)::integer)
  returning * into r;
  perform set_config('app.ta_punching', '', true);
  return r;
end;
$$;
