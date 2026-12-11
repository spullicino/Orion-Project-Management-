-- =====================================================================
-- 0056 · Maintenance (part of Aftersales) — stage 1
--   Maintenance plans for Aftersales customers and sites — finished projects
--   or older jobs that were never in the app:
--     • Maintenance visit  (e.g. service the installation every 6 months)
--     • Equipment service  (e.g. fire extinguishers, one row per unit)
--     • Renewal            (e.g. PBX yearly subscription)
--   Each plan repeats (every N weeks / months / years, or once), has a next
--   due date, a reminder lead time and the person who looks after it.
--   Marking it done keeps a history line and works out the next date.
--   "Create job" makes an Aftersales ticket with a visit for the technician.
--
-- Who: administrators, and managers with Aftersales, set up and change
-- plans. Everyone with Aftersales can see them (technicians see the client's
-- plans on site); the person a plan is given to can mark it done.
-- Needs 0033 (Aftersales) and 0048 (job visits).
-- =====================================================================

-- Sets up and changes maintenance plans.
create or replace function app.as_maint_manager()
returns boolean
language sql stable
set search_path = ''
as $$
  select app.has_module('aftersales')
     and (app.is_module_manager('aftersales') or coalesce(app.current_role() in ('admin', 'manager'), false))
$$;
grant execute on function app.as_maint_manager() to authenticated, service_role;

create table public.as_maint_plans (
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null references public.as_customers (id) on delete cascade,
  site_id        uuid references public.as_sites (id) on delete set null,
  project_id     uuid references public.projects (id) on delete set null,
  kind           text not null check (kind in ('visit', 'equipment', 'renewal')),
  title          text not null check (char_length(trim(title)) between 1 and 200),
  notes          text check (char_length(notes) <= 4000),
  -- Repeats every `every_count` `every_unit`; no unit = once only.
  every_unit     text check (every_unit in ('weeks', 'months', 'years')),
  every_count    integer check (every_count between 1 and 120),
  next_due       date not null,
  remind_days    integer not null default 14 check (remind_days between 0 and 365),
  assigned_to    uuid references public.profiles (id) on delete set null,
  status         text not null default 'active' check (status in ('active', 'paused', 'ended')),
  last_done      date,
  -- Renewals
  supplier       text check (char_length(supplier) <= 160),
  reference      text check (char_length(reference) <= 160),
  notice_days    integer check (notice_days between 0 and 365),
  -- The job (ticket) made for the current visit, until it's marked done.
  open_ticket_id uuid references public.as_tickets (id) on delete set null,
  created_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((every_unit is null) = (every_count is null))
);
create index as_maint_plans_due_idx on public.as_maint_plans (next_due) where status = 'active';
create index as_maint_plans_customer_idx on public.as_maint_plans (customer_id);
create index as_maint_plans_assigned_idx on public.as_maint_plans (assigned_to) where status = 'active';
create trigger as_maint_plans_touch before update on public.as_maint_plans
  for each row execute function app.touch_updated_at();

-- Equipment serviced under a plan (e.g. each fire extinguisher).
create table public.as_maint_equipment (
  id            uuid primary key default gen_random_uuid(),
  plan_id       uuid not null references public.as_maint_plans (id) on delete cascade,
  location      text check (char_length(location) <= 160),
  kind          text not null check (char_length(trim(kind)) between 1 and 120),
  size          text check (char_length(size) <= 60),
  serial        text check (char_length(serial) <= 80),
  manufactured  date,
  last_service  date,
  -- Its own date for something extra (e.g. 5-yearly pressure test or refill).
  next_test     date,
  status        text not null default 'active' check (status in ('active', 'replaced', 'removed')),
  notes         text check (char_length(notes) <= 1000),
  position      integer not null default 0,
  created_at    timestamptz not null default now()
);
create index as_maint_equipment_plan_idx on public.as_maint_equipment (plan_id, position);

-- What was done, when and by whom.
create table public.as_maint_history (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null references public.as_maint_plans (id) on delete cascade,
  done_on    date not null,
  due_was    date,
  done_by    uuid references public.profiles (id) on delete set null,
  notes      text check (char_length(notes) <= 4000),
  ticket_id  uuid references public.as_tickets (id) on delete set null,
  equipment  uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index as_maint_history_plan_idx on public.as_maint_history (plan_id, done_on desc);

alter table public.as_maint_plans enable row level security;
alter table public.as_maint_equipment enable row level security;
alter table public.as_maint_history enable row level security;

create policy "maint plans: module read" on public.as_maint_plans for select to authenticated using (app.has_module('aftersales'));
create policy "maint plans: managers add" on public.as_maint_plans for insert to authenticated with check (app.as_maint_manager() and created_by = auth.uid());
create policy "maint plans: managers edit" on public.as_maint_plans for update to authenticated using (app.as_maint_manager()) with check (app.as_maint_manager());
create policy "maint plans: managers delete" on public.as_maint_plans for delete to authenticated using (app.as_maint_manager());

create policy "maint equipment: module read" on public.as_maint_equipment for select to authenticated using (app.has_module('aftersales'));
create policy "maint equipment: managers add" on public.as_maint_equipment for insert to authenticated with check (app.as_maint_manager());
create policy "maint equipment: managers edit" on public.as_maint_equipment for update to authenticated using (app.as_maint_manager()) with check (app.as_maint_manager());
create policy "maint equipment: managers delete" on public.as_maint_equipment for delete to authenticated using (app.as_maint_manager());

-- History lines are added by as_maint_done(); managers may remove a wrong one.
create policy "maint history: module read" on public.as_maint_history for select to authenticated using (app.has_module('aftersales'));
create policy "maint history: managers delete" on public.as_maint_history for delete to authenticated using (app.as_maint_manager());

revoke all on public.as_maint_plans, public.as_maint_equipment, public.as_maint_history from public, anon, authenticated;
grant select, insert, update, delete on public.as_maint_plans, public.as_maint_equipment to authenticated;
grant select, delete on public.as_maint_history to authenticated;
grant all on public.as_maint_plans, public.as_maint_equipment, public.as_maint_history to service_role;

-- The date after `p_from` for a repeat (null when it doesn't repeat).
create or replace function app.maint_next(p_from date, p_unit text, p_count integer)
returns date
language sql immutable
set search_path = ''
as $$
  select case p_unit
    when 'weeks' then p_from + (7 * p_count)
    when 'months' then (p_from + make_interval(months => p_count))::date
    when 'years' then (p_from + make_interval(years => p_count))::date
  end
$$;

-- Mark a plan done: a history line, the serviced equipment, and the next date.
--   Visits and equipment: the next one counts from the day it was done.
--   Renewals: the next one counts from the renewal date (it doesn't drift).
--   A plan that doesn't repeat ends.
-- Who: maintenance managers, or the person the plan is given to.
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
  serviced uuid[];
  next_date date;
begin
  select * into p from public.as_maint_plans where id = p_plan for update;
  if not found or not app.has_module('aftersales') then
    raise exception 'Maintenance plan not found' using errcode = 'P0002';
  end if;
  if not (app.as_maint_manager() or coalesce(p.assigned_to = auth.uid(), false)) then
    raise exception 'Only managers or the person it''s given to can mark it done' using errcode = '42501';
  end if;
  if p.status = 'ended' then
    raise exception 'This plan has ended' using errcode = '22023';
  end if;
  if d > public.malta_today() + 1 then
    raise exception 'The date it was done can''t be in the future' using errcode = '22023';
  end if;
  if p_notes is not null and char_length(p_notes) > 4000 then
    raise exception 'Notes are too long' using errcode = '22023';
  end if;

  -- Equipment: the units ticked (default: every unit in use).
  select coalesce(array_agg(e.id), '{}') into serviced from public.as_maint_equipment e
  where e.plan_id = p.id and e.status = 'active' and (p_equipment is null or e.id = any (p_equipment));
  update public.as_maint_equipment set last_service = d where id = any (serviced);

  insert into public.as_maint_history (plan_id, done_on, due_was, done_by, notes, ticket_id, equipment)
  values (p.id, d, p.next_due, auth.uid(), nullif(trim(coalesce(p_notes, '')), ''), p.open_ticket_id, serviced);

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
revoke all on function public.as_maint_done(uuid, date, text, uuid[]) from public, anon;
grant execute on function public.as_maint_done(uuid, date, text, uuid[]) to authenticated;

-- Create the job: an Aftersales ticket (with an open visit) for the person the plan is given to.
create or replace function public.as_maint_create_job(p_plan uuid)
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
  if not found or not app.as_maint_manager() then
    raise exception 'Only managers can create maintenance jobs' using errcode = '42501';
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
          p.customer_id, p.site_id, p.assigned_to, 'staff', auth.uid())
  returning id, number into t_id, t_no;
  insert into public.as_visits (ticket_id, created_by) values (t_id, auth.uid());
  if p.notes is not null then
    insert into public.as_messages (ticket_id, kind, author_id, body)
    values (t_id, 'note', auth.uid(), left('Maintenance plan notes: ' || p.notes, 8000));
  end if;
  update public.as_maint_plans set open_ticket_id = t_id where id = p.id;
  return t_no;
end;
$$;
revoke all on function public.as_maint_create_job(uuid) from public, anon;
grant execute on function public.as_maint_create_job(uuid) to authenticated;

-- The list: each plan with its customer, site, person, the date it's really due
-- (the plan, or an earlier equipment test) and its job.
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
      'open_ticket', (select jsonb_build_object('id', t.id, 'number', t.number, 'status', t.status) from public.as_tickets t where t.id = p.open_ticket_id)
    ) as x
    from public.as_maint_plans p
    join public.as_customers c on c.id = p.customer_id
    left join public.as_sites s on s.id = p.site_id
  ) q
$$;
revoke all on function public.as_maint_list() from public, anon;
grant execute on function public.as_maint_list() to authenticated;
