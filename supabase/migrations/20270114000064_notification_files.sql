-- =====================================================================
-- Orion Projects — 0064 📎 on notifications that come with files
--
-- A notification now knows how many files came with what it's about:
-- a task comment (project task or my-tasks), a daily update's photos, or a
-- customer's email on an Aftersales ticket. Files are saved just after the
-- comment / update / email, so when a file is added (or removed) the count is
-- worked out again on the notifications made for it at that moment.
-- Older notifications stay at 0.
-- =====================================================================

alter table public.notifications add column if not exists files integer not null default 0 check (files >= 0);

-- The notifications made for one thing: same kind, same person who did it (customers'
-- emails have nobody), made within a
-- minute of it (they're made in the same step, files come a moment later).
create or replace function app.notification_files_set(p_types text[], p_actor uuid, p_at timestamptz, p_link text, p_task uuid, p_files integer, p_match_actor boolean default true)
returns void
language sql volatile security definer
set search_path = ''
as $$
  update public.notifications n set files = greatest(p_files, 0)
  where n.type = any (p_types)
    and n.created_at between p_at - interval '5 seconds' and p_at + interval '1 minute'
    and (not p_match_actor or n.actor_id is not distinct from p_actor)
    and (p_link is null or n.link = p_link)
    and (p_task is null or n.task_id = p_task)
    and n.files is distinct from greatest(p_files, 0)
$$;

-- Project task comments (attachments.comment_id).
create or replace function app.on_comment_file()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  cid uuid := coalesce(new.comment_id, old.comment_id);
  c public.comments%rowtype;
begin
  if cid is null then return null; end if;
  select * into c from public.comments where id = cid;
  if not found then return null; end if;
  perform app.notification_files_set(array['task.comment', 'mention'], c.author_id, c.created_at, null, c.task_id,
    (select count(*)::integer from public.attachments a where a.comment_id = cid));
  return null;
end;
$$;
drop trigger if exists attachments_notification_files on public.attachments;
create trigger attachments_notification_files after insert or delete on public.attachments
  for each row execute function app.on_comment_file();

-- My-tasks (general task) comments.
create or replace function app.on_general_comment_file()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  cid uuid := coalesce(new.comment_id, old.comment_id);
  c public.general_task_comments%rowtype;
begin
  select * into c from public.general_task_comments where id = cid;
  if not found then return null; end if;
  perform app.notification_files_set(array['task.comment', 'mention'], c.author_id, c.created_at, '/my-tasks?general=' || c.task_id, null,
    (select count(*)::integer from public.general_task_comment_files f where f.comment_id = cid));
  return null;
end;
$$;
drop trigger if exists general_comment_files_notification_files on public.general_task_comment_files;
create trigger general_comment_files_notification_files after insert or delete on public.general_task_comment_files
  for each row execute function app.on_general_comment_file();

-- Daily update photos.
create or replace function app.on_daily_photo()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(new.daily_update_id, old.daily_update_id);
  d public.daily_updates%rowtype;
begin
  select * into d from public.daily_updates where id = uid;
  if not found then return null; end if;
  perform app.notification_files_set(array['daily.new'], d.author_id, d.created_at, null, null,
    (select count(*)::integer from public.daily_update_photos p where p.daily_update_id = uid));
  return null;
end;
$$;
drop trigger if exists daily_photos_notification_files on public.daily_update_photos;
create trigger daily_photos_notification_files after insert or delete on public.daily_update_photos
  for each row execute function app.on_daily_photo();

-- Files on an Aftersales message (e.g. a customer's email with attachments).
create or replace function app.on_ticket_file()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  mid uuid := coalesce(new.message_id, old.message_id);
  m public.as_messages%rowtype;
  num integer;
begin
  if mid is null then return null; end if;
  select * into m from public.as_messages where id = mid;
  if not found then return null; end if;
  select t.number into num from public.as_tickets t where t.id = m.ticket_id;
  perform app.notification_files_set(array['ticket.customer', 'ticket.new'], null, m.created_at, '/aftersales/tickets/' || num, null,
    (select count(*)::integer from public.as_files f where f.message_id = mid and coalesce(f.file_role, '') not in ('report')), false);
  return null;
end;
$$;
drop trigger if exists as_files_notification_files on public.as_files;
create trigger as_files_notification_files after insert or delete on public.as_files
  for each row execute function app.on_ticket_file();
