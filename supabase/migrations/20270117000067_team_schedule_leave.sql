-- =====================================================================
-- Orion Projects — 0067 Schedule for everyone: who is off
--
-- The Schedule moved out of Aftersales to the top bar (📅), for everyone.
-- Everyone signed in sees who is off on which day (whole day, morning,
-- afternoon or hours) — never the type of leave, the note or anything else.
-- Booked visits and maintenance still show only to people with Aftersales.
-- =====================================================================

create or replace function public.schedule_leave(p_from date, p_to date)
returns table (user_id uuid, name text, day date, part text, hours numeric)
language sql stable security definer
set search_path = ''
as $$
  select d.user_id, app.person_name(d.user_id), d.day,
         case r.unit when 'half_am' then 'am' when 'half_pm' then 'pm' when 'hours' then 'hours' else 'day' end,
         d.hours
  from public.ta_leave_days d
  join public.ta_leave_requests r on r.id = d.request_id
  join public.profiles p on p.id = d.user_id and p.status = 'active'
  where app.is_active()
    and d.status = 'approved'
    and d.day between p_from and least(p_to, p_from + 62)
  order by d.day, 2
$$;
revoke all on function public.schedule_leave(date, date) from public, anon;
grant execute on function public.schedule_leave(date, date) to authenticated;
