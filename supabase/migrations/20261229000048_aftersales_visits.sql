-- =====================================================================
-- Orion Projects — 0048 Aftersales job visits (field service)
--
-- A ticket gets one or more visits. The technician taps On my way / Start
-- job / Pause / Resume / Finish (travel, on-site and pause time, with where
-- it was), writes the work done, lists the materials used (typed), adds
-- before/after photos, and the customer and technician sign on the phone.
-- Signing locks the visit; the app then makes the PDF service report, keeps
-- it with the ticket's files (so the client portal shows it) and emails it.
-- A manager can reopen a signed visit with a reason (new version).
--
-- Who: anyone with Aftersales whose level is Technician, Manager or
-- Administrator. Needs 0033 and 0041.
-- =====================================================================

create or replace function app.as_can_work()
returns boolean
language sql stable
set search_path = ''
as $$ select app.has_module('aftersales') and coalesce(app.current_role() in ('technician', 'manager', 'admin'), false) $$;

create table public.as_visits (
  id                        uuid primary key default gen_random_uuid(),
  ticket_id                 uuid not null references public.as_tickets (id) on delete cascade,
  number                    integer not null,
  status                    text not null default 'open' check (status in ('open', 'signed')),
  work_done                 text check (char_length(work_done) <= 8000),
  created_by                uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  customer_name             text check (char_length(customer_name) <= 120),
  customer_signature_path   text,
  customer_absent_reason    text check (char_length(customer_absent_reason) <= 300),
  technician_signature_path text,
  technician_signed_by      uuid references public.profiles (id) on delete set null,
  signed_at                 timestamptz,
  sign_lat                  double precision,
  sign_lng                  double precision,
  version                   integer not null default 1,
  reopened_reason           text check (char_length(reopened_reason) <= 300),
  report_file_id            uuid references public.as_files (id) on delete set null,
  emailed_at                timestamptz,
  email_to                  text,
  email_error               text,
  unique (ticket_id, number)
);

create table public.as_visit_people (
  visit_id uuid not null references public.as_visits (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (visit_id, user_id)
);

create table public.as_visit_logs (
  id         uuid primary key default gen_random_uuid(),
  visit_id   uuid not null references public.as_visits (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('travel', 'onsite', 'pause')),
  started_at timestamptz not null,
  ended_at   timestamptz,
  start_lat  double precision,
  start_lng  double precision,
  end_lat    double precision,
  end_lng    double precision,
  client_ref uuid unique,
  check (ended_at is null or ended_at >= started_at)
);
create index as_visit_logs_visit_idx on public.as_visit_logs (visit_id, started_at);
create index as_visit_logs_user_idx on public.as_visit_logs (user_id, started_at);

create table public.as_visit_materials (
  id          uuid primary key default gen_random_uuid(),
  visit_id    uuid not null references public.as_visits (id) on delete cascade,
  description text not null check (char_length(trim(description)) between 1 and 300),
  quantity    numeric(10, 2) not null default 1 check (quantity > 0),
  unit        text check (char_length(unit) <= 20),
  position    integer not null default 0,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index as_visit_materials_visit_idx on public.as_visit_materials (visit_id, position);

-- Photos and the PDF report are ticket files, tagged with their visit.
alter table public.as_files add column if not exists visit_id uuid references public.as_visits (id) on delete set null;
alter table public.as_files add column if not exists file_role text check (file_role in ('photo_before', 'photo_after', 'photo', 'report'));

-- Visit numbers per ticket: 1, 2, 3…
create or replace function app.as_visit_number()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('as_visit:' || new.ticket_id));
  new.number := coalesce((select max(v.number) from public.as_visits v where v.ticket_id = new.ticket_id), 0) + 1;
  return new;
end;
$$;
create trigger as_visits_number before insert on public.as_visits for each row execute function app.as_visit_number();

create or replace function app.as_visit_touch()
returns trigger
language plpgsql
set search_path = ''
as $$ begin new.updated_at := now(); return new; end; $$;
create trigger as_visits_touch before update on public.as_visits for each row execute function app.as_visit_touch();

create or replace function app.as_visit_open(p_visit uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$ select exists (select 1 from public.as_visits v where v.id = p_visit and v.status = 'open') $$;

-- ---------------------------------------------------------------------
-- Permissions: everyone with Aftersales reads; technicians, managers and
-- administrators with Aftersales work on open visits. Signing, timers and
-- reopening go through the functions below.
-- ---------------------------------------------------------------------
alter table public.as_visits enable row level security;
alter table public.as_visit_people enable row level security;
alter table public.as_visit_logs enable row level security;
alter table public.as_visit_materials enable row level security;

create policy "as visits: module read" on public.as_visits for select to authenticated using (app.has_module('aftersales'));
create policy "as visits: workers add" on public.as_visits for insert to authenticated
  with check (app.as_can_work() and created_by = auth.uid() and status = 'open' and version = 1);
create policy "as visits: workers edit open" on public.as_visits for update to authenticated
  using (app.as_can_work() and status = 'open') with check (app.as_can_work() and status = 'open');
create policy "as visits: manager delete open" on public.as_visits for delete to authenticated
  using (app.is_module_manager('aftersales') and status = 'open');

create policy "as visit people: module read" on public.as_visit_people for select to authenticated using (app.has_module('aftersales'));
create policy "as visit logs: module read" on public.as_visit_logs for select to authenticated using (app.has_module('aftersales'));

create policy "as visit materials: module read" on public.as_visit_materials for select to authenticated using (app.has_module('aftersales'));
create policy "as visit materials: workers add" on public.as_visit_materials for insert to authenticated
  with check (app.as_can_work() and app.as_visit_open(visit_id));
create policy "as visit materials: workers edit" on public.as_visit_materials for update to authenticated
  using (app.as_can_work() and app.as_visit_open(visit_id)) with check (app.as_can_work() and app.as_visit_open(visit_id));
create policy "as visit materials: workers remove" on public.as_visit_materials for delete to authenticated
  using (app.as_can_work() and app.as_visit_open(visit_id));

revoke all on public.as_visits, public.as_visit_people, public.as_visit_logs, public.as_visit_materials from public, anon, authenticated;
grant select, insert, delete on public.as_visits to authenticated;
grant update (work_done) on public.as_visits to authenticated;   -- signing etc. only through the functions
grant select on public.as_visit_people, public.as_visit_logs to authenticated;
grant select, insert, update, delete on public.as_visit_materials to authenticated;
grant all on public.as_visits, public.as_visit_people, public.as_visit_logs, public.as_visit_materials to service_role;

-- ---------------------------------------------------------------------
-- Timer: travel → start → pause → resume → finish (for the person tapping)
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
  -- Sent again by the phone (after no signal): already done.
  if p_client_ref is not null and exists (select 1 from public.as_visit_logs where client_ref = p_client_ref) then
    return p_action;
  end if;
  select * into v from public.as_visits where id = p_visit for update;
  if not found then raise exception 'Visit not found' using errcode = 'P0001'; end if;
  if v.status <> 'open' then raise exception 'This visit is signed and locked' using errcode = 'P0001'; end if;
  -- Tapped with no signal and sent later: keep when it was tapped, if believable.
  if p_at is not null and p_at < now() - interval '1 minute' then
    -- (The visit itself may have been saved later than the tap, so only the 24 hours count.)
    if p_at < now() - interval '24 hours' then
      raise exception 'That time is too far back' using errcode = 'P0001';
    end if;
    t := p_at;
  end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lng is null or p_lng not between -180 and 180) then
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
            case p_action when 'travel' then 'travel' when 'pause' then 'pause' else 'onsite' end,
            t, p_lat, p_lng, p_client_ref);
  end if;
  insert into public.as_visit_people (visit_id, user_id) values (p_visit, me) on conflict do nothing;

  -- Starting work puts the ticket in progress (and with this person if nobody has it).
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
-- Sign: the customer (or why they couldn't) and the technician. Locks it.
-- Signature images are uploaded first to tickets/<ticket>/visits/<visit>/.
-- ---------------------------------------------------------------------
create or replace function public.as_sign_visit(
  p_visit uuid,
  p_customer_name text,
  p_customer_signature text,
  p_absent_reason text,
  p_technician_signature text,
  p_lat double precision default null,
  p_lng double precision default null
)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v public.as_visits%rowtype;
  prefix text;
begin
  if not app.as_can_work() then
    raise exception 'Only technicians, managers and administrators with Aftersales sign visits' using errcode = '42501';
  end if;
  select * into v from public.as_visits where id = p_visit for update;
  if not found then raise exception 'Visit not found' using errcode = 'P0001'; end if;
  if v.status <> 'open' then raise exception 'This visit is already signed' using errcode = 'P0001'; end if;
  if nullif(trim(v.work_done), '') is null then raise exception 'Write the work done first' using errcode = 'P0001'; end if;
  prefix := 'tickets/' || v.ticket_id || '/visits/' || v.id || '/';
  if p_technician_signature is null or p_technician_signature not like prefix || '%' then
    raise exception 'The technician needs to sign' using errcode = 'P0001';
  end if;
  if nullif(trim(p_absent_reason), '') is null then
    if nullif(trim(p_customer_name), '') is null or p_customer_signature is null or p_customer_signature not like prefix || '%' then
      raise exception 'The customer needs to write their name and sign — or say why they couldn''t' using errcode = 'P0001';
    end if;
  end if;

  -- Anyone's timer still running stops now.
  update public.as_visit_logs set ended_at = greatest(now(), started_at) where visit_id = p_visit and ended_at is null;

  update public.as_visits set
    status = 'signed',
    customer_name = nullif(left(trim(p_customer_name), 120), ''),
    customer_signature_path = case when nullif(trim(p_absent_reason), '') is null then p_customer_signature end,
    customer_absent_reason = nullif(left(trim(p_absent_reason), 300), ''),
    technician_signature_path = p_technician_signature,
    technician_signed_by = auth.uid(),
    signed_at = now(),
    sign_lat = case when p_lat between -90 and 90 and p_lng between -180 and 180 then p_lat end,
    sign_lng = case when p_lat between -90 and 90 and p_lng between -180 and 180 then p_lng end,
    report_file_id = null, emailed_at = null, email_to = null, email_error = null
  where id = p_visit;
  insert into public.as_visit_people (visit_id, user_id) values (p_visit, auth.uid()) on conflict do nothing;
  perform app.audit('signed', 'visit', p_visit, null,
    app.ticket_ref((select t.number from public.as_tickets t where t.id = v.ticket_id)) || ' · visit ' || v.number || ' signed (version ' || v.version || ')',
    jsonb_strip_nulls(jsonb_build_object('customer', nullif(trim(p_customer_name), ''), 'not_signed_because', nullif(trim(p_absent_reason), ''))));
end;
$$;

-- Managers reopen a signed visit with a reason; signing again makes a new version (old PDFs stay).
create or replace function public.as_reopen_visit(p_visit uuid, p_reason text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare v public.as_visits%rowtype;
begin
  if not app.is_module_manager('aftersales') then
    raise exception 'Only Aftersales managers reopen signed visits' using errcode = '42501';
  end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Write why' using errcode = 'P0001'; end if;
  select * into v from public.as_visits where id = p_visit for update;
  if not found or v.status <> 'signed' then raise exception 'Only a signed visit can be reopened' using errcode = 'P0001'; end if;
  update public.as_visits set status = 'open', version = version + 1, reopened_reason = left(trim(p_reason), 300),
    customer_signature_path = null, technician_signature_path = null, customer_absent_reason = null, signed_at = null
  where id = p_visit;
  perform app.audit('reopened', 'visit', p_visit, null,
    app.ticket_ref((select t.number from public.as_tickets t where t.id = v.ticket_id)) || ' · visit ' || v.number || ' reopened',
    jsonb_build_object('reason', trim(p_reason)));
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'as_visit_action(uuid, text, timestamptz, double precision, double precision, uuid)',
    'as_sign_visit(uuid, text, text, text, text, double precision, double precision)',
    'as_reopen_visit(uuid, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Daily hours (Time & Attendance): a person's visit time on a day, so a
-- manager can add it as an Aftersales ticket line. The person themselves,
-- or Time & Attendance managers/HR (even without Aftersales).
-- ---------------------------------------------------------------------
create or replace function public.as_visit_time(p_user uuid, p_day date)
returns table (ticket_id uuid, ref text, subject text, visit_number integer, start_at timestamptz, end_at timestamptz, work_min integer, pause_min integer)
language sql stable security definer
set search_path = ''
as $$
  select v.ticket_id, app.ticket_ref(t.number), t.subject, v.number,
         min(l.started_at), max(coalesce(l.ended_at, l.started_at)),
         (sum(extract(epoch from (coalesce(l.ended_at, l.started_at) - l.started_at))) filter (where l.kind <> 'pause') / 60)::integer,
         coalesce((sum(extract(epoch from (coalesce(l.ended_at, l.started_at) - l.started_at))) filter (where l.kind = 'pause') / 60)::integer, 0)
  from public.as_visit_logs l
  join public.as_visits v on v.id = l.visit_id
  join public.as_tickets t on t.id = v.ticket_id
  where l.user_id = p_user and (l.started_at at time zone 'Europe/Malta')::date = p_day
    and ((p_user = auth.uid()) or app.can_see_all_attendance() or app.has_module('aftersales'))
  group by v.ticket_id, t.number, t.subject, v.number
  order by min(l.started_at)
$$;
revoke all on function public.as_visit_time(uuid, date) from public, anon;
grant execute on function public.as_visit_time(uuid, date) to authenticated;
