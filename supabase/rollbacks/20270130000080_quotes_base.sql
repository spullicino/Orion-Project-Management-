-- Rollback for 20270130000080_quotes_base.sql (Prompt 25A: quotes, revisions and the builder).
-- NOT a migration: run by hand in the SQL Editor. Puts the database back exactly as it was after 0079
-- (tested: schema after 0080 + this = schema after 0079).
--
-- It refuses while quotes exist, or access grants / requests for quotes or costs — they would be lost.
-- A quote with a locked revision is never dropped by this script, even with force: export it and remove
-- it by hand first (from 25B on, locked revisions are what customers were sent).
-- To drop draft-only quotes and quote access anyway, un-comment the "force" line below. Opportunities
-- (including those made by "New quote" from a client) stay.

begin;

-- select set_config('app.rollback_force', 'on', true);   -- ← un-comment to drop draft quotes and quote access

do $$
declare
  force boolean := coalesce(current_setting('app.rollback_force', true), '') = 'on';
  problems text[] := '{}';
begin
  if exists (select 1 from public.quote_revisions where frozen_at is not null) then
    raise exception 'Quotes with locked revisions exist (%). Export them and remove them by hand first — this script never drops them.',
      (select string_agg(distinct 'QUO-' || q.number, ', ') from public.quotes q join public.quote_revisions r on r.quote_id = q.id where r.frozen_at is not null);
  end if;
  if exists (select 1 from public.quotes) then problems := array_append(problems, 'draft quotes (and their lines, prices and costs)'); end if;
  if exists (select 1 from public.access_grants where permission in ('quote.edit', 'quote.approve', 'quote.send', 'quote.export', 'cost.view')
                                                   or (scope_type = 'module' and scope_id = 'quotes'))
     or exists (select 1 from public.access_requests where permissions && array['quote.edit', 'quote.approve', 'quote.send', 'quote.export', 'cost.view']
                or (scope_type = 'module' and scope_id = 'quotes')) then
    problems := array_append(problems, 'access grants or requests for quotes or costs');
  end if;
  if exists (select 1 from public.vat_rates where code not in ('S18', 'R7', 'R5', 'Z0', 'EX', 'RC'))
     or exists (select 1 from public.quote_thresholds where category_id is not null) then
    problems := array_append(problems, 'VAT rates or quote thresholds added since');
  end if;
  if cardinality(problems) > 0 and not force then
    raise exception 'Quote data would be lost: %. Un-comment the force line to drop it.', array_to_string(problems, ', ');
  end if;
end;
$$;

-- Access for quotes and costs goes (grants are otherwise never deleted; this is the rollback).
delete from public.access_grants where permission in ('quote.edit', 'quote.approve', 'quote.send', 'quote.export', 'cost.view')
   or (scope_type = 'module' and scope_id = 'quotes');
delete from public.access_requests where (scope_type = 'module' and scope_id = 'quotes')
   or permissions <@ array['quote.edit', 'quote.approve', 'quote.send', 'quote.export', 'cost.view'];
alter table public.access_requests disable trigger access_requests_before;
alter table public.access_requests disable trigger access_requests_after;
update public.access_requests
   set permissions = array(select p from unnest(permissions) p where p not in ('quote.edit', 'quote.approve', 'quote.send', 'quote.export', 'cost.view'))
 where permissions && array['quote.edit', 'quote.approve', 'quote.send', 'quote.export', 'cost.view'];
alter table public.access_requests enable trigger access_requests_before;
alter table public.access_requests enable trigger access_requests_after;

-- Functions.
drop function if exists public.search_quotes(text, integer);
drop function if exists public.quote_set_status(uuid, text, text);
drop function if exists public.quote_new_revision(uuid, text);
drop function if exists public.quote_save(uuid, integer, jsonb);
drop function if exists public.quote_create_for_client(uuid, text, uuid, uuid, text, uuid);
drop function if exists public.quote_create(uuid, text, uuid, uuid);
drop function if exists app.quote_start(uuid, text);
drop function if exists public.quote_summaries(uuid[]);
drop function if exists public.quote_totals(uuid);
drop function if exists app.quote_option_totals(uuid);

-- Tables (their triggers and policies go with them). The quotes' own cascade is allowed: nothing is locked.
select set_config('app.quote_cascade', 'on', true);
drop table if exists public.quote_events;
drop table if exists public.quote_attachments;
drop table if exists public.quote_milestones;
drop table if exists public.quote_line_costs;
drop table if exists public.quote_line_prices;
drop table if exists public.quote_lines;
drop table if exists public.quote_sections;
drop table if exists public.quote_options;
alter table public.quotes drop constraint if exists quotes_current_revision;
drop table if exists public.quote_revisions;
drop table if exists public.quotes;
drop table if exists public.quote_thresholds;
drop table if exists public.vat_rates;

drop function if exists app.audit_quote_setup();
drop function if exists app.quotes_before();
drop function if exists app.quote_child_before();
drop function if exists app.quote_revision_before();
drop function if exists app.quote_revision_frozen(uuid);
drop function if exists app.quote_ref(integer);
drop function if exists app.quote_rev_letter(integer);
drop function if exists app.quote_can_add(uuid);
drop function if exists app.quote_editable(uuid);
drop function if exists app.quote_can(uuid, text);
drop function if exists app.quote_visible(uuid);

-- Permissions and scopes as they were after 0079 (0077's list, 0078's scope check).
create or replace function app.access_permissions()
returns text[] language sql immutable set search_path = '' as $$
  select array['tender.view', 'tender.create', 'tender.edit', 'tender.approve', 'tender.delete', 'tender.export', 'tender.download',
               'pricing.view', 'pricing.edit', 'discount.approve',
               'tender.assign', 'tender.accept_reject', 'tender.submit', 'tender.outcome',
               'opportunity.view', 'opportunity.edit', 'opportunity.export']
$$;

alter table public.access_requests drop constraint access_requests_permissions_check;
alter table public.access_requests add constraint access_requests_permissions_check
  check (cardinality(permissions) between 1 and 17 and permissions <@ app.access_permissions());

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
  elsif p_type = 'tender' and not exists (select 1 from public.tenders t where t.id = app.try_uuid(p_id)) then
    raise exception 'That tender doesn''t exist' using errcode = '22023';
  end if;
end;
$$;

commit;
