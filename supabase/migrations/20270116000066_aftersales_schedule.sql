-- =====================================================================
-- Orion Projects — 0066 Aftersales Schedule (booked visits)
--
-- Tickets and maintenance plans had no appointment time, so nobody could see
-- who is where on which day. Now a visit can be booked — date, time, length
-- and technicians — on a ticket or a maintenance plan, and Aftersales →
-- Schedule shows the bookings with maintenance due dates and approved leave.
--
-- Who sees bookings: everyone with Aftersales.
-- Who books / moves / cancels: Aftersales technicians, managers, administrators.
-- Who deletes one outright: whoever booked it, or the maintenance managers.
-- Technicians hear when they're booked, moved, taken off or cancelled, and
-- get a reminder the day before (daily job, queue_booking_reminders()).
-- =====================================================================

create table if not exists public.as_bookings (
  id                  uuid primary key default gen_random_uuid(),
  ticket_id           uuid references public.as_tickets (id) on delete cascade,
  plan_id             uuid references public.as_maint_plans (id) on delete cascade,
  starts_at           timestamptz not null,
  ends_at             timestamptz not null,
  mode                text not null default 'onsite' check (mode in ('onsite', 'remote')),
  note                text check (char_length(note) <= 1000),
  status              text not null default 'booked' check (status in ('booked', 'done', 'cancelled')),
  visit_id            uuid references public.as_visits (id) on delete set null,
  reminded_at         timestamptz,
  customer_emailed_at timestamptz,
  email_to            text check (char_length(email_to) <= 254),
  email_error         text check (char_length(email_error) <= 500),
  created_by          uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (ticket_id is not null or plan_id is not null),
  check (ends_at > starts_at and ends_at <= starts_at + interval '24 hours')
);
create index if not exists as_bookings_starts_idx on public.as_bookings (starts_at);
create index if not exists as_bookings_ticket_idx on public.as_bookings (ticket_id) where ticket_id is not null;
create index if not exists as_bookings_plan_idx on public.as_bookings (plan_id) where plan_id is not null;

create table if not exists public.as_booking_people (
  booking_id uuid not null references public.as_bookings (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  primary key (booking_id, user_id)
);
create index if not exists as_booking_people_user_idx on public.as_booking_people (user_id);

-- Housekeeping: updated_at, a moved booking is reminded again, a started visit
-- must belong to the booking's ticket.
create or replace function app.as_booking_before()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.starts_at is distinct from old.starts_at then
    new.reminded_at := null;
  end if;
  if new.visit_id is not null and not exists (
    select 1 from public.as_visits v where v.id = new.visit_id and v.ticket_id is not distinct from new.ticket_id
  ) then
    raise exception 'The visit must belong to the booking''s ticket';
  end if;
  return new;
end;
$$;
drop trigger if exists as_bookings_before on public.as_bookings;
create trigger as_bookings_before before insert or update on public.as_bookings
  for each row execute function app.as_booking_before();

-- ---------------------------------------------------------------------
-- What a booking is about, for notifications: "OGT-1234 · Subject" or the plan.
-- ---------------------------------------------------------------------
create or replace function app.as_booking_label(p_booking uuid)
returns table (title text, body text, link text, starts text, active boolean)
language sql stable security definer
set search_path = ''
as $$
  select
    coalesce('OGT-' || t.number || ' · ' || t.subject, p.title, 'Visit'),
    coalesce(c.name, '') || coalesce(' · ' || s.name, ''),
    '/aftersales/schedule?date=' || to_char(b.starts_at at time zone 'Europe/Malta', 'YYYY-MM-DD') || '&booking=' || b.id,
    to_char(b.starts_at at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI'),
    b.status = 'booked' and b.ends_at > now()
  from public.as_bookings b
  left join public.as_tickets t on t.id = b.ticket_id
  left join public.as_maint_plans p on p.id = b.plan_id
  left join public.as_customers c on c.id = coalesce(t.customer_id, p.customer_id)
  left join public.as_sites s on s.id = coalesce(t.site_id, p.site_id)
  where b.id = p_booking
$$;
revoke all on function app.as_booking_label(uuid) from public, anon, authenticated;

-- Added to a booking → "Visit booked"; taken off → "Taken off a visit".
create or replace function app.on_booking_person()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l record;
begin
  select * into l from app.as_booking_label(coalesce(new.booking_id, old.booking_id));
  if not found or not l.active then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform app.notify(new.user_id, 'booking.new', 'Visit booked ' || l.starts || ': ' || l.title, l.body, l.link);
  else
    perform app.notify(old.user_id, 'booking.cancelled', 'Taken off the visit ' || l.starts || ': ' || l.title, l.body, l.link);
  end if;
  return null;
end;
$$;
drop trigger if exists as_booking_people_notify on public.as_booking_people;
create trigger as_booking_people_notify after insert or delete on public.as_booking_people
  for each row execute function app.on_booking_person();

-- Moved → "Visit moved"; cancelled (or deleted while still coming up) → "Visit cancelled".
create or replace function app.on_booking_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l record;
  u uuid;
  was text;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'booked' or old.ends_at <= now() then
      return old;
    end if;
    was := to_char(old.starts_at at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI');
    for u in select bp.user_id from public.as_booking_people bp where bp.booking_id = old.id loop
      perform app.notify(u, 'booking.cancelled', 'Visit cancelled ' || was,
        coalesce((select 'OGT-' || t.number || ' · ' || t.subject from public.as_tickets t where t.id = old.ticket_id),
                 (select p.title from public.as_maint_plans p where p.id = old.plan_id), ''),
        '/aftersales/schedule?date=' || to_char(old.starts_at at time zone 'Europe/Malta', 'YYYY-MM-DD'));
    end loop;
    return old;
  end if;

  select * into l from app.as_booking_label(new.id);
  if new.status = 'cancelled' and old.status = 'booked' and old.ends_at > now() then
    for u in select bp.user_id from public.as_booking_people bp where bp.booking_id = new.id loop
      perform app.notify(u, 'booking.cancelled', 'Visit cancelled ' || l.starts || ': ' || l.title, l.body, l.link);
    end loop;
  elsif new.status = 'booked' and new.starts_at is distinct from old.starts_at and new.ends_at > now() then
    was := to_char(old.starts_at at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI');
    for u in select bp.user_id from public.as_booking_people bp where bp.booking_id = new.id loop
      perform app.notify(u, 'booking.moved', 'Visit moved to ' || l.starts || ' (was ' || was || '): ' || l.title, l.body, l.link);
    end loop;
  end if;
  return new;
end;
$$;
drop trigger if exists as_bookings_notify on public.as_bookings;
create trigger as_bookings_notify after update on public.as_bookings
  for each row execute function app.on_booking_change();
drop trigger if exists as_bookings_notify_delete on public.as_bookings;
create trigger as_bookings_notify_delete before delete on public.as_bookings
  for each row execute function app.on_booking_change();

-- ---------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------
alter table public.as_bookings enable row level security;
alter table public.as_booking_people enable row level security;

drop policy if exists "bookings: module read" on public.as_bookings;
create policy "bookings: module read" on public.as_bookings
  for select to authenticated using (app.has_module('aftersales'));
drop policy if exists "bookings: workers add" on public.as_bookings;
create policy "bookings: workers add" on public.as_bookings
  for insert to authenticated with check (app.as_can_work() and created_by = auth.uid());
drop policy if exists "bookings: workers change" on public.as_bookings;
create policy "bookings: workers change" on public.as_bookings
  for update to authenticated using (app.as_can_work()) with check (app.as_can_work());
drop policy if exists "bookings: booker or managers delete" on public.as_bookings;
create policy "bookings: booker or managers delete" on public.as_bookings
  for delete to authenticated using (app.as_can_work() and (created_by = auth.uid() or app.as_maint_manager()));

drop policy if exists "booking people: module read" on public.as_booking_people;
create policy "booking people: module read" on public.as_booking_people
  for select to authenticated using (app.has_module('aftersales'));
drop policy if exists "booking people: workers add" on public.as_booking_people;
create policy "booking people: workers add" on public.as_booking_people
  for insert to authenticated with check (
    app.as_can_work()
    and exists (select 1 from public.as_bookings b where b.id = as_booking_people.booking_id)
    and user_id in (select app.module_people('aftersales'))
  );
drop policy if exists "booking people: workers remove" on public.as_booking_people;
create policy "booking people: workers remove" on public.as_booking_people
  for delete to authenticated using (app.as_can_work());

revoke all on public.as_bookings, public.as_booking_people from public, anon, authenticated;
grant select, insert, update, delete on public.as_bookings to authenticated;
grant select, insert, delete on public.as_booking_people to authenticated;

-- ---------------------------------------------------------------------
-- Approved leave of the Aftersales team, for the Schedule. Only who, which
-- day and which part — never the type of leave or the note.
-- ---------------------------------------------------------------------
create or replace function public.as_schedule_leave(p_from date, p_to date)
returns table (user_id uuid, day date, part text, hours numeric)
language sql stable security definer
set search_path = ''
as $$
  select d.user_id, d.day,
         case r.unit when 'half_am' then 'am' when 'half_pm' then 'pm' when 'hours' then 'hours' else 'day' end,
         d.hours
  from public.ta_leave_days d
  join public.ta_leave_requests r on r.id = d.request_id
  where app.has_module('aftersales')
    and d.status = 'approved'
    and d.day between p_from and least(p_to, p_from + 62)
    and d.user_id in (select app.module_people('aftersales'))
  order by d.day
$$;
revoke all on function public.as_schedule_leave(date, date) from public, anon;
grant execute on function public.as_schedule_leave(date, date) to authenticated;

-- ---------------------------------------------------------------------
-- The day before: "Tomorrow 09:00: OGT-1234 …" to each technician, once.
-- ---------------------------------------------------------------------
create or replace function public.queue_booking_reminders()
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  tomorrow date := public.malta_today() + 1;
  b record;
  l record;
  u uuid;
  n integer := 0;
begin
  for b in
    select x.id from public.as_bookings x
    where x.status = 'booked' and x.reminded_at is null
      and (x.starts_at at time zone 'Europe/Malta')::date = tomorrow
  loop
    select * into l from app.as_booking_label(b.id);
    for u in select bp.user_id from public.as_booking_people bp where bp.booking_id = b.id loop
      perform app.notify(u, 'booking.reminder', 'Tomorrow ' || right(l.starts, 5) || ': ' || l.title, l.body, l.link, null, null, null);
      n := n + 1;
    end loop;
    update public.as_bookings set reminded_at = now() where id = b.id;
  end loop;
  return n;
end;
$$;
revoke all on function public.queue_booking_reminders() from public, anon, authenticated;
grant execute on function public.queue_booking_reminders() to service_role;

-- ---------------------------------------------------------------------
-- "Start visit" on a booking: makes (or reuses) the job visit and links it.
-- A maintenance booking with no job yet gets its job made here, so a
-- technician can start it without waiting for a manager. Safe to repeat.
-- ---------------------------------------------------------------------
create or replace function public.as_booking_start(p_booking uuid)
returns table (ticket_number integer, visit_id uuid)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  b public.as_bookings%rowtype;
  t_id uuid;
  v_id uuid;
begin
  if not app.as_can_work() then
    raise exception 'Only technicians, managers and administrators with Aftersales start visits' using errcode = '42501';
  end if;
  select * into b from public.as_bookings where id = p_booking for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;
  if b.visit_id is not null then
    return query select t.number, b.visit_id from public.as_tickets t where t.id = b.ticket_id;
    return;
  end if;
  if b.status = 'cancelled' then
    raise exception 'This booking was cancelled' using errcode = '22023';
  end if;

  t_id := b.ticket_id;
  if t_id is null then
    select p.open_ticket_id into t_id from public.as_maint_plans p where p.id = b.plan_id;
    if t_id is null then
      perform app.maint_make_job(b.plan_id, auth.uid(), false);
      select p.open_ticket_id into t_id from public.as_maint_plans p where p.id = b.plan_id;
    end if;
  end if;

  -- An open visit on the ticket that nothing has been logged on yet and no other booking uses.
  select v.id into v_id from public.as_visits v
  where v.ticket_id = t_id and v.status = 'open' and coalesce(v.mode, 'onsite') = b.mode
    and not exists (select 1 from public.as_visit_logs l where l.visit_id = v.id)
    and not exists (select 1 from public.as_bookings x where x.visit_id = v.id)
  order by v.created_at desc limit 1;
  if v_id is null then
    insert into public.as_visits (ticket_id, created_by, mode) values (t_id, auth.uid(), b.mode) returning id into v_id;
  end if;

  update public.as_bookings set ticket_id = t_id, visit_id = v_id, status = 'done' where id = b.id;
  return query select t.number, v_id from public.as_tickets t where t.id = t_id;
end;
$$;
revoke all on function public.as_booking_start(uuid) from public, anon;
grant execute on function public.as_booking_start(uuid) to authenticated;

-- Live updates on the Schedule.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.as_bookings;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
