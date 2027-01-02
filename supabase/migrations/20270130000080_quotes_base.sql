-- =====================================================================
-- 0080 · Quotes, step 1: the quote, its revisions and the builder (Prompt 25A)
--   1. Permissions: quote.edit, quote.approve, quote.send, quote.export and cost.view; "All quotes" (module
--      scope). Customer prices use the existing pricing.view / pricing.edit; cost, margin and supplier need
--      the new cost.view. Administrators: everything.
--   2. quotes (QUO-1001): always for an opportunity, and seen by exactly the people who see that opportunity.
--      Tender-only / external accounts have no CRM, so none.
--   3. quote_revisions (rev A, B, C…): a locked revision never changes again. "New revision" locks the
--      current one and copies it. Only one draft revision per quote.
--   4. Options (base / alternative / optional add-on) → sections → lines (what the customer reads: the work,
--      quantity, unit, VAT code). The money is kept apart, each in its own table:
--        quote_line_prices — customer price and discount (pricing.view to see, pricing.edit to change)
--        quote_line_costs  — cost and supplier (cost.view to see and change)
--   5. VAT rates (18% standard; 7%, 5%, 0%, exempt, reverse charge per line — to be confirmed by the
--      accountant) and approval thresholds (provisional: discount over 10%, margin under 20%, value over
--      €50,000 excl. VAT). One totals function, so every screen shows the same figures.
--   6. Payment milestones (percentages) and the attachments table (files come with 25B).
--   7. Every change goes through a function that checks who may do it; history (events) and the audit log.
--   8. Search finds quotes (QUO-1001, the title, the client) — never a price.
--   Nothing is sent to anyone yet: no PDF, email, portal or acceptance (25B / 25C).
-- Rollback (tested): supabase/rollbacks/20270130000080_quotes_base.sql
-- =====================================================================

-- ------------------------------------------------------------------ 1. Permissions
create or replace function app.access_permissions()
returns text[] language sql immutable set search_path = '' as $$
  select array['tender.view', 'tender.create', 'tender.edit', 'tender.approve', 'tender.delete', 'tender.export', 'tender.download',
               'pricing.view', 'pricing.edit', 'discount.approve',
               'tender.assign', 'tender.accept_reject', 'tender.submit', 'tender.outcome',
               'opportunity.view', 'opportunity.edit', 'opportunity.export',
               'quote.edit', 'quote.approve', 'quote.send', 'quote.export', 'cost.view']
$$;

alter table public.access_requests drop constraint access_requests_permissions_check;
alter table public.access_requests add constraint access_requests_permissions_check
  check (cardinality(permissions) between 1 and 22 and permissions <@ app.access_permissions());

create or replace function app.access_check_scope(p_type text, p_id text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_type = 'module' and p_id not in ('tenders', 'opportunities', 'quotes') then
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

-- ------------------------------------------------------------------ 5. VAT rates and thresholds (set up first: lines refer to them)
create table public.vat_rates (
  code     text primary key check (code ~ '^[A-Z0-9]{1,8}$'),
  label    text not null check (char_length(btrim(label)) between 1 and 60),
  rate     numeric(5, 2) not null check (rate between 0 and 100),
  kind     text not null check (kind in ('standard', 'reduced', 'zero', 'exempt', 'reverse_charge')),
  position integer not null default 0,
  active   boolean not null default true,
  constraint vat_rates_no_tax check (kind not in ('zero', 'exempt', 'reverse_charge') or rate = 0)
);
insert into public.vat_rates (code, label, rate, kind, position) values
  ('S18', 'Standard 18%', 18, 'standard', 1),
  ('R7', 'Reduced 7%', 7, 'reduced', 2),
  ('R5', 'Reduced 5%', 5, 'reduced', 3),
  ('Z0', 'Zero-rated 0%', 0, 'zero', 4),
  ('EX', 'Exempt', 0, 'exempt', 5),
  ('RC', 'Reverse charge', 0, 'reverse_charge', 6);

-- One default row (category null) and, if wanted, one per work category. Provisional values.
create table public.quote_thresholds (
  id                   uuid primary key default gen_random_uuid(),
  category_id          text references public.crm_categories (id) on delete cascade,
  max_discount_pct     numeric(5, 2) not null default 10 check (max_discount_pct between 0 and 100),
  min_margin_pct       numeric(5, 2) not null default 20 check (min_margin_pct between -100 and 100),
  approval_above_value numeric(14, 2) not null default 50000 check (approval_above_value >= 0),
  updated_by           uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_at           timestamptz not null default now()
);
create unique index quote_thresholds_one_per_category on public.quote_thresholds (coalesce(category_id, '*'));
insert into public.quote_thresholds (category_id) values (null);

-- ------------------------------------------------------------------ 2. Quotes
create sequence public.quote_number_seq start 1001;

create table public.quotes (
  id                  uuid primary key default gen_random_uuid(),
  number              integer not null unique default nextval('public.quote_number_seq'),
  title               text not null check (char_length(btrim(title)) between 1 and 200),
  opportunity_id      uuid not null references public.crm_opportunities (id) on delete restrict,
  tender_id           uuid references public.tenders (id) on delete set null,
  ticket_id           uuid references public.as_tickets (id) on delete set null,
  customer_id         uuid references public.as_customers (id) on delete set null,
  site_id             uuid references public.as_sites (id) on delete set null,
  contact_id          uuid references public.as_contacts (id) on delete set null,
  owner_id            uuid references public.profiles (id) on delete set null,
  -- 25A: draft or withdrawn. Sending, approval and the customer's answer come with 25B / 25C.
  status              text not null default 'draft' check (status in ('draft', 'withdrawn')),
  current_revision_id uuid,
  created_by          uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
alter sequence public.quote_number_seq owned by public.quotes.number;
create index quotes_opportunity on public.quotes (opportunity_id);
create index quotes_customer on public.quotes (customer_id);
create index quotes_owner on public.quotes (owner_id) where status = 'draft';

-- ------------------------------------------------------------------ 3. Revisions
create table public.quote_revisions (
  id               uuid primary key default gen_random_uuid(),
  quote_id         uuid not null references public.quotes (id) on delete cascade,
  seq              integer not null check (seq >= 1),
  rev              text not null check (rev ~ '^[A-Z]{1,3}$'),
  status           text not null default 'draft' check (status in ('draft', 'superseded')),
  valid_until      date,
  price_display    text not null default 'by_section' check (price_display in ('lump_sum', 'by_section', 'itemised')),
  intro            text check (char_length(intro) <= 4000),
  scope            text check (char_length(scope) <= 8000),
  terms            text check (char_length(terms) <= 12000),
  exclusions       text check (char_length(exclusions) <= 8000),
  assumptions      text check (char_length(assumptions) <= 8000),
  payment_terms    text check (char_length(payment_terms) <= 4000),
  deposit_pct      numeric(5, 2) check (deposit_pct between 0 and 100),
  default_vat_code text not null default 'S18' references public.vat_rates (code),
  note             text check (char_length(note) <= 500),     -- why this revision was made
  version          integer not null default 1,                -- for "someone else changed it"
  frozen_at        timestamptz,
  frozen_by        uuid references public.profiles (id) on delete set null,
  created_by       uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_by       uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_at       timestamptz not null default now(),
  unique (quote_id, seq),
  constraint quote_revisions_locked check ((status = 'draft') = (frozen_at is null))
);
create unique index quote_revisions_one_draft on public.quote_revisions (quote_id) where status = 'draft';
alter table public.quotes add constraint quotes_current_revision
  foreign key (current_revision_id) references public.quote_revisions (id) on delete set null deferrable initially deferred;

-- ------------------------------------------------------------------ 4. Options, sections, lines and the money
create table public.quote_options (
  id          uuid primary key,
  quote_id    uuid not null references public.quotes (id) on delete cascade,
  revision_id uuid not null references public.quote_revisions (id) on delete cascade,
  label       text not null check (char_length(btrim(label)) between 1 and 120),
  kind        text not null check (kind in ('base', 'alternative', 'optional')),
  position    integer not null default 0
);
create index quote_options_revision on public.quote_options (revision_id, position);
create unique index quote_options_one_base on public.quote_options (revision_id) where kind = 'base';

create table public.quote_sections (
  id          uuid primary key,
  quote_id    uuid not null references public.quotes (id) on delete cascade,
  revision_id uuid not null references public.quote_revisions (id) on delete cascade,
  option_id   uuid not null references public.quote_options (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 200),
  description text check (char_length(description) <= 4000),
  position    integer not null default 0
);
create index quote_sections_revision on public.quote_sections (revision_id, option_id, position);

create table public.quote_lines (
  id          uuid primary key,
  quote_id    uuid not null references public.quotes (id) on delete cascade,
  revision_id uuid not null references public.quote_revisions (id) on delete cascade,
  section_id  uuid not null references public.quote_sections (id) on delete cascade,
  position    integer not null default 0,
  kind        text not null default 'material'
              check (kind in ('labour', 'material', 'subcontract', 'equipment', 'provisional_sum', 'note')),
  product_id  uuid references public.products (id) on delete set null,
  description text not null default '' check (char_length(description) <= 2000),
  qty         numeric(12, 3) check (qty >= 0),
  unit        text check (char_length(unit) <= 20),
  vat_code    text references public.vat_rates (code),
  show_in_pdf boolean not null default true
);
create index quote_lines_section on public.quote_lines (section_id, position);
create index quote_lines_revision on public.quote_lines (revision_id);

-- The customer's price (euro, excluding VAT). pricing.view only.
create table public.quote_line_prices (
  line_id      uuid primary key references public.quote_lines (id) on delete cascade,
  quote_id     uuid not null references public.quotes (id) on delete cascade,
  revision_id  uuid not null references public.quote_revisions (id) on delete cascade,
  unit_sell    numeric(14, 2) check (unit_sell >= 0),
  discount_pct numeric(5, 2) not null default 0 check (discount_pct between 0 and 100)
);
create index quote_line_prices_revision on public.quote_line_prices (revision_id);

-- Orion's cost. cost.view only.
create table public.quote_line_costs (
  line_id     uuid primary key references public.quote_lines (id) on delete cascade,
  quote_id    uuid not null references public.quotes (id) on delete cascade,
  revision_id uuid not null references public.quote_revisions (id) on delete cascade,
  unit_cost   numeric(14, 2) check (unit_cost >= 0),
  supplier    text check (char_length(supplier) <= 160),
  cost_note   text check (char_length(cost_note) <= 500)
);
create index quote_line_costs_revision on public.quote_line_costs (revision_id);

-- ------------------------------------------------------------------ 6. Milestones and attachments
-- Percentages of the total (the amounts are worked out for people who may see prices).
create table public.quote_milestones (
  id          uuid primary key,
  quote_id    uuid not null references public.quotes (id) on delete cascade,
  revision_id uuid not null references public.quote_revisions (id) on delete cascade,
  position    integer not null default 0,
  label       text not null check (char_length(btrim(label)) between 1 and 160),
  pct         numeric(5, 2) not null check (pct > 0 and pct <= 100),
  trigger     text not null default 'manual' check (trigger in ('on_acceptance', 'on_start', 'on_completion', 'on_date', 'manual')),
  due_date    date,
  constraint quote_milestones_date check (trigger <> 'on_date' or due_date is not null)
);
create index quote_milestones_revision on public.quote_milestones (revision_id, position);

-- Drawings, specs and datasheets sent with a revision. The files and the upload come with 25B.
create table public.quote_attachments (
  id              uuid primary key default gen_random_uuid(),
  quote_id        uuid not null references public.quotes (id) on delete cascade,
  revision_id     uuid not null references public.quote_revisions (id) on delete cascade,
  storage_path    text not null check (char_length(storage_path) between 1 and 500),
  name            text not null check (char_length(btrim(name)) between 1 and 200),
  kind            text not null default 'other' check (kind in ('drawing', 'spec', 'datasheet', 'other')),
  size_bytes      bigint check (size_bytes >= 0),
  include_in_pack boolean not null default true,
  created_by      uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);
create index quote_attachments_revision on public.quote_attachments (revision_id);

-- ------------------------------------------------------------------ 7. History
create table public.quote_events (
  id          uuid primary key default gen_random_uuid(),
  quote_id    uuid not null references public.quotes (id) on delete cascade,
  revision_id uuid references public.quote_revisions (id) on delete set null,
  kind        text not null check (kind in ('created', 'revision', 'edited', 'withdrawn', 'reopened', 'owner')),
  note        text check (char_length(note) <= 1000),
  detail      jsonb not null default '{}'::jsonb,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index quote_events_quote on public.quote_events (quote_id, created_at);

-- ------------------------------------------------------------------ Who may do what
-- A quote is seen by exactly the people who see its opportunity.
create or replace function app.quote_visible(p_quote uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select app.opportunity_visible_id(q.opportunity_id) from public.quotes q where q.id = p_quote), false)
$$;

-- A permission on a quote: within a grant for its opportunity ("All opportunities", its category, team,
-- client or project) or for quotes ("All quotes" and the same scopes). The value limit is checked against
-- the opportunity's value. Administrators always. The quote itself must be visible.
create or replace function app.quote_can(p_quote uuid, p_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select app.opportunity_visible(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by)
       and (app.is_admin()
            or app.can(p_permission, app.opportunity_ctx(o.id, o.category_id, o.team_id, o.customer_id, o.project_id, app.opportunity_value(o.id)))
            or app.can(p_permission, app.opportunity_ctx(o.id, o.category_id, o.team_id, o.customer_id, o.project_id, app.opportunity_value(o.id))
                                     || jsonb_build_object('module', 'quotes')))
      from public.quotes q join public.crm_opportunities o on o.id = q.opportunity_id
     where q.id = p_quote), false)
$$;

-- May change the quote (its drafts): CRM agents and managers who may change the opportunity, the quote's
-- owner or creator, or a quote.edit grant.
create or replace function app.quote_editable(p_quote uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select app.can_edit_crm()
       and app.opportunity_visible(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by)
       and (q.owner_id = auth.uid() or q.created_by = auth.uid()
            or app.opportunity_editable(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by)
            or app.quote_can(q.id, 'quote.edit'))
      from public.quotes q join public.crm_opportunities o on o.id = q.opportunity_id
     where q.id = p_quote), false)
$$;

-- A new quote on this opportunity: the same people, before the quote exists.
create or replace function app.quote_can_add(p_opp uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select app.can_edit_crm()
       and app.opportunity_visible(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by)
       and (app.opportunity_editable(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by)
            or app.is_admin()
            or app.can('quote.edit', app.opportunity_ctx(o.id, o.category_id, o.team_id, o.customer_id, o.project_id, app.opportunity_value(o.id)))
            or app.can('quote.edit', app.opportunity_ctx(o.id, o.category_id, o.team_id, o.customer_id, o.project_id, app.opportunity_value(o.id))
                                     || jsonb_build_object('module', 'quotes')))
      from public.crm_opportunities o where o.id = p_opp), false)
$$;

-- A1, B, … Z, AA, AB …
create or replace function app.quote_rev_letter(p_seq integer)
returns text language sql immutable set search_path = '' as $$
  select case when p_seq <= 26 then chr(64 + p_seq)
              else chr(64 + ((p_seq - 1) / 26)) || chr(65 + ((p_seq - 1) % 26)) end
$$;

create or replace function app.quote_ref(p_number integer)
returns text language sql immutable set search_path = '' as $$ select 'QUO-' || p_number $$;

create or replace function app.quote_revision_frozen(p_rev uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select r.frozen_at is not null from public.quote_revisions r where r.id = p_rev), false)
$$;

-- ------------------------------------------------------------------ Locked is locked (also for direct SQL)
create or replace function app.quote_revision_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.frozen_at is not null then
      raise exception 'Revision % is locked — it can''t be deleted', old.rev using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if old.frozen_at is not null then
      raise exception 'Revision % is locked — make a new revision to change it', old.rev using errcode = '42501';
    end if;
    new.quote_id := old.quote_id; new.seq := old.seq; new.rev := old.rev;
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;
create trigger quote_revisions_before before insert or update or delete on public.quote_revisions
  for each row execute function app.quote_revision_before();

create or replace function app.quote_child_before()
returns trigger language plpgsql set search_path = '' as $$
declare
  rev uuid := case when tg_op = 'DELETE' then old.revision_id else new.revision_id end;
begin
  -- Deleting the whole quote (cascade) is allowed only where nothing is locked, see quotes_before.
  if coalesce(current_setting('app.quote_cascade', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if app.quote_revision_frozen(rev) or (tg_op = 'UPDATE' and app.quote_revision_frozen(old.revision_id)) then
    raise exception 'This revision is locked — make a new revision to change it' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.revision_id is distinct from old.revision_id or new.quote_id is distinct from old.quote_id) then
    raise exception 'A line can''t move to another quote or revision' using errcode = '22023';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger quote_options_before before insert or update or delete on public.quote_options for each row execute function app.quote_child_before();
create trigger quote_sections_before before insert or update or delete on public.quote_sections for each row execute function app.quote_child_before();
create trigger quote_lines_before before insert or update or delete on public.quote_lines for each row execute function app.quote_child_before();
create trigger quote_line_prices_before before insert or update or delete on public.quote_line_prices for each row execute function app.quote_child_before();
create trigger quote_line_costs_before before insert or update or delete on public.quote_line_costs for each row execute function app.quote_child_before();
create trigger quote_milestones_before before insert or update or delete on public.quote_milestones for each row execute function app.quote_child_before();
create trigger quote_attachments_before before insert or update or delete on public.quote_attachments for each row execute function app.quote_child_before();

create or replace function app.quotes_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.quote_revisions r where r.quote_id = old.id and r.frozen_at is not null) then
      raise exception 'QUO-% has a locked revision — withdraw it instead', old.number using errcode = '42501';
    end if;
    perform set_config('app.quote_cascade', 'on', true);
    return old;
  end if;
  new.updated_at := now();
  new.title := btrim(new.title);
  if tg_op = 'UPDATE' then
    new.number := old.number; new.opportunity_id := old.opportunity_id;
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
create trigger quotes_before before insert or update or delete on public.quotes
  for each row execute function app.quotes_before();

-- ------------------------------------------------------------------ Totals (one function for every screen)
-- For each option of a revision: the customer price excl. VAT, VAT by rate, the total incl. VAT, the cost
-- and how many lines have a price / a cost. Line = round(qty × unit price × (1 − discount), 2); VAT per
-- rate on the option's total at that rate, rounded to the cent. Internal: no permission check here.
create or replace function app.quote_option_totals(p_rev uuid)
returns table (option_id uuid, label text, kind text, pos integer, sell_excl numeric, vat jsonb, vat_total numeric,
               sell_incl numeric, cost numeric, priced_lines integer, costed_lines integer, lines integer, max_discount numeric)
language sql stable security definer set search_path = '' as $$
  with l as (
    select o.id as option_id, ln.id, ln.kind, coalesce(ln.vat_code, r.default_vat_code) as vat_code,
           case when ln.kind = 'note' or ln.qty is null or p.unit_sell is null then null
                else round(ln.qty * p.unit_sell * (1 - coalesce(p.discount_pct, 0) / 100), 2) end as sell,
           case when ln.kind = 'note' or ln.qty is null or c.unit_cost is null then null
                else round(ln.qty * c.unit_cost, 2) end as cost,
           coalesce(p.discount_pct, 0) as discount
      from public.quote_revisions r
      join public.quote_options o on o.revision_id = r.id
      join public.quote_sections s on s.option_id = o.id
      join public.quote_lines ln on ln.section_id = s.id
      left join public.quote_line_prices p on p.line_id = ln.id
      left join public.quote_line_costs c on c.line_id = ln.id
     where r.id = p_rev
  ),
  by_rate as (
    select l.option_id, l.vat_code, v.rate, v.kind, sum(l.sell) as base,
           case when v.kind in ('standard', 'reduced') then round(sum(l.sell) * v.rate / 100, 2) else 0 end as vat
      from l join public.vat_rates v on v.code = l.vat_code
     where l.sell is not null
     group by l.option_id, l.vat_code, v.rate, v.kind, v.position
  ),
  agg as (
    select l.option_id, coalesce(sum(l.sell), 0) as sell_excl, sum(l.cost) as cost,
           count(l.sell)::int as priced, count(l.cost)::int as costed,
           count(*) filter (where l.kind <> 'note')::int as lines, coalesce(max(l.discount), 0) as max_discount
      from l group by l.option_id
  )
  select o.id, o.label, o.kind, o.position,
         coalesce(a.sell_excl, 0),
         coalesce((select jsonb_agg(jsonb_build_object('code', b.vat_code, 'rate', b.rate, 'kind', b.kind, 'base', b.base, 'vat', b.vat) order by b.rate desc, b.vat_code)
                     from by_rate b where b.option_id = o.id), '[]'::jsonb),
         coalesce((select sum(b.vat) from by_rate b where b.option_id = o.id), 0),
         coalesce(a.sell_excl, 0) + coalesce((select sum(b.vat) from by_rate b where b.option_id = o.id), 0),
         a.cost, coalesce(a.priced, 0), coalesce(a.costed, 0), coalesce(a.lines, 0), coalesce(a.max_discount, 0)
    from public.quote_options o
    left join agg a on a.option_id = o.id
   where o.revision_id = p_rev
   order by case o.kind when 'base' then 0 when 'alternative' then 1 else 2 end, o.position
$$;
revoke all on function app.quote_option_totals(uuid) from public, anon, authenticated;

-- The totals this person may see: prices only with pricing.view, cost and margin only with cost.view.
create or replace function public.quote_totals(p_revision uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q uuid;
  see_price boolean;
  see_cost boolean;
begin
  select r.quote_id into q from public.quote_revisions r where r.id = p_revision;
  if q is null or not app.quote_visible(q) then return null; end if;
  see_price := app.quote_can(q, 'pricing.view');
  see_cost := app.quote_can(q, 'cost.view');
  return jsonb_build_object(
    'pricing', see_price, 'cost', see_cost,
    'options', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.option_id, 'label', t.label, 'kind', t.kind, 'lines', t.lines,
        'priced_lines', case when see_price then t.priced_lines end,
        'sell_excl', case when see_price then t.sell_excl end,
        'vat', case when see_price then t.vat end,
        'vat_total', case when see_price then t.vat_total end,
        'sell_incl', case when see_price then t.sell_incl end,
        'max_discount', case when see_price then t.max_discount end,
        'costed_lines', case when see_cost then t.costed_lines end,
        'cost', case when see_cost then t.cost end,
        'margin', case when see_cost and see_price and t.cost is not null then t.sell_excl - t.cost end,
        'margin_pct', case when see_cost and see_price and t.cost is not null and t.sell_excl > 0
                           then round((t.sell_excl - t.cost) / t.sell_excl * 100, 1) end))
      from app.quote_option_totals(p_revision) t), '[]'::jsonb));
end;
$$;
revoke all on function public.quote_totals(uuid) from public, anon;
grant execute on function public.quote_totals(uuid) to authenticated;

-- For lists and pages: what this person may do with each quote, and its current base total if they may
-- see prices.
create or replace function public.quote_summaries(p_ids uuid[])
returns table (id uuid, edit boolean, pricing_view boolean, pricing_edit boolean, cost_view boolean, sell_excl numeric, sell_incl numeric)
language sql stable security definer set search_path = '' as $$
  select q.id,
         app.quote_editable(q.id) and q.status = 'draft',
         app.quote_can(q.id, 'pricing.view'),
         app.quote_editable(q.id) and q.status = 'draft' and app.quote_can(q.id, 'pricing.edit'),
         app.quote_can(q.id, 'cost.view'),
         case when app.quote_can(q.id, 'pricing.view') then t.sell_excl end,
         case when app.quote_can(q.id, 'pricing.view') then t.sell_incl end
    from public.quotes q
    left join lateral (select x.sell_excl, x.sell_incl from app.quote_option_totals(q.current_revision_id) x where x.kind = 'base' limit 1) t on true
   where q.id = any (coalesce(p_ids, '{}')) and app.quote_visible(q.id)
$$;
revoke all on function public.quote_summaries(uuid[]) from public, anon;
grant execute on function public.quote_summaries(uuid[]) to authenticated;

-- ------------------------------------------------------------------ Start a quote
-- The first revision (A), a Base option and one section, ready for lines.
create or replace function app.quote_start(p_quote uuid, p_title text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  r uuid := gen_random_uuid();
  o uuid := gen_random_uuid();
begin
  insert into public.quote_revisions (id, quote_id, seq, rev, valid_until) values (r, p_quote, 1, 'A', (now() at time zone 'Europe/Malta')::date + 30);
  insert into public.quote_options (id, quote_id, revision_id, label, kind, position) values (o, p_quote, r, 'Base', 'base', 0);
  insert into public.quote_sections (id, quote_id, revision_id, option_id, title, position) values (gen_random_uuid(), p_quote, r, o, 'Works', 0);
  update public.quotes set current_revision_id = r where id = p_quote;
end;
$$;
revoke all on function app.quote_start(uuid, text) from public, anon, authenticated;

create or replace function public.quote_create(p_opportunity uuid, p_title text default null, p_tender uuid default null, p_ticket uuid default null)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  o public.crm_opportunities;
  q uuid := gen_random_uuid();
  n integer;
  t text;
begin
  select * into o from public.crm_opportunities where id = p_opportunity;
  if o.id is null or not app.opportunity_visible_id(o.id) then
    raise exception 'That opportunity doesn''t exist' using errcode = 'P0002';
  end if;
  if not app.quote_can_add(o.id) then
    raise exception 'You can''t add a quote to this opportunity' using errcode = '42501';
  end if;
  if o.stage in ('won', 'lost') then
    raise exception 'OPP-% is closed — reopen it to quote', o.number using errcode = '22023';
  end if;
  if p_tender is not null and not exists (select 1 from public.tenders x where x.id = p_tender and x.opportunity_id = o.id) then
    raise exception 'That tender isn''t this opportunity''s' using errcode = '22023';
  end if;
  if p_ticket is not null and not exists (select 1 from public.as_tickets x where x.id = p_ticket and x.customer_id is not distinct from o.customer_id) then
    raise exception 'That ticket isn''t for this client' using errcode = '22023';
  end if;
  t := coalesce(nullif(btrim(p_title), ''), o.title);
  insert into public.quotes (id, title, opportunity_id, tender_id, ticket_id, customer_id, site_id, contact_id, owner_id, created_by)
  values (q, left(t, 200), o.id, p_tender, p_ticket, o.customer_id, o.site_id, o.contact_id, auth.uid(), auth.uid())
  returning number into n;
  perform app.quote_start(q, t);
  insert into public.quote_events (quote_id, revision_id, kind, detail)
    select q, current_revision_id, 'created', jsonb_build_object('opportunity', 'OPP-' || o.number) from public.quotes where id = q;
  perform app.audit('created', 'quote', q, null, app.quote_ref(n) || ' · ' || t, jsonb_build_object('opportunity', 'OPP-' || o.number));
  return q;
end;
$$;
revoke all on function public.quote_create(uuid, text, uuid, uuid) from public, anon;
grant execute on function public.quote_create(uuid, text, uuid, uuid) to authenticated;

-- From a client (or one of its sites / a ticket) with no opportunity yet: make the opportunity (stage
-- Quote) first, so the pipeline stays complete.
create or replace function public.quote_create_for_client(p_customer uuid, p_title text, p_site uuid default null,
  p_contact uuid default null, p_category text default null, p_ticket uuid default null)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  opp uuid := gen_random_uuid();
begin
  if not app.can_edit_crm() then
    raise exception 'You can''t add quotes' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_title, '')), '') is null then
    raise exception 'Write what the quote is for' using errcode = '22023';
  end if;
  if not exists (select 1 from public.as_customers c where c.id = p_customer and c.merged_into_id is null) then
    raise exception 'That client doesn''t exist' using errcode = 'P0002';
  end if;
  if p_site is not null and not exists (select 1 from public.as_sites s where s.id = p_site and s.customer_id = p_customer) then
    raise exception 'That site isn''t this client''s' using errcode = '22023';
  end if;
  if p_contact is not null and not exists (select 1 from public.as_contacts k where k.id = p_contact and k.customer_id = p_customer) then
    raise exception 'That contact isn''t this client''s' using errcode = '22023';
  end if;
  if p_category is not null and not exists (select 1 from public.crm_categories c where c.id = p_category and c.archived_at is null) then
    raise exception 'That work category doesn''t exist' using errcode = '22023';
  end if;
  insert into public.crm_opportunities (id, title, category_id, customer_id, site_id, contact_id, owner_id, stage, probability, created_by)
  values (opp, left(btrim(p_title), 200), p_category, p_customer, p_site, p_contact, auth.uid(), 'quote', app.opportunity_default_probability('quote'), auth.uid());
  return public.quote_create(opp, p_title, null, p_ticket);
end;
$$;
revoke all on function public.quote_create_for_client(uuid, text, uuid, uuid, text, uuid) from public, anon;
grant execute on function public.quote_create_for_client(uuid, text, uuid, uuid, text, uuid) to authenticated;

-- ------------------------------------------------------------------ Save the draft (the builder)
-- One call saves what the builder shows. Each list given (options, sections, lines, milestones) is the
-- whole list: rows left out are removed. A line's price keys need pricing.edit, its cost keys cost.view —
-- leave them out and the money stays as it is. p_version must be the version the builder loaded
-- (someone else saving first means "reload"). Returns the new version.
create or replace function public.quote_save(p_revision uuid, p_version integer, p_doc jsonb)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  r public.quote_revisions;
  q public.quotes;
  can_price boolean;
  can_cost boolean;
  x jsonb;
  ids uuid[];
  nv integer;
  priced integer := 0;
  costed integer := 0;
begin
  select * into r from public.quote_revisions where id = p_revision for update;
  if r.id is null or not app.quote_visible(r.quote_id) then
    raise exception 'That quote doesn''t exist' using errcode = 'P0002';
  end if;
  select * into q from public.quotes where id = r.quote_id;
  if not app.quote_editable(q.id) then
    raise exception 'You can''t change this quote' using errcode = '42501';
  end if;
  if q.status <> 'draft' then
    raise exception 'QUO-% is withdrawn — reopen it to change it', q.number using errcode = '22023';
  end if;
  if r.frozen_at is not null then
    raise exception 'Revision % is locked — make a new revision to change it', r.rev using errcode = '42501';
  end if;
  if p_version is distinct from r.version then
    raise exception 'Someone else changed this quote (% saved it) — reload to see their changes',
      coalesce(app.person_name(r.updated_by), 'someone') using errcode = 'PT409'; -- HTTP 409. Not 40001: PostgREST retries serialization failures forever.
  end if;
  if jsonb_typeof(coalesce(p_doc, '{}'::jsonb)) <> 'object' then
    raise exception 'Nothing to save' using errcode = '22023';
  end if;
  can_price := app.quote_can(q.id, 'pricing.edit');
  can_cost := app.quote_can(q.id, 'cost.view');

  -- The quote: title, owner, site, contact.
  if p_doc ? 'quote' then
    x := p_doc -> 'quote';
    if x ? 'site_id' and nullif(x ->> 'site_id', '') is not null and not exists (
         select 1 from public.as_sites s where s.id = (x ->> 'site_id')::uuid and s.customer_id is not distinct from q.customer_id) then
      raise exception 'That site isn''t this client''s' using errcode = '22023';
    end if;
    if x ? 'contact_id' and nullif(x ->> 'contact_id', '') is not null and not exists (
         select 1 from public.as_contacts k where k.id = (x ->> 'contact_id')::uuid and k.customer_id is not distinct from q.customer_id) then
      raise exception 'That contact isn''t this client''s' using errcode = '22023';
    end if;
    if x ? 'owner_id' and nullif(x ->> 'owner_id', '') is not null
       and (not app.is_staff_user((x ->> 'owner_id')::uuid) or coalesce(app.crm_level_of((x ->> 'owner_id')::uuid), 'viewer') not in ('agent', 'manager')) then
      raise exception 'The owner must be someone with CRM who can change quotes' using errcode = '22023';
    end if;
    update public.quotes set
      title = case when x ? 'title' then left(btrim(x ->> 'title'), 200) else title end,
      owner_id = case when x ? 'owner_id' then nullif(x ->> 'owner_id', '')::uuid else owner_id end,
      site_id = case when x ? 'site_id' then nullif(x ->> 'site_id', '')::uuid else site_id end,
      contact_id = case when x ? 'contact_id' then nullif(x ->> 'contact_id', '')::uuid else contact_id end
    where id = q.id;
    if x ? 'owner_id' and nullif(x ->> 'owner_id', '')::uuid is distinct from q.owner_id then
      insert into public.quote_events (quote_id, revision_id, kind, detail)
      values (q.id, r.id, 'owner', jsonb_build_object('to', app.person_name(nullif(x ->> 'owner_id', '')::uuid)));
    end if;
  end if;

  -- The revision's words and settings.
  if p_doc ? 'revision' then
    x := p_doc -> 'revision';
    update public.quote_revisions set
      valid_until = case when x ? 'valid_until' then nullif(x ->> 'valid_until', '')::date else valid_until end,
      price_display = case when x ? 'price_display' then x ->> 'price_display' else price_display end,
      intro = case when x ? 'intro' then nullif(x ->> 'intro', '') else intro end,
      scope = case when x ? 'scope' then nullif(x ->> 'scope', '') else scope end,
      terms = case when x ? 'terms' then nullif(x ->> 'terms', '') else terms end,
      exclusions = case when x ? 'exclusions' then nullif(x ->> 'exclusions', '') else exclusions end,
      assumptions = case when x ? 'assumptions' then nullif(x ->> 'assumptions', '') else assumptions end,
      payment_terms = case when x ? 'payment_terms' then nullif(x ->> 'payment_terms', '') else payment_terms end,
      deposit_pct = case when x ? 'deposit_pct' then nullif(x ->> 'deposit_pct', '')::numeric else deposit_pct end,
      default_vat_code = case when x ? 'default_vat_code' then x ->> 'default_vat_code' else default_vat_code end
    where id = r.id;
  end if;

  -- Options.
  if p_doc ? 'options' then
    if jsonb_array_length(p_doc -> 'options') not between 1 and 20 then
      raise exception 'A quote has 1 to 20 options' using errcode = '22023';
    end if;
    select array_agg((e ->> 'id')::uuid) into ids from jsonb_array_elements(p_doc -> 'options') e;
    if exists (select 1 from public.quote_options o where o.id = any (ids) and o.revision_id <> r.id) then
      raise exception 'An option belongs to another revision' using errcode = '22023';
    end if;
    if (select count(*) from jsonb_array_elements(p_doc -> 'options') e where e ->> 'kind' = 'base') <> 1 then
      raise exception 'A quote has exactly one Base option' using errcode = '22023';
    end if;
    -- Free the one base slot first (a base can become an alternative and another the base in one save).
    update public.quote_options o set kind = 'alternative'
     where o.revision_id = r.id and o.kind = 'base'
       and exists (select 1 from jsonb_array_elements(p_doc -> 'options') e where (e ->> 'id')::uuid = o.id and e ->> 'kind' <> 'base');
    delete from public.quote_options o where o.revision_id = r.id and o.id <> all (ids);
    insert into public.quote_options (id, quote_id, revision_id, label, kind, position)
    select (e ->> 'id')::uuid, q.id, r.id, left(btrim(e ->> 'label'), 120), e ->> 'kind', coalesce((e ->> 'position')::int, 0)
      from jsonb_array_elements(p_doc -> 'options') e
    on conflict (id) do update set label = excluded.label, kind = excluded.kind, position = excluded.position;
  end if;

  -- Sections.
  if p_doc ? 'sections' then
    if jsonb_array_length(p_doc -> 'sections') > 100 then
      raise exception 'A quote has at most 100 sections' using errcode = '22023';
    end if;
    select coalesce(array_agg((e ->> 'id')::uuid), '{}') into ids from jsonb_array_elements(p_doc -> 'sections') e;
    if exists (select 1 from public.quote_sections s where s.id = any (ids) and s.revision_id <> r.id)
       or exists (select 1 from jsonb_array_elements(p_doc -> 'sections') e
                   where not exists (select 1 from public.quote_options o where o.id = (e ->> 'option_id')::uuid and o.revision_id = r.id)) then
      raise exception 'A section belongs to another revision' using errcode = '22023';
    end if;
    delete from public.quote_sections s where s.revision_id = r.id and s.id <> all (ids);
    insert into public.quote_sections (id, quote_id, revision_id, option_id, title, description, position)
    select (e ->> 'id')::uuid, q.id, r.id, (e ->> 'option_id')::uuid, left(btrim(e ->> 'title'), 200),
           nullif(e ->> 'description', ''), coalesce((e ->> 'position')::int, 0)
      from jsonb_array_elements(p_doc -> 'sections') e
    on conflict (id) do update set option_id = excluded.option_id, title = excluded.title, description = excluded.description, position = excluded.position;
  end if;

  -- Lines, and their money (only what this person may change).
  if p_doc ? 'lines' then
    if jsonb_array_length(p_doc -> 'lines') > 1000 then
      raise exception 'A quote has at most 1,000 lines' using errcode = '22023';
    end if;
    if not can_price and exists (select 1 from jsonb_array_elements(p_doc -> 'lines') e where e ?| array['unit_sell', 'discount_pct']) then
      raise exception 'Changing prices needs a pricing grant' using errcode = '42501';
    end if;
    if not can_cost and exists (select 1 from jsonb_array_elements(p_doc -> 'lines') e where e ?| array['unit_cost', 'supplier']) then
      raise exception 'Costs need a cost grant' using errcode = '42501';
    end if;
    select coalesce(array_agg((e ->> 'id')::uuid), '{}') into ids from jsonb_array_elements(p_doc -> 'lines') e;
    if exists (select 1 from public.quote_lines l where l.id = any (ids) and l.revision_id <> r.id)
       or exists (select 1 from jsonb_array_elements(p_doc -> 'lines') e
                   where not exists (select 1 from public.quote_sections s where s.id = (e ->> 'section_id')::uuid and s.revision_id = r.id)) then
      raise exception 'A line belongs to another revision' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(p_doc -> 'lines') e
                where nullif(e ->> 'vat_code', '') is not null and not exists (select 1 from public.vat_rates v where v.code = e ->> 'vat_code' and v.active)) then
      raise exception 'Unknown VAT code' using errcode = '22023';
    end if;
    delete from public.quote_lines l where l.revision_id = r.id and l.id <> all (ids);
    insert into public.quote_lines (id, quote_id, revision_id, section_id, position, kind, product_id, description, qty, unit, vat_code, show_in_pdf)
    select (e ->> 'id')::uuid, q.id, r.id, (e ->> 'section_id')::uuid, coalesce((e ->> 'position')::int, 0),
           coalesce(nullif(e ->> 'kind', ''), 'material'),
           (select p.id from public.products p where p.id = app.try_uuid(e ->> 'product_id')),
           left(coalesce(e ->> 'description', ''), 2000), nullif(e ->> 'qty', '')::numeric, nullif(left(btrim(coalesce(e ->> 'unit', '')), 20), ''),
           nullif(e ->> 'vat_code', ''), coalesce((e ->> 'show_in_pdf')::boolean, true)
      from jsonb_array_elements(p_doc -> 'lines') e
    on conflict (id) do update set section_id = excluded.section_id, position = excluded.position, kind = excluded.kind,
      product_id = excluded.product_id, description = excluded.description, qty = excluded.qty, unit = excluded.unit,
      vat_code = excluded.vat_code, show_in_pdf = excluded.show_in_pdf;
    if can_price then
      insert into public.quote_line_prices (line_id, quote_id, revision_id, unit_sell, discount_pct)
      select (e ->> 'id')::uuid, q.id, r.id, nullif(e ->> 'unit_sell', '')::numeric, coalesce(nullif(e ->> 'discount_pct', '')::numeric, 0)
        from jsonb_array_elements(p_doc -> 'lines') e where e ?| array['unit_sell', 'discount_pct']
      on conflict (line_id) do update set
        unit_sell = case when (select e ? 'unit_sell' from jsonb_array_elements(p_doc -> 'lines') e where (e ->> 'id')::uuid = excluded.line_id limit 1)
                         then excluded.unit_sell else public.quote_line_prices.unit_sell end,
        discount_pct = case when (select e ? 'discount_pct' from jsonb_array_elements(p_doc -> 'lines') e where (e ->> 'id')::uuid = excluded.line_id limit 1)
                            then excluded.discount_pct else public.quote_line_prices.discount_pct end;
      get diagnostics priced = row_count;
    end if;
    if can_cost then
      insert into public.quote_line_costs (line_id, quote_id, revision_id, unit_cost, supplier)
      select (e ->> 'id')::uuid, q.id, r.id, nullif(e ->> 'unit_cost', '')::numeric, nullif(left(btrim(coalesce(e ->> 'supplier', '')), 160), '')
        from jsonb_array_elements(p_doc -> 'lines') e where e ?| array['unit_cost', 'supplier']
      on conflict (line_id) do update set
        unit_cost = case when (select e ? 'unit_cost' from jsonb_array_elements(p_doc -> 'lines') e where (e ->> 'id')::uuid = excluded.line_id limit 1)
                         then excluded.unit_cost else public.quote_line_costs.unit_cost end,
        supplier = case when (select e ? 'supplier' from jsonb_array_elements(p_doc -> 'lines') e where (e ->> 'id')::uuid = excluded.line_id limit 1)
                        then excluded.supplier else public.quote_line_costs.supplier end;
      get diagnostics costed = row_count;
    end if;
  end if;

  -- Payment milestones (percentages).
  if p_doc ? 'milestones' then
    if jsonb_array_length(p_doc -> 'milestones') > 20 then
      raise exception 'A quote has at most 20 payment milestones' using errcode = '22023';
    end if;
    select coalesce(array_agg((e ->> 'id')::uuid), '{}') into ids from jsonb_array_elements(p_doc -> 'milestones') e;
    if exists (select 1 from public.quote_milestones m where m.id = any (ids) and m.revision_id <> r.id) then
      raise exception 'A milestone belongs to another revision' using errcode = '22023';
    end if;
    if coalesce((select sum((e ->> 'pct')::numeric) from jsonb_array_elements(p_doc -> 'milestones') e), 0) > 100 then
      raise exception 'The payment milestones add up to more than 100%%' using errcode = '22023';
    end if;
    delete from public.quote_milestones m where m.revision_id = r.id and m.id <> all (ids);
    insert into public.quote_milestones (id, quote_id, revision_id, position, label, pct, trigger, due_date)
    select (e ->> 'id')::uuid, q.id, r.id, coalesce((e ->> 'position')::int, 0), left(btrim(e ->> 'label'), 160), (e ->> 'pct')::numeric,
           coalesce(nullif(e ->> 'trigger', ''), 'manual'), nullif(e ->> 'due_date', '')::date
      from jsonb_array_elements(p_doc -> 'milestones') e
    on conflict (id) do update set position = excluded.position, label = excluded.label, pct = excluded.pct,
      trigger = excluded.trigger, due_date = excluded.due_date;
  end if;

  update public.quote_revisions set version = version + 1 where id = r.id returning version into nv;
  update public.quotes set updated_at = now() where id = q.id;
  -- History and audit: at most once every 10 minutes per person per revision (the builder saves often).
  -- Never the amounts.
  if not exists (select 1 from public.quote_events e where e.revision_id = r.id and e.kind = 'edited'
                  and e.created_by = auth.uid() and e.created_at > now() - interval '10 minutes') then
    insert into public.quote_events (quote_id, revision_id, kind, detail)
    values (q.id, r.id, 'edited', jsonb_build_object('rev', r.rev));
    perform app.audit('updated', 'quote', q.id, null, app.quote_ref(q.number) || ' rev ' || r.rev || ' · ' || q.title,
      jsonb_strip_nulls(jsonb_build_object('lines', (select count(*) from public.quote_lines l where l.revision_id = r.id),
        'prices changed', nullif(priced, 0), 'costs changed', nullif(costed, 0))));
  end if;
  return nv;
end;
$$;
revoke all on function public.quote_save(uuid, integer, jsonb) from public, anon;
grant execute on function public.quote_save(uuid, integer, jsonb) to authenticated;

-- ------------------------------------------------------------------ New revision: lock this one, copy it
create or replace function public.quote_new_revision(p_quote uuid, p_note text default null)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  q public.quotes;
  r public.quote_revisions;
  nr uuid := gen_random_uuid();
  o record;
  s record;
  ln record;
  no uuid;
  ns uuid;
  nl uuid;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or not app.quote_visible(q.id) then
    raise exception 'That quote doesn''t exist' using errcode = 'P0002';
  end if;
  if not app.quote_editable(q.id) then
    raise exception 'You can''t change this quote' using errcode = '42501';
  end if;
  if q.status <> 'draft' then
    raise exception 'QUO-% is withdrawn — reopen it first', q.number using errcode = '22023';
  end if;
  select * into r from public.quote_revisions where id = q.current_revision_id for update;
  if r.seq >= 702 then raise exception 'Too many revisions' using errcode = '22023'; end if;
  -- Lock the current one.
  update public.quote_revisions set status = 'superseded', frozen_at = now(), frozen_by = auth.uid() where id = r.id;
  insert into public.quote_revisions (id, quote_id, seq, rev, valid_until, price_display, intro, scope, terms, exclusions, assumptions,
                                      payment_terms, deposit_pct, default_vat_code, note)
  values (nr, q.id, r.seq + 1, app.quote_rev_letter(r.seq + 1),
          greatest(r.valid_until, (now() at time zone 'Europe/Malta')::date + 30),
          r.price_display, r.intro, r.scope, r.terms, r.exclusions, r.assumptions, r.payment_terms, r.deposit_pct, r.default_vat_code,
          nullif(left(btrim(coalesce(p_note, '')), 500), ''));
  for o in select * from public.quote_options where revision_id = r.id order by position loop
    no := gen_random_uuid();
    insert into public.quote_options (id, quote_id, revision_id, label, kind, position) values (no, q.id, nr, o.label, o.kind, o.position);
    for s in select * from public.quote_sections where option_id = o.id order by position loop
      ns := gen_random_uuid();
      insert into public.quote_sections (id, quote_id, revision_id, option_id, title, description, position)
      values (ns, q.id, nr, no, s.title, s.description, s.position);
      for ln in select * from public.quote_lines where section_id = s.id order by position loop
        nl := gen_random_uuid();
        insert into public.quote_lines (id, quote_id, revision_id, section_id, position, kind, product_id, description, qty, unit, vat_code, show_in_pdf)
        values (nl, q.id, nr, ns, ln.position, ln.kind, ln.product_id, ln.description, ln.qty, ln.unit, ln.vat_code, ln.show_in_pdf);
        insert into public.quote_line_prices (line_id, quote_id, revision_id, unit_sell, discount_pct)
          select nl, q.id, nr, p.unit_sell, p.discount_pct from public.quote_line_prices p where p.line_id = ln.id;
        insert into public.quote_line_costs (line_id, quote_id, revision_id, unit_cost, supplier, cost_note)
          select nl, q.id, nr, c.unit_cost, c.supplier, c.cost_note from public.quote_line_costs c where c.line_id = ln.id;
      end loop;
    end loop;
  end loop;
  insert into public.quote_milestones (id, quote_id, revision_id, position, label, pct, trigger, due_date)
    select gen_random_uuid(), q.id, nr, m.position, m.label, m.pct, m.trigger, m.due_date from public.quote_milestones m where m.revision_id = r.id;
  insert into public.quote_attachments (quote_id, revision_id, storage_path, name, kind, size_bytes, include_in_pack, created_by, created_at)
    select q.id, nr, a.storage_path, a.name, a.kind, a.size_bytes, a.include_in_pack, a.created_by, a.created_at from public.quote_attachments a where a.revision_id = r.id;
  update public.quotes set current_revision_id = nr where id = q.id;
  insert into public.quote_events (quote_id, revision_id, kind, note, detail)
  values (q.id, nr, 'revision', nullif(left(btrim(coalesce(p_note, '')), 500), ''), jsonb_build_object('from', r.rev, 'to', app.quote_rev_letter(r.seq + 1)));
  perform app.audit('created', 'quote revision', q.id, null, app.quote_ref(q.number) || ' rev ' || app.quote_rev_letter(r.seq + 1) || ' · ' || q.title,
    jsonb_build_object('locked', 'rev ' || r.rev));
  return nr;
end;
$$;
revoke all on function public.quote_new_revision(uuid, text) from public, anon;
grant execute on function public.quote_new_revision(uuid, text) to authenticated;

-- ------------------------------------------------------------------ Withdraw / reopen
create or replace function public.quote_set_status(p_quote uuid, p_status text, p_note text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  q public.quotes;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or not app.quote_visible(q.id) then
    raise exception 'That quote doesn''t exist' using errcode = 'P0002';
  end if;
  if not app.quote_editable(q.id) then
    raise exception 'You can''t change this quote' using errcode = '42501';
  end if;
  if p_status not in ('draft', 'withdrawn') then
    raise exception 'A quote can be withdrawn or reopened' using errcode = '22023';
  end if;
  if p_status = q.status then return; end if;
  update public.quotes set status = p_status where id = q.id;
  insert into public.quote_events (quote_id, revision_id, kind, note)
  values (q.id, q.current_revision_id, case p_status when 'withdrawn' then 'withdrawn' else 'reopened' end, nullif(left(btrim(coalesce(p_note, '')), 1000), ''));
  perform app.audit(case p_status when 'withdrawn' then 'withdrawn' else 'reopened' end, 'quote', q.id, null, app.quote_ref(q.number) || ' · ' || q.title, '{}'::jsonb);
end;
$$;
revoke all on function public.quote_set_status(uuid, text, text) from public, anon;
grant execute on function public.quote_set_status(uuid, text, text) to authenticated;

-- ------------------------------------------------------------------ 8. Search (only quotes you may see; no prices)
create or replace function public.search_quotes(p_q text, p_limit integer default 5)
returns table (kind text, id text, title text, subtitle text, link text, score real)
language plpgsql stable security invoker set search_path = '' as $$
declare
  q text := app.fold(trim(coalesce(p_q, '')));
  pat text;
  num integer;
  lim integer := least(greatest(coalesce(p_limit, 5), 1), 20);
begin
  if char_length(q) < 2 then return; end if;
  q := left(q, 100);
  pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  if q ~ '^(quo)?[\s#-]*\d{1,9}$' then num := regexp_replace(q, '\D', '', 'g')::integer; end if;
  return query
  select 'quote', x.id::text, app.quote_ref(x.number) || ' · ' || x.title,
         concat_ws(' · ', c.name, 'rev ' || r.rev, case x.status when 'withdrawn' then 'Withdrawn' else 'Draft' end),
         '/crm/quotes/' || x.id,
         case when x.number = num then 2::real
              when num is not null and x.number::text like num::text || '%' then 1.2::real
              when app.fold(x.title) like q || '%' then 0.9::real
              when app.fold(x.title) like pat then 0.8::real
              when app.fold(coalesce(c.name, '')) like pat then 0.7::real
              else 0.5::real end
    from public.quotes x
    left join public.as_customers c on c.id = x.customer_id
    left join public.quote_revisions r on r.id = x.current_revision_id
   where (num is not null and x.number::text like num::text || '%')
      or app.fold(x.title) like pat
      or app.fold(coalesce(c.name, '')) like pat
   order by 6 desc, x.updated_at desc
   limit lim;
end;
$$;
revoke all on function public.search_quotes(text, integer) from public, anon;
grant execute on function public.search_quotes(text, integer) to authenticated;

-- ------------------------------------------------------------------ RLS (reading only: every change goes through the functions above)
alter table public.quotes enable row level security;
alter table public.quote_revisions enable row level security;
alter table public.quote_options enable row level security;
alter table public.quote_sections enable row level security;
alter table public.quote_lines enable row level security;
alter table public.quote_line_prices enable row level security;
alter table public.quote_line_costs enable row level security;
alter table public.quote_milestones enable row level security;
alter table public.quote_attachments enable row level security;
alter table public.quote_events enable row level security;
alter table public.vat_rates enable row level security;
alter table public.quote_thresholds enable row level security;

create policy "quotes: who sees the opportunity" on public.quotes for select to authenticated
  using (app.opportunity_visible_id(opportunity_id));
create policy "quote revisions: who sees the quote" on public.quote_revisions for select to authenticated using (app.quote_visible(quote_id));
create policy "quote options: who sees the quote" on public.quote_options for select to authenticated using (app.quote_visible(quote_id));
create policy "quote sections: who sees the quote" on public.quote_sections for select to authenticated using (app.quote_visible(quote_id));
create policy "quote lines: who sees the quote" on public.quote_lines for select to authenticated using (app.quote_visible(quote_id));
create policy "quote prices: pricing.view" on public.quote_line_prices for select to authenticated using (app.quote_can(quote_id, 'pricing.view'));
create policy "quote costs: cost.view" on public.quote_line_costs for select to authenticated using (app.quote_can(quote_id, 'cost.view'));
create policy "quote milestones: who sees the quote" on public.quote_milestones for select to authenticated using (app.quote_visible(quote_id));
create policy "quote attachments: who sees the quote" on public.quote_attachments for select to authenticated using (app.quote_visible(quote_id));
create policy "quote events: who sees the quote" on public.quote_events for select to authenticated using (app.quote_visible(quote_id));

create policy "vat rates: CRM reads" on public.vat_rates for select to authenticated using (app.has_crm());
create policy "vat rates: administrators change" on public.vat_rates for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy "quote thresholds: CRM reads" on public.quote_thresholds for select to authenticated using (app.has_crm());
create policy "quote thresholds: administrators change" on public.quote_thresholds for all to authenticated using (app.is_admin()) with check (app.is_admin());

revoke all on public.quotes, public.quote_revisions, public.quote_options, public.quote_sections, public.quote_lines,
  public.quote_line_prices, public.quote_line_costs, public.quote_milestones, public.quote_attachments, public.quote_events,
  public.vat_rates, public.quote_thresholds from public, anon, authenticated;
grant select on public.quotes, public.quote_revisions, public.quote_options, public.quote_sections, public.quote_lines,
  public.quote_line_prices, public.quote_line_costs, public.quote_milestones, public.quote_attachments, public.quote_events
  to authenticated;
grant select, insert, update, delete on public.vat_rates, public.quote_thresholds to authenticated;
grant all on public.quotes, public.quote_revisions, public.quote_options, public.quote_sections, public.quote_lines,
  public.quote_line_prices, public.quote_line_costs, public.quote_milestones, public.quote_attachments, public.quote_events,
  public.vat_rates, public.quote_thresholds to service_role;
grant usage on sequence public.quote_number_seq to service_role;

-- ------------------------------------------------------------------ Audit: VAT rates and thresholds
create or replace function app.audit_quote_setup()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.audit(case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    case tg_table_name when 'vat_rates' then 'VAT rate' else 'quote threshold' end, null, null,
    case tg_table_name when 'vat_rates' then coalesce(to_jsonb(new) ->> 'code', to_jsonb(old) ->> 'code')
         else coalesce(to_jsonb(new) ->> 'category_id', to_jsonb(old) ->> 'category_id', 'Default') end,
    jsonb_build_object('before', case when tg_op <> 'INSERT' then to_jsonb(old) end, 'after', case when tg_op <> 'DELETE' then to_jsonb(new) end));
  return null;
end;
$$;
create trigger vat_rates_audit after insert or update or delete on public.vat_rates for each row execute function app.audit_quote_setup();
create trigger quote_thresholds_audit after insert or update or delete on public.quote_thresholds for each row execute function app.audit_quote_setup();
