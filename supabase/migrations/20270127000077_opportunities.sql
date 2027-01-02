-- =====================================================================
-- 0077 · Opportunities and the pipeline (Prompt 24B)
--
--   1. Permissions: opportunity.view / opportunity.edit / opportunity.export, and "All opportunities"
--      (module scope). Pricing uses the existing pricing.view / pricing.edit / discount.approve.
--   2. crm_opportunities: a lead, enquiry, survey, quote or negotiation that ends Won or Lost.
--      Client, site and contact are optional at the start (a prospect's name is enough).
--   3. crm_opportunity_pricing: the internal value (euro, excluding VAT), cost, margin, discount and
--      approval — a separate table, readable only with a pricing grant (administrators: all).
--      The published tender estimate lives on the opportunity: it's public, not internal pricing.
--   4. Who sees an opportunity: CRM users who are its owner or creator, in its team, the people of its
--      work category (owner, backup, approver, team), or with an opportunity.view grant whose scope
--      covers it (all opportunities, its category, team, client or project; value limit in euro excl. VAT).
--      Administrators see all. Tender-only / external accounts have no CRM, so none.
--   5. Every create, change, stage move, reopen and conversion is kept (events + audit log).
--   6. Convert a won opportunity into a client, site, project and ticket, once (locked, linked).
--   7. The client timeline and search show opportunities — only those the person may see, never pricing.
--   8. Export: the opportunities a person may export, and an audit entry for each export.
--
-- Rollback (tested): supabase/rollbacks/20270127000077_opportunities.sql
-- =====================================================================

-- ------------------------------------------------------------------ 1. Permissions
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
  elsif p_type = 'tender' and app.try_uuid(p_id) is null then
    raise exception 'A tender is chosen by its id' using errcode = '22023';
  end if;
end;
$$;

-- ------------------------------------------------------------------ 2. Opportunities
create sequence public.crm_opportunity_number_seq;

create table public.crm_opportunities (
  id                 uuid primary key default gen_random_uuid(),
  number             integer not null unique default nextval('public.crm_opportunity_number_seq'),
  title              text not null check (char_length(btrim(title)) between 1 and 200),
  category_id        text references public.crm_categories (id) on delete set null,
  source             text check (source in ('referral', 'website', 'tender', 'repeat', 'walk_in', 'portal', 'import', 'other')),
  stage              text not null default 'lead' check (stage in ('lead', 'enquiry', 'survey', 'quote', 'negotiation', 'won', 'lost')),
  -- Who it's for: a client (with a site and contact) — or, early on, just the prospect's details.
  customer_id        uuid references public.as_customers (id) on delete set null,
  site_id            uuid references public.as_sites (id) on delete set null,
  contact_id         uuid references public.as_contacts (id) on delete set null,
  prospect_name      text check (char_length(prospect_name) <= 160),
  prospect_contact   text check (char_length(prospect_contact) <= 160),
  prospect_phone     text check (char_length(prospect_phone) <= 40),
  prospect_email     text check (char_length(prospect_email) <= 254),
  owner_id           uuid references public.profiles (id) on delete set null,
  team_id            uuid references public.access_teams (id) on delete set null,
  probability        integer not null default 10 check (probability between 0 and 100),
  expected_close     date,
  next_action        text check (char_length(next_action) <= 200),
  next_action_at     timestamptz,
  -- The estimate published with a tender (public information) — NOT Orion's internal price.
  published_estimate numeric(14, 2) check (published_estimate >= 0),
  outcome_reason     text check (outcome_reason in ('price', 'relationship', 'quality', 'speed', 'technical', 'lost_to_competitor',
                                                    'no_decision', 'timing', 'scope_changed', 'not_qualified', 'other')),
  outcome_note       text check (char_length(outcome_note) <= 1000),
  closed_at          timestamptz,
  closed_by          uuid references public.profiles (id) on delete set null,
  notes              text check (char_length(notes) <= 8000),
  -- Made from it when won (Convert): linked, and made only once.
  project_id         uuid references public.projects (id) on delete set null,
  ticket_id          uuid references public.as_tickets (id) on delete set null,
  converted_at       timestamptz,
  converted_by       uuid references public.profiles (id) on delete set null,
  created_by         uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint crm_opportunities_who check (customer_id is not null or nullif(btrim(prospect_name), '') is not null),
  constraint crm_opportunities_next check ((next_action_at is null) or nullif(btrim(next_action), '') is not null),
  constraint crm_opportunities_outcome check (
    case stage
      when 'won'  then coalesce(outcome_reason in ('price', 'relationship', 'quality', 'speed', 'technical', 'other'), false)
      when 'lost' then coalesce(outcome_reason in ('price', 'lost_to_competitor', 'no_decision', 'timing', 'scope_changed', 'not_qualified', 'other'), false)
      else outcome_reason is null end)
);
alter sequence public.crm_opportunity_number_seq owned by public.crm_opportunities.number;
create index crm_opportunities_stage on public.crm_opportunities (stage, expected_close);
create index crm_opportunities_owner on public.crm_opportunities (owner_id) where stage not in ('won', 'lost');
create index crm_opportunities_customer on public.crm_opportunities (customer_id);
create index crm_opportunities_next on public.crm_opportunities (next_action_at) where next_action_at is not null and stage not in ('won', 'lost');
create unique index crm_opportunities_one_project on public.crm_opportunities (project_id) where project_id is not null;
create unique index crm_opportunities_one_ticket on public.crm_opportunities (ticket_id) where ticket_id is not null;

create or replace function app.opportunity_stage_label(p text)
returns text language sql immutable set search_path = '' as $$
  select case p when 'lead' then 'Lead' when 'enquiry' then 'Enquiry' when 'survey' then 'Survey' when 'quote' then 'Quote'
                when 'negotiation' then 'Negotiation' when 'won' then 'Won' when 'lost' then 'Lost' else p end
$$;

create or replace function app.opportunity_default_probability(p text)
returns integer language sql immutable set search_path = '' as $$
  select case p when 'lead' then 10 when 'enquiry' then 20 when 'survey' then 40 when 'quote' then 60
                when 'negotiation' then 80 when 'won' then 100 else 0 end
$$;

-- ------------------------------------------------------------------ 3. Pricing (pricing grant only)
create table public.crm_opportunity_pricing (
  opportunity_id uuid primary key references public.crm_opportunities (id) on delete cascade,
  value          numeric(14, 2) check (value >= 0),                 -- euro, excluding VAT
  cost           numeric(14, 2) check (cost >= 0),
  margin         numeric(14, 2) generated always as (value - cost) stored,
  discount_pct   numeric(5, 2) not null default 0 check (discount_pct between 0 and 100),
  approval       text not null default 'not_needed' check (approval in ('not_needed', 'requested', 'approved', 'rejected')),
  approval_note  text check (char_length(approval_note) <= 500),
  approved_by    uuid references public.profiles (id) on delete set null,
  approved_at    timestamptz,
  updated_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_at     timestamptz not null default now()
);
create index crm_opportunity_pricing_requested on public.crm_opportunity_pricing (opportunity_id) where approval = 'requested';

-- What an access grant is checked against (value: the internal value, when there is one).
create or replace function app.opportunity_ctx(p_id uuid, p_category text, p_team uuid, p_customer uuid, p_project uuid, p_value numeric)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('module', 'opportunities', 'opportunity', p_id, 'category', p_category,
                                               'team', p_team, 'client', p_customer, 'project', p_project, 'value', p_value))
$$;

create or replace function app.opportunity_value(p_id uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select p.value from public.crm_opportunity_pricing p where p.opportunity_id = p_id
$$;

-- In one of these teams now (membership not ended, team not archived)?
create or replace function app.in_access_team(p_team uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_team is not null and exists (
    select 1 from public.access_team_members m join public.access_teams t on t.id = m.team_id
    where m.team_id = p_team and m.user_id = auth.uid() and t.archived_at is null and (m.expires_at is null or m.expires_at > now()))
$$;

-- ------------------------------------------------------------------ 4. Who sees / changes an opportunity
create or replace function app.opportunity_visible(p_id uuid, p_owner uuid, p_team uuid, p_category text, p_customer uuid,
  p_project uuid, p_created_by uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_crm() and (
    app.is_admin()
    or p_owner = auth.uid() or p_created_by = auth.uid()
    or app.in_access_team(p_team)
    or exists (select 1 from public.crm_categories c where c.id = p_category
                and (auth.uid() in (c.owner_id, c.backup_id, c.approver_id) or app.in_access_team(c.team_id)))
    or app.can('opportunity.view', app.opportunity_ctx(p_id, p_category, p_team, p_customer, p_project, app.opportunity_value(p_id))))
$$;

create or replace function app.opportunity_editable(p_id uuid, p_owner uuid, p_team uuid, p_category text, p_customer uuid,
  p_project uuid, p_created_by uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_edit_crm() and app.opportunity_visible(p_id, p_owner, p_team, p_category, p_customer, p_project, p_created_by) and (
    app.is_admin() or app.is_crm_manager()
    or p_owner = auth.uid() or p_created_by = auth.uid()
    or app.in_access_team(p_team)
    or app.can('opportunity.edit', app.opportunity_ctx(p_id, p_category, p_team, p_customer, p_project, app.opportunity_value(p_id))))
$$;

-- By id (for pricing, events and the functions below).
create or replace function app.opportunity_visible_id(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select app.opportunity_visible(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by)
                     from public.crm_opportunities o where o.id = p_id), false)
$$;

-- Pricing: seen with pricing.view, changed with pricing.edit, discounts approved with discount.approve — each
-- within its scope and value limit. Administrators always. The opportunity itself must be visible too.
create or replace function app.opportunity_pricing_can(p_id uuid, p_permission text, p_value numeric)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select app.opportunity_visible(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by)
       and (app.is_admin() or app.can(p_permission, app.opportunity_ctx(o.id, o.category_id, o.team_id, o.customer_id, o.project_id, p_value)))
      from public.crm_opportunities o where o.id = p_id), false)
$$;

-- ------------------------------------------------------------------ 5. Rules, history and audit
create table public.crm_opportunity_events (
  id             uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references public.crm_opportunities (id) on delete cascade,
  kind           text not null check (kind in ('created', 'stage', 'won', 'lost', 'reopened', 'owner', 'converted')),
  from_stage     text,
  to_stage       text,
  note           text check (char_length(note) <= 1000),
  detail         jsonb not null default '{}'::jsonb,
  created_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now()
);
create index crm_opportunity_events_opp on public.crm_opportunity_events (opportunity_id, created_at);

create or replace function app.crm_opportunity_before()
returns trigger language plpgsql set search_path = '' as $$
declare
  converting boolean := coalesce(current_setting('app.crm_convert', true), '') = 'on';
begin
  new.updated_at := now();
  new.title := btrim(new.title);
  new.prospect_email := nullif(lower(btrim(new.prospect_email)), '');
  new.prospect_name := nullif(btrim(new.prospect_name), '');
  new.next_action := nullif(btrim(new.next_action), '');
  if new.next_action is null then new.next_action_at := null; end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
    new.owner_id := coalesce(new.owner_id, auth.uid());
    new.closed_at := null; new.closed_by := null;
    if new.stage in ('won', 'lost') then
      raise exception 'Add it first, then mark it won or lost' using errcode = '22023';
    end if;
    if new.project_id is not null or new.ticket_id is not null or new.converted_at is not null then
      raise exception 'Use Convert on a won opportunity' using errcode = '22023';
    end if;
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.number := old.number;
    -- Made-from links change only through Convert.
    if not converting and (new.project_id is distinct from old.project_id or new.ticket_id is distinct from old.ticket_id
                           or new.converted_at is distinct from old.converted_at or new.converted_by is distinct from old.converted_by) then
      raise exception 'Use Convert on a won opportunity' using errcode = '22023';
    end if;
    if new.stage is distinct from old.stage then
      -- The probability follows the stage unless it was changed at the same time.
      if new.probability is not distinct from old.probability then
        new.probability := app.opportunity_default_probability(new.stage);
      end if;
      if new.stage in ('won', 'lost') then
        new.closed_at := now();
        new.closed_by := auth.uid();
        new.next_action := null; new.next_action_at := null;
      elsif old.stage in ('won', 'lost') then           -- reopened
        if old.converted_at is not null then
          raise exception 'It was converted into a project or ticket — it can''t be reopened' using errcode = '22023';
        end if;
        new.closed_at := null; new.closed_by := null;
        new.outcome_reason := null;
      end if;
    elsif new.stage in ('won', 'lost') then
      new.closed_at := old.closed_at; new.closed_by := old.closed_by;
    end if;
  end if;
  if new.stage = 'won' then new.probability := 100; elsif new.stage = 'lost' then new.probability := 0; end if;

  -- The category exists (archived ones stay on opportunities that already had them).
  if new.category_id is not null and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id)
     and not exists (select 1 from public.crm_categories c where c.id = new.category_id and c.archived_at is null) then
    raise exception 'That category doesn''t exist' using errcode = '22023';
  end if;
  if new.team_id is not null and (tg_op = 'INSERT' or new.team_id is distinct from old.team_id)
     and not exists (select 1 from public.access_teams t where t.id = new.team_id and t.archived_at is null) then
    raise exception 'That team doesn''t exist' using errcode = '22023';
  end if;
  -- The owner can use CRM.
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and coalesce(app.crm_level_of(new.owner_id) in ('agent', 'manager'), false) = false then
    raise exception 'The owner must be someone with CRM (Admin → Modules)' using errcode = '22023';
  end if;
  -- Client, site and contact go together.
  if new.customer_id is not null and (tg_op = 'INSERT' or new.customer_id is distinct from old.customer_id)
     and exists (select 1 from public.as_customers c where c.id = new.customer_id and c.merged_into_id is not null) then
    raise exception 'That client was merged into another — choose that one' using errcode = '22023';
  end if;
  if new.site_id is not null and not exists (select 1 from public.as_sites s where s.id = new.site_id and s.customer_id = new.customer_id) then
    raise exception 'Choose one of this client''s sites' using errcode = '22023';
  end if;
  if new.contact_id is not null and not exists (select 1 from public.as_contacts k where k.id = new.contact_id and k.customer_id = new.customer_id) then
    raise exception 'Choose one of this client''s contacts' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger crm_opportunities_before before insert or update on public.crm_opportunities
  for each row execute function app.crm_opportunity_before();
create trigger crm_opportunities_owner_staff before insert or update of owner_id on public.crm_opportunities
  for each row execute function app.staff_only_person('owner_id');

create or replace function app.crm_opportunity_after()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  d jsonb;
  k text;
  ref text;
  me text := coalesce(app.person_name(auth.uid()), 'Someone');
begin
  if tg_op = 'DELETE' then
    perform app.audit('deleted', 'opportunity', old.id, null, 'OPP-' || old.number || ' · ' || old.title,
      jsonb_build_object('stage', old.stage, 'client', (select c.name from public.as_customers c where c.id = old.customer_id)));
    return null;
  end if;
  ref := 'OPP-' || new.number || ' · ' || new.title;
  if tg_op = 'INSERT' then
    insert into public.crm_opportunity_events (opportunity_id, kind, to_stage) values (new.id, 'created', new.stage);
    perform app.audit('created', 'opportunity', new.id, null, ref, jsonb_build_object('stage', new.stage));
  else
    if new.stage is distinct from old.stage then
      k := case when new.stage = 'won' then 'won' when new.stage = 'lost' then 'lost'
                when old.stage in ('won', 'lost') then 'reopened' else 'stage' end;
      insert into public.crm_opportunity_events (opportunity_id, kind, from_stage, to_stage, note, detail)
      values (new.id, k, old.stage, new.stage, new.outcome_note, jsonb_strip_nulls(jsonb_build_object('reason', new.outcome_reason)));
      -- Won or lost by someone else: the owner hears about it.
      if k in ('won', 'lost') then
        perform app.notify(new.owner_id, 'crm_opportunity', me || ' marked ' || ref || ' ' || app.opportunity_stage_label(new.stage),
          coalesce(replace(new.outcome_reason, '_', ' '), ''), '/crm/opportunities/' || new.id);
      end if;
    end if;
    if new.owner_id is distinct from old.owner_id then
      insert into public.crm_opportunity_events (opportunity_id, kind, detail)
      values (new.id, 'owner', jsonb_build_object('from', app.person_name(old.owner_id), 'to', app.person_name(new.owner_id)));
    end if;
    d := app.diff(to_jsonb(old), to_jsonb(new), array['title', 'category_id', 'source', 'stage', 'customer_id', 'site_id', 'contact_id',
      'prospect_name', 'owner_id', 'team_id', 'probability', 'expected_close', 'next_action', 'next_action_at', 'published_estimate',
      'outcome_reason', 'project_id', 'ticket_id']);
    if d <> '{}'::jsonb then
      perform app.audit('updated', 'opportunity', new.id, null, ref, d);
    end if;
  end if;
  -- Given to someone else: tell them.
  if new.owner_id is not null and new.owner_id is distinct from auth.uid() and new.stage not in ('won', 'lost')
     and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) then
    perform app.notify(new.owner_id, 'crm_opportunity', me || ' gave you an opportunity: ' || ref,
      coalesce((select c.name from public.as_customers c where c.id = new.customer_id), new.prospect_name, '') || ' · ' || app.opportunity_stage_label(new.stage),
      '/crm/opportunities/' || new.id);
  end if;
  return null;
end;
$$;
create trigger crm_opportunities_after after insert or update or delete on public.crm_opportunities
  for each row execute function app.crm_opportunity_after();

-- Pricing: tidy, approvals by discount.approve only, audited (never in notifications).
create or replace function app.crm_pricing_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then
    new.opportunity_id := old.opportunity_id;
    -- A changed discount needs approving again.
    if new.discount_pct is distinct from old.discount_pct and old.approval in ('approved', 'rejected') and new.approval = old.approval then
      new.approval := case when new.discount_pct > 0 then 'requested' else 'not_needed' end;
    end if;
  end if;
  if new.approval in ('approved', 'rejected') and (tg_op = 'INSERT' or new.approval is distinct from old.approval) then
    if not (app.is_service_role() or app.opportunity_pricing_can(new.opportunity_id, 'discount.approve', new.value)) then
      raise exception 'Only someone allowed to approve discounts can do that' using errcode = '42501';
    end if;
    new.approved_by := auth.uid();
    new.approved_at := now();
  elsif new.approval in ('not_needed', 'requested') then
    new.approved_by := null; new.approved_at := null;
  end if;
  return new;
end;
$$;
create trigger crm_opportunity_pricing_before before insert or update on public.crm_opportunity_pricing
  for each row execute function app.crm_pricing_before();

create or replace function app.audit_crm_pricing()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  o public.crm_opportunities;
  d jsonb;
begin
  select * into o from public.crm_opportunities where id = coalesce(new.opportunity_id, old.opportunity_id);
  if tg_op = 'DELETE' then
    if o.id is not null then
      perform app.audit('deleted', 'opportunity pricing', o.id, null, 'OPP-' || o.number || ' · ' || o.title, jsonb_build_object('value', old.value));
    end if;
    return null;
  end if;
  d := case when tg_op = 'INSERT' then jsonb_strip_nulls(jsonb_build_object('value', new.value, 'cost', new.cost, 'discount_pct', new.discount_pct, 'approval', new.approval))
            else app.diff(to_jsonb(old), to_jsonb(new), array['value', 'cost', 'discount_pct', 'approval']) end;
  if d <> '{}'::jsonb then
    perform app.audit(case when tg_op = 'INSERT' then 'created' else 'updated' end, 'opportunity pricing', o.id, null, 'OPP-' || o.number || ' · ' || o.title, d);
  end if;
  -- Asked to approve a discount: the approver of the category hears about it (not the amount).
  if new.approval = 'requested' and (tg_op = 'INSERT' or old.approval is distinct from 'requested') then
    perform app.notify(c.approver_id, 'crm_opportunity', coalesce(app.person_name(auth.uid()), 'Someone') || ' asks you to approve a discount: OPP-' || o.number,
      o.title, '/crm/opportunities/' || o.id)
      from public.crm_categories c where c.id = o.category_id and c.approver_id is not null;
  end if;
  return null;
end;
$$;
create trigger crm_opportunity_pricing_audit after insert or update or delete on public.crm_opportunity_pricing
  for each row execute function app.audit_crm_pricing();

-- ------------------------------------------------------------------ RLS
alter table public.crm_opportunities enable row level security;
create policy "opportunities: visible" on public.crm_opportunities for select to authenticated
  using (app.opportunity_visible(id, owner_id, team_id, category_id, customer_id, project_id, created_by));
create policy "opportunities: crm add" on public.crm_opportunities for insert to authenticated
  with check (app.can_edit_crm() and created_by = auth.uid());
create policy "opportunities: owner, team, grant or manager change" on public.crm_opportunities for update to authenticated
  using (app.opportunity_editable(id, owner_id, team_id, category_id, customer_id, project_id, created_by))
  with check (app.opportunity_editable(id, owner_id, team_id, category_id, customer_id, project_id, created_by));
create policy "opportunities: admins delete" on public.crm_opportunities for delete to authenticated using (app.is_admin());

alter table public.crm_opportunity_pricing enable row level security;
create policy "opportunity pricing: pricing.view" on public.crm_opportunity_pricing for select to authenticated
  using (app.opportunity_pricing_can(opportunity_id, 'pricing.view', value));
create policy "opportunity pricing: pricing.edit add" on public.crm_opportunity_pricing for insert to authenticated
  with check (app.can_edit_crm() and app.opportunity_pricing_can(opportunity_id, 'pricing.edit', value));
-- Changing needs pricing.edit — or discount.approve, to approve or reject (the trigger checks which).
create policy "opportunity pricing: pricing.edit or approver change" on public.crm_opportunity_pricing for update to authenticated
  using (app.opportunity_pricing_can(opportunity_id, 'pricing.edit', value) or app.opportunity_pricing_can(opportunity_id, 'discount.approve', value))
  with check (app.opportunity_pricing_can(opportunity_id, 'pricing.edit', value) or app.opportunity_pricing_can(opportunity_id, 'discount.approve', value));
create policy "opportunity pricing: pricing.edit remove" on public.crm_opportunity_pricing for delete to authenticated
  using (app.opportunity_pricing_can(opportunity_id, 'pricing.edit', value));

alter table public.crm_opportunity_events enable row level security;
create policy "opportunity events: visible" on public.crm_opportunity_events for select to authenticated
  using (app.opportunity_visible_id(opportunity_id));
-- Written only by the database (triggers and Convert).

-- ------------------------------------------------------------------ 6. Convert a won opportunity
-- Runs as the person: each record is made under its own rules (projects: managers; tickets: Aftersales).
-- The opportunity row is locked, and anything already made is never made again.
create or replace function public.crm_convert_opportunity(p_opp uuid, p_site jsonb default null, p_project jsonb default null,
  p_ticket jsonb default null)
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  o public.crm_opportunities;
  cu uuid;
  si uuid;
  ko uuid;
  pr uuid;
  tk uuid;
  made jsonb := '{}'::jsonb;
begin
  select * into o from public.crm_opportunities where id = p_opp for update;
  if not found then raise exception 'That opportunity doesn''t exist, or you can''t change it' using errcode = 'P0002'; end if;
  if o.stage <> 'won' then raise exception 'Only a won opportunity can be converted' using errcode = '22023'; end if;
  if p_site is null and p_project is null and p_ticket is null and o.customer_id is not null then
    raise exception 'Choose what to make' using errcode = '22023';
  end if;
  if p_site is not null and o.site_id is not null then raise exception 'It already has a site' using errcode = '23505'; end if;
  if p_project is not null and o.project_id is not null then raise exception 'It was already converted into a project' using errcode = '23505'; end if;
  if p_ticket is not null and o.ticket_id is not null then raise exception 'It was already converted into a ticket' using errcode = '23505'; end if;

  cu := o.customer_id; si := o.site_id; ko := o.contact_id;
  -- The client: from the prospect's details.
  if cu is null then
    select a.customer_id into cu from public.add_customer(o.prospect_name, 'company') a;
    if o.prospect_contact is not null or o.prospect_email is not null or o.prospect_phone is not null then
      begin
        insert into public.as_contacts (customer_id, name, email, phone)
        values (cu, coalesce(o.prospect_contact, o.prospect_name), o.prospect_email, o.prospect_phone) returning id into ko;
      exception when unique_violation then   -- that email belongs to a contact already: keep the person, not the email
        insert into public.as_contacts (customer_id, name, phone)
        values (cu, coalesce(o.prospect_contact, o.prospect_name), o.prospect_phone) returning id into ko;
      end;
    end if;
    made := made || jsonb_build_object('client', cu);
  end if;
  if p_site is not null then
    insert into public.as_sites (customer_id, name, address)
    values (cu, coalesce(nullif(btrim(p_site ->> 'name'), ''), o.title), nullif(btrim(p_site ->> 'address'), '')) returning id into si;
    made := made || jsonb_build_object('site', si);
  end if;
  if p_project is not null then
    insert into public.projects (name, code, client_id, start_date, created_by)
    values (coalesce(nullif(btrim(p_project ->> 'name'), ''), o.title), nullif(btrim(p_project ->> 'code'), ''),
            public.customer_client(cu), nullif(p_project ->> 'start_date', '')::date, auth.uid())
    returning id into pr;
    insert into public.groups (project_id, name, color, position) values
      (pr, 'Planning', '#6366f1', 1), (pr, 'In progress', '#f59e0b', 2), (pr, 'Done', '#22c55e', 3);
    if si is not null then update public.as_sites set project_id = pr where id = si and project_id is null; end if;
    made := made || jsonb_build_object('project', pr);
  end if;
  if p_ticket is not null then
    insert into public.as_tickets (subject, customer_id, site_id, contact_id, created_by)
    values (coalesce(nullif(btrim(p_ticket ->> 'subject'), ''), o.title), cu, si, ko, auth.uid()) returning id into tk;
    made := made || jsonb_build_object('ticket', tk);
  end if;

  perform set_config('app.crm_convert', 'on', true);
  update public.crm_opportunities
     set customer_id = cu, site_id = si, contact_id = ko,
         project_id = coalesce(pr, project_id), ticket_id = coalesce(tk, ticket_id),
         converted_at = coalesce(converted_at, now()), converted_by = coalesce(converted_by, auth.uid())
   where id = o.id;
  perform set_config('app.crm_convert', '', true);
  insert into public.crm_opportunity_events (opportunity_id, kind, detail) values (o.id, 'converted', made);
  return jsonb_build_object('customer_id', cu, 'site_id', si, 'project_id', coalesce(pr, o.project_id), 'ticket_id', coalesce(tk, o.ticket_id), 'made', made);
end;
$$;
revoke all on function public.crm_convert_opportunity(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.crm_convert_opportunity(uuid, jsonb, jsonb, jsonb) to authenticated;

-- Events are written by the database (triggers); Convert, which runs as the person, adds its own.
create policy "opportunity events: converted by an editor" on public.crm_opportunity_events for insert to authenticated
  with check (kind = 'converted' and created_by = auth.uid()
              and exists (select 1 from public.crm_opportunities o where o.id = opportunity_id and o.converted_at is not null
                          and app.opportunity_editable(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by)));

-- ------------------------------------------------------------------ Discount approvals waiting for me
create or replace function public.crm_discount_requests()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select p.opportunity_id from public.crm_opportunity_pricing p
  where p.approval = 'requested' and app.opportunity_pricing_can(p.opportunity_id, 'discount.approve', p.value)
$$;
revoke all on function public.crm_discount_requests() from public, anon;
grant execute on function public.crm_discount_requests() to authenticated;

-- ------------------------------------------------------------------ What may I do with these? (for the screens)
-- The screens ask, the database still decides every change. Pricing rights use the opportunity's value.
create or replace function public.crm_opportunity_rights(p_ids uuid[])
returns table (id uuid, edit boolean, pricing_view boolean, pricing_edit boolean, approve boolean, export boolean)
language sql stable security definer set search_path = '' as $$
  select o.id,
         app.opportunity_editable(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by),
         app.opportunity_pricing_can(o.id, 'pricing.view', app.opportunity_value(o.id)),
         app.can_edit_crm() and app.opportunity_pricing_can(o.id, 'pricing.edit', app.opportunity_value(o.id)),
         app.opportunity_pricing_can(o.id, 'discount.approve', app.opportunity_value(o.id)),
         app.is_admin() or app.can('opportunity.export', app.opportunity_ctx(o.id, o.category_id, o.team_id, o.customer_id, o.project_id, app.opportunity_value(o.id)))
    from public.crm_opportunities o
   where o.id = any (coalesce(p_ids, '{}'))
     and app.opportunity_visible(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by)
$$;
revoke all on function public.crm_opportunity_rights(uuid[]) from public, anon;
grant execute on function public.crm_opportunity_rights(uuid[]) to authenticated;

-- May I add pricing to a new opportunity in this category / team / client (no value yet)? And export at all?
create or replace function public.crm_pipeline_rights()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'crm', app.has_crm(),
    'add', app.can_edit_crm(),
    'admin', app.is_admin(),
    'export', app.is_admin() or exists (
      select 1 from public.access_grants g
       where g.permission = 'opportunity.export' and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
         and (g.user_id = auth.uid() or app.in_access_team(g.team_id))),
    'pricing', app.is_admin() or exists (
      select 1 from public.access_grants g
       where g.permission = 'pricing.view' and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
         and (g.scope_type <> 'module' or g.scope_id = 'opportunities')
         and (g.user_id = auth.uid() or app.in_access_team(g.team_id))))
$$;
revoke all on function public.crm_pipeline_rights() from public, anon;
grant execute on function public.crm_pipeline_rights() to authenticated;

-- ------------------------------------------------------------------ 8. Export (audited)
-- The opportunities (of those asked) this person may export: visible, and administrator or an
-- opportunity.export grant covering each. Every export is written to the audit log.
create or replace function public.crm_opportunity_export(p_ids uuid[], p_pricing boolean default false)
returns setof uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  ok uuid[];
begin
  if not app.has_crm() then raise exception 'You don''t have CRM' using errcode = '42501'; end if;
  select coalesce(array_agg(o.id), '{}') into ok from public.crm_opportunities o
   where o.id = any (coalesce(p_ids, '{}'))
     and app.opportunity_visible(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by)
     and (app.is_admin() or app.can('opportunity.export', app.opportunity_ctx(o.id, o.category_id, o.team_id, o.customer_id, o.project_id, app.opportunity_value(o.id))));
  if cardinality(ok) = 0 then
    raise exception 'You can''t export these opportunities' using errcode = '42501';
  end if;
  perform app.audit('exported', 'opportunity export', null, null, cardinality(ok) || ' opportunities',
    jsonb_build_object('count', cardinality(ok), 'asked', cardinality(p_ids), 'pricing', coalesce(p_pricing, false), 'ids', to_jsonb(ok)));
  return query select unnest(ok);
end;
$$;
revoke all on function public.crm_opportunity_export(uuid[], boolean) from public, anon;
grant execute on function public.crm_opportunity_export(uuid[], boolean) to authenticated;

-- ------------------------------------------------------------------ 7. Client timeline: + opportunities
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
    union all
    -- Opportunities this person may see (their own rules); never the internal value.
    select o.created_at, 'opportunity', o.id::text, 'OPP-' || o.number || ' · ' || o.title,
           concat_ws(' · ', app.opportunity_stage_label(o.stage), (select c.name from public.crm_categories c where c.id = o.category_id)),
           '/crm/opportunities/' || o.id, app.person_name(o.owner_id), o.next_action_at, o.stage in ('won', 'lost')
      from public.crm_opportunities o where o.customer_id = p_customer
  )
  select * from items i
   where exists (select 1 from cust) and (p_before is null or i.at < p_before)
   order by i.at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;
revoke all on function public.crm_timeline(uuid, timestamptz, integer) from public, anon;
grant execute on function public.crm_timeline(uuid, timestamptz, integer) to authenticated;

-- ------------------------------------------------------------------ 7. Search: + opportunities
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

-- ------------------------------------------------------------------ Grants
grant select, insert, update, delete on public.crm_opportunities to authenticated;
grant select, insert, update, delete on public.crm_opportunity_pricing to authenticated;
grant select, insert on public.crm_opportunity_events to authenticated;
grant usage on sequence public.crm_opportunity_number_seq to authenticated;
grant all on public.crm_opportunities, public.crm_opportunity_pricing, public.crm_opportunity_events to service_role;
grant usage on sequence public.crm_opportunity_number_seq to service_role;
