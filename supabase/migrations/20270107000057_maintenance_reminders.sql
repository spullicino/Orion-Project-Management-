-- =====================================================================
-- 0057 · Maintenance (Aftersales) — stages 3 and 4
--   • Daily reminders to Orion staff (not clients yet):
--       - when a plan comes into its reminder days → the person it's given to
--         (or the maintenance managers when nobody has it);
--       - overdue → that person and the maintenance managers (the day after,
--         then once a week);
--       - renewals with a notice period → a week before and on the last day
--         to cancel.
--   • "Create the job by itself": on the first reminder day, a ticket with a
--     visit is made for the technician (plans that ask for it).
--   • When the job's visit is signed, the plan is marked done by itself
--     (history line, every unit in use serviced, next date worked out).
--   • as_maint_report(from, to) for the monthly report.
-- Run by the daily job (/api/cron/daily) as the service role.
-- Needs 0056.
-- =====================================================================

alter table public.as_maint_plans
  add column if not exists auto_job boolean not null default false,
  -- The due date the "coming up" reminder was last sent for (so it's sent once).
  add column if not exists reminded_due date;

-- Administrators, managers and Aftersales managers who use Aftersales.
create or replace function app.maint_manager_people()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select u from app.module_people('aftersales') u
  join public.profiles pr on pr.id = u
  where pr.role in ('admin', 'manager')
     or exists (select 1 from public.module_access a where a.user_id = u and a.module = 'aftersales' and a.level = 'manager')
$$;

-- ---------------------------------------------------------------------
-- Marking done, without the "who" checks (used by the screen and by signing).
-- ---------------------------------------------------------------------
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

  next_date := app.maint_next(case when p.kind = 'renewal' then p.next_due else d end, p.every_unit, p.every_count);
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
revoke all on function app.maint_complete(uuid, date, text, uuid[], uuid) from public, anon, authenticated;

create or replace function public.as_maint_done(
  p_plan uuid, p_done_on date default null, p_notes text default null, p_equipment uuid[] default null
)
returns date
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  p public.as_maint_plans%rowtype;
  d date := coalesce(p_done_on, public.malta_today());
begin
  select * into p from public.as_maint_plans where id = p_plan;
  if not found or not app.has_module('aftersales') then
    raise exception 'Maintenance plan not found' using errcode = 'P0002';
  end if;
  if not (app.as_maint_manager() or coalesce(p.assigned_to = auth.uid(), false)) then
    raise exception 'Only managers or the person it''s given to can mark it done' using errcode = '42501';
  end if;
  if d > public.malta_today() + 1 then
    raise exception 'The date it was done can''t be in the future' using errcode = '22023';
  end if;
  if p_notes is not null and char_length(p_notes) > 4000 then
    raise exception 'Notes are too long' using errcode = '22023';
  end if;
  return app.maint_complete(p_plan, d, p_notes, p_equipment, auth.uid());
end;
$$;
revoke all on function public.as_maint_done(uuid, date, text, uuid[]) from public, anon;
grant execute on function public.as_maint_done(uuid, date, text, uuid[]) to authenticated;

-- ---------------------------------------------------------------------
-- Making the job, without the "who" checks (used by the screen and the daily job).
-- ---------------------------------------------------------------------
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
  values (left('Maintenance: ' || p.title || ' (due ' || to_char(p.next_due, 'DD Mon YYYY') || ')', 300),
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

create or replace function public.as_maint_create_job(p_plan uuid)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not app.as_maint_manager() or not exists (select 1 from public.as_maint_plans where id = p_plan) then
    raise exception 'Only managers can create maintenance jobs' using errcode = '42501';
  end if;
  return app.maint_make_job(p_plan, auth.uid(), false);
end;
$$;
revoke all on function public.as_maint_create_job(uuid) from public, anon;
grant execute on function public.as_maint_create_job(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Signing the job's visit marks the plan done.
-- ---------------------------------------------------------------------
create or replace function app.maint_visit_signed()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  pl uuid;
begin
  if new.status = 'signed' and old.status is distinct from 'signed' then
    for pl in select id from public.as_maint_plans where open_ticket_id = new.ticket_id and status <> 'ended' loop
      perform app.maint_complete(
        pl,
        (coalesce(new.signed_at, now()) at time zone 'Europe/Malta')::date,
        coalesce(nullif(trim(new.work_done), ''), 'Visit signed'),
        null,
        coalesce(new.technician_signed_by, auth.uid())
      );
    end loop;
  end if;
  return null;
end;
$$;
drop trigger if exists as_visits_maint_done on public.as_visits;
create trigger as_visits_maint_done after update of status on public.as_visits
  for each row execute function app.maint_visit_signed();

-- ---------------------------------------------------------------------
-- Daily reminders and automatic jobs.
-- ---------------------------------------------------------------------
-- One notification, not twice in a day.
create or replace function app.maint_tell(p_user uuid, p_type text, p_title text, p_body text, p_link text)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if p_user is null or exists (
    select 1 from public.notifications x
    where x.user_id = p_user and x.type = p_type and x.link = p_link and x.title = left(p_title, 200) and x.created_at > now() - interval '20 hours'
  ) then
    return 0;
  end if;
  perform app.notify(p_user, p_type, p_title, p_body, p_link, null, null, null);
  return 1;
end;
$$;
revoke all on function app.maint_tell(uuid, text, text, text, text) from public, anon, authenticated;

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
  return n;
end;
$$;
revoke all on function public.queue_maint_reminders() from public, anon, authenticated;
grant execute on function public.queue_maint_reminders() to service_role;

-- ---------------------------------------------------------------------
-- The list (now with auto_job) and the monthly report.
-- ---------------------------------------------------------------------
create or replace function public.as_maint_list()
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by x->>'due', x->>'title'), '[]')
  from (
    select jsonb_build_object(
      'id', p.id, 'kind', p.kind, 'title', p.title, 'status', p.status,
      'every_unit', p.every_unit, 'every_count', p.every_count,
      'next_due', p.next_due, 'remind_days', p.remind_days, 'last_done', p.last_done,
      'due', least(p.next_due, (select min(e.next_test) from public.as_maint_equipment e where e.plan_id = p.id and e.status = 'active')),
      'customer', jsonb_build_object('id', c.id, 'name', c.name),
      'site', case when s.id is null then null else jsonb_build_object('id', s.id, 'name', s.name) end,
      'project_id', p.project_id,
      'assigned_to', p.assigned_to, 'assigned_name', app.person_name(p.assigned_to),
      'equipment_count', (select count(*) from public.as_maint_equipment e where e.plan_id = p.id and e.status = 'active'),
      'supplier', p.supplier,
      'auto_job', p.auto_job,
      'open_ticket', (select jsonb_build_object('id', t.id, 'number', t.number, 'status', t.status) from public.as_tickets t where t.id = p.open_ticket_id)
    ) as x
    from public.as_maint_plans p
    join public.as_customers c on c.id = p.customer_id
    left join public.as_sites s on s.id = p.site_id
  ) q
$$;
revoke all on function public.as_maint_list() from public, anon;
grant execute on function public.as_maint_list() to authenticated;

-- What was done between two dates, and what is still open by the end date.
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
    ), '[]')
  )
$$;
revoke all on function public.as_maint_report(date, date) from public, anon;
grant execute on function public.as_maint_report(date, date) to authenticated;
