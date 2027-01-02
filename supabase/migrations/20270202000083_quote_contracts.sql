-- =====================================================================
-- 0083 · Quotes, step 4: win, convert, milestones and variations (Prompt 25D)
--   1. Confirm win & convert (staff, from a quote the client accepted): the opportunity is Won with a reason,
--      its value is what was accepted (the options chosen), and a contract is kept for the quote. In the same
--      step the client, site, project and ticket are made or linked through 24B's Convert (each under its own
--      rules, once), a maintenance plan can be added, and the material lines of the chosen options become a
--      draft material request for the project (names and quantities only — never prices, costs or suppliers).
--   2. Invoice-ready milestones: the quote's payment schedule with amounts (the accepted total split by %),
--      when each is due, and Ready / Invoiced (in the accounts system, with its reference). Nothing here makes
--      an invoice or posts to the accounts. CSV export for people who may see prices (recorded).
--   3. Variations VO-1, VO-2 … : a quote linked to the original (same opportunity, client and project) that
--      goes through the usual drafts, approval, PDF, sending and the client's answer. When the client accepts
--      one, the contract value and the opportunity's value go up and its milestones are added.
--   4. A lost opportunity — or one won through another quote — stops its quotes' links taking answers.
--   Contracts, variations' changes, milestones and drafts are read and changed only through the functions
--   below (amounts only with pricing.view).
-- Rollback (tested; refuses once anything was converted or a variation made):
--   supabase/rollbacks/20270202000083_quote_contracts.sql
-- =====================================================================

-- ------------------------------------------------------------------ 1. Variations are quotes
alter table public.quotes
  add column variation_of uuid references public.quotes (id) on delete restrict,
  add column variation_no integer check (variation_no between 1 and 999),
  add constraint quotes_variation_pair check ((variation_of is null) = (variation_no is null));
create unique index quotes_variation_no on public.quotes (variation_of, variation_no) where variation_of is not null;

alter table public.quote_events drop constraint quote_events_kind_check;
alter table public.quote_events add constraint quote_events_kind_check check (kind in (
  'created', 'revision', 'edited', 'withdrawn', 'reopened', 'owner',
  'approval_requested', 'approved', 'rejected', 'changes_requested', 'approval_cancelled', 'back_to_draft',
  'sent', 'shared', 'viewed', 'link_revoked', 'reminded', 'exported', 'downloaded', 'file_added', 'file_changed', 'file_removed',
  'client_accepted', 'client_declined', 'client_changes',
  'won', 'milestone', 'variation_created', 'variation_accepted', 'closed'));

-- ------------------------------------------------------------------ 2. Tables
-- One per converted quote: what was accepted, kept as it was.
create table public.quote_contracts (
  id             uuid primary key default gen_random_uuid(),
  quote_id       uuid not null unique references public.quotes (id) on delete restrict,
  revision_id    uuid not null references public.quote_revisions (id) on delete restrict,
  response_id    uuid not null unique references public.quote_responses (id) on delete restrict,
  opportunity_id uuid not null references public.crm_opportunities (id) on delete restrict,
  project_id     uuid references public.projects (id) on delete set null,
  maint_plan_id  uuid references public.as_maint_plans (id) on delete set null,
  rev            text not null,
  options        jsonb not null default '[]'::jsonb,
  sell_excl      numeric(14, 2) not null,
  vat_total      numeric(14, 2) not null,
  sell_incl      numeric(14, 2) not null,
  created_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now()
);
create index quote_contracts_opportunity on public.quote_contracts (opportunity_id);
create index quote_contracts_project on public.quote_contracts (project_id) where project_id is not null;

-- Accepted variations: what each added to the contract.
create table public.quote_contract_changes (
  id           uuid primary key default gen_random_uuid(),
  contract_id  uuid not null references public.quote_contracts (id) on delete restrict,
  quote_id     uuid not null unique references public.quotes (id) on delete restrict,
  response_id  uuid not null unique references public.quote_responses (id) on delete restrict,
  variation_no integer not null,
  rev          text not null,
  options      jsonb not null default '[]'::jsonb,
  sell_excl    numeric(14, 2) not null,
  vat_total    numeric(14, 2) not null,
  sell_incl    numeric(14, 2) not null,
  created_at   timestamptz not null default clock_timestamp()
);
create index quote_contract_changes_contract on public.quote_contract_changes (contract_id, variation_no);

-- The payment schedule with amounts. Ready / Invoiced are set by people; the invoice itself is made elsewhere.
create table public.quote_contract_milestones (
  id           uuid primary key default gen_random_uuid(),
  contract_id  uuid not null references public.quote_contracts (id) on delete restrict,
  change_id    uuid references public.quote_contract_changes (id) on delete restrict,
  position     integer not null,
  label        text not null check (char_length(btrim(label)) between 1 and 200),
  pct          numeric(6, 2) not null check (pct > 0 and pct <= 100),
  trigger      text not null check (trigger in ('on_acceptance', 'on_start', 'on_completion', 'on_date', 'manual')),
  due_date     date,
  sell_excl    numeric(14, 2) not null,
  vat_total    numeric(14, 2) not null,
  sell_incl    numeric(14, 2) not null,
  status       text not null default 'pending' check (status in ('pending', 'ready', 'invoiced')),
  invoice_ref  text check (char_length(btrim(invoice_ref)) between 1 and 60),
  note         text check (char_length(note) <= 500),
  ready_at     timestamptz,
  ready_by     uuid references public.profiles (id) on delete set null,
  invoiced_at  timestamptz,
  invoiced_by  uuid references public.profiles (id) on delete set null,
  constraint quote_contract_milestones_invoiced check (status <> 'invoiced' or invoice_ref is not null)
);
create index quote_contract_milestones_contract on public.quote_contract_milestones (contract_id, position);

-- Material lines of the accepted options, waiting for someone on the project to review and request them.
create table public.quote_material_drafts (
  id          uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.quote_contracts (id) on delete restrict,
  quote_id    uuid not null references public.quotes (id) on delete restrict,
  project_id  uuid not null references public.projects (id) on delete cascade,
  items       jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 100),
  status      text not null default 'draft' check (status in ('draft', 'requested', 'discarded')),
  request_id  uuid references public.material_requests (id) on delete set null,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  closed_by   uuid references public.profiles (id) on delete set null,
  closed_at   timestamptz
);
create index quote_material_drafts_project on public.quote_material_drafts (project_id) where status = 'draft';

alter table public.quote_contracts enable row level security;
alter table public.quote_contract_changes enable row level security;
alter table public.quote_contract_milestones enable row level security;
alter table public.quote_material_drafts enable row level security;
revoke all on public.quote_contracts, public.quote_contract_changes, public.quote_contract_milestones, public.quote_material_drafts
  from public, anon, authenticated;
grant all on public.quote_contracts, public.quote_contract_changes, public.quote_contract_milestones, public.quote_material_drafts
  to service_role;

-- What was agreed stays: contracts and accepted variations are never deleted by hand.
create or replace function app.quote_contract_locked()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('app.quote_cascade', true), '') = 'on' then return old; end if;
  if tg_op = 'DELETE' then raise exception 'What the client agreed can''t be deleted' using errcode = '42501'; end if;
  if tg_table_name = 'quote_contract_changes'
     or new.quote_id is distinct from old.quote_id or new.response_id is distinct from old.response_id
     or new.sell_excl is distinct from old.sell_excl or new.vat_total is distinct from old.vat_total or new.sell_incl is distinct from old.sell_incl
     or new.options is distinct from old.options then
    raise exception 'What the client agreed can''t be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger quote_contracts_locked before update or delete on public.quote_contracts
  for each row execute function app.quote_contract_locked();
create trigger quote_contract_changes_locked before update or delete on public.quote_contract_changes
  for each row execute function app.quote_contract_locked();

-- ------------------------------------------------------------------ 3. Helpers
-- The contract a quote belongs to: its own, or (for a variation) the original's.
create or replace function app.quote_contract_of(p_quote uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select c.id from public.quotes q
    join public.quote_contracts c on c.quote_id = coalesce(q.variation_of, q.id)
   where q.id = p_quote
$$;
revoke all on function app.quote_contract_of(uuid) from public, anon, authenticated;

-- Milestones from the schedule that was sent, split from the accepted total. The last one takes the
-- rounding, so they add up to the cent; a schedule short of 100 % gets a Balance line.
create or replace function app.quote_contract_add_milestones(p_contract uuid, p_change uuid, p_doc jsonb,
  p_excl numeric, p_vat numeric, p_incl numeric, p_prefix text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  ms jsonb := coalesce(p_doc -> 'milestones', '[]'::jsonb);
  total_pct numeric;
  pos integer;
  n integer;
  i integer := 0;
  m jsonb;
  pct numeric;
  e numeric; inc numeric;
  done_e numeric := 0; done_i numeric := 0;
  trig text;
begin
  select coalesce(sum((x ->> 'pct')::numeric), 0) into total_pct from jsonb_array_elements(ms) x;
  if jsonb_array_length(ms) = 0 or total_pct <= 0 then
    ms := jsonb_build_array(jsonb_build_object('label', 'Full amount', 'pct', 100, 'trigger', 'manual'));
  elsif total_pct < 100 then
    ms := ms || jsonb_build_array(jsonb_build_object('label', 'Balance', 'pct', 100 - total_pct, 'trigger', 'on_completion'));
  end if;
  select coalesce(sum((x ->> 'pct')::numeric), 0) into total_pct from jsonb_array_elements(ms) x;
  n := jsonb_array_length(ms);
  select coalesce(max(position), 0) into pos from public.quote_contract_milestones where contract_id = p_contract;
  for m in select value from jsonb_array_elements(ms) loop
    i := i + 1;
    pct := least(greatest((m ->> 'pct')::numeric, 0.01), 100);
    if i = n and total_pct = 100 then
      e := p_excl - done_e; inc := p_incl - done_i;
    else
      e := round(p_excl * pct / 100, 2); inc := round(p_incl * pct / 100, 2);
    end if;
    done_e := done_e + e; done_i := done_i + inc;
    trig := case when m ->> 'trigger' in ('on_acceptance', 'on_start', 'on_completion', 'on_date', 'manual') then m ->> 'trigger' else 'manual' end;
    insert into public.quote_contract_milestones (contract_id, change_id, position, label, pct, trigger, due_date,
      sell_excl, vat_total, sell_incl, status, ready_at, ready_by)
    values (p_contract, p_change, pos + i, left(coalesce(p_prefix, '') || coalesce(nullif(btrim(m ->> 'label'), ''), 'Payment ' || i), 200),
      pct, trig, case when trig = 'on_date' then nullif(m ->> 'due_date', '')::date end,
      e, inc - e, inc,
      case when trig = 'on_acceptance' then 'ready' else 'pending' end,
      case when trig = 'on_acceptance' then now() end, case when trig = 'on_acceptance' then auth.uid() end);
  end loop;
end;
$$;
revoke all on function app.quote_contract_add_milestones(uuid, uuid, jsonb, numeric, numeric, numeric, text) from public, anon, authenticated;

-- What the opportunity is worth once won: the contract plus its accepted variations (excl. VAT).
create or replace function app.quote_contract_value(p_contract uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select c.sell_excl + coalesce((select sum(x.sell_excl) from public.quote_contract_changes x where x.contract_id = c.id), 0)
    from public.quote_contracts c where c.id = p_contract
$$;
revoke all on function app.quote_contract_value(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------ 4. Confirm the win (the contract)
-- Called by quote_win_convert (below). Checks the person may change the quote and its opportunity; marks the
-- opportunity won (unless it already is) and keeps what the client accepted.
create or replace function public.quote_contract_make(p_quote uuid, p_reason text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  q public.quotes;
  o public.crm_opportunities;
  a public.quote_responses;
  d jsonb;
  cid uuid;
  ref text;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or not app.quote_visible(q.id) then raise exception 'That quote doesn''t exist' using errcode = 'P0002'; end if;
  select * into o from public.crm_opportunities where id = q.opportunity_id for update;
  if not app.quote_editable(q.id)
     or not app.opportunity_editable(o.id, o.owner_id, o.team_id, o.category_id, o.customer_id, o.project_id, o.created_by) then
    raise exception 'You can''t confirm the win for this quote' using errcode = '42501';
  end if;
  ref := app.quote_ref(q.number);
  if q.variation_of is not null then raise exception 'A variation is added to its contract when the client accepts it' using errcode = '22023'; end if;
  if exists (select 1 from public.quote_contracts c where c.quote_id = q.id) then raise exception '% was already converted', ref using errcode = '23505'; end if;
  if exists (select 1 from public.quote_contracts c where c.opportunity_id = o.id) then
    raise exception 'OPP-% was already won with another quote', o.number using errcode = '23505';
  end if;
  if q.status <> 'sent' or q.client_response is distinct from 'accepted' then
    raise exception 'Only a quote the client accepted can be converted' using errcode = '22023';
  end if;
  if o.stage = 'lost' then raise exception 'OPP-% is lost — reopen it first', o.number using errcode = '22023'; end if;
  select * into a from public.quote_responses x where x.revision_id = q.sent_revision_id and x.kind = 'accepted';
  if a.id is null then raise exception 'Only a quote the client accepted can be converted' using errcode = '22023'; end if;
  select s.doc into d from public.quote_sent_docs s where s.revision_id = q.sent_revision_id;

  if o.stage <> 'won' then
    if coalesce(p_reason, '') not in ('price', 'relationship', 'quality', 'speed', 'technical', 'other') then
      raise exception 'Choose why we won' using errcode = '22023';
    end if;
    update public.crm_opportunities
       set stage = 'won', outcome_reason = p_reason, outcome_note = nullif(left(btrim(coalesce(p_note, '')), 1000), '')
     where id = o.id;
  end if;
  insert into public.crm_opportunity_pricing (opportunity_id, value) values (o.id, a.sell_excl)
  on conflict (opportunity_id) do update set value = excluded.value;

  insert into public.quote_contracts (quote_id, revision_id, response_id, opportunity_id, project_id, rev, options, sell_excl, vat_total, sell_incl)
  values (q.id, q.sent_revision_id, a.id, o.id, o.project_id, a.rev, a.options, a.sell_excl, a.vat_total, a.sell_incl)
  returning id into cid;
  perform app.quote_contract_add_milestones(cid, null, d, a.sell_excl, a.vat_total, a.sell_incl, null);

  insert into public.quote_events (quote_id, revision_id, kind, note, detail)
  values (q.id, q.sent_revision_id, 'won', nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
          jsonb_build_object('opportunity', 'OPP-' || o.number, 'reason', coalesce(p_reason, o.outcome_reason),
            'options', (select coalesce(jsonb_agg(x ->> 'label'), '[]'::jsonb) from jsonb_array_elements(a.options) x)));
  perform app.audit('won', 'quote', q.id, o.project_id, ref || ' · ' || q.title,
    jsonb_build_object('opportunity', 'OPP-' || o.number, 'rev', a.rev));
  return jsonb_build_object('contract_id', cid, 'opportunity_id', o.id);
end;
$$;
revoke all on function public.quote_contract_make(uuid, text, text) from public, anon;
grant execute on function public.quote_contract_make(uuid, text, text) to authenticated;

-- After Convert: link what was made, keep the maintenance plan, and put the chosen material lines in a draft.
create or replace function public.quote_contract_finish(p_contract uuid, p_materials uuid[] default null, p_maint_plan uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.quote_contracts;
  o public.crm_opportunities;
  items jsonb;
  draft uuid;
begin
  select * into c from public.quote_contracts where id = p_contract for update;
  if c.id is null or not app.quote_visible(c.quote_id) then raise exception 'That contract doesn''t exist' using errcode = 'P0002'; end if;
  if not app.quote_editable(c.quote_id) then raise exception 'You can''t change this contract' using errcode = '42501'; end if;
  select * into o from public.crm_opportunities where id = c.opportunity_id;
  if p_maint_plan is not null and not exists (select 1 from public.as_maint_plans m where m.id = p_maint_plan and m.customer_id = o.customer_id) then
    raise exception 'That maintenance plan isn''t for this client' using errcode = '22023';
  end if;
  update public.quote_contracts set project_id = coalesce(o.project_id, project_id), maint_plan_id = coalesce(p_maint_plan, maint_plan_id)
   where id = c.id;

  if coalesce(array_length(p_materials, 1), 0) > 0 then
    if o.project_id is null then raise exception 'Make or link a project for the materials' using errcode = '22023'; end if;
    if exists (select 1 from public.quote_material_drafts x where x.contract_id = c.id) then
      raise exception 'The materials were already put in a draft' using errcode = '23505';
    end if;
    -- Only material / equipment lines of the options the client accepted: name, quantity, unit, product.
    with opts as (
      select t.option_id, (row_number() over (order by case t.kind when 'base' then 0 when 'alternative' then 1 else 2 end, t.pos) - 1)::int as idx
        from app.quote_option_totals(c.revision_id) t
    ), chosen as (
      select o2.option_id, o2.idx from opts o2 where o2.idx in (select (x ->> 'index')::int from jsonb_array_elements(c.options) x)
    )
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'name', left(coalesce(nullif(btrim(l.description), ''), 'Item'), 200),
             'quantity', round(l.qty, 2), 'unit', left(coalesce(nullif(btrim(l.unit), ''), 'pcs'), 20),
             'product_id', l.product_id)) order by ch.idx, s.position, l.position)
      into items
      from public.quote_lines l join public.quote_sections s on s.id = l.section_id join chosen ch on ch.option_id = s.option_id
     where l.revision_id = c.revision_id and l.id = any (p_materials)
       and l.kind in ('material', 'equipment') and l.qty is not null and round(l.qty, 2) > 0;
    if items is null or jsonb_array_length(items) <> (select count(distinct m) from unnest(p_materials) m) then
      raise exception 'Choose material lines from the options the client accepted' using errcode = '22023';
    end if;
    if jsonb_array_length(items) > 100 then raise exception 'A request can have up to 100 items' using errcode = '22023'; end if;
    insert into public.quote_material_drafts (contract_id, quote_id, project_id, items) values (c.id, c.quote_id, o.project_id, items)
    returning id into draft;
  end if;
  return jsonb_build_object('contract_id', c.id, 'project_id', o.project_id, 'draft_id', draft);
end;
$$;
revoke all on function public.quote_contract_finish(uuid, uuid[], uuid) from public, anon;
grant execute on function public.quote_contract_finish(uuid, uuid[], uuid) to authenticated;

-- ------------------------------------------------------------------ 5. Confirm win & convert (one step)
-- Runs as the person, so each record is made under its own rules (projects: managers; tickets: Aftersales;
-- maintenance plans: maintenance managers). If any part is refused, nothing is kept.
create or replace function public.quote_win_convert(p_quote uuid, p_reason text, p_note text default null,
  p_site jsonb default null, p_project jsonb default null, p_ticket jsonb default null, p_link_project uuid default null,
  p_maintenance jsonb default null, p_materials uuid[] default null)
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  made jsonb;
  o public.crm_opportunities;
  conv jsonb := null;
  plan uuid;
  fin jsonb;
  every integer;
begin
  made := public.quote_contract_make(p_quote, p_reason, p_note);
  select * into o from public.crm_opportunities where id = (made ->> 'opportunity_id')::uuid;
  if o.id is null then raise exception 'You can''t change this opportunity' using errcode = '42501'; end if;

  if p_link_project is not null then
    if p_project is not null then raise exception 'Make a new project or link one, not both' using errcode = '22023'; end if;
    if o.project_id is not null then raise exception 'It already has a project' using errcode = '23505'; end if;
    if not exists (select 1 from public.projects p where p.id = p_link_project and not p.is_template) then
      raise exception 'That project doesn''t exist, or you can''t see it' using errcode = 'P0002';
    end if;
    perform set_config('app.crm_convert', 'on', true);
    update public.crm_opportunities set project_id = p_link_project, converted_at = coalesce(converted_at, now()),
           converted_by = coalesce(converted_by, auth.uid())
     where id = o.id;
    perform set_config('app.crm_convert', '', true);
    insert into public.crm_opportunity_events (opportunity_id, kind, detail) values (o.id, 'converted', jsonb_build_object('linked_project', p_link_project));
  end if;
  if p_site is not null or p_project is not null or p_ticket is not null or o.customer_id is null then
    conv := public.crm_convert_opportunity(o.id, p_site, p_project, p_ticket);
  elsif p_link_project is null and o.converted_at is null then
    perform set_config('app.crm_convert', 'on', true);
    update public.crm_opportunities set converted_at = now(), converted_by = auth.uid() where id = o.id;
    perform set_config('app.crm_convert', '', true);
    insert into public.crm_opportunity_events (opportunity_id, kind, detail) values (o.id, 'converted', '{}'::jsonb);
  end if;
  select * into o from public.crm_opportunities where id = o.id;

  if p_maintenance is not null then
    every := nullif(p_maintenance ->> 'every_months', '')::int;
    insert into public.as_maint_plans (customer_id, site_id, project_id, kind, title, every_unit, every_count, next_due, created_by)
    values (o.customer_id, o.site_id, o.project_id, 'visit',
            left(coalesce(nullif(btrim(p_maintenance ->> 'title'), ''), 'Maintenance: ' || o.title), 200),
            case when every is not null then 'months' end, every,
            coalesce(nullif(p_maintenance ->> 'next_due', '')::date, (current_date + interval '12 months')::date), auth.uid())
    returning id into plan;
  end if;
  fin := public.quote_contract_finish((made ->> 'contract_id')::uuid, p_materials, plan);
  return jsonb_build_object('contract_id', made ->> 'contract_id', 'opportunity_id', o.id, 'customer_id', o.customer_id,
    'site_id', o.site_id, 'project_id', o.project_id, 'ticket_id', o.ticket_id, 'maint_plan_id', plan,
    'draft_id', fin ->> 'draft_id', 'made', coalesce(conv -> 'made', '{}'::jsonb));
end;
$$;
revoke all on function public.quote_win_convert(uuid, text, text, jsonb, jsonb, jsonb, uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.quote_win_convert(uuid, text, text, jsonb, jsonb, jsonb, uuid, jsonb, uuid[]) to authenticated;

-- ------------------------------------------------------------------ 6. Variations
create or replace function public.quote_variation_create(p_quote uuid, p_title text default null)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  q public.quotes;
  o public.crm_opportunities;
  v_id uuid := gen_random_uuid();
  n integer;
  num integer;
  t text;
begin
  select * into q from public.quotes where quotes.id = p_quote for update;
  if q.id is null or not app.quote_visible(q.id) then raise exception 'That quote doesn''t exist' using errcode = 'P0002'; end if;
  if q.variation_of is not null then
    select * into q from public.quotes where quotes.id = q.variation_of for update;
  end if;
  if not app.can_edit_crm() or not app.quote_editable(q.id) then raise exception 'You can''t add a variation to this quote' using errcode = '42501'; end if;
  if not exists (select 1 from public.quote_contracts c where c.quote_id = q.id) then
    raise exception 'Confirm the win first — a variation changes a contract' using errcode = '22023';
  end if;
  select * into o from public.crm_opportunities where crm_opportunities.id = q.opportunity_id;
  if o.stage <> 'won' then raise exception 'OPP-% isn''t won', o.number using errcode = '22023'; end if;
  select coalesce(max(variation_no), 0) + 1 into n from public.quotes where variation_of = q.id;
  t := coalesce(nullif(btrim(p_title), ''), 'VO-' || n || ' to ' || app.quote_ref(q.number) || ': ' || q.title);
  insert into public.quotes (id, title, opportunity_id, customer_id, site_id, contact_id, owner_id, created_by, variation_of, variation_no)
  values (v_id, left(t, 200), o.id, o.customer_id, o.site_id, coalesce(o.contact_id, q.contact_id), auth.uid(), auth.uid(), q.id, n)
  returning number into num;
  perform app.quote_start(v_id, left(t, 200));
  insert into public.quote_events (quote_id, revision_id, kind, detail)
    select v_id, current_revision_id, 'created', jsonb_build_object('variation', 'VO-' || n, 'of', app.quote_ref(q.number))
      from public.quotes where quotes.id = v_id;
  insert into public.quote_events (quote_id, revision_id, kind, detail)
  values (q.id, q.sent_revision_id, 'variation_created', jsonb_build_object('variation', 'VO-' || n, 'quote', app.quote_ref(num)));
  perform app.audit('created', 'quote', v_id, o.project_id, app.quote_ref(num) || ' · ' || left(t, 200),
    jsonb_build_object('variation', 'VO-' || n, 'of', app.quote_ref(q.number)));
  return v_id;
end;
$$;
revoke all on function public.quote_variation_create(uuid, text) from public, anon;
grant execute on function public.quote_variation_create(uuid, text) to authenticated;

-- The client answered a variation (0082's confirm writes the answer): accepted adds it to the contract.
create or replace function app.quote_variation_answered()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
declare
  q public.quotes;
  orig public.quotes;
  c public.quote_contracts;
  d jsonb;
  ch uuid;
  vo text;
begin
  select * into q from public.quotes where id = new.quote_id;
  if q.variation_of is null then return null; end if;
  select * into orig from public.quotes where id = q.variation_of;
  select * into c from public.quote_contracts where quote_id = orig.id;
  if c.id is null then return null; end if;
  vo := 'VO-' || q.variation_no;
  if new.kind = 'accepted' then
    insert into public.quote_contract_changes (contract_id, quote_id, response_id, variation_no, rev, options, sell_excl, vat_total, sell_incl)
    values (c.id, q.id, new.id, q.variation_no, new.rev, new.options, new.sell_excl, new.vat_total, new.sell_incl)
    returning id into ch;
    select s.doc into d from public.quote_sent_docs s where s.revision_id = new.revision_id;
    perform app.quote_contract_add_milestones(c.id, ch, d, new.sell_excl, new.vat_total, new.sell_incl, vo || ' · ');
    insert into public.crm_opportunity_pricing (opportunity_id, value) values (c.opportunity_id, app.quote_contract_value(c.id))
    on conflict (opportunity_id) do update set value = excluded.value;
    insert into public.quote_events (quote_id, revision_id, kind, detail)
    values (orig.id, orig.sent_revision_id, 'variation_accepted', jsonb_build_object('variation', vo, 'quote', app.quote_ref(q.number)));
    perform app.audit('updated', 'quote contract', c.id, c.project_id, app.quote_ref(orig.number) || ' · ' || orig.title,
      jsonb_build_object('variation', vo, 'accepted', app.quote_ref(q.number) || ' rev ' || new.rev));
  end if;
  update public.crm_opportunities
     set next_action = left(case new.kind
           when 'accepted' then 'Client accepted ' || vo || ' (' || app.quote_ref(q.number) || ') — plan the extra work'
           when 'declined' then 'Client declined ' || vo || ' (' || app.quote_ref(q.number) || ') — agree the next step'
           else 'Client asked for changes to ' || vo || ' (' || app.quote_ref(q.number) || ') — make a new revision' end, 200),
         next_action_at = now()
   where id = c.opportunity_id;
  return null;
end;
$$;
create trigger quote_responses_variation after insert on public.quote_responses
  for each row execute function app.quote_variation_answered();

-- ------------------------------------------------------------------ 7. Closed opportunities stop answers
-- As 0082, plus: a lost opportunity — or one won with another quote — no longer takes answers on its links.
create or replace function app.quote_link_answerable(p_link uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  l public.quote_links;
  q public.quotes;
  r public.quote_revisions;
  st text;
begin
  select * into l from public.quote_links where id = p_link;
  if l.id is null or l.revoked_at is not null then return 'This link was turned off'; end if;
  select * into q from public.quotes where id = l.quote_id;
  select * into r from public.quote_revisions where id = l.revision_id;
  if q.status = 'withdrawn' then return 'This quotation was withdrawn'; end if;
  select o.stage into st from public.crm_opportunities o where o.id = q.opportunity_id;
  if st = 'lost'
     or (st = 'won' and q.variation_of is null
         and exists (select 1 from public.quote_contracts c where c.opportunity_id = q.opportunity_id and c.quote_id <> q.id)) then
    return 'This quotation is no longer open — please contact us';
  end if;
  if q.sent_revision_id is distinct from r.id then return 'A newer version of this quotation was sent to you — answer that one'; end if;
  if exists (select 1 from public.quote_responses x where x.revision_id = r.id and x.kind in ('accepted', 'declined')) then
    return 'This quotation was already answered';
  end if;
  if r.valid_until is not null and r.valid_until < app.malta_today() then
    return 'This quotation has expired — ask us for an updated one';
  end if;
  return '';
end;
$$;
revoke all on function app.quote_link_answerable(uuid) from public, anon, authenticated;

-- Marked lost: its quotes say so in their history, and any approval still waiting is cancelled.
create or replace function app.quote_opportunity_closed()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
begin
  if new.stage = 'lost' and old.stage is distinct from 'lost' then
    update public.quote_approvals a set status = 'cancelled', decided_at = now(), decided_by = auth.uid(),
           decision_note = 'OPP-' || new.number || ' was marked lost'
      from public.quotes q where q.id = a.quote_id and q.opportunity_id = new.id and a.status = 'pending';
    update public.quote_revisions r set status = 'draft'
      from public.quotes q where q.id = r.quote_id and q.opportunity_id = new.id and r.status in ('pending_approval', 'approved');
    insert into public.quote_events (quote_id, revision_id, kind, note, detail)
      select q.id, q.current_revision_id, 'closed', new.outcome_note,
             jsonb_strip_nulls(jsonb_build_object('opportunity', 'OPP-' || new.number, 'stage', 'lost', 'reason', new.outcome_reason))
        from public.quotes q where q.opportunity_id = new.id and q.status <> 'withdrawn';
  end if;
  return null;
end;
$$;
create trigger crm_opportunities_quotes_closed after update of stage on public.crm_opportunities
  for each row execute function app.quote_opportunity_closed();

-- ------------------------------------------------------------------ 8. Milestones: Ready / Invoiced
create or replace function public.quote_milestone_set(p_milestone uuid, p_status text, p_invoice_ref text default null, p_note text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  m public.quote_contract_milestones;
  c public.quote_contracts;
  q public.quotes;
  ref text := nullif(btrim(coalesce(p_invoice_ref, '')), '');
begin
  select * into m from public.quote_contract_milestones where id = p_milestone for update;
  select * into c from public.quote_contracts where id = m.contract_id;
  if m.id is null or not app.quote_visible(c.quote_id) then raise exception 'That milestone doesn''t exist' using errcode = 'P0002'; end if;
  if not app.quote_editable(c.quote_id) or not app.quote_can(c.quote_id, 'pricing.view') then
    raise exception 'You can''t change milestones on this contract' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'ready', 'invoiced') then raise exception 'Choose Not yet, Ready or Invoiced' using errcode = '22023'; end if;
  if p_status = 'invoiced' and (ref is null or char_length(ref) > 60) then
    raise exception 'Add the invoice number from the accounts system' using errcode = '22023';
  end if;
  if p_status = m.status and (p_status <> 'invoiced' or ref = m.invoice_ref) then return; end if;
  update public.quote_contract_milestones set
    status = p_status,
    invoice_ref = case when p_status = 'invoiced' then ref end,
    note = coalesce(nullif(left(btrim(coalesce(p_note, '')), 500), ''), note),
    ready_at = case when p_status = 'pending' then null when m.ready_at is null then now() else m.ready_at end,
    ready_by = case when p_status = 'pending' then null when m.ready_at is null then auth.uid() else m.ready_by end,
    invoiced_at = case when p_status = 'invoiced' then now() end,
    invoiced_by = case when p_status = 'invoiced' then auth.uid() end
   where id = m.id;
  select * into q from public.quotes where id = c.quote_id;
  insert into public.quote_events (quote_id, revision_id, kind, note, detail)
  values (q.id, c.revision_id, 'milestone', nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
          jsonb_strip_nulls(jsonb_build_object('label', m.label, 'from', m.status, 'to', p_status, 'invoice', ref)));
  perform app.audit('updated', 'quote milestone', m.id, c.project_id, app.quote_ref(q.number) || ' · ' || m.label,
    jsonb_strip_nulls(jsonb_build_object('status', jsonb_build_array(m.status, p_status), 'invoice', ref)));
end;
$$;
revoke all on function public.quote_milestone_set(uuid, text, text, text) from public, anon;
grant execute on function public.quote_milestone_set(uuid, text, text, text) to authenticated;

-- Due now? (Shown; Ready is still set by a person.)
create or replace function app.quote_milestone_due(p_trigger text, p_due date, p_status text, p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_status = 'pending' and case p_trigger
    when 'on_acceptance' then true
    when 'on_date' then p_due is not null and p_due <= app.malta_today()
    when 'on_start' then coalesce((select p.start_date <= app.malta_today() from public.projects p where p.id = p_project), false)
    when 'on_completion' then coalesce((select p.status = 'completed' from public.projects p where p.id = p_project), false)
    else false end
$$;
revoke all on function app.quote_milestone_due(text, date, text, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------ 9. Reading the contract
-- For a quote or one of its variations. Amounts only with pricing.view; changes for people who may change
-- the quote and see prices; export also with quote.export.
create or replace function public.quote_contract_for(p_quote uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.quote_contracts;
  q public.quotes;
  o public.crm_opportunities;
  money boolean;
  manage boolean;
  pr jsonb;
begin
  if not app.quote_visible(p_quote) then return null; end if;
  select * into c from public.quote_contracts where id = app.quote_contract_of(p_quote);
  if c.id is null then return null; end if;
  select * into q from public.quotes where id = c.quote_id;
  select * into o from public.crm_opportunities where id = c.opportunity_id;
  money := app.quote_can(c.quote_id, 'pricing.view');
  manage := money and app.quote_editable(c.quote_id);
  select jsonb_build_object('id', p.id, 'name', case when app.can_view_project(p.id) then p.name end,
                            'code', case when app.can_view_project(p.id) then p.code end)
    into pr from public.projects p where p.id = c.project_id;
  return jsonb_strip_nulls(jsonb_build_object(
    'id', c.id, 'quote_id', q.id, 'ref', app.quote_ref(q.number), 'title', q.title, 'rev', c.rev,
    'options', (select coalesce(jsonb_agg(x ->> 'label'), '[]'::jsonb) from jsonb_array_elements(c.options) x),
    'signer', (select r.signer_name from public.quote_responses r where r.id = c.response_id),
    'created_at', c.created_at, 'created_by', app.person_name(c.created_by),
    'opportunity', jsonb_build_object('id', o.id, 'number', o.number, 'stage', o.stage),
    'project', pr, 'maint_plan_id', c.maint_plan_id,
    'money', case when money then jsonb_build_object(
        'original', jsonb_build_object('excl', c.sell_excl, 'vat', c.vat_total, 'incl', c.sell_incl),
        'current', jsonb_build_object(
          'excl', c.sell_excl + coalesce((select sum(x.sell_excl) from public.quote_contract_changes x where x.contract_id = c.id), 0),
          'vat', c.vat_total + coalesce((select sum(x.vat_total) from public.quote_contract_changes x where x.contract_id = c.id), 0),
          'incl', c.sell_incl + coalesce((select sum(x.sell_incl) from public.quote_contract_changes x where x.contract_id = c.id), 0))) end,
    'variations', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'quote_id', v.id, 'vo', 'VO-' || v.variation_no, 'ref', app.quote_ref(v.number), 'title', v.title,
        'status', v.status, 'sent', v.sent_revision_id is not null, 'answer', v.client_response,
        'excl', case when money then (select x.sell_excl from public.quote_contract_changes x where x.quote_id = v.id) end))
        order by v.variation_no) from public.quotes v where v.variation_of = q.id and app.quote_visible(v.id)), '[]'::jsonb),
    'milestones', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', m.id, 'label', m.label, 'pct', m.pct, 'trigger', m.trigger, 'due_date', m.due_date, 'status', m.status,
        'due', app.quote_milestone_due(m.trigger, m.due_date, m.status, c.project_id),
        'vo', (select 'VO-' || x.variation_no from public.quote_contract_changes x where x.id = m.change_id),
        'invoice_ref', m.invoice_ref, 'ready_at', m.ready_at, 'invoiced_at', m.invoiced_at,
        'excl', case when money then m.sell_excl end, 'vat', case when money then m.vat_total end, 'incl', case when money then m.sell_incl end))
        order by m.position) from public.quote_contract_milestones m where m.contract_id = c.id), '[]'::jsonb),
    'drafts', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'status', d.status, 'items', jsonb_array_length(d.items),
        'project_id', d.project_id, 'request_id', d.request_id) order by d.created_at)
        from public.quote_material_drafts d where d.contract_id = c.id), '[]'::jsonb),
    'rights', jsonb_build_object('manage', manage,
        'export', money and (app.quote_editable(c.quote_id) or app.quote_can(c.quote_id, 'quote.export')),
        'variation', app.can_edit_crm() and app.quote_editable(c.quote_id) and o.stage = 'won')));
end;
$$;
revoke all on function public.quote_contract_for(uuid) from public, anon;
grant execute on function public.quote_contract_for(uuid) to authenticated;

-- The milestones as rows for a CSV (recorded in the quote's history and the audit log).
create or replace function public.quote_milestones_export(p_contract uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.quote_contracts;
  q public.quotes;
  v_rows jsonb;
begin
  select * into c from public.quote_contracts where id = p_contract;
  if c.id is null or not app.quote_visible(c.quote_id) then raise exception 'That contract doesn''t exist' using errcode = 'P0002'; end if;
  if not app.quote_can(c.quote_id, 'pricing.view') or not (app.quote_editable(c.quote_id) or app.quote_can(c.quote_id, 'quote.export')) then
    raise exception 'You can''t export this contract''s milestones' using errcode = '42501';
  end if;
  select * into q from public.quotes where id = c.quote_id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'quote', app.quote_ref(q.number), 'variation', (select 'VO-' || x.variation_no from public.quote_contract_changes x where x.id = m.change_id),
           'client', (select coalesce(cu.name, op.prospect_name) from public.crm_opportunities op left join public.as_customers cu on cu.id = op.customer_id where op.id = c.opportunity_id),
           'project', (select coalesce(p.code || ' – ', '') || p.name from public.projects p where p.id = c.project_id),
           'milestone', m.label, 'pct', m.pct, 'trigger', m.trigger, 'due_date', m.due_date,
           'due', app.quote_milestone_due(m.trigger, m.due_date, m.status, c.project_id),
           'status', m.status, 'invoice_ref', m.invoice_ref,
           'excl', m.sell_excl, 'vat', m.vat_total, 'incl', m.sell_incl) order by m.position), '[]'::jsonb)
    into v_rows from public.quote_contract_milestones m where m.contract_id = c.id;
  insert into public.quote_events (quote_id, revision_id, kind, detail)
  values (q.id, c.revision_id, 'exported', jsonb_build_object('what', 'milestones', 'rows', jsonb_array_length(v_rows)));
  perform app.audit('exported', 'quote milestones', c.id, c.project_id, app.quote_ref(q.number) || ' · ' || q.title,
    jsonb_build_object('rows', jsonb_array_length(v_rows)));
  return v_rows;
end;
$$;
revoke all on function public.quote_milestones_export(uuid) from public, anon;
grant execute on function public.quote_milestones_export(uuid) to authenticated;

-- ------------------------------------------------------------------ 10. Material drafts on the project
-- For people who may request materials on the project: names and quantities, nothing about money.
create or replace function public.project_material_drafts(p_project uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.can_edit_project(p_project) then coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'quote', app.quote_ref(q.number), 'title', q.title,
             'items', d.items, 'created_at', d.created_at, 'created_by', app.person_name(d.created_by)) order by d.created_at)
      from public.quote_material_drafts d join public.quotes q on q.id = d.quote_id
     where d.project_id = p_project and d.status = 'draft'), '[]'::jsonb) else '[]'::jsonb end
$$;
revoke all on function public.project_material_drafts(uuid) from public, anon;
grant execute on function public.project_material_drafts(uuid) to authenticated;

-- Requested (the request someone just made from it) or discarded.
create or replace function public.material_draft_close(p_draft uuid, p_request uuid default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  d public.quote_material_drafts;
begin
  select * into d from public.quote_material_drafts where id = p_draft for update;
  if d.id is null or not app.can_edit_project(d.project_id) then raise exception 'That draft doesn''t exist' using errcode = 'P0002'; end if;
  if d.status <> 'draft' then return; end if;
  if p_request is not null and not exists (select 1 from public.material_requests r where r.id = p_request and r.project_id = d.project_id) then
    raise exception 'That request isn''t on this project' using errcode = '22023';
  end if;
  update public.quote_material_drafts set status = case when p_request is null then 'discarded' else 'requested' end,
         request_id = p_request, closed_by = auth.uid(), closed_at = now()
   where id = d.id;
  perform app.audit(case when p_request is null then 'discarded' else 'requested' end, 'material draft', d.id, d.project_id,
    (select app.quote_ref(q.number) || ' · ' || q.title from public.quotes q where q.id = d.quote_id), '{}'::jsonb);
end;
$$;
revoke all on function public.material_draft_close(uuid, uuid) from public, anon;
grant execute on function public.material_draft_close(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
