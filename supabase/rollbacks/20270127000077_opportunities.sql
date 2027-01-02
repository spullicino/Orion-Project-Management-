-- Rollback for 20270127000077_opportunities.sql (Prompt 24B: opportunities and the pipeline).
-- NOT a migration: run by hand in the SQL Editor. Puts the database back exactly as it was after 0076
-- (tested: schema after 0077 + this = schema after 0076).
--
-- It refuses while opportunities, or access grants / requests for opportunities, exist — they would be lost.
-- To drop them anyway, un-comment the "force" line below. Projects, clients, sites and tickets made by
-- Convert stay (only their link to the opportunity goes).

begin;

-- select set_config('app.rollback_force', 'on', true);   -- ← un-comment to drop opportunities and their access

do $$
declare
  force boolean := coalesce(current_setting('app.rollback_force', true), '') = 'on';
  problems text[] := '{}';
begin
  if exists (select 1 from public.crm_opportunities) then problems := array_append(problems, 'opportunities (and their pricing and history)'); end if;
  if exists (select 1 from public.access_grants where permission like 'opportunity.%' or (scope_type = 'module' and scope_id = 'opportunities'))
     or exists (select 1 from public.access_requests where permissions && array['opportunity.view', 'opportunity.edit', 'opportunity.export']
                or (scope_type = 'module' and scope_id = 'opportunities')) then
    problems := array_append(problems, 'access grants or requests for opportunities');
  end if;
  if cardinality(problems) > 0 and not force then
    raise exception 'Opportunity data would be lost: %. Un-comment the force line to drop it.', array_to_string(problems, ', ');
  end if;
end;
$$;

-- Access for opportunities goes (grants are otherwise never deleted; this is the rollback).
delete from public.access_grants where permission like 'opportunity.%' or (scope_type = 'module' and scope_id = 'opportunities');
delete from public.access_requests where (scope_type = 'module' and scope_id = 'opportunities')
   or permissions <@ array['opportunity.view', 'opportunity.edit', 'opportunity.export'];
alter table public.access_requests disable trigger access_requests_before;
alter table public.access_requests disable trigger access_requests_after;
update public.access_requests
   set permissions = array(select p from unnest(permissions) p where p not like 'opportunity.%')
 where permissions && array['opportunity.view', 'opportunity.edit', 'opportunity.export'];
alter table public.access_requests enable trigger access_requests_before;
alter table public.access_requests enable trigger access_requests_after;

-- Search and the client timeline as they were.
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
  lim integer := least(greatest(coalesce(p_limit, 5), 1), 20);
begin
  if char_length(q) < 2 and q !~ '^\d+$' then return; end if;
  q := left(q, 100);
  pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  digits := regexp_replace(q, '\D', '', 'g');
  if q ~ '^(ogt|tkt)?[\s#-]*\d{1,9}$' then num := digits::integer; end if;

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

create or replace function public.crm_timeline(p_customer uuid, p_before timestamptz default null, p_limit integer default 50)
returns table (at timestamptz, kind text, ref text, title text, detail text, link text, actor text, due_at timestamptz, done boolean)
language sql stable security invoker set search_path = '' as $$
  with cust as (select c.id, c.client_id from public.as_customers c where c.id = p_customer),
  items as (
    select a.occurred_at as at, a.kind, a.id::text as ref, a.subject as title, left(a.body, 300) as detail,
           '/clients/' || a.customer_id || '#a-' || a.id as link, app.person_name(a.created_by) as actor, a.due_at, a.done_at is not null as done
      from public.crm_activities a where a.customer_id = p_customer
    union all
    select t.created_at, 'ticket', t.number::text, app.ticket_ref(t.number) || ' · ' || t.subject, app.as_status_label(t.status),
           '/aftersales/tickets/' || t.number, app.person_name(t.created_by), null, t.status in ('resolved', 'closed')
      from public.as_tickets t where t.customer_id = p_customer
    union all
    select m.created_at, case when m.kind = 'customer' then case when t.source = 'portal' then 'portal' else 'email_in' end else 'reply' end,
           m.id::text, case when m.kind = 'customer' then 'Message from ' || coalesce(nullif(m.from_name, ''), 'the client') else 'Reply to the client' end
             || ' · ' || app.ticket_ref(t.number),
           left(m.body, 300), '/aftersales/tickets/' || t.number, case when m.kind = 'customer' then m.from_name else app.person_name(m.author_id) end, null, null
      from public.as_messages m join public.as_tickets t on t.id = m.ticket_id
     where t.customer_id = p_customer and m.kind in ('customer', 'reply')
    union all
    select coalesce(v.signed_at, v.created_at), 'visit', v.id::text, 'No. ' || v.number || ' · ' || app.ticket_ref(t.number),
           case when v.status = 'signed' then 'Signed' else 'Open' end, '/aftersales/tickets/' || t.number, app.person_name(v.created_by), null, v.status = 'signed'
      from public.as_visits v join public.as_tickets t on t.id = v.ticket_id where t.customer_id = p_customer
    union all
    select b.starts_at, 'booking', b.id::text, coalesce(app.ticket_ref(t.number), 'No ticket'), b.note,
           '/schedule?booking=' || b.id, app.person_name(b.created_by), null, b.status <> 'booked'
      from public.as_bookings b left join public.as_tickets t on t.id = b.ticket_id
      left join public.as_maint_plans mp on mp.id = b.plan_id
     where coalesce(t.customer_id, mp.customer_id) = p_customer
    union all
    select (h.done_on::timestamp + time '12:00') at time zone 'Europe/Malta', 'maintenance', h.id::text, 'Done · ' || mp.title, h.notes,
           '/aftersales/maintenance/' || mp.id, app.person_name(h.done_by), null, true
      from public.as_maint_history h join public.as_maint_plans mp on mp.id = h.plan_id where mp.customer_id = p_customer
    union all
    select p.created_at, 'project', p.id::text, p.name, p.code, '/projects/' || p.id, app.person_name(p.created_by), null, p.status::text <> 'active'
      from public.projects p join cust on cust.client_id is not null and p.client_id = cust.client_id where not p.is_template
    union all
    select f.created_at, 'document', f.id::text, f.file_name, app.ticket_ref(t.number), '/aftersales/tickets/' || t.number, app.person_name(f.uploaded_by), null, null
      from public.as_files f join public.as_tickets t on t.id = f.ticket_id where t.customer_id = p_customer
  )
  select * from items i
   where exists (select 1 from cust) and (p_before is null or i.at < p_before)
   order by i.at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;
revoke all on function public.crm_timeline(uuid, timestamptz, integer) from public, anon;
grant execute on function public.crm_timeline(uuid, timestamptz, integer) to authenticated;

drop function public.crm_opportunity_export(uuid[], boolean);
drop function public.crm_pipeline_rights();
drop function public.crm_opportunity_rights(uuid[]);
drop function public.crm_discount_requests();
drop function public.crm_convert_opportunity(uuid, jsonb, jsonb, jsonb);

drop table public.crm_opportunity_events;
drop table public.crm_opportunity_pricing;
drop table public.crm_opportunities;   -- its number sequence goes with it

drop function app.audit_crm_pricing();
drop function app.crm_pricing_before();
drop function app.crm_opportunity_after();
drop function app.crm_opportunity_before();
drop function app.opportunity_pricing_can(uuid, text, numeric);
drop function app.opportunity_visible_id(uuid);
drop function app.opportunity_editable(uuid, uuid, uuid, text, uuid, uuid, uuid);
drop function app.opportunity_visible(uuid, uuid, uuid, text, uuid, uuid, uuid);
drop function app.in_access_team(uuid);
drop function app.opportunity_value(uuid);
drop function app.opportunity_ctx(uuid, text, uuid, uuid, uuid, numeric);
drop function app.opportunity_default_probability(text);
drop function app.opportunity_stage_label(text);

create or replace function app.access_check_scope(p_type text, p_id text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_type = 'module' and p_id not in ('tenders') then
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

alter table public.access_requests drop constraint access_requests_permissions_check;
create or replace function app.access_permissions()
returns text[] language sql immutable set search_path = '' as $$
  select array['tender.view', 'tender.create', 'tender.edit', 'tender.approve', 'tender.delete', 'tender.export', 'tender.download',
               'pricing.view', 'pricing.edit', 'discount.approve',
               'tender.assign', 'tender.accept_reject', 'tender.submit', 'tender.outcome']
$$;
alter table public.access_requests add constraint access_requests_permissions_check
  check (cardinality(permissions) between 1 and 14 and permissions <@ app.access_permissions());

commit;
