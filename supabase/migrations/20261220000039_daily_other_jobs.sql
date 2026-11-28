-- =====================================================================
-- Orion Projects — 0039 Daily updates for jobs that aren't a project
--
-- Technicians sometimes spend the day on a call-out, a quote visit or a
-- small repair that isn't a project in the app. They can now post their
-- daily update as "Other job": a job / customer name, an optional location,
-- and (for people with Aftersales) an optional OGT ticket. Everything else
-- is as usual (hours, issues, photos).
-- Who sees them: the person who wrote it, plus managers and administrators.
-- Managers can later move one into a project. Photos are kept under
-- project-files/jobs/<author>/<update>/…
-- =====================================================================

alter table public.daily_updates
  alter column project_id drop not null,
  add column job_name     text check (char_length(trim(job_name)) between 1 and 200),
  add column job_location text check (char_length(job_location) <= 200),
  add column ticket_id    uuid references public.as_tickets (id) on delete set null,
  add constraint daily_updates_project_or_job check (project_id is not null or job_name is not null);
create index daily_updates_other_jobs_idx on public.daily_updates (work_date desc, created_at desc) where project_id is null;

alter table public.daily_update_photos alter column project_id drop not null;

-- Photos belong to their update's project (or to no project, for other jobs).
create or replace function app.photo_project_consistency()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.daily_updates d
                 where d.id = new.daily_update_id and d.project_id is not distinct from new.project_id) then
    raise exception 'Photo project must match its daily update';
  end if;
  return new;
end;
$$;

-- Who may edit or delete: the author for 24 hours; managers of the project
-- (for other jobs: any manager or administrator).
create or replace function app.can_modify_daily_update(p_update uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.daily_updates d
    where d.id = p_update
      and (
        (d.project_id is not null and app.can_manage_project(d.project_id))
        or (d.project_id is null and app.is_manager_or_above())
        or (d.author_id = auth.uid()
            and d.created_at > now() - interval '24 hours'
            and (d.project_id is null or app.can_edit_project(d.project_id)))
      )
  )
$$;

-- People who post daily updates: technicians, managers, administrators.
create or replace function app.can_post_daily()
returns boolean
language sql stable security definer
set search_path = ''
as $$ select coalesce(app.current_role() in ('technician', 'manager', 'admin'), false) $$;

-- Other jobs: seen by the author, managers and administrators.
create policy "daily: other job read" on public.daily_updates
  for select to authenticated using (project_id is null and (author_id = auth.uid() and app.is_active() or app.is_manager_or_above()));
create policy "daily: other job insert own" on public.daily_updates
  for insert to authenticated with check (
    project_id is null and author_id = auth.uid() and app.can_post_daily()
    -- A linked ticket must be one the person can see (Aftersales).
    and (ticket_id is null or app.has_module('aftersales'))
  );
drop policy "daily: author (24h) or manager update" on public.daily_updates;
create policy "daily: author (24h) or manager update" on public.daily_updates
  for update to authenticated using (app.can_modify_daily_update(id))
  with check (
    (project_id is null and (author_id = auth.uid() or app.is_manager_or_above()))
    or (project_id is not null and app.can_edit_project(project_id))
  );

-- Photos: whoever can see the update sees its photos.
drop policy "photos: read" on public.daily_update_photos;
create policy "photos: read" on public.daily_update_photos
  for select to authenticated using (exists (select 1 from public.daily_updates d where d.id = daily_update_photos.daily_update_id));

-- Storage for other-job photos: project-files/jobs/<author_id>/<update_id>/…
create or replace function app.can_view_job_photo(p_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select app.is_active() and (
    app.path_folder(p_name, 2) = auth.uid()::text
    or app.is_manager_or_above()
    -- Moved into a project later: the project's people see it too.
    or exists (
      select 1 from public.daily_update_photos ph
      where (ph.storage_path = p_name or p_name like regexp_replace(ph.storage_path, '\.jpg$', '') || '%')
        and ph.project_id is not null and app.can_view_project(ph.project_id)
    )
  )
$$;
create policy "job files: read" on storage.objects
  for select to authenticated using (bucket_id = 'project-files' and app.path_folder(name, 1) = 'jobs' and app.can_view_job_photo(name));
create policy "job files: author upload" on storage.objects
  for insert to authenticated with check (bucket_id = 'project-files' and app.path_folder(name, 1) = 'jobs' and app.path_folder(name, 2) = auth.uid()::text and app.can_post_daily());
create policy "job files: author or manager delete" on storage.objects
  for delete to authenticated using (bucket_id = 'project-files' and app.path_folder(name, 1) = 'jobs' and (app.path_folder(name, 2) = auth.uid()::text or app.is_manager_or_above()));

-- Feed: other jobs show as "Other job" (in grey), with the job, location and ticket.
create or replace function public.get_daily_feed(
  p_project uuid default null,
  p_from date default null,
  p_to date default null,
  p_author uuid default null,
  p_before_date date default null,
  p_before_created timestamptz default null,
  p_limit integer default 20
)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(item order by (item->>'work_date') desc, (item->>'created_at') desc), '[]')
  from (
    select jsonb_build_object(
      'id', d.id, 'project_id', d.project_id, 'author_id', d.author_id, 'work_date', d.work_date,
      'work_done', d.work_done, 'hours', d.hours, 'issues', d.issues,
      'created_at', d.created_at, 'updated_at', d.updated_at,
      'job_name', d.job_name, 'job_location', d.job_location,
      'ticket', case when d.ticket_id is null then null else (
        select jsonb_build_object('number', t.number, 'ref', app.ticket_ref(t.number)) from public.as_tickets t where t.id = d.ticket_id
      ) end,
      'project', case when p.id is null
        then jsonb_build_object('id', null, 'name', 'Other job · ' || coalesce(d.job_name, ''), 'color', '#64748b')
        else jsonb_build_object('id', p.id, 'name', p.name, 'color', p.color) end,
      'author', jsonb_build_object('first_name', pr.first_name, 'last_name', pr.last_name, 'email', pr.email, 'avatar_url', pr.avatar_url),
      'photos', coalesce((
        select jsonb_agg(jsonb_build_object('id', ph.id, 'storage_path', ph.storage_path, 'width', ph.width, 'height', ph.height, 'caption', ph.caption)
                         order by ph.created_at)
        from public.daily_update_photos ph where ph.daily_update_id = d.id
      ), '[]')
    ) as item
    from public.daily_updates d
    left join public.projects p on p.id = d.project_id
    left join public.profiles pr on pr.id = d.author_id
    where (p_project is null or d.project_id = p_project)
      and (p_author is null or d.author_id = p_author)
      and (p_from is null or d.work_date >= p_from)
      and (p_to is null or d.work_date <= p_to)
      and (p_before_date is null or (d.work_date, d.created_at) < (p_before_date, p_before_created))
    order by d.work_date desc, d.created_at desc
    limit least(greatest(coalesce(p_limit, 20), 1), 500)
  ) x
$$;

-- Team overview: someone who logged an other job today counts as posted; other jobs get their own line.
create or replace function public.get_daily_status(p_date date)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  rows jsonb;
  other integer;
begin
  if not app.is_manager_or_above() then
    return null;
  end if;
  rows := coalesce((
    select jsonb_agg(jsonb_build_object(
      'project', jsonb_build_object('id', p.id, 'name', p.name, 'color', p.color),
      'update_count', (select count(*) from public.daily_updates d where d.project_id = p.id and d.work_date = p_date),
      'people', coalesce((
        select jsonb_agg(jsonb_build_object(
          'user_id', pr.id, 'first_name', pr.first_name, 'last_name', pr.last_name, 'email', pr.email, 'avatar_url', pr.avatar_url,
          'posted', exists (select 1 from public.daily_updates d where (d.project_id = p.id or d.project_id is null) and d.author_id = pr.id and d.work_date = p_date)
        ) order by pr.first_name, pr.last_name)
        from public.project_members m
        join public.profiles pr on pr.id = m.user_id
        where m.project_id = p.id and pr.role = 'technician' and pr.status = 'active'
      ), '[]')
    ) order by p.name)
    from public.projects p
    where p.status = 'active' and not p.is_template and app.can_view_project(p.id)
  ), '[]');
  select count(*) into other from public.daily_updates d where d.project_id is null and d.work_date = p_date;
  if other > 0 then
    rows := rows || jsonb_build_array(jsonb_build_object(
      'project', jsonb_build_object('id', null, 'name', 'Other jobs (not a project)', 'color', '#64748b'),
      'update_count', other, 'people', '[]'::jsonb));
  end if;
  return rows;
end;
$$;

-- Managers: move an other-job update into a project (its photos come along).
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
  update public.daily_update_comments set project_id = p_project where update_id = p_update;
end;
$$;
revoke all on function public.move_daily_update_to_project(uuid, uuid) from public, anon;
grant execute on function public.move_daily_update_to_project(uuid, uuid) to authenticated;

-- Audit log: deleted other-job updates are recorded too.
create or replace function app.audit_daily_updates()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  label text := 'Daily update by ' || app.person_name(coalesce(new.author_id, old.author_id)) || ' for ' || to_char(coalesce(new.work_date, old.work_date), 'DD/MM/YYYY')
                || case when coalesce(new.project_id, old.project_id) is null then ' (other job: ' || coalesce(new.job_name, old.job_name, '') || ')' else '' end;
begin
  if tg_op = 'DELETE' then
    if old.project_id is null or exists (select 1 from public.projects where id = old.project_id) then
      perform app.audit('deleted', 'daily_update', old.id, old.project_id, label, jsonb_build_object('text', left(old.work_done, 300)));
    end if;
  elsif old.work_done is distinct from new.work_done or old.hours is distinct from new.hours or old.issues is distinct from new.issues
        or old.project_id is distinct from new.project_id then
    perform app.audit('updated', 'daily_update', new.id, new.project_id, label, app.diff(to_jsonb(old), to_jsonb(new), array['work_done', 'hours', 'issues', 'project_id']));
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- Comments (0038) on other-job updates
-- ---------------------------------------------------------------------
alter table public.daily_update_comments alter column project_id drop not null;
drop policy "daily comments: read" on public.daily_update_comments;
create policy "daily comments: read" on public.daily_update_comments
  for select to authenticated using (exists (select 1 from public.daily_updates d where d.id = daily_update_comments.update_id));
drop policy "daily comments: add" on public.daily_update_comments;
create policy "daily comments: add" on public.daily_update_comments
  for insert to authenticated with check (
    author_id = auth.uid() and app.is_active()
    and exists (select 1 from public.daily_updates d where d.id = daily_update_comments.update_id and d.project_id is not distinct from daily_update_comments.project_id)
  );
drop policy "daily comments: author edits" on public.daily_update_comments;
create policy "daily comments: author edits" on public.daily_update_comments
  for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid() and exists (select 1 from public.daily_updates d where d.id = daily_update_comments.update_id));
drop policy "daily comments: author or manager deletes" on public.daily_update_comments;
create policy "daily comments: author or manager deletes" on public.daily_update_comments
  for delete to authenticated using (
    author_id = auth.uid() or (project_id is not null and app.can_manage_project(project_id)) or (project_id is null and app.is_manager_or_above())
  );

-- Who can be @mentioned: the project's people — for other jobs, the author, managers and administrators.
create or replace function app.daily_update_people(p_update uuid)
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select x from public.daily_updates d, lateral app.project_people(d.project_id) x where d.id = p_update and d.project_id is not null
  union
  select d.author_id from public.daily_updates d where d.id = p_update and d.project_id is null
  union
  select pr.id from public.daily_updates d, public.profiles pr
  where d.id = p_update and d.project_id is null and pr.status = 'active' and pr.role in ('admin', 'manager')
$$;

create or replace function public.daily_comment_people(p_update uuid)
returns table (user_id uuid, first_name text, last_name text, email text)
language sql stable security definer
set search_path = ''
as $$
  select pr.id, pr.first_name, pr.last_name, pr.email::text
  from app.daily_update_people(p_update) x
  join public.profiles pr on pr.id = x
  where exists (select 1 from public.daily_updates d where d.id = p_update and (
    (d.project_id is not null and app.can_view_project(d.project_id))
    or (d.project_id is null and (d.author_id = auth.uid() or app.is_manager_or_above()))
  ))
  order by pr.first_name, pr.last_name
$$;

create or replace function app.daily_comment_added()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  d public.daily_updates%rowtype;
  place text;
  who text := app.person_name(new.author_id);
  link text;
  u uuid;
  told uuid[] := array[new.author_id];
begin
  select * into d from public.daily_updates where id = new.update_id;
  if d.project_id is not null then
    select name into place from public.projects where id = d.project_id;
    link := '/projects/' || d.project_id || '/diary?comments=' || d.id || '#update-' || d.id;
  else
    place := 'Other job · ' || coalesce(d.job_name, '');
    link := '/daily-update/team?comments=' || d.id || '#update-' || d.id;
  end if;

  for u in select distinct m from unnest(new.mentions) m where m in (select app.daily_update_people(d.id)) loop
    if not u = any (told) then
      perform app.notify(u, 'mention', who || ' mentioned you on a daily update · ' || place, left(new.body, 200), link, d.project_id, null, new.author_id);
      told := told || u;
    end if;
  end loop;
  if d.author_id is not null and not d.author_id = any (told) then
    perform app.notify(d.author_id, 'daily.comment', who || ' commented on your daily update · ' || place, left(new.body, 200),
      case when d.project_id is null then '/daily-update?comments=' || d.id || '#update-' || d.id else link end, d.project_id, null, new.author_id);
    told := told || d.author_id;
  end if;
  for u in
    select distinct c.author_id from public.daily_update_comments c
    where c.update_id = d.id and c.id <> new.id and c.author_id is not null
      and c.author_id in (select app.daily_update_people(d.id))
  loop
    if not u = any (told) then
      perform app.notify(u, 'daily.comment', who || ' also commented on a daily update · ' || place, left(new.body, 200), link, d.project_id, null, new.author_id);
      told := told || u;
    end if;
  end loop;
  return null;
end;
$$;
