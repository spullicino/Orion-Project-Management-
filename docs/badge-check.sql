-- Orion Projects — badge check (read-only). Run in the Supabase SQL Editor.
-- Replace the email on the first line with your own. Nothing here changes data.
with me as (
  select id from public.profiles where lower(email) = lower('your.name@oriongroup.com.mt')
),
latest as (
  select read_at from public.notifications
  where user_id = (select id from me)
  order by created_at desc
  limit 40
)
select
  (select count(*) from me)                                               as profile_found,         -- must be 1
  (select count(*) from latest where read_at is null)                     as unread_in_latest_40,   -- bold items on the first page
  (select count(*) from latest where read_at is not null)                 as read_in_latest_40,
  (select count(*) from public.notifications
     where user_id = (select id from me) and read_at is null)             as unread_total,          -- what the badge should show (99+ above 99)
  (select max(read_at) from public.notifications
     where user_id = (select id from me))                                 as last_marked_read,
  (select count(*) from public.material_requests where status = 'requested') as new_material_requests, -- Team overview badge (managers/admins)
  (select count(*) from public.as_tickets
     where status in ('new','assigned','in_progress','waiting')
       and (assigned_to = (select id from me) or assigned_to is null))   as tickets_for_you,       -- Aftersales badge
  (select kind from public.ta_punches
     where user_id = (select id from me)
     order by at desc, seq desc limit 1)                                  as last_punch;            -- 'in' = green dot
