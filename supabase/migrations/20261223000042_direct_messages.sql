-- =====================================================================
-- Orion Projects — 0042 Chats: one-to-one (private) messages
--
-- Any active person can start a private chat with any other active person.
-- Only the two people can read it — not managers, not administrators.
-- If one of them is deactivated, the other can still read but not write.
-- The same pair always gets the same chat.
--
-- Note: the new 'direct' type is compared as text (type::text) in this file,
-- because a new enum value can't be used as such in the transaction that
-- adds it.
-- =====================================================================

alter type public.channel_type add value if not exists 'direct';

alter table public.channels
  add column if not exists dm_user_a uuid references public.profiles (id) on delete cascade,
  add column if not exists dm_user_b uuid references public.profiles (id) on delete cascade;
alter table public.channels drop constraint if exists channels_direct_pair;
alter table public.channels add constraint channels_direct_pair check (
  (type::text = 'direct') = (dm_user_a is not null and dm_user_b is not null)
  and (dm_user_a is null or dm_user_a < dm_user_b)
);
create unique index if not exists channels_direct_pair_idx on public.channels (dm_user_a, dm_user_b) where dm_user_a is not null;

-- ---------------------------------------------------------------------
-- Who can read and write
-- ---------------------------------------------------------------------
create or replace function app.can_view_channel(p_channel uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when c.type::text = 'direct'     then app.is_active() and auth.uid() in (c.dm_user_a, c.dm_user_b)
      when c.type::text = 'general'    then app.is_active()
      when c.type::text = 'management' then app.is_manager_or_above()
      when c.type::text = 'project'    then app.can_view_project(c.project_id)
    end
    from public.channels c where c.id = p_channel
  ), false)
$$;

create or replace function app.can_post_channel(p_channel uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select case
      -- Both people must still be active.
      when c.type::text = 'direct' then app.is_active() and auth.uid() in (c.dm_user_a, c.dm_user_b)
        and exists (select 1 from public.profiles pr
                    where pr.id = case when c.dm_user_a = auth.uid() then c.dm_user_b else c.dm_user_a end
                      and pr.status = 'active')
      when c.type::text = 'general'    then app.is_manager_or_above()       -- announcements
      when c.type::text = 'management' then app.is_manager_or_above()
      when c.type::text = 'project'    then app.can_edit_project(c.project_id)
        or (app.current_role() = 'basic'
            and app.is_project_member(c.project_id)
            and (select s.basic_can_post_chat from public.app_settings s where s.id))
    end
    from public.channels c where c.id = p_channel and not c.archived
  ), false)
$$;

-- Private chats can't be renamed, archived or deleted by managers/administrators,
-- and administrators can't delete messages or files in them.
drop policy if exists "channels: manager update" on public.channels;
create policy "channels: manager update" on public.channels
  for update to authenticated
  using (app.is_manager_or_above() and type::text <> 'direct')
  with check (app.is_manager_or_above() and type::text <> 'direct');
drop policy if exists "channels: admin delete" on public.channels;
create policy "channels: admin delete" on public.channels
  for delete to authenticated using (app.is_admin() and type::text not in ('project', 'direct'));
drop policy if exists "channels: manager insert" on public.channels;
create policy "channels: manager insert" on public.channels
  for insert to authenticated with check (app.is_manager_or_above() and type::text in ('management', 'general'));

drop policy if exists "messages: author or admin delete" on public.messages;
create policy "messages: author or admin delete" on public.messages
  for delete to authenticated using (author_id = auth.uid() or (app.is_admin() and app.can_view_channel(channel_id)));
drop policy if exists "msg attachments: author or admin delete" on public.message_attachments;
create policy "msg attachments: author or admin delete" on public.message_attachments
  for delete to authenticated using (
    (app.is_admin() and app.can_view_channel(app.message_channel(message_id)))
    or exists (select 1 from public.messages m where m.id = message_id and m.author_id = auth.uid())
  );
drop policy if exists "chat files: uploader or admin delete" on storage.objects;
create policy "chat files: uploader or admin delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'chat-files' and (owner_id = auth.uid()::text
    or (app.is_admin() and app.can_view_channel(app.try_uuid(app.path_folder(name, 1))))));

-- ---------------------------------------------------------------------
-- Start (or reopen) a private chat with someone
-- ---------------------------------------------------------------------
create or replace function public.open_direct_chat(p_user uuid)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  a uuid;
  b uuid;
  found_id uuid;
begin
  if me is null or not app.is_active() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_user is null or p_user = me then
    raise exception 'Choose someone else to message' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and status = 'active') then
    raise exception 'That person isn''t active in the app' using errcode = 'P0001';
  end if;
  a := least(me, p_user);
  b := greatest(me, p_user);
  select id into found_id from public.channels where dm_user_a = a and dm_user_b = b;
  if found_id is not null then
    update public.channels set archived = false where id = found_id and archived;
    return found_id;
  end if;
  insert into public.channels (type, name, dm_user_a, dm_user_b, created_by)
  values ('direct', 'Private chat', a, b, me)
  on conflict do nothing
  returning id into found_id;
  if found_id is null then
    select id into found_id from public.channels where dm_user_a = a and dm_user_b = b;
  end if;
  return found_id;
end;
$$;
revoke all on function public.open_direct_chat(uuid) from public, anon;
grant execute on function public.open_direct_chat(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- My chats: private ones show the other person (and only once there's a
-- message, or if I started it).
-- ---------------------------------------------------------------------
create or replace function public.list_my_channels()
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(item order by (item->>'sort_key') desc), '[]')
  from (
    select jsonb_build_object(
      'id', c.id, 'type', c.type,
      'name', case when c.type::text = 'direct'
                   then coalesce(nullif(trim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, '')), ''), o.email::text, 'Someone')
                   else c.name end,
      'description', c.description, 'project_id', c.project_id,
      'archived', c.archived,
      'project_color', (select p.color from public.projects p where p.id = c.project_id),
      'other', case when c.type::text = 'direct' then jsonb_build_object(
                 'user_id', o.id, 'first_name', o.first_name, 'last_name', o.last_name, 'email', o.email,
                 'avatar_url', o.avatar_url, 'active', o.status = 'active') end,
      'can_post', app.can_post_channel(c.id),
      'muted', coalesce((select cm.muted from public.channel_members cm where cm.channel_id = c.id and cm.user_id = auth.uid()), false),
      'unread', (select count(*) from public.messages m
                 where m.channel_id = c.id and m.author_id <> auth.uid() and m.deleted_at is null
                   and m.created_at > app.my_last_read(c.id)),
      'last', (select jsonb_build_object('body', left(m.body, 140), 'created_at', m.created_at, 'deleted', m.deleted_at is not null,
                                         'has_attachments', exists (select 1 from public.message_attachments a where a.message_id = m.id),
                                         'author', trim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')))
               from public.messages m left join public.profiles pr on pr.id = m.author_id
               where m.channel_id = c.id order by m.created_at desc limit 1),
      'sort_key', coalesce((select max(m.created_at) from public.messages m where m.channel_id = c.id), c.created_at)
    ) as item
    from public.channels c
    left join public.profiles o
      on c.type::text = 'direct' and o.id = case when c.dm_user_a = auth.uid() then c.dm_user_b else c.dm_user_a end
    where not c.archived
      and (c.type::text <> 'direct' or c.created_by = auth.uid()
           or exists (select 1 from public.messages m where m.channel_id = c.id))
  ) x
$$;

-- People in a chat (for @mentions and the people list).
create or replace function public.get_channel_people(p_channel uuid)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare c public.channels%rowtype;
begin
  select * into c from public.channels where id = p_channel;
  if not found then return null; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', pr.id, 'first_name', pr.first_name, 'last_name', pr.last_name, 'email', pr.email, 'avatar_url', pr.avatar_url)
                     order by pr.first_name, pr.last_name)
    from public.profiles pr
    where case
            when c.type::text = 'direct' then pr.id in (c.dm_user_a, c.dm_user_b)
            when c.type::text = 'general' then pr.status = 'active'
            when c.type::text = 'management' then pr.status = 'active' and pr.role in ('admin', 'manager')
            when c.type::text = 'project' then pr.status = 'active' and (pr.role = 'admin'
                             or exists (select 1 from public.project_members m where m.project_id = c.project_id and m.user_id = pr.id))
          end
  ), '[]');
end;
$$;

-- Phone notifications: in a private chat, the other person (titled with the sender's name).
create or replace function app.on_message_chat_push()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  c public.channels%rowtype;
  who text;
  preview text;
  att record;
  direct boolean;
begin
  select * into c from public.channels where id = new.channel_id;
  if not found or c.archived or new.deleted_at is not null then
    return null;
  end if;
  direct := c.type::text = 'direct';

  who := app.person_name(new.author_id);
  preview := left(regexp_replace(new.body, '\s+', ' ', 'g'), 180);
  if preview = '' then
    -- Photo or file only. (This trigger runs at the end of the transaction, so attachments exist.)
    select a.mime_type, a.file_name into att from public.message_attachments a where a.message_id = new.id order by a.created_at limit 1;
    preview := case when att.mime_type like 'image/%' then '📷 Photo' when att.file_name is not null then '📎 ' || att.file_name else 'Sent a file' end;
  end if;

  insert into public.push_outbox (user_id, title, body, link, tag, sender)
  select pr.id,
         case when direct then who else c.name end,
         preview,
         '/chats/' || c.id,
         'chat-' || c.id,
         case when direct then null when new.parent_id is not null then who || ' (reply)' else who end
  from public.profiles pr
  where pr.status = 'active'
    and pr.id <> coalesce(new.author_id, '00000000-0000-0000-0000-000000000000'::uuid)
    and not (pr.id = any (coalesce(new.mentions, '{}')))
    and case
          when direct then pr.id in (c.dm_user_a, c.dm_user_b)
          when c.type::text = 'general' then true
          when c.type::text = 'management' then pr.role in ('admin', 'manager')
          when c.type::text = 'project' then pr.role = 'admin'
                           or exists (select 1 from public.project_members m where m.project_id = c.project_id and m.user_id = pr.id)
        end
    and not exists (select 1 from public.channel_members cm where cm.channel_id = c.id and cm.user_id = pr.id and cm.muted)
    and not exists (
      select 1 from public.notification_preferences np
      where np.user_id = pr.id and (not np.push_enabled or (np.types ->> 'chat.message') = 'false')
    )
    and exists (select 1 from public.push_subscriptions s where s.user_id = pr.id);
  return null;
end;
$$;
