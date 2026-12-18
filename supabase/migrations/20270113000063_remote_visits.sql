-- =====================================================================
-- Orion Projects — 0063 Remote support visits
--
-- A job visit is now On site (as before) or Remote support (phone, remote
-- desktop, email…). Remote visits have no travel and no location; the time
-- is "Remote work", either timed live or added afterwards (start and end).
-- They need no customer signature: the technician taps Confirm & finish
-- (optionally with the name of who confirmed by phone). Finishing locks it
-- like signing, so the report, email and maintenance "done" work the same.
-- Needs 0048 (and 0057 for maintenance).
-- =====================================================================

alter table public.as_visits add column if not exists mode text not null default 'onsite' check (mode in ('onsite', 'remote'));
alter table public.as_visits add column if not exists remote_method text check (remote_method in ('phone', 'remote_desktop', 'email', 'other'));
alter table public.as_visits add column if not exists remote_ref text check (char_length(remote_ref) <= 120);

alter table public.as_visit_logs drop constraint if exists as_visit_logs_kind_check;
alter table public.as_visit_logs add constraint as_visit_logs_kind_check check (kind in ('travel', 'onsite', 'pause', 'remote'));
-- Time typed in after the call (not timed live).
alter table public.as_visit_logs add column if not exists manual boolean not null default false;

-- Choosing how it was done (and the session/reference) while it's open.
grant update (remote_method, remote_ref) on public.as_visits to authenticated;

-- ---------------------------------------------------------------------
-- Timer: as 0048, but remote visits have no travel and log "remote".
-- ---------------------------------------------------------------------
create or replace function public.as_visit_action(
  p_visit uuid,
  p_action text,
  p_at timestamptz default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_client_ref uuid default null
)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v public.as_visits%rowtype;
  t timestamptz := now();
  open_log public.as_visit_logs%rowtype;
  tk public.as_tickets%rowtype;
begin
  if not app.as_can_work() then
    raise exception 'Only technicians, managers and administrators with Aftersales work on visits' using errcode = '42501';
  end if;
  if p_action not in ('travel', 'start', 'pause', 'resume', 'finish') then raise exception 'Invalid action' using errcode = 'P0001'; end if;
  if p_client_ref is not null and exists (select 1 from public.as_visit_logs where client_ref = p_client_ref) then
    return p_action;
  end if;
  select * into v from public.as_visits where id = p_visit for update;
  if not found then raise exception 'Visit not found' using errcode = 'P0001'; end if;
  if v.status <> 'open' then raise exception 'This visit is signed and locked' using errcode = 'P0001'; end if;
  if v.mode = 'remote' and p_action = 'travel' then raise exception 'Remote support has no travel' using errcode = 'P0001'; end if;
  if p_at is not null and p_at < now() - interval '1 minute' then
    if p_at < now() - interval '24 hours' then
      raise exception 'That time is too far back' using errcode = 'P0001';
    end if;
    t := p_at;
  end if;
  if v.mode = 'remote' or (p_lat is not null and (p_lat not between -90 and 90 or p_lng is null or p_lng not between -180 and 180)) then
    p_lat := null; p_lng := null;
  end if;

  select * into open_log from public.as_visit_logs where visit_id = p_visit and user_id = me and ended_at is null order by started_at desc limit 1;
  if open_log.id is not null then
    if t < open_log.started_at then t := open_log.started_at; end if;
    update public.as_visit_logs set ended_at = t, end_lat = p_lat, end_lng = p_lng where id = open_log.id;
  elsif p_action in ('pause', 'finish') then
    raise exception 'The job isn''t running' using errcode = 'P0001';
  end if;

  if p_action <> 'finish' then
    insert into public.as_visit_logs (visit_id, user_id, kind, started_at, start_lat, start_lng, client_ref)
    values (p_visit, me,
            case when p_action = 'pause' then 'pause' when v.mode = 'remote' then 'remote' when p_action = 'travel' then 'travel' else 'onsite' end,
            t, p_lat, p_lng, p_client_ref);
  end if;
  insert into public.as_visit_people (visit_id, user_id) values (p_visit, me) on conflict do nothing;

  if p_action = 'start' then
    select * into tk from public.as_tickets where id = v.ticket_id;
    if tk.assigned_to is null then
      update public.as_tickets set assigned_to = me where id = tk.id;
    end if;
    update public.as_tickets set status = 'in_progress' where id = tk.id and status in ('new', 'assigned');
  end if;
  return p_action;
end;
$$;

-- ---------------------------------------------------------------------
-- Remote time added afterwards: a start and end for the person tapping.
-- Up to 30 days back, at most 12 hours, not overlapping their own times.
-- ---------------------------------------------------------------------
create or replace function public.as_visit_add_time(p_visit uuid, p_start timestamptz, p_end timestamptz, p_client_ref uuid default null)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v public.as_visits%rowtype;
  new_id uuid;
  tk public.as_tickets%rowtype;
begin
  if not app.as_can_work() then
    raise exception 'Only technicians, managers and administrators with Aftersales work on visits' using errcode = '42501';
  end if;
  if p_client_ref is not null then
    select id into new_id from public.as_visit_logs where client_ref = p_client_ref;
    if new_id is not null then return new_id; end if;
  end if;
  select * into v from public.as_visits where id = p_visit for update;
  if not found then raise exception 'Visit not found' using errcode = 'P0001'; end if;
  if v.status <> 'open' then raise exception 'This visit is signed and locked' using errcode = 'P0001'; end if;
  if v.mode <> 'remote' then raise exception 'Adding time afterwards is for remote support' using errcode = 'P0001'; end if;
  if p_start is null or p_end is null or p_end <= p_start then raise exception 'The end must be after the start' using errcode = 'P0001'; end if;
  if p_end - p_start > interval '12 hours' then raise exception 'That''s more than 12 hours — check the times' using errcode = 'P0001'; end if;
  if p_start < now() - interval '30 days' then raise exception 'That time is too far back' using errcode = 'P0001'; end if;
  if p_end > now() + interval '5 minutes' then raise exception 'That time is in the future' using errcode = 'P0001'; end if;
  if exists (
    select 1 from public.as_visit_logs l
    where l.visit_id = p_visit and l.user_id = me and l.kind <> 'pause'
      and l.started_at < p_end and coalesce(l.ended_at, now()) > p_start
  ) then
    raise exception 'That overlaps time already logged' using errcode = 'P0001';
  end if;

  insert into public.as_visit_logs (visit_id, user_id, kind, started_at, ended_at, manual, client_ref)
  values (p_visit, me, 'remote', p_start, p_end, true, p_client_ref)
  returning id into new_id;
  insert into public.as_visit_people (visit_id, user_id) values (p_visit, me) on conflict do nothing;

  select * into tk from public.as_tickets where id = v.ticket_id;
  if tk.assigned_to is null then update public.as_tickets set assigned_to = me where id = tk.id; end if;
  update public.as_tickets set status = 'in_progress' where id = tk.id and status in ('new', 'assigned');
  return new_id;
end;
$$;

-- Take back time you added by hand (open visits only).
create or replace function public.as_visit_remove_time(p_log uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare l public.as_visit_logs%rowtype;
begin
  if not app.as_can_work() then
    raise exception 'Only technicians, managers and administrators with Aftersales work on visits' using errcode = '42501';
  end if;
  select * into l from public.as_visit_logs where id = p_log;
  if not found then return; end if;
  if not l.manual or (l.user_id <> auth.uid() and not app.is_module_manager('aftersales')) then
    raise exception 'You can only remove time you added yourself' using errcode = '42501';
  end if;
  if not app.as_visit_open(l.visit_id) then raise exception 'This visit is signed and locked' using errcode = 'P0001'; end if;
  delete from public.as_visit_logs where id = p_log;
end;
$$;

-- ---------------------------------------------------------------------
-- Confirm & finish a remote visit: no signatures. Locks it like signing
-- (so the report, email and maintenance "done" follow as usual).
-- ---------------------------------------------------------------------
create or replace function public.as_finish_remote_visit(p_visit uuid, p_confirmed_by text default null)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare v public.as_visits%rowtype;
begin
  if not app.as_can_work() then
    raise exception 'Only technicians, managers and administrators with Aftersales finish visits' using errcode = '42501';
  end if;
  select * into v from public.as_visits where id = p_visit for update;
  if not found then raise exception 'Visit not found' using errcode = 'P0001'; end if;
  if v.mode <> 'remote' then raise exception 'On-site visits are signed by the customer' using errcode = 'P0001'; end if;
  if v.status <> 'open' then raise exception 'This visit is already finished' using errcode = 'P0001'; end if;
  if nullif(trim(v.work_done), '') is null then raise exception 'Write the work done first' using errcode = 'P0001'; end if;
  if v.remote_method is null then raise exception 'Choose how the support was given' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.as_visit_logs where visit_id = p_visit and kind = 'remote') then
    raise exception 'Log the time first — use the timer or Add time' using errcode = 'P0001';
  end if;

  update public.as_visit_logs set ended_at = greatest(now(), started_at) where visit_id = p_visit and ended_at is null;
  update public.as_visits set
    status = 'signed',
    customer_name = nullif(left(trim(coalesce(p_confirmed_by, '')), 120), ''),
    customer_signature_path = null,
    customer_absent_reason = null,
    technician_signature_path = null,
    technician_signed_by = auth.uid(),
    signed_at = now(),
    sign_lat = null, sign_lng = null,
    report_file_id = null, emailed_at = null, email_to = null, email_error = null
  where id = p_visit;
  insert into public.as_visit_people (visit_id, user_id) values (p_visit, auth.uid()) on conflict do nothing;
  perform app.audit('signed', 'visit', p_visit, null,
    app.ticket_ref((select t.number from public.as_tickets t where t.id = v.ticket_id)) || ' · remote visit ' || v.number || ' finished (version ' || v.version || ')',
    jsonb_strip_nulls(jsonb_build_object('confirmed_by', nullif(trim(coalesce(p_confirmed_by, '')), ''), 'method', v.remote_method)));
end;
$$;

-- On-site signing stays for on-site visits.
create or replace function app.as_visit_onsite_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.mode = 'remote' and new.status = 'signed' and old.status = 'open' and (new.customer_signature_path is not null or new.technician_signature_path is not null) then
    raise exception 'Remote support is finished with Confirm & finish, not signed' using errcode = 'P0001';
  end if;
  -- The type is chosen when the visit is made.
  if new.mode is distinct from old.mode then
    raise exception 'A visit''s type can''t be changed — make a new visit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists as_visits_onsite_only on public.as_visits;
create trigger as_visits_onsite_only before update on public.as_visits for each row execute function app.as_visit_onsite_only();

do $$
declare f text;
begin
  foreach f in array array[
    'as_visit_action(uuid, text, timestamptz, double precision, double precision, uuid)',
    'as_visit_add_time(uuid, timestamptz, timestamptz, uuid)',
    'as_visit_remove_time(uuid)',
    'as_finish_remote_visit(uuid, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
