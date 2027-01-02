-- =====================================================================
-- Rollback of 0078 · Tender Inbox. NOT a migration — run by hand only if 0078 must be undone.
-- It refuses while any tender, tender file or feed token exists (that data would be lost): export or
-- delete them first. Restores search, scope checks and notifications exactly as 0077 left them.
-- =====================================================================
do $$
begin
  if exists (select 1 from public.tenders) or exists (select 1 from public.tender_import_tokens)
     or exists (select 1 from storage.objects where bucket_id = 'tenders') then
    raise exception 'Tender data would be lost — export or delete the tenders, their files and feed tokens first';
  end if;
  -- Access given for one tender points at tenders that no longer exist.
  if exists (select 1 from public.access_grants where scope_type = 'tender' and revoked_at is null) then
    raise exception 'Live access grants name single tenders — revoke them first';
  end if;
end;
$$;

-- Load pg_trgm in this session first: Supabase's SQL Editor isn't a superuser, and Postgres only lets
-- it put "set pg_trgm.word_similarity_threshold" on a function once the extension's settings are known.
select extensions.similarity('', '');

create or replace function public.search_all(p_q text, p_limit integer default 5)
returns table (kind text, id text, title text, subtitle text, link text, score real)
language plpgsql stable security invoker
set search_path = ''
set pg_trgm.word_similarity_threshold = 0.5
as $$
declare
  q text := app.fold(trim(coalesce(p_q, '')));
  pat text;
  digits text;
  num integer;
  opp integer;
  lim integer := least(greatest(coalesce(p_limit, 5), 1), 20);
begin
  if char_length(q) < 2 and q !~ '^\d+$' then return; end if;
  q := left(q, 100);
  pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  digits := regexp_replace(q, '\D', '', 'g');
  if q ~ '^(ogt|tkt)?[\s#-]*\d{1,9}$' then num := digits::integer; end if;
  if q ~ '^opp[\s#-]*\d{1,9}$' then opp := digits::integer; end if;

  -- Tickets: the number first, then subjects.
  return query
  select 'ticket', t.id::text, app.ticket_ref(t.number) || ' · ' || t.subject,
         concat_ws(' · ', c.name, app.as_status_label(t.status)),
         '/aftersales/tickets/' || t.number,
         case when t.number = num then 2::real
              when app.fold(t.subject) like q || '%' then 0.9::real
              when app.fold(t.subject) like pat then 0.8::real
              else extensions.word_similarity(q, app.fold(t.subject)) end
  from public.as_tickets t
  left join public.as_customers c on c.id = t.customer_id
  where (num is not null and t.number = num)
     or app.fold(t.subject) like pat
     or q operator(extensions.<%) app.fold(t.subject)
  order by 6 desc, t.updated_at desc
  limit lim;

  -- Opportunities (only those the person may see): "OPP-12", the title or the prospect.
  return query
  select 'opportunity', o.id::text, 'OPP-' || o.number || ' · ' || o.title,
         concat_ws(' · ', coalesce(c.name, o.prospect_name), app.opportunity_stage_label(o.stage)),
         '/crm/opportunities/' || o.id,
         case when o.number = opp then 2::real
              when app.fold(o.title) like q || '%' then 0.9::real
              when app.fold(o.title) like pat then 0.8::real
              when app.fold(coalesce(o.prospect_name, '')) like pat then 0.75::real
              else extensions.word_similarity(q, app.fold(o.title)) end
  from public.crm_opportunities o
  left join public.as_customers c on c.id = o.customer_id
  where (opp is not null and o.number = opp)
     or app.fold(o.title) like pat
     or app.fold(coalesce(o.prospect_name, '')) like pat
     or q operator(extensions.<%) app.fold(o.title)
  order by 6 desc, o.updated_at desc
  limit lim;

  -- Customers, by name or phone.
  return query
  select 'customer', c.id::text, c.name,
         concat_ws(' · ', case c.kind when 'person' then 'Private person' else 'Company' end, c.phone),
         '/aftersales/customers/' || c.id,
         case when app.fold(c.name) = q then 1::real
              when app.fold(c.name) like q || '%' then 0.9::real
              when app.fold(c.name) like pat then 0.8::real
              when char_length(digits) >= 4 and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') like '%' || digits || '%' then 0.85::real
              else extensions.word_similarity(q, app.fold(c.name)) end
  from public.as_customers c
  where app.fold(c.name) like pat
     or q operator(extensions.<%) app.fold(c.name)
     or (char_length(digits) >= 4 and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') like '%' || digits || '%')
  order by 6 desc, c.name
  limit lim;

  -- Sites (they open their customer).
  return query
  select 'site', s.id::text, s.name, concat_ws(' · ', c.name, s.address),
         '/aftersales/customers/' || s.customer_id,
         case when app.fold(s.name) like q || '%' then 0.9::real
              when app.fold(s.name) like pat then 0.8::real
              when app.fold(coalesce(s.address, '')) like pat then 0.6::real
              else extensions.word_similarity(q, app.fold(s.name)) end
  from public.as_sites s
  join public.as_customers c on c.id = s.customer_id
  where app.fold(s.name) like pat
     or q operator(extensions.<%) app.fold(s.name)
     or app.fold(coalesce(s.address, '')) like pat
  order by 6 desc, s.name
  limit lim;

  -- Contacts, by name, email or phone (they open their customer).
  return query
  select 'contact', k.id::text, coalesce(nullif(k.name, ''), k.email::text, k.phone),
         concat_ws(' · ', c.name, k.email::text, k.phone),
         '/aftersales/customers/' || k.customer_id,
         case when app.fold(k.name) like q || '%' then 0.9::real
              when app.fold(k.name) like pat or lower(coalesce(k.email::text, '')) like pat then 0.8::real
              when char_length(digits) >= 4 and regexp_replace(coalesce(k.phone, ''), '\D', '', 'g') like '%' || digits || '%' then 0.85::real
              else extensions.word_similarity(q, app.fold(k.name)) end
  from public.as_contacts k
  join public.as_customers c on c.id = k.customer_id
  where app.fold(k.name) like pat
     or q operator(extensions.<%) app.fold(k.name)
     or lower(coalesce(k.email::text, '')) like pat
     or (char_length(digits) >= 4 and regexp_replace(coalesce(k.phone, ''), '\D', '', 'g') like '%' || digits || '%')
  order by 6 desc, k.name
  limit lim;

  -- Projects, by name or code.
  return query
  select 'project', p.id::text, case when p.code is not null then p.code || ' – ' || p.name else p.name end,
         concat_ws(' · ', cl.name, initcap(replace(p.status::text, '_', ' '))),
         '/projects/' || p.id || '/board',
         case when app.fold(coalesce(p.code, '')) = q then 1::real
              when app.fold(p.name) like q || '%' or app.fold(coalesce(p.code, '')) like q || '%' then 0.9::real
              when app.fold(p.name) like pat or app.fold(coalesce(p.code, '')) like pat then 0.8::real
              else extensions.word_similarity(q, app.fold(p.name)) end
  from public.projects p
  left join public.clients cl on cl.id = p.client_id
  where not p.is_template
    and (app.fold(p.name) like pat or app.fold(coalesce(p.code, '')) like pat or q operator(extensions.<%) app.fold(p.name))
  order by 6 desc, p.name
  limit lim;

  -- Tasks: open ones first.
  return query
  select 'task', t.id::text, t.title,
         concat_ws(' · ', p.name, case when t.completed_at is not null then 'Done' end),
         '/projects/' || t.project_id || '/board?task=' || t.id,
         (case when app.fold(t.title) like q || '%' then 0.9::real
               when app.fold(t.title) like pat then 0.8::real
               else extensions.word_similarity(q, app.fold(t.title)) end)
           - case when t.completed_at is not null then 0.2::real else 0::real end
  from public.tasks t
  join public.projects p on p.id = t.project_id
  where not p.is_template
    and (app.fold(t.title) like pat or q operator(extensions.<%) app.fold(t.title))
  order by 6 desc, t.updated_at desc
  limit lim;

  -- Material requests: "#12", the supplier or the PO number.
  return query
  select 'material', r.id::text, 'Material request #' || r.number,
         concat_ws(' · ', p.name, r.supplier, case when r.po_number is not null then 'PO ' || r.po_number end),
         '/materials?request=' || r.id,
         case when r.number = num and q ~ '^#' then 2::real
              when r.number = num then 0.7::real
              else 0.75::real end
  from public.material_requests r
  join public.projects p on p.id = r.project_id
  where (num is not null and r.number = num and (q ~ '^#' or num < 100000))
     or (char_length(q) >= 3 and (app.fold(coalesce(r.supplier, '')) like pat or lower(coalesce(r.po_number, '')) like pat))
  order by 6 desc, r.created_at desc
  limit lim;
end;
$$;
revoke all on function public.search_all(text, integer) from public, anon;
grant execute on function public.search_all(text, integer) to authenticated;

create or replace function app.access_check_scope(p_type text, p_id text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_type = 'module' and p_id not in ('tenders', 'opportunities') then
    raise exception 'Unknown module for access: %', p_id using errcode = '22023';
  elsif p_type = 'team' and not exists (select 1 from public.access_teams t where t.id = app.try_uuid(p_id) and t.archived_at is null) then
    raise exception 'That team doesn''t exist' using errcode = '22023';
  elsif p_type = 'client' and not exists (select 1 from public.as_customers c where c.id = app.try_uuid(p_id) and c.merged_into_id is null) then
    raise exception 'That client doesn''t exist' using errcode = '22023';
  elsif p_type = 'category' and not exists (select 1 from public.crm_categories c where c.id = p_id and c.archived_at is null) then
    raise exception 'That category doesn''t exist' using errcode = '22023';
  elsif p_type = 'project' and not exists (select 1 from public.projects p where p.id = app.try_uuid(p_id)) then
    raise exception 'That project doesn''t exist' using errcode = '22023';
  elsif p_type = 'tender' and app.try_uuid(p_id) is null then
    raise exception 'A tender is chosen by its id' using errcode = '22023';
  end if;
end;
$$;

create or replace function app.notify(p_user uuid, p_type text, p_title text, p_body text, p_link text,
  p_project uuid default null, p_task uuid default null, p_actor uuid default auth.uid())
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_user is not distinct from p_actor then
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_user and status = 'active') then
    return;
  end if;
  if not app.is_staff_user(p_user) and p_type not like 'access%' then
    return;
  end if;
  -- Managers-only tasks: only the project's managers and administrators hear about them.
  if p_task is not null and exists (
    select 1 from public.tasks t where t.id = p_task and t.managers_only and not app.user_manages_project(p_user, t.project_id)
  ) then
    return;
  end if;
  if exists (select 1 from public.notification_preferences np where np.user_id = p_user and (np.types ->> p_type) = 'false') then
    return;
  end if;
  insert into public.notifications (user_id, type, title, body, link, project_id, task_id, actor_id)
  values (p_user, p_type, left(p_title, 200), left(p_body, 1000), left(p_link, 500), p_project, p_task, p_actor);
end;
$$;

create or replace function app.tender_assigned(p_user uuid, p_tender text)
returns boolean language sql stable set search_path = '' as $$
  select false
$$;

drop policy if exists "tender files: editors upload" on storage.objects;
drop policy if exists "tender files: editors remove" on storage.objects;
delete from storage.buckets where id = 'tenders';

drop table public.tender_alerts_sent;
drop table public.tender_import_tokens;
drop table public.tender_imports;
drop table public.tender_events;
drop table public.tender_pricing;
drop table public.tender_notes;
drop table public.tender_files;
drop table public.tender_tasks;
drop table public.tender_contacts;
drop table public.tender_watchers;
drop table public.tender_people;
drop table public.tenders;
drop sequence public.tender_number_seq;

drop function public.tender_deadline_run();
drop function public.tender_categories();
drop function public.tender_decisions_waiting();
drop function public.tender_inbox_rights();
drop function public.tender_rights(uuid[]);
drop function public.tender_assignable_people(uuid);
drop function public.tender_people_list(uuid);
drop function public.tender_file_download(uuid);
drop function public.tender_task_done(uuid, boolean);
drop function public.tender_set_status(uuid, text, text, text);
drop function public.tender_watch(uuid, boolean);
drop function public.tender_reject(uuid, text, text);
drop function public.tender_accept(uuid);
drop function app.tender_decide_off();
drop function app.tender_decide_on();
drop function public.tender_import_token(text, jsonb);
drop function public.tender_import(jsonb, text, text, text);
drop function public.tender_import_preview(jsonb, text);
drop function app.tender_import_run(jsonb, text, text, text, uuid, boolean, uuid);
drop function app.tender_documents(jsonb);
drop function app.tender_amount(text);
drop function app.tender_date(text);
drop function app.tender_time(text);
drop function app.tender_task_before();
drop function app.tender_pricing_before();
drop function app.tender_pricing_after();
drop function app.tender_files_after();
drop function app.tender_people_after();
drop function app.tender_after();
drop function app.tender_before();
drop function app.tender_tell(uuid, text, text, text);
drop function app.tender_audience(uuid);
drop function app.tender_assignable(uuid, uuid);
drop function app.tender_visible(uuid);
drop function app.tender_can(uuid, text);
drop function app.tender_user_can(uuid, uuid, text);
drop function app.grant_covers(uuid, text, jsonb);
drop function app.tender_ctx(uuid);
drop function app.tender_row_ctx(uuid, text, uuid, uuid, uuid, numeric);
drop function app.tender_status_label(text);
drop function app.tender_ref_key(text);
