-- =====================================================================
-- Orion Projects — 0041 Time & Attendance: "HR — view & export only"
--
-- A third level for Time & Attendance (Admin → Modules): sees everyone's
-- punches (Who's in, Timesheets) and downloads the Excel, but can't
-- correct punches or change work locations. They can punch in/out
-- themselves like an employee. Only for Time & Attendance.
-- Needs 0040.
-- =====================================================================

alter table public.module_access drop constraint if exists module_access_level_check;
alter table public.module_access add constraint module_access_level_check check (level in ('agent', 'manager', 'viewer'));
alter table public.module_access drop constraint if exists module_access_viewer_attendance_only;
alter table public.module_access add constraint module_access_viewer_attendance_only check (level <> 'viewer' or module = 'attendance');

-- Managers and HR (view only) see everyone's punches.
create or replace function app.can_see_all_attendance()
returns boolean
language sql stable
set search_path = ''
as $$ select coalesce(app.module_level('attendance') in ('manager', 'viewer'), false) $$;

drop policy if exists "ta punches: own or manager read" on public.ta_punches;
create policy "ta punches: own, manager or HR read" on public.ta_punches for select to authenticated
  using ((user_id = auth.uid() and app.has_module('attendance')) or app.can_see_all_attendance());
