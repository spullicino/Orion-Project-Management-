-- =====================================================================
-- 0053 · Edit task comments, and files on General task comments
--   • You can edit your own comments on project tasks and General tasks.
--     Only the text and the tags change; the comment shows "edited".
--     People newly tagged in an edit are notified; people already tagged
--     are not notified again.
--   • Files on your own comments can be removed or added without deleting
--     the comment (project tasks already store them in attachments).
--   • General task comments can carry files and photos:
--     project-files/general/<task_id>/<comment_id>/<file>
--     Whoever can open the General task sees them; the comment's author adds
--     them; the uploader or an administrator removes them.
-- Needs 0026 (General tasks), 0049 (comment files) and 0052 (@mentions).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Project task comments
-- ---------------------------------------------------------------------

-- An edit only changes the text and the tags; it records when.
create or replace function app.comment_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.id := old.id;
  new.task_id := old.task_id;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  new.edited_at := case when new.body is distinct from old.body then now() else old.edited_at end;
  return new;
end;
$$;
drop trigger if exists comments_before_update on public.comments;
create trigger comments_before_update before update on public.comments
  for each row execute function app.comment_before_update();

-- People tagged in an edit (and not before) → "mentioned you".
create or replace function app.on_task_comment_edit()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  t public.tasks%rowtype;
  u uuid;
begin
  select * into t from public.tasks where id = new.task_id;
  for u in
    select distinct m from unnest(coalesce(new.mentions, '{}')) m
    where not (m = any (coalesce(old.mentions, '{}')))
      and m in (select app.project_people(t.project_id)) and m is distinct from new.author_id
  loop
    perform app.notify(u, 'mention', app.person_name(new.author_id) || ' mentioned you on “' || t.title || '”',
      left(new.body, 200), '/projects/' || t.project_id || '/board?task=' || t.id, t.project_id, t.id, new.author_id);
  end loop;
  return null;
end;
$$;
drop trigger if exists comments_mentions_edit on public.comments;
create trigger comments_mentions_edit after update on public.comments
  for each row when (new.mentions is distinct from old.mentions)
  execute function app.on_task_comment_edit();

-- ---------------------------------------------------------------------
-- General task comments
-- ---------------------------------------------------------------------

alter table public.general_task_comments add column if not exists edited_at timestamptz;

drop policy if exists "general task comments: author edit" on public.general_task_comments;
create policy "general task comments: author edit" on public.general_task_comments
  for update to authenticated
  using (author_id = auth.uid() and app.can_see_general_task(task_id))
  with check (author_id = auth.uid() and app.can_see_general_task(task_id));
grant update (body, mentions) on public.general_task_comments to authenticated;

create or replace function app.general_comment_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.id := old.id;
  new.task_id := old.task_id;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  new.edited_at := case when new.body is distinct from old.body then now() else old.edited_at end;
  return new;
end;
$$;
drop trigger if exists general_task_comments_before_update on public.general_task_comments;
create trigger general_task_comments_before_update before update on public.general_task_comments
  for each row execute function app.general_comment_before_update();

create or replace function app.general_task_comment_edited()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  t public.general_tasks%rowtype;
  u uuid;
begin
  select * into t from public.general_tasks where id = new.task_id;
  for u in
    select distinct m from unnest(coalesce(new.mentions, '{}')) m
    where not (m = any (coalesce(old.mentions, '{}')))
      and m in (select app.general_task_people(t.id)) and m is distinct from new.author_id
  loop
    perform app.notify(u, 'mention', app.person_name(new.author_id) || ' mentioned you on ' || t.title,
      left(new.body, 300), '/my-tasks?general=' || t.id, null, null, new.author_id);
  end loop;
  return null;
end;
$$;
drop trigger if exists general_task_comments_mentions_edit on public.general_task_comments;
create trigger general_task_comments_mentions_edit after update on public.general_task_comments
  for each row when (new.mentions is distinct from old.mentions)
  execute function app.general_task_comment_edited();

-- A comment that is only files says "Attached a file" in notifications.
create or replace function app.general_task_commented()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  t public.general_tasks%rowtype;
  u uuid;
  tagged uuid[] := '{}';
  link text;
  body text := case when new.body = '📎' then 'Attached a file' else left(new.body, 300) end;
begin
  select * into t from public.general_tasks where id = new.task_id;
  link := '/my-tasks?general=' || t.id;
  for u in
    select distinct m from unnest(coalesce(new.mentions, '{}')) m
    where m in (select app.general_task_people(t.id)) and m is distinct from new.author_id
  loop
    perform app.notify(u, 'mention', app.person_name(new.author_id) || ' mentioned you on ' || t.title, body, link, null, null, new.author_id);
    tagged := tagged || u;
  end loop;
  for u in
    select t.created_by where t.created_by is not null
    union
    select a.user_id from public.general_task_assignees a where a.task_id = t.id
  loop
    continue when u = any (tagged);
    perform app.notify(u, 'task.comment', app.person_name(new.author_id) || ' commented on ' || t.title,
      body, link, null, null, new.author_id);
  end loop;
  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- Files on General task comments
-- ---------------------------------------------------------------------

create table if not exists public.general_task_comment_files (
  id           uuid primary key default gen_random_uuid(),
  comment_id   uuid not null references public.general_task_comments (id) on delete cascade,
  task_id      uuid not null references public.general_tasks (id) on delete cascade,
  storage_path text not null unique check (storage_path like 'general/%'),
  file_name    text not null check (char_length(file_name) between 1 and 255),
  mime_type    text,
  size_bytes   bigint check (size_bytes >= 0),
  uploaded_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists general_task_comment_files_comment_idx on public.general_task_comment_files (comment_id);
create index if not exists general_task_comment_files_task_idx on public.general_task_comment_files (task_id);

alter table public.general_task_comment_files enable row level security;

drop policy if exists "general comment files: read" on public.general_task_comment_files;
create policy "general comment files: read" on public.general_task_comment_files
  for select to authenticated using (app.can_see_general_task(task_id));
drop policy if exists "general comment files: comment author adds" on public.general_task_comment_files;
create policy "general comment files: comment author adds" on public.general_task_comment_files
  for insert to authenticated with check (
    uploaded_by = auth.uid()
    and app.can_see_general_task(general_task_comment_files.task_id)
    and general_task_comment_files.storage_path like 'general/' || general_task_comment_files.task_id || '/' || general_task_comment_files.comment_id || '/%'
    and exists (
      select 1 from public.general_task_comments c
      where c.id = general_task_comment_files.comment_id
        and c.task_id = general_task_comment_files.task_id
        and c.author_id = auth.uid()
    )
  );
drop policy if exists "general comment files: uploader or admin removes" on public.general_task_comment_files;
create policy "general comment files: uploader or admin removes" on public.general_task_comment_files
  for delete to authenticated using (
    app.can_see_general_task(task_id) and (uploaded_by = auth.uid() or app.is_admin())
  );

revoke all on public.general_task_comment_files from public, anon, authenticated;
grant select, insert, delete on public.general_task_comment_files to authenticated;
grant all on public.general_task_comment_files to service_role;

-- Storage: project-files/general/<task_id>/<comment_id>/<file>
drop policy if exists "general files: read" on storage.objects;
create policy "general files: read" on storage.objects
  for select to authenticated using (
    bucket_id = 'project-files' and app.path_folder(name, 1) = 'general'
    and app.can_see_general_task(app.try_uuid(app.path_folder(name, 2)))
  );
drop policy if exists "general files: comment author uploads" on storage.objects;
create policy "general files: comment author uploads" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'project-files' and app.path_folder(name, 1) = 'general'
    and app.can_see_general_task(app.try_uuid(app.path_folder(name, 2)))
    and exists (
      select 1 from public.general_task_comments c
      where c.id = app.try_uuid(app.path_folder(storage.objects.name, 3))
        and c.task_id = app.try_uuid(app.path_folder(storage.objects.name, 2))
        and c.author_id = auth.uid()
    )
  );
drop policy if exists "general files: uploader or admin removes" on storage.objects;
create policy "general files: uploader or admin removes" on storage.objects
  for delete to authenticated using (
    bucket_id = 'project-files' and app.path_folder(name, 1) = 'general'
    and app.can_see_general_task(app.try_uuid(app.path_folder(name, 2)))
    and (owner_id = auth.uid()::text or app.is_admin())
  );
