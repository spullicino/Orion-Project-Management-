-- =====================================================================
-- Orion Projects — 0065 Files on daily updates (PDFs, drawings, documents)
--
-- Daily updates could only carry photos (made smaller on the phone). Now any
-- file can be attached as it is — e.g. a PDF drawing received on WhatsApp —
-- up to 50 MB each, so technicians find it on the update and in the project's
-- Files list instead of searching the chat.
--
-- Who sees a file: whoever can see its daily update (same as photos).
-- Who adds one: the writer (24 hours) or the project's managers — same as photos.
-- Who removes one: whoever added it, or those who can change the update.
-- Stored in project-files at <project>/daily/<update>/files/<id>
-- (other jobs: jobs/<author>/<update>/files/<id>).
-- =====================================================================

create table if not exists public.daily_update_files (
  id              uuid primary key default gen_random_uuid(),
  daily_update_id uuid not null references public.daily_updates (id) on delete cascade,
  project_id      uuid references public.projects (id) on delete cascade,
  storage_path    text not null unique,
  file_name       text not null check (char_length(file_name) between 1 and 255),
  mime_type       text check (char_length(mime_type) <= 200),
  size_bytes      bigint check (size_bytes between 0 and 52428800),
  uploaded_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);
create index if not exists daily_files_update_idx on public.daily_update_files (daily_update_id);
create index if not exists daily_files_project_idx on public.daily_update_files (project_id, created_at desc);

-- Same project as its update (app.photo_project_consistency works for any table
-- with daily_update_id + project_id).
drop trigger if exists daily_files_consistency on public.daily_update_files;
create trigger daily_files_consistency before insert or update on public.daily_update_files
  for each row execute function app.photo_project_consistency();

alter table public.daily_update_files enable row level security;

drop policy if exists "daily files: read" on public.daily_update_files;
create policy "daily files: read" on public.daily_update_files
  for select to authenticated using (exists (select 1 from public.daily_updates d where d.id = daily_update_files.daily_update_id));
drop policy if exists "daily files: add on modifiable update" on public.daily_update_files;
create policy "daily files: add on modifiable update" on public.daily_update_files
  for insert to authenticated with check (uploaded_by = auth.uid() and app.is_active() and app.can_modify_daily_update(daily_update_id));
drop policy if exists "daily files: uploader or editor removes" on public.daily_update_files;
create policy "daily files: uploader or editor removes" on public.daily_update_files
  for delete to authenticated using (
    app.can_modify_daily_update(daily_update_id)
    or (uploaded_by = auth.uid() and exists (select 1 from public.daily_updates d where d.id = daily_update_files.daily_update_id))
  );

grant select, insert, delete on public.daily_update_files to authenticated;

-- Other-job files later moved into a project: the project's people can open them.
create or replace function app.can_view_job_file(p_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select app.is_active() and exists (
    select 1 from public.daily_update_files f
    where f.storage_path = p_name and f.project_id is not null and app.can_view_project(f.project_id)
  )
$$;
drop policy if exists "job files: moved into project read" on storage.objects;
create policy "job files: moved into project read" on storage.objects
  for select to authenticated using (bucket_id = 'project-files' and app.path_folder(name, 1) = 'jobs' and app.can_view_job_file(name));

-- Managers: move an other-job update into a project (photos, files and comments come along).
create or replace function public.move_daily_update_to_project(p_update uuid, p_project uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  d public.daily_updates%rowtype;
begin
  select * into d from public.daily_updates where id = p_update;
  if d.id is null or d.project_id is not null then raise exception 'Update not found' using errcode = 'P0002'; end if;
  if not (app.is_manager_or_above() and app.can_manage_project(p_project)) then
    raise exception 'Only managers of that project can move updates into it' using errcode = '42501';
  end if;
  update public.daily_updates set project_id = p_project where id = p_update;
  update public.daily_update_photos set project_id = p_project where daily_update_id = p_update;
  update public.daily_update_files set project_id = p_project where daily_update_id = p_update;
  update public.daily_update_comments set project_id = p_project where update_id = p_update;
end;
$$;
revoke all on function public.move_daily_update_to_project(uuid, uuid) from public, anon;
grant execute on function public.move_daily_update_to_project(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 📎 on the "posted a daily update" notification: photos and files counted apart
-- (e.g. "📎 3 photos · 1 file").
-- ---------------------------------------------------------------------
alter table public.notifications add column if not exists docs integer not null default 0 check (docs >= 0);

create or replace function app.on_daily_file()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(new.daily_update_id, old.daily_update_id);
  d public.daily_updates%rowtype;
  n integer;
begin
  select * into d from public.daily_updates where id = uid;
  if not found then return null; end if;
  n := (select count(*)::integer from public.daily_update_files f where f.daily_update_id = uid);
  update public.notifications x set docs = n
  where x.type = 'daily.new'
    and x.created_at between d.created_at - interval '5 seconds' and d.created_at + interval '1 minute'
    and x.actor_id is not distinct from d.author_id
    and x.docs is distinct from n;
  return null;
end;
$$;
drop trigger if exists daily_files_notification_docs on public.daily_update_files;
create trigger daily_files_notification_docs after insert or delete on public.daily_update_files
  for each row execute function app.on_daily_file();

-- Live refresh of the project's diary when a file is added or removed.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'daily_update_files') then
    alter publication supabase_realtime add table public.daily_update_files;
  end if;
end $$;

grant execute on all functions in schema app to anon, authenticated, service_role;
