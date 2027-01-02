-- Rollback for 20270126000076_crm_base.sql (Prompt 24A: CRM base). NOT a migration: run by hand in the SQL Editor.
-- Puts the database back exactly as it was after 0075 (tested: schema after 0076 + this = schema after 0075).
--
-- It refuses to run while CRM data exists (notes/follow-ups, account details, contact roles, site contacts,
-- merges, CRM module access, category owners), because that data would be lost. To drop it anyway, un-comment
-- the "force" line below. Merged clients must be un-merged first (Data quality → Merges → Undo): a merge
-- moved tickets, sites and contacts, and dropping the columns would not move them back.
--
-- Client grants are moved back from the client (Clients & sites) to its project-client record; a client grant
-- on a client that has no project record can't be moved back, and stops the rollback.

begin;

-- select set_config('app.rollback_force', 'on', true);   -- ← un-comment to drop CRM data

do $$
declare
  force boolean := coalesce(current_setting('app.rollback_force', true), '') = 'on';
  problems text[] := '{}';
begin
  if exists (select 1 from public.as_customers where merged_into_id is not null) then
    raise exception 'Some clients are merged: undo those merges first (Data quality → Merges)';
  end if;
  if exists (select 1 from public.access_grants g where g.scope_type = 'client'
             and not exists (select 1 from public.as_customers c where c.id::text = g.scope_id and c.client_id is not null))
     or exists (select 1 from public.access_requests r where r.scope_type = 'client'
             and not exists (select 1 from public.as_customers c where c.id::text = r.scope_id and c.client_id is not null)) then
    raise exception 'A client access grant or request names a client with no project record: revoke it first';
  end if;
  if exists (select 1 from public.crm_activities) then problems := array_append(problems, 'notes and follow-ups'); end if;
  if exists (select 1 from public.crm_merges) then problems := array_append(problems, 'merge history'); end if;
  if exists (select 1 from public.as_site_contacts) then problems := array_append(problems, 'site contacts'); end if;
  if exists (select 1 from public.module_access where module = 'crm') then problems := array_append(problems, 'CRM module access'); end if;
  if exists (select 1 from public.as_customers where account_type is not null or status <> 'active' or owner_id is not null or tags <> '{}'
             or source is not null or parent_id is not null or vat_no is not null or email is not null or website is not null) then
    problems := array_append(problems, 'client account details');
  end if;
  if exists (select 1 from public.as_contacts where job_title is not null or role is not null or mobile is not null or is_primary or is_billing
             or preferred_channel is not null or marketing_consent or archived_at is not null) then
    problems := array_append(problems, 'contact roles and consent');
  end if;
  if exists (select 1 from public.crm_categories where owner_id is not null or team_id is not null or backup_id is not null or approver_id is not null) then
    problems := array_append(problems, 'category owners');
  end if;
  if cardinality(problems) > 0 and not force then
    raise exception 'CRM data would be lost: %. Un-comment the force line to drop it anyway.', array_to_string(problems, ', ');
  end if;
end $$;

-- Access rights: client grants and requests back to the project-client record.
alter table public.access_grants disable trigger access_grants_before;
update public.access_grants g set scope_id = c.client_id::text from public.as_customers c where g.scope_type = 'client' and c.id::text = g.scope_id;
alter table public.access_grants enable trigger access_grants_before;
alter table public.access_requests disable trigger access_requests_before;
update public.access_requests r set scope_id = c.client_id::text from public.as_customers c where r.scope_type = 'client' and c.id::text = r.scope_id;
alter table public.access_requests enable trigger access_requests_before;

-- Functions back to 0075.
CREATE OR REPLACE FUNCTION app.access_check_scope(p_type text, p_id text)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_type = 'module' and p_id not in ('tenders') then
    raise exception 'Unknown module for access: %', p_id using errcode = '22023';
  elsif p_type = 'team' and not exists (select 1 from public.access_teams t where t.id = app.try_uuid(p_id) and t.archived_at is null) then
    raise exception 'That team doesn''t exist' using errcode = '22023';
  elsif p_type = 'client' and not exists (select 1 from public.clients c where c.id = app.try_uuid(p_id)) then
    raise exception 'That client doesn''t exist' using errcode = '22023';
  elsif p_type = 'project' and not exists (select 1 from public.projects p where p.id = app.try_uuid(p_id)) then
    raise exception 'That project doesn''t exist' using errcode = '22023';
  elsif p_type = 'tender' and app.try_uuid(p_id) is null then
    raise exception 'A tender is chosen by its id' using errcode = '22023';
  end if;
end;
$function$

;
CREATE OR REPLACE FUNCTION app.can_pick_customers()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.is_manager_or_above() or app.has_module('aftersales') $function$

;
CREATE OR REPLACE FUNCTION public.customer_options()
 RETURNS TABLE(id uuid, name text, kind text, client_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select c.id, c.name, c.kind, c.client_id from public.as_customers c
  where app.can_pick_customers()
  order by lower(c.name)
$function$

;

-- Merge, duplicates, data quality, timeline.
drop function public.crm_data_quality(integer);
drop function public.crm_people();
drop function public.crm_unmerge_customers(uuid, text);
drop function public.crm_merge_customers(uuid, uuid, text);
drop function public.crm_duplicate_candidates(integer);
drop function public.crm_timeline(uuid, timestamptz, integer);
drop table public.crm_merges;
drop table public.crm_not_duplicates;

-- Notes, follow-ups, categories, site contacts.
drop table public.crm_activities;
drop function app.crm_activity_after();
drop function app.crm_activity_before();
drop table public.crm_categories;
drop function app.audit_crm_categories();
drop table public.as_site_contacts;
drop trigger as_sites_contacts_follow on public.as_sites;
drop function app.site_contacts_follow_owner();
drop function app.site_contact_check();

-- Policies for CRM users.
drop policy "as customers: crm read" on public.as_customers;
drop policy "as customers: crm add" on public.as_customers;
drop policy "as customers: crm edit" on public.as_customers;
drop policy "as customers: crm manager delete" on public.as_customers;
drop policy "as contacts: crm read" on public.as_contacts;
drop policy "as contacts: crm add" on public.as_contacts;
drop policy "as contacts: crm edit" on public.as_contacts;
drop policy "as contacts: crm delete" on public.as_contacts;
drop policy "as sites: crm read" on public.as_sites;
drop policy "as sites: crm add" on public.as_sites;
drop policy "as sites: crm edit" on public.as_sites;
drop policy "as sites: crm manager delete" on public.as_sites;

-- Contact fields.
drop trigger as_contacts_crm_before on public.as_contacts;
drop function app.crm_contact_before();
drop index public.as_contacts_one_primary;
alter table public.as_contacts
  drop column job_title, drop column role, drop column mobile, drop column is_primary, drop column is_billing,
  drop column preferred_channel, drop column marketing_consent, drop column consent_at, drop column consent_source, drop column archived_at;

-- Client fields.
drop trigger as_customers_crm_audit on public.as_customers;
drop function app.audit_crm_customers();
drop trigger as_customers_owner_staff_only on public.as_customers;
drop trigger as_customers_crm_before on public.as_customers;
drop function app.crm_customer_before();
alter table public.as_customers
  drop column account_type, drop column status, drop column owner_id, drop column tags, drop column source, drop column parent_id,
  drop column vat_no, drop column email, drop column website, drop column merged_into_id, drop column merged_at;

-- The CRM module.
drop function app.is_crm_manager();
drop function app.can_edit_crm();
drop function app.has_crm();
drop function app.crm_level();
drop function app.crm_level_of(uuid);
delete from public.module_access where module = 'crm';
alter table public.module_access drop constraint module_access_viewer_attendance_only;
alter table public.module_access add constraint module_access_viewer_attendance_only check (level <> 'viewer' or module = 'attendance');
alter table public.module_access drop constraint module_access_module_check;
alter table public.module_access add constraint module_access_module_check check (module in ('aftersales', 'attendance'));

commit;
