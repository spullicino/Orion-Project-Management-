-- =====================================================================
-- Orion Projects — 0068 A booked visit stops a ticket's clock
--
-- Once a time is agreed with the customer and the visit is booked on the
-- ticket (Book a visit), the "fix by" countdown stops — the job is planned,
-- so it isn't shown or alerted as overdue. After the visit, the clock goes
-- on and the ticket has at least 2 working days to be resolved.
-- The morning after the visit, if the ticket is still open, the technicians
-- on the visit and the person it's given to are asked to resolve it or book
-- the next visit.
-- =====================================================================

alter table public.as_tickets
  add column if not exists visit_at          timestamptz, -- start of the latest booked visit
  add column if not exists visit_until       timestamptz, -- its end: the clock is stopped until then
  add column if not exists visit_grace_until timestamptz; -- 2 working days after it: not overdue before then
alter table public.as_bookings add column if not exists followed_up_at timestamptz;

-- ---------------------------------------------------------------------
-- The clock (as before, plus: stopped while a visit is booked, and not due
-- before the 2 working days after the visit).
-- ---------------------------------------------------------------------
create or replace function app.as_ticket_sla()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  tg jsonb;
  on_visit boolean := new.visit_until is not null and new.visit_until > now();
  paused_now boolean := new.status in ('waiting', 'resolved', 'closed') or on_visit;
  recalc boolean := false;
  resolve_at timestamptz;
begin
  if tg_op = 'INSERT' then
    new.paused_minutes := 0;
    new.paused_since := case when paused_now then now() end;
    recalc := true;
  else
    -- The clock stops while waiting for the customer, resolved, or a visit is booked, and goes on after.
    if paused_now and old.paused_since is null then new.paused_since := now(); end if;
    if not paused_now and old.paused_since is not null then
      new.paused_minutes := old.paused_minutes + app.as_work_minutes_between(old.paused_since, now());
      new.paused_since := null;
      recalc := true;
    end if;
    if new.priority is distinct from old.priority then recalc := true; end if;
    if new.visit_grace_until is distinct from old.visit_grace_until then recalc := true; end if;
  end if;
  if recalc then
    select s.targets -> new.priority into tg from public.as_sla_settings s where s.id;
    new.first_response_due := app.as_add_work_minutes(new.created_at, coalesce((tg ->> 'first')::integer, 480) + new.paused_minutes);
    resolve_at := app.as_add_work_minutes(new.created_at, coalesce((tg ->> 'resolve')::integer, 2700) + new.paused_minutes);
    new.resolve_due := greatest(resolve_at, coalesce(new.visit_grace_until, resolve_at));
    -- A later deadline can be warned about again.
    if tg_op = 'UPDATE' then
      if new.first_response_due > now() then new.sla_first_warned_at := null; new.sla_first_breached_at := null; end if;
      if new.resolve_due > now() then new.sla_resolve_warned_at := null; new.sla_resolve_breached_at := null; end if;
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Keep the ticket's visit times in step with its bookings.
-- ---------------------------------------------------------------------
create or replace function app.as_ticket_visit_sync(p_ticket uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  b record;
  grace integer;
begin
  if p_ticket is null then return; end if;
  select x.starts_at, x.ends_at into b from public.as_bookings x
  where x.ticket_id = p_ticket and x.status in ('booked', 'done')
  order by x.ends_at desc limit 1;
  -- Two working days (e.g. 2 × 08:00–17:00).
  select (extract(epoch from (s.work_end - s.work_start)) / 60)::integer * 2 into grace from public.as_sla_settings s where s.id;
  update public.as_tickets t
     set visit_at = b.starts_at,
         visit_until = b.ends_at,
         visit_grace_until = case when b.ends_at is null then null else app.as_add_work_minutes(b.ends_at, coalesce(grace, 1080)) end
   where t.id = p_ticket and (t.visit_until is distinct from b.ends_at or t.visit_at is distinct from b.starts_at);
end;
$$;
revoke all on function app.as_ticket_visit_sync(uuid) from public, anon, authenticated;

create or replace function app.on_booking_visit_sync()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform app.as_ticket_visit_sync(old.ticket_id); end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform app.as_ticket_visit_sync(new.ticket_id);
  end if;
  return null;
end;
$$;
drop trigger if exists as_bookings_visit_sync on public.as_bookings;
create trigger as_bookings_visit_sync after insert or delete or update of ticket_id, starts_at, ends_at, status on public.as_bookings
  for each row execute function app.on_booking_visit_sync();

-- ---------------------------------------------------------------------
-- Every 15 minutes (reminders job): visits that have ended start the clock again.
-- ---------------------------------------------------------------------
create or replace function public.resume_ticket_clocks()
returns integer
language sql volatile security definer
set search_path = ''
as $$
  with x as (
    update public.as_tickets set visit_until = visit_until
    where status in ('new', 'assigned', 'in_progress') and paused_since is not null
      and visit_until is not null and visit_until <= now()
    returning 1
  )
  select count(*)::integer from x
$$;
revoke all on function public.resume_ticket_clocks() from public, anon, authenticated;
grant execute on function public.resume_ticket_clocks() to service_role;

-- ---------------------------------------------------------------------
-- Every morning (daily job): the visit was yesterday (or before) and the
-- ticket is still open, with no other visit booked — ask the technicians on
-- the visit and the person it's given to. Once per visit.
-- ---------------------------------------------------------------------
create or replace function public.queue_visit_followups()
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  b record;
  u uuid;
  n integer := 0;
begin
  for b in
    select distinct on (x.ticket_id) x.id, x.ticket_id, x.starts_at, t.number, t.subject, t.assigned_to
    from public.as_bookings x
    join public.as_tickets t on t.id = x.ticket_id
    where x.status in ('booked', 'done') and x.followed_up_at is null
      and (x.starts_at at time zone 'Europe/Malta')::date < public.malta_today()
      and x.starts_at > now() - interval '14 days'
      and t.status in ('new', 'assigned', 'in_progress')
      and not exists (select 1 from public.as_bookings nx where nx.ticket_id = x.ticket_id and nx.status = 'booked' and nx.ends_at > now())
    order by x.ticket_id, x.starts_at desc
  loop
    for u in
      select distinct q.x from (
        select bp.user_id as x from public.as_booking_people bp where bp.booking_id = b.id
        union select b.assigned_to
      ) q where q.x is not null
    loop
      perform app.notify(u, 'booking.followup',
        'Visit on ' || to_char(b.starts_at at time zone 'Europe/Malta', 'DD Mon') || ' — is ' || app.ticket_ref(b.number) || ' done?',
        'Resolve it, or book the next visit · ' || b.subject,
        '/aftersales/tickets/' || b.number, null, null, null);
      n := n + 1;
    end loop;
    update public.as_bookings set followed_up_at = now()
    where ticket_id = b.ticket_id and followed_up_at is null and starts_at <= b.starts_at;
  end loop;
  return n;
end;
$$;
revoke all on function public.queue_visit_followups() from public, anon, authenticated;
grant execute on function public.queue_visit_followups() to service_role;

-- Tickets that already have visits booked.
do $$
declare
  t uuid;
begin
  for t in select distinct ticket_id from public.as_bookings where ticket_id is not null loop
    perform app.as_ticket_visit_sync(t);
  end loop;
end $$;
