-- Rollback for 20270131000081_quotes_sending.sql (Prompt 25B: approval, company details, PDF and sending).
-- NOT a migration: run by hand in the SQL Editor. Puts the database back exactly as it was after 0080
-- (tested: schema after 0081 + this = schema after 0080).
--
-- NEVER runs once anything was sent to a customer (a sent revision, its stored PDF record, a customer link
-- or a sending) — not even with force: that is a record of what the client received.
-- Otherwise it refuses while approvals, the company details, the terms library, revisions waiting for
-- approval / approved, or files in the "quotes" storage bucket exist. Un-comment the force line to drop
-- them anyway (revisions go back to draft; the bucket and its files are KEPT — delete them in Storage).

begin;

-- select set_config('app.rollback_force', 'on', true);   -- ← un-comment to drop approvals, company details and the terms library

do $$
declare
  force boolean := coalesce(current_setting('app.rollback_force', true), '') = 'on';
  problems text[] := '{}';
begin
  if exists (select 1 from public.quote_sent_docs) or exists (select 1 from public.quote_links) or exists (select 1 from public.quote_sends)
     or exists (select 1 from public.quote_revisions where status = 'sent') or exists (select 1 from public.quotes where status = 'sent') then
    raise exception 'Quotes were sent to customers (%). This rollback never removes what a customer received.',
      (select string_agg(distinct 'QUO-' || q.number, ', ') from public.quotes q
        where q.status = 'sent' or exists (select 1 from public.quote_sends s where s.quote_id = q.id));
  end if;
  if exists (select 1 from public.quote_approvals) then problems := array_append(problems, 'quote approvals'); end if;
  if exists (select 1 from public.quote_revisions where status in ('pending_approval', 'approved')) then
    problems := array_append(problems, 'revisions waiting for approval or approved (they go back to draft)');
  end if;
  if exists (select 1 from public.company_settings where registered_name is not null or vat_number is not null or address is not null
               or bank_iban is not null or logo_path is not null or details_confirmed_at is not null or vat_signed_off_at is not null) then
    problems := array_append(problems, 'the company & PDF details');
  end if;
  if exists (select 1 from public.quote_terms_library) then problems := array_append(problems, 'the quote terms library'); end if;
  if exists (select 1 from storage.objects where bucket_id = 'quotes') then
    problems := array_append(problems, 'files in the "quotes" storage bucket (kept — delete them in Storage)');
  end if;
  if cardinality(problems) > 0 and not force then
    raise exception 'Quote data would be lost: %. Un-comment the force line to drop it.', array_to_string(problems, ', ');
  end if;
end;
$$;

-- Back to 0080's statuses (triggers off: 0081's lock would refuse the status change).
alter table public.quote_revisions disable trigger quote_revisions_before;
update public.quote_revisions set status = 'draft' where status in ('pending_approval', 'approved');
alter table public.quote_revisions enable trigger quote_revisions_before;

-- ------------------------------------------------------------------ Functions, triggers and tables from 0081
drop function if exists public.quote_workflow(uuid);
drop function if exists public.quote_request_approval(uuid, integer, text);
drop function if exists public.quote_decide_approval(uuid, text, text);
drop function if exists public.quote_back_to_draft(uuid, text);
drop function if exists public.quote_approvals_waiting();
drop function if exists public.quote_pdf_doc(uuid);
drop function if exists public.quote_send_prepare(uuid);
drop function if exists public.quote_send_commit(uuid, text, text, text, integer, text, text, text, text, date);
drop function if exists public.quote_share(uuid, text, text, text, text);
drop function if exists public.quote_send_email_result(uuid, boolean, text);
drop function if exists public.quote_link_token(uuid);
drop function if exists public.quote_link_revoke(uuid);
drop function if exists public.quote_link_open(text, boolean);
drop function if exists public.quote_link_file(text, uuid);
drop function if exists public.quote_attachment_add(uuid, text, text, text, bigint, boolean);
drop function if exists public.quote_attachment_update(uuid, boolean, text);
drop function if exists public.quote_attachment_remove(uuid);
drop function if exists public.quote_attachment_download(uuid);
drop function if exists public.quote_record_reminder(uuid, text, text);
drop function if exists app.quote_pipeline_sent(uuid, uuid, date);
drop function if exists app.quote_notify(uuid, uuid, text, text, text);
drop function if exists app.quote_send_blockers(uuid);
drop function if exists app.quote_doc_hash(jsonb);
drop function if exists app.quote_customer_doc(uuid);
drop function if exists app.quote_approvers(uuid, uuid, uuid);
drop function if exists app.quote_user_may_approve(uuid, uuid);
drop function if exists app.quote_approval_reasons(uuid);
drop function if exists app.quote_thresholds_for(uuid);
drop function if exists app.malta_today();

drop policy if exists "quote files: editors upload attachments" on storage.objects;
drop policy if exists "quote files: administrators upload the logo" on storage.objects;
delete from storage.buckets b where b.id = 'quotes' and not exists (select 1 from storage.objects o where o.bucket_id = 'quotes');

drop trigger if exists vat_rates_signoff on public.vat_rates;
drop function if exists app.vat_rates_changed();
drop table if exists public.quote_sends;
drop table if exists public.quote_links;
drop table if exists public.quote_sent_docs;
drop table if exists public.quote_approvals;
drop table if exists public.quote_terms_library;
drop table if exists public.company_settings;
drop function if exists app.quote_link_before();
drop function if exists app.quote_sent_doc_before();
drop function if exists app.audit_quote_terms_library();
drop function if exists app.quote_terms_library_before();
drop function if exists app.audit_company_settings();
drop function if exists app.company_settings_before();

-- ------------------------------------------------------------------ Columns and checks as in 0080
comment on column public.quote_attachments.include_in_pack is null;
alter table public.quote_events drop constraint quote_events_kind_check;
delete from public.quote_events where kind not in ('created', 'revision', 'edited', 'withdrawn', 'reopened', 'owner');
alter table public.quote_events add constraint quote_events_kind_check check (kind in ('created', 'revision', 'edited', 'withdrawn', 'reopened', 'owner'));

drop index if exists public.quote_revisions_one_open;
alter table public.quote_revisions drop constraint quote_revisions_sent;
alter table public.quote_revisions drop constraint quote_revisions_locked;
alter table public.quote_revisions drop constraint quote_revisions_status_check;
alter table public.quote_revisions drop column sent_at, drop column sent_by;
alter table public.quote_revisions add constraint quote_revisions_status_check check (status in ('draft', 'superseded'));
alter table public.quote_revisions add constraint quote_revisions_locked check ((status = 'draft') = (frozen_at is null));
create unique index quote_revisions_one_draft on public.quote_revisions (quote_id) where status = 'draft';

alter table public.quotes drop constraint quotes_status_check;
alter table public.quotes drop column sent_revision_id, drop column last_sent_at, drop column last_reminded_at;
alter table public.quotes add constraint quotes_status_check check (status in ('draft', 'withdrawn'));

-- ------------------------------------------------------------------ 0080's functions, exactly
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


create or replace function app.quote_revision_frozen(p_rev uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select r.frozen_at is not null from public.quote_revisions r where r.id = p_rev), false)
$$;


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

-- 0081 added a result column (manage): drop it, then 0080's exactly.
drop function if exists public.quote_summaries(uuid[]);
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

notify pgrst, 'reload schema';

commit;
