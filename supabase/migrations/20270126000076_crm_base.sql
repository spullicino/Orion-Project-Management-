-- Prompt 24A: CRM base. Needs Shawn's approval before it is run in production.
--
-- What it does, in plain English
--   * A CRM module, separate from Aftersales. Administrators (CRM manager) and managers (CRM agent) have it
--     automatically; anyone else only if an administrator gives it in Admin → Modules (agent / manager /
--     view only). Tender-only and external accounts never have it (app.is_active() is staff-only).
--     CRM users can read, add and edit Clients & sites without Aftersales; tickets, visits and the rest stay
--     Aftersales-only.
--   * Clients get: account type, status, owner, tags, source, parent company, VAT number, email, website.
--     Only CRM users change these (Aftersales users keep everything they have today).
--   * Contacts get: job title, role, mobile, primary / billing contact, preferred channel, marketing consent.
--   * Site contacts: a site's own people (caretaker, tenant, facility manager …), from that client's contacts.
--   * Notes, calls, emails, meetings, site visits and follow-ups on a client (crm_activities). Open
--     follow-ups feed Today, My Work and Needs attention; giving one to someone else notifies them.
--   * One client timeline (public.crm_timeline): notes, follow-ups, tickets, messages, visits, bookings,
--     maintenance, projects and documents — each person only sees what they could already open.
--   * Data quality: a queue of gaps (no contact, no owner, no type, unreachable contacts, tickets and
--     projects with no client) and suggested duplicates. CRM managers merge two clients: everything moves to
--     the one kept, nothing is deleted, the merged one stays (hidden, pointing at the kept one), it's in the
--     audit log with a full snapshot, and it can be undone (public.crm_unmerge_customers).
--   * 12 work categories (the only seed data); administrators set each one's owner, team, backup, approver.
--   * Access rights (0075): "client" grants now point at the client (Clients & sites) instead of the old
--     project-client record — existing ones are moved — and "category" grants must name a real category.
--
-- Rollback: supabase/rollbacks/20270126000076_crm_base.sql (tested: schema after 0076 + rollback = schema after 0075).

-- ------------------------------------------------------------------ 1. The CRM module
alter table public.module_access drop constraint module_access_module_check;
alter table public.module_access add constraint module_access_module_check check (module in ('aftersales', 'attendance', 'crm'));
alter table public.module_access drop constraint module_access_viewer_attendance_only;
alter table public.module_access add constraint module_access_viewer_attendance_only check (level <> 'viewer' or module in ('attendance', 'crm'));

-- 'manager' (merge, data quality, delete), 'agent' (add and edit), 'viewer' (read only), or null.
-- Administrators are CRM managers; managers are at least agents; others only by Admin → Modules.
create or replace function app.crm_level()
returns text language sql stable security definer set search_path = '' as $$
  select case
    when not app.is_active() then null
    when app.is_admin() then 'manager'
    else (
      select case
        when a.level = 'manager' then 'manager'
        when app.is_manager_or_above() then 'agent'
        else a.level
      end
      from (select (select m.level from public.module_access m where m.user_id = auth.uid() and m.module = 'crm') as level) a
    )
  end
$$;
-- The same rule for someone else (who can own a client or be given a follow-up): active staff only.
create or replace function app.crm_level_of(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p.role = 'admin' then 'manager'
    when m.level = 'manager' then 'manager'
    when p.role = 'manager' then 'agent'
    else m.level
  end
  from public.profiles p
  left join public.module_access m on m.user_id = p.id and m.module = 'crm'
  where p.id = p_user and p.status = 'active' and p.account_kind = 'staff'
$$;
create or replace function app.has_crm() returns boolean language sql stable set search_path = '' as $$ select app.crm_level() is not null $$;
create or replace function app.can_edit_crm() returns boolean language sql stable set search_path = '' as $$ select coalesce(app.crm_level() in ('agent', 'manager'), false) $$;
create or replace function app.is_crm_manager() returns boolean language sql stable set search_path = '' as $$ select coalesce(app.crm_level() = 'manager', false) $$;

-- Aftersales customers can be picked for projects by CRM users too.
create or replace function app.can_pick_customers()
returns boolean language sql stable set search_path = '' as $$ select app.is_manager_or_above() or app.has_module('aftersales') or app.has_crm() $$;

-- ------------------------------------------------------------------ 2. Client (account) fields
alter table public.as_customers
  add column account_type   text check (account_type in ('client', 'prospect', 'authority', 'developer', 'contractor', 'supplier', 'partner')),
  add column status         text not null default 'active' check (status in ('active', 'dormant', 'archived')),
  add column owner_id       uuid references public.profiles (id) on delete set null,
  add column tags           text[] not null default '{}' check (cardinality(tags) <= 20),
  add column source         text check (source in ('referral', 'website', 'tender', 'repeat', 'walk_in', 'portal', 'import', 'other')),
  add column parent_id      uuid references public.as_customers (id) on delete set null,
  add column vat_no         text check (char_length(vat_no) <= 40),
  add column email          text check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  add column website        text check (char_length(website) <= 200),
  add column merged_into_id uuid references public.as_customers (id) on delete set null,
  add column merged_at      timestamptz,
  add constraint as_customers_not_own_parent check (parent_id is null or parent_id <> id),
  add constraint as_customers_not_merged_into_self check (merged_into_id is null or merged_into_id <> id);
create index as_customers_owner on public.as_customers (owner_id) where owner_id is not null;
create index as_customers_parent on public.as_customers (parent_id) where parent_id is not null;
create index as_customers_tags on public.as_customers using gin (tags);
create index as_customers_live on public.as_customers (lower(name)) where merged_into_id is null;

create or replace function app.crm_customer_before()
returns trigger language plpgsql set search_path = '' as $$
declare
  p uuid;
  depth int := 0;
begin
  -- Tags: trimmed, no empties, no repeats (case-insensitive), at most 40 characters each.
  new.tags := coalesce((
    select array_agg(t order by first)
    from (select distinct on (lower(btrim(x))) btrim(x) as t, ord as first
          from unnest(new.tags) with ordinality u(x, ord)
          where btrim(x) <> '' order by lower(btrim(x)), ord) d
  ), '{}');
  if exists (select 1 from unnest(new.tags) t where char_length(t) > 40) then
    raise exception 'A tag can be at most 40 characters' using errcode = '22023';
  end if;
  new.email := nullif(lower(btrim(new.email)), '');
  new.vat_no := nullif(upper(regexp_replace(coalesce(new.vat_no, ''), '\s', '', 'g')), '');

  -- Merging is done only by public.crm_merge_customers / crm_unmerge_customers.
  if coalesce(current_setting('app.crm_merge', true), '') <> 'on' and not app.is_service_role()
     and (case when tg_op = 'INSERT' then new.merged_into_id is not null or new.merged_at is not null
               else new.merged_into_id is distinct from old.merged_into_id or new.merged_at is distinct from old.merged_at end) then
    raise exception 'Use Merge in Data quality to merge clients' using errcode = '42501';
  end if;

  -- The CRM fields are changed by CRM users only (Aftersales users keep name, phone, address, notes).
  if not app.is_service_role() and coalesce(current_setting('app.crm_merge', true), '') <> 'on' and not app.can_edit_crm()
     and (case when tg_op = 'INSERT'
               then new.account_type is not null or new.status <> 'active' or new.owner_id is not null or new.tags <> '{}'
                    or new.source is not null or new.parent_id is not null or new.vat_no is not null or new.email is not null or new.website is not null
               else new.account_type is distinct from old.account_type or new.status is distinct from old.status
                    or new.owner_id is distinct from old.owner_id or new.tags is distinct from old.tags or new.source is distinct from old.source
                    or new.parent_id is distinct from old.parent_id or new.vat_no is distinct from old.vat_no
                    or new.email is distinct from old.email or new.website is distinct from old.website end) then
    raise exception 'Only CRM users can change the account details' using errcode = '42501';
  end if;

  -- The owner is someone who can use CRM (a merge keeps what the clients had).
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and coalesce(current_setting('app.crm_merge', true), '') <> 'on'
     and coalesce(app.crm_level_of(new.owner_id) in ('agent', 'manager'), false) = false then
    raise exception 'The owner must be someone with CRM (Admin → Modules)' using errcode = '22023';
  end if;

  -- Parent company: exists, isn't merged away, and no loops (at most 5 levels).
  if new.parent_id is not null and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then
    if exists (select 1 from public.as_customers c where c.id = new.parent_id and c.merged_into_id is not null) then
      raise exception 'That parent company was merged into another client — choose that one' using errcode = '22023';
    end if;
    p := new.parent_id;
    while p is not null loop
      if p = new.id then
        raise exception 'A client can''t be inside its own group' using errcode = '22023';
      end if;
      depth := depth + 1;
      if depth > 5 then
        raise exception 'Groups can be at most 5 levels deep' using errcode = '22023';
      end if;
      select c.parent_id into p from public.as_customers c where c.id = p;
    end loop;
  end if;
  return new;
end;
$$;
create trigger as_customers_crm_before before insert or update on public.as_customers
  for each row execute function app.crm_customer_before();
create trigger as_customers_owner_staff_only before insert or update of owner_id on public.as_customers
  for each row execute function app.staff_only_person('owner_id');

-- Audit the account details (who changed owner, status, type, parent …).
create or replace function app.audit_crm_customers()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  d jsonb;
begin
  if coalesce(current_setting('app.crm_merge', true), '') = 'on' then
    return null;  -- the merge writes its own entry
  end if;
  d := app.diff(to_jsonb(old), to_jsonb(new), array['account_type', 'status', 'owner_id', 'tags', 'source', 'parent_id', 'vat_no', 'email', 'website']);
  if d <> '{}'::jsonb then
    perform app.audit('updated', 'client', new.id, null, new.name, d);
  end if;
  return null;
end;
$$;
create trigger as_customers_crm_audit after update on public.as_customers
  for each row execute function app.audit_crm_customers();

-- ------------------------------------------------------------------ 3. Contact fields and site contacts
alter table public.as_contacts
  add column job_title         text check (char_length(job_title) <= 120),
  add column role              text check (role in ('decision_maker', 'technical', 'finance', 'site', 'procurement', 'other')),
  add column mobile            text check (char_length(mobile) <= 40),
  add column is_primary        boolean not null default false,
  add column is_billing        boolean not null default false,
  add column preferred_channel text check (preferred_channel in ('email', 'phone', 'whatsapp', 'portal')),
  add column marketing_consent boolean not null default false,
  add column consent_at        timestamptz,
  add column consent_source    text check (consent_source in ('verbal', 'written', 'email', 'portal', 'form')),
  add column archived_at       timestamptz;
create unique index as_contacts_one_primary on public.as_contacts (customer_id) where is_primary and archived_at is null;

create or replace function app.crm_contact_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Consent: when it was given is recorded; taking it back clears it.
  if new.marketing_consent and (tg_op = 'INSERT' or not old.marketing_consent) then
    new.consent_at := now();
  elsif not new.marketing_consent then
    new.consent_at := null;
    new.consent_source := null;
  end if;
  if new.archived_at is not null then
    new.is_primary := false;
  end if;
  return new;
end;
$$;
create trigger as_contacts_crm_before before insert or update on public.as_contacts
  for each row execute function app.crm_contact_before();

create table public.as_site_contacts (
  site_id    uuid not null references public.as_sites (id) on delete cascade,
  contact_id uuid not null references public.as_contacts (id) on delete cascade,
  role       text not null default 'other' check (role in ('caretaker', 'tenant', 'facility_manager', 'owner', 'site_manager', 'other')),
  note       text check (char_length(note) <= 300),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (site_id, contact_id)
);
create index as_site_contacts_contact on public.as_site_contacts (contact_id);

-- A site's contact is one of that client's contacts.
create or replace function app.site_contact_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.as_sites s join public.as_contacts k on k.customer_id = s.customer_id
                 where s.id = new.site_id and k.id = new.contact_id) then
    raise exception 'Choose one of this client''s contacts' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger as_site_contacts_check before insert or update on public.as_site_contacts
  for each row execute function app.site_contact_check();

-- A site that changes owner ("flat sold") or moves in a merge keeps only the new client's contacts.
create or replace function app.site_contacts_follow_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.as_site_contacts sc using public.as_contacts k
   where sc.site_id = new.id and k.id = sc.contact_id and k.customer_id <> new.customer_id;
  return null;
end;
$$;
create trigger as_sites_contacts_follow after update of customer_id on public.as_sites
  for each row when (new.customer_id is distinct from old.customer_id) execute function app.site_contacts_follow_owner();

-- ------------------------------------------------------------------ 4. CRM users read and edit Clients & sites
create policy "as customers: crm read" on public.as_customers for select to authenticated using (app.has_crm());
create policy "as customers: crm add" on public.as_customers for insert to authenticated with check (app.can_edit_crm());
create policy "as customers: crm edit" on public.as_customers for update to authenticated using (app.can_edit_crm()) with check (app.can_edit_crm());
create policy "as customers: crm manager delete" on public.as_customers for delete to authenticated using (app.is_crm_manager());
create policy "as contacts: crm read" on public.as_contacts for select to authenticated using (app.has_crm());
create policy "as contacts: crm add" on public.as_contacts for insert to authenticated with check (app.can_edit_crm());
create policy "as contacts: crm edit" on public.as_contacts for update to authenticated using (app.can_edit_crm()) with check (app.can_edit_crm());
create policy "as contacts: crm delete" on public.as_contacts for delete to authenticated using (app.can_edit_crm());
create policy "as sites: crm read" on public.as_sites for select to authenticated using (app.has_crm());
create policy "as sites: crm add" on public.as_sites for insert to authenticated with check (app.can_edit_crm());
create policy "as sites: crm edit" on public.as_sites for update to authenticated using (app.can_edit_crm()) with check (app.can_edit_crm());
create policy "as sites: crm manager delete" on public.as_sites for delete to authenticated using (app.is_crm_manager());

alter table public.as_site_contacts enable row level security;
create policy "site contacts: read" on public.as_site_contacts for select to authenticated using (app.has_module('aftersales') or app.has_crm());
create policy "site contacts: add" on public.as_site_contacts for insert to authenticated
  with check ((app.has_module('aftersales') or app.can_edit_crm()) and created_by = auth.uid());
create policy "site contacts: change" on public.as_site_contacts for update to authenticated
  using (app.has_module('aftersales') or app.can_edit_crm()) with check (app.has_module('aftersales') or app.can_edit_crm());
create policy "site contacts: remove" on public.as_site_contacts for delete to authenticated using (app.has_module('aftersales') or app.can_edit_crm());

-- ------------------------------------------------------------------ 5. Work categories (the only seed data)
create table public.crm_categories (
  id          text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  position    integer not null default 0,
  owner_id    uuid references public.profiles (id) on delete set null,
  team_id     uuid references public.access_teams (id) on delete set null,
  backup_id   uuid references public.profiles (id) on delete set null,
  approver_id uuid references public.profiles (id) on delete set null,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index crm_categories_name on public.crm_categories (lower(btrim(name)));

insert into public.crm_categories (id, name, position) values
  ('elv_security',     'ELV / security',            1),
  ('cctv',             'CCTV',                      2),
  ('intruder',         'Intruder alarm',            3),
  ('fire_alarm',       'Fire alarm',                4),
  ('fire_suppression', 'Fire suppression',          5),
  ('access_control',   'Access control / intercom', 6),
  ('data_networks',    'Data networks',             7),
  ('electrical',       'Electrical',                8),
  ('mechanical_hvac',  'Mechanical / HVAC',         9),
  ('plumbing',         'Plumbing',                 10),
  ('packaged_mep',     'Packaged MEP',             11),
  ('maintenance',      'Maintenance / renewals',   12);

create trigger crm_categories_touch before update on public.crm_categories for each row execute function app.touch_updated_at();
create trigger crm_categories_owner_staff before insert or update of owner_id on public.crm_categories for each row execute function app.staff_only_person('owner_id');
create trigger crm_categories_backup_staff before insert or update of backup_id on public.crm_categories for each row execute function app.staff_only_person('backup_id');
create trigger crm_categories_approver_staff before insert or update of approver_id on public.crm_categories for each row execute function app.staff_only_person('approver_id');

create or replace function app.audit_crm_categories()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  d jsonb;
begin
  if tg_op = 'INSERT' then
    perform app.audit('created', 'crm category', null, null, new.name, jsonb_build_object('id', new.id));
  else
    d := app.diff(to_jsonb(old), to_jsonb(new), array['name', 'position', 'owner_id', 'team_id', 'backup_id', 'approver_id', 'archived_at']);
    if d <> '{}'::jsonb then
      perform app.audit('updated', 'crm category', null, null, new.name, d);
    end if;
  end if;
  return null;
end;
$$;
create trigger crm_categories_audit after insert or update on public.crm_categories for each row execute function app.audit_crm_categories();

alter table public.crm_categories enable row level security;
create policy "crm categories: crm read" on public.crm_categories for select to authenticated using (app.has_crm());
create policy "crm categories: admins add" on public.crm_categories for insert to authenticated with check (app.is_admin());
create policy "crm categories: admins change" on public.crm_categories for update to authenticated using (app.is_admin()) with check (app.is_admin());
-- Never deleted (archive instead): grants and, later, tenders point at them.

-- ------------------------------------------------------------------ 6. Notes, calls, emails, meetings, follow-ups
create table public.crm_activities (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('note', 'call', 'email', 'meeting', 'site_visit', 'follow_up')),
  customer_id uuid not null references public.as_customers (id) on delete cascade,
  contact_id  uuid references public.as_contacts (id) on delete set null,
  site_id     uuid references public.as_sites (id) on delete set null,
  subject     text not null check (char_length(btrim(subject)) between 1 and 200),
  body        text check (char_length(body) <= 8000),
  occurred_at timestamptz not null default now(),
  due_at      timestamptz,
  assigned_to uuid references public.profiles (id) on delete set null,
  done_at     timestamptz,
  done_by     uuid references public.profiles (id) on delete set null,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint crm_activities_follow_up_fields check (kind = 'follow_up' or (due_at is null and assigned_to is null and done_at is null)),
  constraint crm_activities_follow_up_due check (kind <> 'follow_up' or due_at is not null)
);
create index crm_activities_customer on public.crm_activities (customer_id, occurred_at desc);
create index crm_activities_open on public.crm_activities (assigned_to, due_at) where kind = 'follow_up' and done_at is null;

create or replace function app.crm_activity_before()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if coalesce(current_setting('app.crm_merge', true), '') <> 'on' then
      new.customer_id := old.customer_id;  -- moved only by a merge
    end if;
  end if;
  if new.kind = 'follow_up' and new.assigned_to is null then
    new.assigned_to := auth.uid();
  end if;
  -- Follow-ups go to someone who can open them (CRM agent or manager).
  if new.kind = 'follow_up' and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to)
     and coalesce(current_setting('app.crm_merge', true), '') <> 'on'
     and coalesce(app.crm_level_of(new.assigned_to) in ('agent', 'manager'), false) = false then
    raise exception 'Give follow-ups to someone with CRM (Admin → Modules)' using errcode = '22023';
  end if;
  if new.done_at is not null and (tg_op = 'INSERT' or old.done_at is null) then
    new.done_by := auth.uid();
  elsif new.done_at is null then
    new.done_by := null;
  end if;
  if new.contact_id is not null and not exists (select 1 from public.as_contacts k where k.id = new.contact_id and k.customer_id = new.customer_id) then
    raise exception 'Choose one of this client''s contacts' using errcode = '22023';
  end if;
  if new.site_id is not null and not exists (select 1 from public.as_sites s where s.id = new.site_id and s.customer_id = new.customer_id) then
    raise exception 'Choose one of this client''s sites' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger crm_activities_before before insert or update on public.crm_activities
  for each row execute function app.crm_activity_before();
create trigger crm_activities_assignee_staff before insert or update of assigned_to on public.crm_activities
  for each row execute function app.staff_only_person('assigned_to');

create or replace function app.crm_activity_after()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who text;
begin
  if tg_op = 'DELETE' then
    perform app.audit('deleted', 'crm activity', old.id, null, old.subject,
      jsonb_build_object('kind', old.kind, 'client', (select c.name from public.as_customers c where c.id = old.customer_id), 'body', left(old.body, 500)));
    return null;
  end if;
  -- A follow-up given to someone else: tell them.
  if new.kind = 'follow_up' and new.done_at is null and new.assigned_to is not null and new.assigned_to is distinct from auth.uid()
     and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    select c.name into who from public.as_customers c where c.id = new.customer_id;
    perform app.notify(new.assigned_to, 'crm_follow_up',
      coalesce(app.person_name(auth.uid()), 'Someone') || ' gave you a follow-up: ' || new.subject,
      coalesce(who, '') || ' · due ' || to_char(new.due_at at time zone 'Europe/Malta', 'DD Mon HH24:MI'),
      '/clients/' || new.customer_id || '#timeline');
  end if;
  return null;
end;
$$;
create trigger crm_activities_after after insert or update or delete on public.crm_activities
  for each row execute function app.crm_activity_after();

alter table public.crm_activities enable row level security;
create policy "crm activities: crm read" on public.crm_activities for select to authenticated using (app.has_crm());
create policy "crm activities: crm add" on public.crm_activities for insert to authenticated
  with check (app.can_edit_crm() and created_by = auth.uid());
create policy "crm activities: author, assignee or manager change" on public.crm_activities for update to authenticated
  using (app.can_edit_crm() and (created_by = auth.uid() or assigned_to = auth.uid() or app.is_crm_manager()))
  with check (app.can_edit_crm());
create policy "crm activities: author or manager delete" on public.crm_activities for delete to authenticated
  using (app.can_edit_crm() and (created_by = auth.uid() or app.is_crm_manager()));

-- ------------------------------------------------------------------ 7. One client timeline
-- Runs as the person asking: each source's own rules decide what they see (no Aftersales = no tickets).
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

-- Who can own a client or be given a follow-up (ids only; names come from profiles). CRM users only.
create or replace function public.crm_people()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p
  where app.has_crm() and app.crm_level_of(p.id) in ('agent', 'manager')
$$;
revoke all on function public.crm_people() from public, anon;
grant execute on function public.crm_people() to authenticated, service_role;

-- ------------------------------------------------------------------ 8. Duplicates, merge and undo
create table public.crm_not_duplicates (
  a          uuid not null references public.as_customers (id) on delete cascade,
  b          uuid not null references public.as_customers (id) on delete cascade,
  marked_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  marked_at  timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
alter table public.crm_not_duplicates enable row level security;
create policy "not duplicates: crm read" on public.crm_not_duplicates for select to authenticated using (app.has_crm());
create policy "not duplicates: crm managers mark" on public.crm_not_duplicates for insert to authenticated with check (app.is_crm_manager());
create policy "not duplicates: crm managers unmark" on public.crm_not_duplicates for delete to authenticated using (app.is_crm_manager());

-- Suggested duplicates: similar names (accents and case ignored), same VAT number, same phone, or the same
-- company email domain (free-mail domains ignored). Pairs marked "not a duplicate" are left out.
create or replace function public.crm_duplicate_candidates(p_limit integer default 100)
returns table (a uuid, a_name text, b uuid, b_name text, score real, reasons text[])
language sql stable security invoker set search_path = '' as $$
  with c as (
    select x.id, x.name, app.fold(x.name) as f,
           nullif(regexp_replace(coalesce(x.phone, ''), '\D', '', 'g'), '') as ph,
           x.vat_no as vat,
           array_remove(array(
             select distinct lower(split_part(e, '@', 2)) from unnest(array[x.email] || array(select k.email::text from public.as_contacts k where k.customer_id = x.id)) e
             where e is not null and lower(split_part(e, '@', 2)) not in ('gmail.com', 'hotmail.com', 'outlook.com', 'live.com', 'yahoo.com', 'icloud.com', 'me.com', 'msn.com', 'maltanet.net', 'go.net.mt', 'melita.com', 'onvol.net', 'gmx.com', 'proton.me', 'protonmail.com')
           ), '') as doms
    from public.as_customers x
    where x.merged_into_id is null and app.has_crm()
  ),
  pairs as (
    select l.id as a, r.id as b from c l join c r on l.id < r.id and l.f operator(extensions.%) r.f
    union select l.id, r.id from c l join c r on l.id < r.id and l.vat = r.vat
    union select l.id, r.id from c l join c r on l.id < r.id and char_length(l.ph) >= 7 and right(l.ph, 8) = right(r.ph, 8)
    union select l.id, r.id from c l join c r on l.id < r.id and l.doms && r.doms
  ),
  scored as (
    select p.a, l.name as a_name, p.b, r.name as b_name,
           extensions.similarity(l.f, r.f) as sim,
           (l.vat is not null and l.vat = r.vat) as same_vat,
           (char_length(l.ph) >= 7 and right(l.ph, 8) = right(r.ph, 8)) as same_phone,
           (l.doms && r.doms) as same_domain
    from pairs p join c l on l.id = p.a join c r on r.id = p.b
    where not exists (select 1 from public.crm_not_duplicates n where n.a = p.a and n.b = p.b)
  )
  select s.a, s.a_name, s.b, s.b_name,
         greatest(case when s.sim >= 0.6 then s.sim else 0 end, case when s.same_vat then 1 else 0 end,
                  case when s.same_phone then 0.9 else 0 end, case when s.same_domain then 0.7 else 0 end)::real,
         array_remove(array[case when s.sim >= 0.6 then 'Similar name' end, case when s.same_vat then 'Same VAT number' end,
                            case when s.same_phone then 'Same phone' end, case when s.same_domain then 'Same email domain' end], null)
  from scored s
  where s.sim >= 0.6 or s.same_vat or s.same_phone or s.same_domain
  order by 5 desc, s.a_name
  limit least(greatest(coalesce(p_limit, 100), 1), 500)
$$;
revoke all on function public.crm_duplicate_candidates(integer) from public, anon;
grant execute on function public.crm_duplicate_candidates(integer) to authenticated;

-- Every merge, with what moved and both clients as they were (for the audit and for Undo).
create table public.crm_merges (
  id            uuid primary key default gen_random_uuid(),
  keep_id       uuid not null references public.as_customers (id) on delete cascade,
  merged_id     uuid not null references public.as_customers (id) on delete cascade,
  reason        text not null check (char_length(btrim(reason)) between 3 and 500),
  moved         jsonb not null,
  keep_before   jsonb not null,
  merged_before jsonb not null,
  merged_by     uuid references public.profiles (id) on delete set null,
  merged_at     timestamptz not null default now(),
  undone_at     timestamptz,
  undone_by     uuid references public.profiles (id) on delete set null,
  undo_reason   text check (char_length(undo_reason) <= 500)
);
create index crm_merges_keep on public.crm_merges (keep_id);
create index crm_merges_merged on public.crm_merges (merged_id);
alter table public.crm_merges enable row level security;
create policy "crm merges: crm managers read" on public.crm_merges for select to authenticated using (app.is_crm_manager());
-- Written only by the two functions below.

-- Merge: everything of p_merge moves to p_keep; empty details on p_keep are filled from p_merge; p_merge is
-- kept (hidden, status archived, merged_into_id = p_keep). CRM managers and administrators only.
create or replace function public.crm_merge_customers(p_keep uuid, p_merge uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  k public.as_customers;
  m public.as_customers;
  mid uuid := gen_random_uuid();
  moved jsonb;
  client_moved boolean := false;
  n jsonb;
begin
  if not app.is_crm_manager() then
    raise exception 'Only CRM managers and administrators can merge clients' using errcode = '42501';
  end if;
  if p_keep is null or p_merge is null or p_keep = p_merge then
    raise exception 'Choose two different clients' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Write why they are the same client' using errcode = '22023';
  end if;
  -- Lock both, always in the same order (no deadlock if two people merge at once).
  perform 1 from public.as_customers where id in (p_keep, p_merge) order by id for update;
  select * into k from public.as_customers where id = p_keep;
  select * into m from public.as_customers where id = p_merge;
  if k.id is null or m.id is null then
    raise exception 'That client doesn''t exist' using errcode = '22023';
  end if;
  if k.merged_into_id is not null or m.merged_into_id is not null then
    raise exception 'One of them has already been merged' using errcode = '22023';
  end if;

  moved := jsonb_build_object(
    'contacts',        coalesce((select jsonb_agg(x.id) from public.as_contacts x where x.customer_id = m.id), '[]'),
    'primary_demoted', coalesce((select jsonb_agg(x.id) from public.as_contacts x where x.customer_id = m.id and x.is_primary
                                  and exists (select 1 from public.as_contacts y where y.customer_id = k.id and y.is_primary and y.archived_at is null)), '[]'),
    'sites',           coalesce((select jsonb_agg(x.id) from public.as_sites x where x.customer_id = m.id), '[]'),
    'previous_sites',  coalesce((select jsonb_agg(x.id) from public.as_sites x where x.previous_customer_id = m.id), '[]'),
    'tickets',         coalesce((select jsonb_agg(x.id) from public.as_tickets x where x.customer_id = m.id), '[]'),
    'maint_plans',     coalesce((select jsonb_agg(x.id) from public.as_maint_plans x where x.customer_id = m.id), '[]'),
    'children',        coalesce((select jsonb_agg(x.id) from public.as_customers x where x.parent_id = m.id and x.id <> k.id), '[]'),
    'activities',      coalesce((select jsonb_agg(x.id) from public.crm_activities x where x.customer_id = m.id), '[]'),
    'projects',        case when m.client_id is not null and k.client_id is not null
                            then coalesce((select jsonb_agg(x.id) from public.projects x where x.client_id = m.client_id), '[]') else '[]' end,
    'general_tasks',   case when m.client_id is not null and k.client_id is not null
                            then coalesce((select jsonb_agg(x.id) from public.general_tasks x where x.client_id = m.client_id), '[]') else '[]' end
  );

  perform set_config('app.crm_merge', 'on', true);
  perform set_config('app.customer_link', 'on', true);
  update public.as_contacts set is_primary = false where id in (select (jsonb_array_elements_text(moved -> 'primary_demoted'))::uuid);
  update public.as_contacts set customer_id = k.id where customer_id = m.id;
  update public.as_sites set customer_id = k.id where customer_id = m.id;
  update public.as_sites set previous_customer_id = k.id where previous_customer_id = m.id;
  update public.as_tickets set customer_id = k.id where customer_id = m.id;
  update public.as_maint_plans set customer_id = k.id where customer_id = m.id;
  update public.as_customers set parent_id = k.id where parent_id = m.id and id <> k.id;
  update public.crm_activities set customer_id = k.id where customer_id = m.id;
  -- The project-client record: moves to the kept client if it has none; otherwise its projects move.
  if m.client_id is not null then
    if k.client_id is null then
      update public.as_customers set client_id = null where id = m.id;
      update public.as_customers set client_id = m.client_id where id = k.id;
      client_moved := true;
    else
      update public.projects set client_id = k.client_id where client_id = m.client_id;
      update public.general_tasks set client_id = k.client_id where client_id = m.client_id;
    end if;
  end if;
  moved := moved || jsonb_build_object('client_moved', client_moved);

  update public.as_customers set
    phone        = coalesce(k.phone, m.phone),
    address      = coalesce(k.address, m.address),
    notes        = coalesce(k.notes, m.notes),
    email        = coalesce(k.email, m.email),
    website      = coalesce(k.website, m.website),
    vat_no       = coalesce(k.vat_no, m.vat_no),
    account_type = coalesce(k.account_type, m.account_type),
    owner_id     = coalesce(k.owner_id, m.owner_id),
    source       = coalesce(k.source, m.source),
    parent_id    = case when k.parent_id = m.id then m.parent_id else coalesce(k.parent_id, case when m.parent_id = k.id then null else m.parent_id end) end,
    tags         = (select coalesce(array_agg(t), '{}') from (select t from unnest(k.tags || m.tags) t limit 20) s),
    portal_shared = k.portal_shared or m.portal_shared
  where id = k.id;
  update public.as_customers set merged_into_id = k.id, merged_at = now(), status = 'archived', parent_id = null where id = m.id;

  insert into public.crm_merges (id, keep_id, merged_id, reason, moved, keep_before, merged_before, merged_by)
  values (mid, k.id, m.id, btrim(p_reason), moved, to_jsonb(k), to_jsonb(m), auth.uid());

  select jsonb_object_agg(key, jsonb_array_length(value)) into n from jsonb_each(moved) where jsonb_typeof(value) = 'array';
  perform app.audit('merged', 'client', k.id, null, k.name,
    jsonb_build_object('merged', m.name, 'merged_id', m.id, 'reason', btrim(p_reason), 'moved', n, 'merge_id', mid));
  perform set_config('app.crm_merge', '', true);
  perform set_config('app.customer_link', '', true);
  return mid;
end;
$$;
revoke all on function public.crm_merge_customers(uuid, uuid, text) from public, anon;
grant execute on function public.crm_merge_customers(uuid, uuid, text) to authenticated;

-- Undo a merge: what moved goes back (anything added to the kept client since stays there), the merged
-- client comes back, and details filled in from it are cleared again if nobody has changed them since.
create or replace function public.crm_unmerge_customers(p_merge uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.crm_merges;
  kb public.as_customers;
  mb public.as_customers;
  cur public.as_customers;
  ids uuid[];
begin
  if not app.is_crm_manager() then
    raise exception 'Only CRM managers and administrators can undo a merge' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Write why the merge is being undone' using errcode = '22023';
  end if;
  select * into r from public.crm_merges where id = p_merge for update;
  if r.id is null then
    raise exception 'That merge doesn''t exist' using errcode = '22023';
  end if;
  if r.undone_at is not null then
    raise exception 'That merge has already been undone' using errcode = '22023';
  end if;
  if exists (select 1 from public.crm_merges x where x.undone_at is null and x.merged_at > r.merged_at
             and (x.keep_id in (r.keep_id, r.merged_id) or x.merged_id in (r.keep_id, r.merged_id))) then
    raise exception 'Undo the later merge of one of these clients first' using errcode = '22023';
  end if;
  kb := jsonb_populate_record(null::public.as_customers, r.keep_before);
  mb := jsonb_populate_record(null::public.as_customers, r.merged_before);
  perform 1 from public.as_customers where id in (r.keep_id, r.merged_id) order by id for update;
  select * into cur from public.as_customers where id = r.keep_id;

  perform set_config('app.crm_merge', 'on', true);
  perform set_config('app.customer_link', 'on', true);
  -- The merged client first (so its contacts can be primary again).
  update public.as_customers set merged_into_id = null, merged_at = null, status = mb.status, parent_id = mb.parent_id where id = r.merged_id;

  ids := array(select (jsonb_array_elements_text(r.moved -> 'contacts'))::uuid);
  update public.as_contacts set customer_id = r.merged_id where id = any (ids) and customer_id = r.keep_id;
  ids := array(select (jsonb_array_elements_text(r.moved -> 'primary_demoted'))::uuid);
  update public.as_contacts set is_primary = true where id = any (ids) and customer_id = r.merged_id
    and not exists (select 1 from public.as_contacts y where y.customer_id = r.merged_id and y.is_primary and y.archived_at is null);
  ids := array(select (jsonb_array_elements_text(r.moved -> 'sites'))::uuid);
  update public.as_sites set customer_id = r.merged_id where id = any (ids) and customer_id = r.keep_id;
  ids := array(select (jsonb_array_elements_text(r.moved -> 'previous_sites'))::uuid);
  update public.as_sites set previous_customer_id = r.merged_id where id = any (ids) and previous_customer_id = r.keep_id;
  ids := array(select (jsonb_array_elements_text(r.moved -> 'tickets'))::uuid);
  update public.as_tickets set customer_id = r.merged_id where id = any (ids) and customer_id = r.keep_id;
  ids := array(select (jsonb_array_elements_text(r.moved -> 'maint_plans'))::uuid);
  update public.as_maint_plans set customer_id = r.merged_id where id = any (ids) and customer_id = r.keep_id;
  ids := array(select (jsonb_array_elements_text(r.moved -> 'children'))::uuid);
  update public.as_customers set parent_id = r.merged_id where id = any (ids) and parent_id = r.keep_id;
  ids := array(select (jsonb_array_elements_text(r.moved -> 'activities'))::uuid);
  update public.crm_activities set customer_id = r.merged_id where id = any (ids) and customer_id = r.keep_id;
  if (r.moved ->> 'client_moved')::boolean then
    update public.as_customers set client_id = null where id = r.keep_id and client_id = mb.client_id;
    update public.as_customers set client_id = mb.client_id where id = r.merged_id;
  elsif mb.client_id is not null then
    ids := array(select (jsonb_array_elements_text(r.moved -> 'projects'))::uuid);
    update public.projects set client_id = mb.client_id where id = any (ids) and client_id = kb.client_id;
    ids := array(select (jsonb_array_elements_text(r.moved -> 'general_tasks'))::uuid);
    update public.general_tasks set client_id = mb.client_id where id = any (ids) and client_id = kb.client_id;
  end if;

  -- Details that were filled in from the merged client, and haven't been changed since, are emptied again.
  update public.as_customers set
    phone        = case when kb.phone is null and phone is not distinct from mb.phone then null else phone end,
    address      = case when kb.address is null and address is not distinct from mb.address then null else address end,
    notes        = case when kb.notes is null and notes is not distinct from mb.notes then null else notes end,
    email        = case when kb.email is null and email is not distinct from mb.email then null else email end,
    website      = case when kb.website is null and website is not distinct from mb.website then null else website end,
    vat_no       = case when kb.vat_no is null and vat_no is not distinct from mb.vat_no then null else vat_no end,
    account_type = case when kb.account_type is null and account_type is not distinct from mb.account_type then null else account_type end,
    owner_id     = case when kb.owner_id is null and owner_id is not distinct from mb.owner_id then null else owner_id end,
    source       = case when kb.source is null and source is not distinct from mb.source then null else source end,
    parent_id    = case when parent_id is not distinct from kb.parent_id then parent_id
                        when kb.parent_id is null and parent_id is not distinct from mb.parent_id then null else parent_id end,
    tags         = array(select t from unnest(tags) t where t = any (kb.tags) or not (t = any (mb.tags))),
    portal_shared = case when not kb.portal_shared and portal_shared and mb.portal_shared then false else portal_shared end
  where id = r.keep_id;

  update public.crm_merges set undone_at = now(), undone_by = auth.uid(), undo_reason = btrim(p_reason) where id = r.id;
  perform app.audit('unmerged', 'client', r.keep_id, null, cur.name,
    jsonb_build_object('separated', mb.name, 'merged_id', r.merged_id, 'reason', btrim(p_reason), 'merge_id', r.id));
  perform set_config('app.crm_merge', '', true);
  perform set_config('app.customer_link', '', true);
end;
$$;
revoke all on function public.crm_unmerge_customers(uuid, text) from public, anon;
grant execute on function public.crm_unmerge_customers(uuid, text) to authenticated;

-- ------------------------------------------------------------------ 9. Data-quality queue
create or replace function public.crm_data_quality(p_limit integer default 200)
returns table (kind text, ref uuid, title text, detail text, link text)
language sql stable security invoker set search_path = '' as $$
  with lim as (select least(greatest(coalesce(p_limit, 200), 1), 500) as n),
  live as (select c.* from public.as_customers c where c.merged_into_id is null and c.status <> 'archived' and app.has_crm())
  (select 'no_contact', c.id, c.name, 'No contacts', '/clients/' || c.id from live c
    where not exists (select 1 from public.as_contacts k where k.customer_id = c.id and k.archived_at is null) order by c.name limit (select n from lim))
  union all
  (select 'no_owner', c.id, c.name, 'No owner', '/clients/' || c.id from live c where c.owner_id is null order by c.name limit (select n from lim))
  union all
  (select 'no_type', c.id, c.name, 'No account type', '/clients/' || c.id from live c where c.account_type is null order by c.name limit (select n from lim))
  union all
  (select 'contact_unreachable', k.id, coalesce(nullif(k.name, ''), 'Unnamed contact'), c.name || ' · no email or phone', '/clients/' || c.id
     from public.as_contacts k join live c on c.id = k.customer_id
    where k.archived_at is null and k.email is null and coalesce(k.phone, '') = '' and coalesce(k.mobile, '') = '' order by c.name limit (select n from lim))
  union all
  (select 'ticket_no_client', t.id, app.ticket_ref(t.number) || ' · ' || t.subject, 'Ticket with no client', '/aftersales/tickets/' || t.number
     from public.as_tickets t where t.customer_id is null and app.has_crm() order by t.created_at desc limit (select n from lim))
  union all
  (select 'project_no_client', p.id, p.name, 'Project with no client', '/projects/' || p.id
     from public.projects p where p.client_id is null and not p.is_template and app.has_crm() order by p.name limit (select n from lim))
  union all
  (select 'duplicate', d.a, d.a_name || ' / ' || d.b_name, array_to_string(d.reasons, ', '), '/crm/data-quality?a=' || d.a || '&b=' || d.b
     from public.crm_duplicate_candidates((select n from lim)) d)
$$;
revoke all on function public.crm_data_quality(integer) from public, anon;
grant execute on function public.crm_data_quality(integer) to authenticated;

-- ------------------------------------------------------------------ 10. Merged clients leave pickers and search
create or replace function public.customer_options()
returns table (id uuid, name text, kind text, client_id uuid)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.kind, c.client_id from public.as_customers c
  where app.can_pick_customers() and c.merged_into_id is null
  order by lower(c.name)
$$;

-- ------------------------------------------------------------------ 11. Access rights: client grants use the client (Clients & sites)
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

-- Existing client grants and requests move from the project-client record to its client. (Grants otherwise
-- can't change scope — revoke and give again — so the checks are paused for this one correction, which the
-- audit log records as an update.)
alter table public.access_grants disable trigger access_grants_before;
update public.access_grants g set scope_id = c.id::text
  from public.as_customers c
 where g.scope_type = 'client' and c.client_id::text = g.scope_id;
alter table public.access_grants enable trigger access_grants_before;
alter table public.access_requests disable trigger access_requests_before;
update public.access_requests r set scope_id = c.id::text
  from public.as_customers c
 where r.scope_type = 'client' and c.client_id::text = r.scope_id;
alter table public.access_requests enable trigger access_requests_before;

-- ------------------------------------------------------------------ 12. Privileges
grant select, insert, update, delete on public.as_site_contacts, public.crm_activities, public.crm_not_duplicates to authenticated;
grant select, insert, update on public.crm_categories to authenticated;
grant select on public.crm_merges to authenticated;
grant all on public.as_site_contacts, public.crm_activities, public.crm_not_duplicates, public.crm_categories, public.crm_merges to service_role;

-- ------------------------------------------------------------------ Rollback
-- supabase/rollbacks/20270126000076_crm_base.sql puts everything back exactly as it was after 0075.
