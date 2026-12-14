-- =====================================================================
-- 0062 · Maintenance plans without a date yet ("Date to confirm")
--   • A plan can be saved with no next date while the client confirms it.
--   • Until it has a date: no due/overdue reminders, no automatic job, not on
--     the calendar or in the report's due list (the report counts them).
--   • Marked done before it had a date: a repeating plan carries on from the
--     day it was done.
--   • No date after 14 days: the person it's given to (or the Aftersales
--     managers) is told "Still needs a date: …", then once a week.
-- Needs 0056 and 0057 (maintenance).
-- =====================================================================

alter table public.as_maint_plans alter column next_due drop not null;
alter table public.as_maint_plans
  add column undated_since timestamptz, -- when it last lost (or was made without) a date
  add column chased_at     timestamptz; -- last "still needs a date" reminder

update public.as_maint_plans set undated_since = created_at where next_due is null and undated_since is null;

create or replace function app.maint_undated()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.next_due is null then
    if tg_op = 'INSERT' or old.next_due is not null then
      new.undated_since := now();
      new.chased_at := null;
    end if;
  else
    new.undated_since := null;
    new.chased_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists as_maint_plans_undated on public.as_maint_plans;
create trigger as_maint_plans_undated before insert or update of next_due on public.as_maint_plans
  for each row execute function app.maint_undated();

-- Marking done: a plan with no date yet repeats from the day it was done.
create or replace function app.maint_complete(p_plan uuid, p_done_on date, p_notes text, p_equipment uuid[], p_by uuid)
returns date
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  p public.as_maint_plans%rowtype;
  d date := coalesce(p_done_on, public.malta_today());
  serviced uuid[];
  next_date date;
begin
  select * into p from public.as_maint_plans where id = p_plan for update;
  if not found then
    raise exception 'Maintenance plan not found' using errcode = 'P0002';
  end if;
  if p.status = 'ended' then
    raise exception 'This plan has ended' using errcode = '22023';
  end if;

  -- Equipment: the units ticked (default: every unit in use).
  select coalesce(array_agg(e.id), '{}') into serviced from public.as_maint_equipment e
  where e.plan_id = p.id and e.status = 'active' and (p_equipment is null or e.id = any (p_equipment));
  update public.as_maint_equipment set last_service = d where id = any (serviced);

  insert into public.as_maint_history (plan_id, done_on, due_was, done_by, notes, ticket_id, equipment)
  values (p.id, d, p.next_due, p_by, nullif(trim(left(coalesce(p_notes, ''), 4000)), ''), p.open_ticket_id, serviced);

  -- No date yet ("date to confirm"): repeat from the day it was done.
  next_date := app.maint_next(case when p.kind = 'renewal' then coalesce(p.next_due, d) else d end, p.every_unit, p.every_count);
  -- A late renewal: skip ahead to the next date that hasn't passed.
  while p.kind = 'renewal' and next_date is not null and next_date <= d loop
    next_date := app.maint_next(next_date, p.every_unit, p.every_count);
  end loop;

  update public.as_maint_plans
  set last_done = greatest(coalesce(last_done, d), d),
      next_due = coalesce(next_date, next_due),
      status = case when next_date is null then 'ended' else status end,
      open_ticket_id = null
  where id = p.id;
  return next_date;
end;
$$;

-- Jobs for a plan with no date yet say "(date to confirm)".
create or replace function app.maint_make_job(p_plan uuid, p_actor uuid, p_auto boolean default false)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  p public.as_maint_plans%rowtype;
  t_id uuid;
  t_no integer;
begin
  select * into p from public.as_maint_plans where id = p_plan for update;
  if not found then
    raise exception 'Maintenance plan not found' using errcode = 'P0002';
  end if;
  if p.kind = 'renewal' then
    raise exception 'Renewals don''t need a job visit' using errcode = '22023';
  end if;
  if p.open_ticket_id is not null then
    select number into t_no from public.as_tickets where id = p.open_ticket_id;
    if found then return t_no; end if;
  end if;

  insert into public.as_tickets (subject, status, priority, customer_id, site_id, assigned_to, source, created_by)
  values (left('Maintenance: ' || p.title || coalesce(' (due ' || to_char(p.next_due, 'DD Mon YYYY') || ')', ' (date to confirm)'), 300),
          case when p.assigned_to is null then 'new' else 'assigned' end, 'normal',
          p.customer_id, p.site_id, p.assigned_to, 'staff', p_actor)
  returning id, number into t_id, t_no;
  insert into public.as_visits (ticket_id, created_by) values (t_id, p_actor);
  insert into public.as_messages (ticket_id, kind, author_id, body)
  values (t_id, 'event', p_actor,
          case when p_auto then 'Job created by itself from the maintenance plan' else 'Job created from the maintenance plan' end
          || ' — signing the visit marks the plan done.');
  if p.notes is not null then
    insert into public.as_messages (ticket_id, kind, author_id, body)
    values (t_id, 'note', p_actor, left('Maintenance plan notes: ' || p.notes, 8000));
  end if;
  update public.as_maint_plans set open_ticket_id = t_id where id = p.id;
  return t_no;
end;
$$;
revoke all on function app.maint_make_job(uuid, uuid, boolean) from public, anon, authenticated;

-- Daily job: plans with no date are skipped by the due/overdue checks (their date is empty), and chased after 14 days.
create or replace function public.queue_maint_reminders()
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  today date := public.malta_today();
  r record;
  n integer := 0;
  u uuid;
  link text;
  what text;
  body text;
  deadline date;
begin
  for r in
    select p.*, c.name as customer_name, s.name as site_name,
           least(p.next_due, (select min(e.next_test) from public.as_maint_equipment e where e.plan_id = p.id and e.status = 'active')) as due
    from public.as_maint_plans p
    join public.as_customers c on c.id = p.customer_id
    left join public.as_sites s on s.id = p.site_id
    where p.status = 'active'
  loop
    link := '/aftersales/maintenance/' || r.id;
    what := case when r.kind = 'renewal' then 'Renewal' else 'Maintenance' end;
    body := r.customer_name || coalesce(' · ' || r.site_name, '');

    -- Coming up (once per due date): the person it's given to, or the managers.
    if r.due >= today and today >= r.due - r.remind_days and r.reminded_due is distinct from r.due then
      if r.assigned_to is not null then
        n := n + app.maint_tell(r.assigned_to, 'maint.due', what || ' due ' || to_char(r.due, 'DD Mon') || ': ' || r.title, body, link);
      else
        for u in select app.maint_manager_people() loop
          n := n + app.maint_tell(u, 'maint.due', what || ' due ' || to_char(r.due, 'DD Mon') || ' (nobody has it): ' || r.title, body, link);
        end loop;
      end if;
      update public.as_maint_plans set reminded_due = r.due where id = r.id;
    end if;

    -- Make the job by itself on the first reminder day (or later, if it was missed).
    if r.auto_job and r.kind <> 'renewal' and r.open_ticket_id is null and today >= r.due - r.remind_days then
      perform app.maint_make_job(r.id, null, true);
    end if;

    -- Overdue: the day after, then once a week — the person and the managers.
    if r.due < today and ((today - r.due) = 1 or (today - r.due) % 7 = 0) then
      for u in select distinct x from (select r.assigned_to as x union all select app.maint_manager_people()) q where x is not null loop
        n := n + app.maint_tell(u, 'maint.overdue', what || ' overdue (' || (today - r.due) || ' day' || case when today - r.due = 1 then '' else 's' end || '): ' || r.title, body, link);
      end loop;
    end if;

    -- Renewals: a week before, and on, the last day to cancel.
    if r.kind = 'renewal' and r.notice_days is not null then
      deadline := r.next_due - r.notice_days;
      if today = deadline - 7 or today = deadline then
        for u in select distinct x from (select r.assigned_to as x union all select app.maint_manager_people()) q where x is not null loop
          n := n + app.maint_tell(u, 'maint.due',
            case when today = deadline then 'Last day to cancel: ' else 'Cancel by ' || to_char(deadline, 'DD Mon') || ' if not renewing: ' end || r.title,
            body || coalesce(' · ' || r.supplier, ''), link);
        end loop;
      end if;
    end if;
  end loop;

  -- No date yet for 14 days: chase the client — the person it's given to (or the managers), then once a week.
  for r in
    select p.*, c.name as customer_name, s.name as site_name
    from public.as_maint_plans p
    join public.as_customers c on c.id = p.customer_id
    left join public.as_sites s on s.id = p.site_id
    where p.status = 'active' and p.next_due is null
      and p.undated_since <= now() - interval '14 days'
      and (p.chased_at is null or p.chased_at <= now() - interval '7 days' + interval '1 hour')
  loop
    link := '/aftersales/maintenance/' || r.id;
    body := r.customer_name || coalesce(' · ' || r.site_name, '') || ' — chase the client for a date.';
    if r.assigned_to is not null then
      n := n + app.maint_tell(r.assigned_to, 'maint.due', 'Still needs a date: ' || r.title, body, link);
    else
      for u in select app.maint_manager_people() loop
        n := n + app.maint_tell(u, 'maint.due', 'Still needs a date (nobody has it): ' || r.title, body, link);
      end loop;
    end if;
    update public.as_maint_plans set chased_at = now() where id = r.id;
  end loop;
  return n;
end;
$$;
revoke all on function public.queue_maint_reminders() from public, anon, authenticated;
grant execute on function public.queue_maint_reminders() to service_role;

-- The report also counts plans waiting for a date.
create or replace function public.as_maint_report(p_from date, p_to date)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'done', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', h.id, 'plan_id', p.id, 'title', p.title, 'kind', p.kind,
        'customer', c.name, 'site', s.name,
        'done_on', h.done_on, 'due_was', h.due_was,
        'done_by', app.person_name(h.done_by), 'done_by_id', h.done_by,
        'ticket_number', (select t.number from public.as_tickets t where t.id = h.ticket_id),
        'equipment_count', cardinality(h.equipment), 'notes', h.notes
      ) order by h.done_on, p.title)
      from public.as_maint_history h
      join public.as_maint_plans p on p.id = h.plan_id
      join public.as_customers c on c.id = p.customer_id
      left join public.as_sites s on s.id = p.site_id
      where h.done_on between p_from and p_to
    ), '[]'),
    'open', coalesce((
      select jsonb_agg(jsonb_build_object(
        'plan_id', p.id, 'title', p.title, 'kind', p.kind,
        'customer', c.name, 'site', s.name, 'due', p.next_due,
        'assigned', app.person_name(p.assigned_to), 'assigned_id', p.assigned_to
      ) order by p.next_due, p.title)
      from public.as_maint_plans p
      join public.as_customers c on c.id = p.customer_id
      left join public.as_sites s on s.id = p.site_id
      where p.status = 'active' and p.next_due <= p_to
    ), '[]'),
    'undated', (select count(*) from public.as_maint_plans p where p.status = 'active' and p.next_due is null)
  )
$$;
revoke all on function public.as_maint_report(date, date) from public, anon;
grant execute on function public.as_maint_report(date, date) to authenticated;
