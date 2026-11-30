-- =====================================================================
-- Orion Projects — 0044 Time & Attendance stage 1: employee details,
-- project budget hours, leave types and overtime rules
--
-- Employees are the app's users: these are extra details per user.
--  * Employment details (employee no., position, start date, working
--    hours/days, OT multiplier, annual leave allowance): the person
--    themselves, Time & Attendance managers/HR and administrators can read.
--  * Private details (ID card number, hourly cost): administrators and HR
--    only. The person can see their own ID card number (never the cost).
--  * Changed by administrators and HR ("HR — view & export only" in
--    Time & Attendance), recorded in the audit log.
--  * Projects get "budget hours".
--  * Leave types (8 to start with) and overtime rules: administrators and HR.
-- Needs 0040 and 0041.
-- =====================================================================

-- Administrators, or HR in Time & Attendance.
create or replace function app.is_hr()
returns boolean
language sql stable
set search_path = ''
as $$ select app.is_admin() or coalesce(app.module_level('attendance') = 'viewer', false) $$;

-- ---------------------------------------------------------------------
-- Employment details
-- ---------------------------------------------------------------------
create table public.ta_employees (
  user_id            uuid primary key references public.profiles (id) on delete cascade,
  employee_no        text unique check (char_length(trim(employee_no)) between 1 and 30),
  position           text check (char_length(position) <= 80),
  start_date         date,
  daily_hours        numeric(4, 2) not null default 8 check (daily_hours > 0 and daily_hours <= 16),
  work_days          smallint[] not null default '{1,2,3,4,5}', -- ISO weekdays, 1 = Monday
  ot_multiplier      numeric(4, 2) not null default 1.5 check (ot_multiplier >= 1 and ot_multiplier <= 4),
  annual_leave_hours numeric(6, 2) not null default 192 check (annual_leave_hours >= 0 and annual_leave_hours <= 1000),
  updated_by         uuid references public.profiles (id) on delete set null,
  updated_at         timestamptz not null default now(),
  check (work_days <@ '{1,2,3,4,5,6,7}'::smallint[])
);

create table public.ta_employee_private (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  id_card_no  text check (char_length(id_card_no) <= 30),
  hourly_cost numeric(8, 2) check (hourly_cost >= 0 and hourly_cost <= 1000),
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.ta_employees enable row level security;
create policy "ta employees: own, managers and HR read" on public.ta_employees for select to authenticated
  using ((user_id = auth.uid() and app.is_active()) or app.can_see_all_attendance());
create policy "ta employees: HR add" on public.ta_employees for insert to authenticated with check (app.is_hr());
create policy "ta employees: HR edit" on public.ta_employees for update to authenticated using (app.is_hr()) with check (app.is_hr());
create policy "ta employees: HR delete" on public.ta_employees for delete to authenticated using (app.is_hr());
revoke all on public.ta_employees from public, anon;
grant select, insert, update, delete on public.ta_employees to authenticated;
grant all on public.ta_employees to service_role;

alter table public.ta_employee_private enable row level security;
create policy "ta employee private: HR only" on public.ta_employee_private for all to authenticated
  using (app.is_hr()) with check (app.is_hr());
revoke all on public.ta_employee_private from public, anon;
grant select, insert, update, delete on public.ta_employee_private to authenticated;
grant all on public.ta_employee_private to service_role;

-- My own ID card number (never the hourly cost).
create or replace function public.my_id_card_no()
returns text
language sql stable security definer
set search_path = ''
as $$ select id_card_no from public.ta_employee_private where user_id = auth.uid() and app.is_active() $$;
revoke all on function public.my_id_card_no() from public, anon;
grant execute on function public.my_id_card_no() to authenticated;

-- Who changed what (to the audit log), and when.
create or replace function app.ta_employee_audit()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  ch jsonb := '{}'::jsonb;
  k text;
  o jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  n jsonb := to_jsonb(new);
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  n := to_jsonb(new);
  for k in select jsonb_object_keys(n) loop
    continue when k in ('user_id', 'updated_by', 'updated_at');
    if (o -> k) is distinct from (n -> k) then
      -- The hourly cost and ID card number themselves aren't written to the log, only that they changed.
      ch := ch || jsonb_build_object(k, case when k in ('hourly_cost', 'id_card_no') then '"changed"'::jsonb else jsonb_build_array(o -> k, n -> k) end);
    end if;
  end loop;
  if ch <> '{}'::jsonb and auth.uid() is not null then
    perform app.audit('updated', 'employee', new.user_id, null, app.person_name(new.user_id) || ' · employment details', ch);
  end if;
  return new;
end;
$$;
create trigger ta_employees_audit before insert or update on public.ta_employees
  for each row execute function app.ta_employee_audit();
create trigger ta_employee_private_audit before insert or update on public.ta_employee_private
  for each row execute function app.ta_employee_audit();

-- ---------------------------------------------------------------------
-- Projects: budget hours
-- ---------------------------------------------------------------------
alter table public.projects add column if not exists budget_hours numeric(9, 1) check (budget_hours >= 0);

-- ---------------------------------------------------------------------
-- Leave types
-- ---------------------------------------------------------------------
create table public.ta_leave_types (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (char_length(trim(name)) between 1 and 60),
  paid              boolean not null default true,
  deducts_annual    boolean not null default false, -- comes off the annual leave allowance
  needs_certificate boolean not null default false,
  color             text not null default '#2d57a3' check (color ~ '^#[0-9a-fA-F]{6}$'),
  position          integer not null default 0,
  active            boolean not null default true,
  created_at        timestamptz not null default now()
);
insert into public.ta_leave_types (name, paid, deducts_annual, needs_certificate, color, position) values
  ('Annual leave',     true,  true,  false, '#2d57a3', 1),
  ('Sick leave',       true,  false, true,  '#dc2626', 2),
  ('Unpaid leave',     false, false, false, '#64748b', 3),
  ('Bereavement',      true,  false, false, '#475569', 4),
  ('Marriage',         true,  false, false, '#db2777', 5),
  ('Birth',            true,  false, true,  '#7c3aed', 6),
  ('Injury',           true,  false, true,  '#ea580c', 7),
  ('Time off in lieu', true,  false, false, '#0d9488', 8);

alter table public.ta_leave_types enable row level security;
create policy "ta leave types: module read" on public.ta_leave_types for select to authenticated using (app.has_module('attendance'));
create policy "ta leave types: HR add" on public.ta_leave_types for insert to authenticated with check (app.is_hr());
create policy "ta leave types: HR edit" on public.ta_leave_types for update to authenticated using (app.is_hr()) with check (app.is_hr());
revoke all on public.ta_leave_types from public, anon;
grant select, insert, update on public.ta_leave_types to authenticated;
grant all on public.ta_leave_types to service_role;

-- ---------------------------------------------------------------------
-- Overtime rules (one row)
-- ---------------------------------------------------------------------
create table public.ta_settings (
  id                    boolean primary key default true check (id),
  ot_after_daily_hours  numeric(4, 2) not null default 8 check (ot_after_daily_hours > 0 and ot_after_daily_hours <= 16),
  ot_saturday           boolean not null default true,
  ot_sunday             boolean not null default true,
  ot_public_holidays    boolean not null default true,
  updated_by            uuid references public.profiles (id) on delete set null,
  updated_at            timestamptz not null default now()
);
insert into public.ta_settings (id) values (true) on conflict do nothing;

alter table public.ta_settings enable row level security;
create policy "ta settings: module read" on public.ta_settings for select to authenticated using (app.has_module('attendance'));
create policy "ta settings: HR edit" on public.ta_settings for update to authenticated using (app.is_hr()) with check (app.is_hr());
revoke all on public.ta_settings from public, anon;
grant select, update on public.ta_settings to authenticated;
grant all on public.ta_settings to service_role;
