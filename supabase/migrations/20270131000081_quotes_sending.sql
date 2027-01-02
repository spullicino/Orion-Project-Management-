-- =====================================================================
-- 0081 · Quotes, step 2: approval, company details, PDF and sending (Prompt 25B)
--   1. Statuses. A quote is draft, sent or withdrawn. A revision is draft → (waiting for approval →
--      approved) → sent. Waiting for approval and approved revisions can't be changed (take it back to
--      draft first, which needs approving again); a sent revision is locked for good.
--   2. Approval (provisional thresholds from 0080: discount over 10%, margin under 20% or unknown, value over
--      €50,000 excl. VAT). Approvers need quote.approve (administrators always). Nobody approves a revision
--      they asked for or changed. Approve / reject / ask for changes, with a reason. Notifications carry no
--      amounts.
--   3. Company & PDF details (administrators): registered name, VAT number, address, bank details, logo,
--      defaults. Empty until Shawn supplies them — the PDF shows clearly marked placeholders. Sending stays
--      OFF until an administrator confirms the details AND records the accountant's VAT sign-off; changing
--      the details or a VAT rate turns it off again.
--   4. A terms library (words only, no prices) to insert into a quote.
--   5. Sending (quote.send + pricing.view): the customer version of the revision is stored with its hash,
--      the PDF with its SHA-256; email, copy link, WhatsApp or download. A secure link per sent revision
--      (no tracking pixels: a view is counted when the link itself is opened). Cost, margin and supplier are
--      never in the customer version.
--   6. Pipeline: sending moves the opportunity to Quoted (never backwards), sets its value from the Base option
--      where the sender may change pricing, and sets the next action (chase the quote). Withdrawing sets a
--      next action to decide what's next.
--   7. Attachments: upload / download through checked functions, a "customer can see" flag, audited.
--   8. Reminders for staff (Today / My Work / Inbox) read these tables; reminding the customer is manual.
-- Rollback (tested; refuses once anything was sent): supabase/rollbacks/20270131000081_quotes_sending.sql
-- =====================================================================

-- ------------------------------------------------------------------ 1. Statuses
alter table public.quotes drop constraint quotes_status_check;
alter table public.quotes add constraint quotes_status_check check (status in ('draft', 'sent', 'withdrawn'));
alter table public.quotes
  add column sent_revision_id uuid references public.quote_revisions (id) on delete set null,
  add column last_sent_at     timestamptz,
  add column last_reminded_at timestamptz;

drop index public.quote_revisions_one_draft;
alter table public.quote_revisions drop constraint quote_revisions_status_check;
alter table public.quote_revisions drop constraint quote_revisions_locked;
alter table public.quote_revisions
  add column sent_at timestamptz,
  add column sent_by uuid references public.profiles (id) on delete set null,
  add constraint quote_revisions_status_check check (status in ('draft', 'pending_approval', 'approved', 'sent', 'superseded')),
  add constraint quote_revisions_locked check ((status in ('draft', 'pending_approval', 'approved')) = (frozen_at is null)),
  add constraint quote_revisions_sent check ((status = 'sent') = (sent_at is not null));
-- One working revision per quote (draft, waiting for approval or approved).
create unique index quote_revisions_one_open on public.quote_revisions (quote_id) where status in ('draft', 'pending_approval', 'approved');

alter table public.quote_events drop constraint quote_events_kind_check;
alter table public.quote_events add constraint quote_events_kind_check check (kind in (
  'created', 'revision', 'edited', 'withdrawn', 'reopened', 'owner',
  'approval_requested', 'approved', 'rejected', 'changes_requested', 'approval_cancelled', 'back_to_draft',
  'sent', 'shared', 'viewed', 'link_revoked', 'reminded', 'exported', 'downloaded', 'file_added', 'file_changed', 'file_removed'));

-- "Customer can see" (0080's include_in_pack): listed in the PDF and downloadable from the link.
comment on column public.quote_attachments.include_in_pack is 'Customer can see it: listed in the PDF and downloadable from the quote link';

-- ------------------------------------------------------------------ 2. Company & PDF details (one row)
create table public.company_settings (
  id                    boolean primary key default true check (id),
  registered_name       text check (char_length(registered_name) <= 200),
  trading_name          text check (char_length(trading_name) <= 200),
  company_number        text check (char_length(company_number) <= 40),
  vat_number            text check (char_length(vat_number) <= 40),
  address               text check (char_length(address) <= 500),
  phone                 text check (char_length(phone) <= 40),
  email                 text check (char_length(email) <= 254),
  website               text check (char_length(website) <= 200),
  bank_name             text check (char_length(bank_name) <= 120),
  bank_account_name     text check (char_length(bank_account_name) <= 200),
  bank_iban             text check (char_length(bank_iban) <= 40),
  bank_bic              text check (char_length(bank_bic) <= 20),
  logo_path             text check (char_length(logo_path) <= 300),
  default_validity_days integer not null default 30 check (default_validity_days between 1 and 365),
  default_payment_terms text check (char_length(default_payment_terms) <= 4000),
  pdf_footer            text check (char_length(pdf_footer) <= 1000),
  -- An administrator confirms these are the real details (Shawn supplies them).
  details_confirmed_at  timestamptz,
  details_confirmed_by  uuid references public.profiles (id) on delete set null,
  -- The accountant's sign-off of the VAT rates and rounding, recorded by an administrator.
  vat_signed_off_at     timestamptz,
  vat_signed_off_by     uuid references public.profiles (id) on delete set null,
  vat_signoff_note      text check (char_length(vat_signoff_note) <= 500),
  sending_enabled       boolean not null default false,
  updated_at            timestamptz not null default now(),
  updated_by            uuid references public.profiles (id) on delete set null,
  constraint company_settings_sending check (not sending_enabled or (
    details_confirmed_at is not null and vat_signed_off_at is not null
    and nullif(btrim(registered_name), '') is not null and nullif(btrim(vat_number), '') is not null
    and nullif(btrim(address), '') is not null))
);
insert into public.company_settings (id) values (true);

create or replace function app.company_settings_before()
returns trigger language plpgsql set search_path = '' as $$
declare
  details text[] := array['registered_name', 'trading_name', 'company_number', 'vat_number', 'address', 'phone', 'email',
                          'website', 'bank_name', 'bank_account_name', 'bank_iban', 'bank_bic', 'logo_path'];
begin
  new.id := true;
  new.updated_at := now();
  new.updated_by := auth.uid();
  -- Changed details need confirming again (unless confirmed in the same save), and sending stops.
  if app.diff(to_jsonb(old), to_jsonb(new), details) <> '{}'::jsonb and new.details_confirmed_at is not distinct from old.details_confirmed_at then
    new.details_confirmed_at := null;
  end if;
  if new.details_confirmed_at is distinct from old.details_confirmed_at then
    new.details_confirmed_at := case when new.details_confirmed_at is null then null else now() end;
    new.details_confirmed_by := case when new.details_confirmed_at is null then null else auth.uid() end;
  else
    new.details_confirmed_by := old.details_confirmed_by;
  end if;
  if new.vat_signed_off_at is distinct from old.vat_signed_off_at then
    new.vat_signed_off_at := case when new.vat_signed_off_at is null then null else now() end;
    new.vat_signed_off_by := case when new.vat_signed_off_at is null then null else auth.uid() end;
  else
    new.vat_signed_off_by := old.vat_signed_off_by;
  end if;
  if new.details_confirmed_at is null or new.vat_signed_off_at is null then
    new.sending_enabled := false;
  end if;
  return new;
end;
$$;
create trigger company_settings_before before update on public.company_settings
  for each row execute function app.company_settings_before();

create or replace function app.audit_company_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  d jsonb := app.diff(to_jsonb(old), to_jsonb(new), array['registered_name', 'trading_name', 'company_number', 'vat_number', 'address',
    'phone', 'email', 'website', 'bank_name', 'bank_account_name', 'bank_iban', 'bank_bic', 'logo_path', 'default_validity_days',
    'default_payment_terms', 'pdf_footer', 'details_confirmed_at', 'vat_signed_off_at', 'vat_signoff_note', 'sending_enabled']);
begin
  if d <> '{}'::jsonb then
    perform app.audit('updated', 'company settings', null, null, 'Company & PDF details', d);
  end if;
  return null;
end;
$$;
create trigger company_settings_audit after update on public.company_settings
  for each row execute function app.audit_company_settings();

-- A changed VAT rate needs the accountant again: the sign-off is cleared and sending stops.
create or replace function app.vat_rates_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.company_settings set vat_signed_off_at = null, vat_signoff_note = null
   where id and vat_signed_off_at is not null;
  return null;
end;
$$;
create trigger vat_rates_signoff after insert or update or delete on public.vat_rates
  for each statement execute function app.vat_rates_changed();

-- ------------------------------------------------------------------ 3. Terms library (words only, never prices)
create table public.quote_terms_library (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('intro', 'scope', 'terms', 'exclusions', 'assumptions', 'payment_terms')),
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  body        text not null check (char_length(btrim(body)) between 1 and 8000),
  position    integer not null default 0,
  archived_at timestamptz,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_at  timestamptz not null default now()
);
create index quote_terms_library_kind on public.quote_terms_library (kind, position) where archived_at is null;

create or replace function app.quote_terms_library_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.title := btrim(new.title);
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now();
  else
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
create trigger quote_terms_library_before before insert or update on public.quote_terms_library
  for each row execute function app.quote_terms_library_before();

create or replace function app.audit_quote_terms_library()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.audit(case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end, 'quote terms', coalesce(new.id, old.id), null,
    coalesce(new.title, old.title),
    case when tg_op = 'UPDATE' then app.diff(to_jsonb(old), to_jsonb(new), array['kind', 'title', 'body', 'archived_at'])
         else jsonb_build_object('kind', coalesce(new.kind, old.kind)) end);
  return null;
end;
$$;
create trigger quote_terms_library_audit after insert or update or delete on public.quote_terms_library
  for each row execute function app.audit_quote_terms_library();

-- ------------------------------------------------------------------ 4. Approvals
create table public.quote_approvals (
  id             uuid primary key default gen_random_uuid(),
  quote_id       uuid not null references public.quotes (id) on delete cascade,
  revision_id    uuid not null references public.quote_revisions (id) on delete cascade,
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'changes_requested', 'cancelled')),
  -- Which rules asked for it (never the amounts): discount, margin, margin_unknown, value, asked.
  reasons        text[] not null default '{}',
  note           text check (char_length(note) <= 1000),
  content_hash   text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  requested_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  requested_at   timestamptz not null default now(),
  decided_by     uuid references public.profiles (id) on delete set null,
  decided_at     timestamptz,
  decision_note  text check (char_length(decision_note) <= 1000),
  constraint quote_approvals_decided check ((status = 'pending') = (decided_at is null)),
  constraint quote_approvals_reason check (status not in ('rejected', 'changes_requested') or char_length(btrim(coalesce(decision_note, ''))) >= 3)
);
create unique index quote_approvals_one_pending on public.quote_approvals (revision_id) where status = 'pending';
create index quote_approvals_quote on public.quote_approvals (quote_id, requested_at);

-- ------------------------------------------------------------------ 5. What was sent, links and each sending
-- The customer version exactly as sent (prices, no costs) and the PDF's fingerprint. Read with pricing.view.
create table public.quote_sent_docs (
  revision_id  uuid primary key references public.quote_revisions (id) on delete cascade,
  quote_id     uuid not null references public.quotes (id) on delete cascade,
  doc          jsonb not null,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  pdf_path     text not null check (char_length(pdf_path) between 1 and 500),
  pdf_sha256   text not null check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  pdf_bytes    integer not null check (pdf_bytes > 0),
  sent_by      uuid references public.profiles (id) on delete set null,
  sent_at      timestamptz not null default now()
);

-- The customer's link for one sent revision. The token is a secret: only people who may send read it.
create table public.quote_links (
  id              uuid primary key default gen_random_uuid(),
  quote_id        uuid not null references public.quotes (id) on delete cascade,
  revision_id     uuid not null references public.quote_revisions (id) on delete cascade,
  token           text not null unique default encode(extensions.gen_random_bytes(24), 'hex') check (char_length(token) = 48),
  created_by      uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  revoked_at      timestamptz,
  revoked_by      uuid references public.profiles (id) on delete set null,
  first_viewed_at timestamptz,
  last_viewed_at  timestamptz,
  view_count      integer not null default 0
);
create unique index quote_links_one_live on public.quote_links (revision_id) where revoked_at is null;

create table public.quote_sends (
  id              uuid primary key default gen_random_uuid(),
  quote_id        uuid not null references public.quotes (id) on delete cascade,
  revision_id     uuid not null references public.quote_revisions (id) on delete cascade,
  link_id         uuid references public.quote_links (id) on delete set null,
  channel         text not null check (channel in ('email', 'whatsapp', 'link', 'download')),
  first           boolean not null default false,       -- the sending that locked the revision
  recipient_name  text check (char_length(recipient_name) <= 160),
  recipient_email text check (char_length(recipient_email) <= 254),
  message         text check (char_length(message) <= 4000),
  email_status    text not null default 'not_needed' check (email_status in ('not_needed', 'pending', 'sent', 'failed')),
  email_error     text check (char_length(email_error) <= 500),
  sent_by         uuid references public.profiles (id) on delete set null default auth.uid(),
  sent_at         timestamptz not null default now(),
  constraint quote_sends_email check (channel <> 'email' or recipient_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);
create index quote_sends_quote on public.quote_sends (quote_id, sent_at);

-- ------------------------------------------------------------------ 6. Files: a private bucket, no read rule
-- <quote>/files/<uuid>-<name> (attachments), <quote>/sent/<rev>-<sha>.pdf (what was sent), company/… (logo).
-- Downloads only through the functions below (checked and audited), then a one-minute signed link.
insert into storage.buckets (id, name, public, file_size_limit)
values ('quotes', 'quotes', false, 26214400)
on conflict (id) do nothing;
create policy "quote files: editors upload attachments" on storage.objects for insert to authenticated
  with check (bucket_id = 'quotes' and split_part(name, '/', 2) = 'files'
              and app.quote_editable(app.try_uuid(split_part(name, '/', 1))));
create policy "quote files: administrators upload the logo" on storage.objects for insert to authenticated
  with check (bucket_id = 'quotes' and split_part(name, '/', 1) = 'company' and app.is_admin());

-- ------------------------------------------------------------------ 7. Locked is locked (also for direct SQL)
-- Waiting for approval / approved: only the status moves (and the lock when it's sent). Sent: never again.
create or replace function app.quote_revision_before()
returns trigger language plpgsql set search_path = '' as $$
declare
  moving text[] := array['status', 'version', 'frozen_at', 'frozen_by', 'sent_at', 'sent_by', 'updated_at', 'updated_by'];
begin
  if tg_op = 'DELETE' then
    if old.frozen_at is not null or old.status <> 'draft' then
      raise exception 'Revision % is locked — it can''t be deleted', old.rev using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if old.frozen_at is not null then
      raise exception 'Revision % is locked — make a new revision to change it', old.rev using errcode = '42501';
    end if;
    if old.status in ('pending_approval', 'approved') and (to_jsonb(new) - moving) is distinct from (to_jsonb(old) - moving) then
      raise exception 'Revision % is % — take it back to draft to change it', old.rev,
        case old.status when 'approved' then 'approved' else 'waiting for approval' end using errcode = '42501';
    end if;
    new.quote_id := old.quote_id; new.seq := old.seq; new.rev := old.rev;
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

-- Lines, options, sections, money, milestones and files follow their revision: changeable only in draft.
create or replace function app.quote_revision_frozen(p_rev uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select r.frozen_at is not null or r.status <> 'draft' from public.quote_revisions r where r.id = p_rev), false)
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
    raise exception 'This revision is locked (sent, approved or waiting for approval) — it can''t be changed' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.revision_id is distinct from old.revision_id or new.quote_id is distinct from old.quote_id) then
    raise exception 'A line can''t move to another quote or revision' using errcode = '22023';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- A quote that was sent, or is waiting for approval, can't be deleted (withdraw it).
create or replace function app.quotes_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.quote_revisions r where r.quote_id = old.id and (r.frozen_at is not null or r.status <> 'draft')) then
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

-- The sent record never changes; links change only their view counts and revocation.
create or replace function app.quote_sent_doc_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('app.quote_cascade', true), '') = 'on' then return old; end if;
  raise exception 'What was sent can''t be changed or deleted' using errcode = '42501';
end;
$$;
create trigger quote_sent_docs_locked before update or delete on public.quote_sent_docs
  for each row execute function app.quote_sent_doc_before();

create or replace function app.quote_link_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.token is distinct from old.token or new.revision_id is distinct from old.revision_id or new.quote_id is distinct from old.quote_id
     or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by
     or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at) then
    raise exception 'A link can only be turned off' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger quote_links_before before update on public.quote_links
  for each row execute function app.quote_link_before();

-- ------------------------------------------------------------------ 8. Helpers
create or replace function app.malta_today()
returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Europe/Malta')::date $$;

-- The thresholds for this quote: its opportunity's category if set, otherwise the default row.
create or replace function app.quote_thresholds_for(p_quote uuid)
returns public.quote_thresholds language sql stable security definer set search_path = '' as $$
  select t.* from public.quote_thresholds t
   where t.category_id is null
      or t.category_id = (select o.category_id from public.quotes q join public.crm_opportunities o on o.id = q.opportunity_id where q.id = p_quote)
   order by (t.category_id is null) limit 1
$$;
revoke all on function app.quote_thresholds_for(uuid) from public, anon, authenticated;

-- Why this revision needs approving (names of the rules, never the amounts).
--   discount       a line's discount is over the limit
--   margin         an option's margin is under the limit
--   margin_unknown a priced line has no cost (so the margin can't be checked)
--   value          the largest total (Base or an alternative, plus every add-on) is over the limit
create or replace function app.quote_approval_reasons(p_rev uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  q uuid;
  th public.quote_thresholds;
  out text[] := '{}';
  addons numeric;
begin
  select r.quote_id into q from public.quote_revisions r where r.id = p_rev;
  if q is null then return out; end if;
  th := app.quote_thresholds_for(q);
  if th.id is null then return out; end if;
  if exists (select 1 from app.quote_option_totals(p_rev) t where t.max_discount > th.max_discount_pct) then
    out := out || 'discount'::text;
  end if;
  if exists (select 1 from app.quote_option_totals(p_rev) t
              where t.sell_excl > 0 and t.cost is not null and t.costed_lines >= t.priced_lines
                and (t.sell_excl - t.cost) / t.sell_excl * 100 < th.min_margin_pct) then
    out := out || 'margin'::text;
  end if;
  if exists (select 1 from public.quote_lines l
               join public.quote_line_prices p on p.line_id = l.id and p.unit_sell is not null and p.unit_sell > 0
               left join public.quote_line_costs c on c.line_id = l.id
              where l.revision_id = p_rev and l.kind <> 'note' and coalesce(l.qty, 0) > 0 and c.unit_cost is null) then
    out := out || 'margin_unknown'::text;
  end if;
  select coalesce(sum(t.sell_excl), 0) into addons from app.quote_option_totals(p_rev) t where t.kind = 'optional';
  if coalesce((select max(t.sell_excl) from app.quote_option_totals(p_rev) t where t.kind in ('base', 'alternative')), 0) + addons > th.approval_above_value then
    out := out || 'value'::text;
  end if;
  return out;
end;
$$;
revoke all on function app.quote_approval_reasons(uuid) from public, anon, authenticated;

-- Would this person (not necessarily me) be allowed to approve this quote (quote.approve and its prices)? The very same rules as for the
-- signed-in person, evaluated as them. Used only to choose whom to notify.
create or replace function app.quote_user_may_approve(p_user uuid, p_quote uuid)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  old_sub text := current_setting('request.jwt.claim.sub', true);
  old_claims text := current_setting('request.jwt.claims', true);
  ok boolean := false;
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  begin
    ok := coalesce(app.has_crm() and app.quote_can(p_quote, 'quote.approve') and app.quote_can(p_quote, 'pricing.view'), false);
  exception when others then
    perform set_config('request.jwt.claim.sub', coalesce(old_sub, ''), true);
    perform set_config('request.jwt.claims', coalesce(old_claims, ''), true);
    raise;
  end;
  perform set_config('request.jwt.claim.sub', coalesce(old_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(old_claims, ''), true);
  return ok;
end;
$$;
revoke all on function app.quote_user_may_approve(uuid, uuid) from public, anon, authenticated;

-- People who may approve this quote, other than p_except (the one asking) and anyone who changed the revision.
create or replace function app.quote_approvers(p_quote uuid, p_rev uuid, p_except uuid)
returns setof uuid language sql volatile security definer set search_path = '' as $$
  select p.id from public.profiles p
   where p.status = 'active' and p.account_kind = 'staff' and p.id is distinct from p_except
     and (p.role = 'admin' or exists (
           select 1 from public.access_grants g
            where g.permission = 'quote.approve' and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
              and (g.user_id = p.id or g.team_id in (select m.team_id from public.access_team_members m where m.user_id = p.id))))
     and not exists (select 1 from public.quote_events e where e.revision_id = p_rev and e.kind = 'edited' and e.created_by = p.id)
     and app.quote_user_may_approve(p.id, p_quote)
$$;
revoke all on function app.quote_approvers(uuid, uuid, uuid) from public, anon, authenticated;

-- The customer version of a revision: what the PDF and the link show. Prices as the revision's price display
-- allows (lump sum: option totals; by section: section subtotals; itemised: every line), never a cost, a
-- margin or a supplier. Lines hidden from the PDF still count in the totals.
create or replace function app.quote_customer_doc(p_rev uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with r as (select * from public.quote_revisions where id = p_rev),
  q as (select x.* from public.quotes x where x.id = (select r.quote_id from r)),
  o as (select y.* from public.crm_opportunities y where y.id = (select q.opportunity_id from q)),
  s as (select * from public.company_settings where id),
  ln as (
    select l.*, p.unit_sell, coalesce(p.discount_pct, 0) as discount_pct, v.rate as vat_rate, v.label as vat_label, v.kind as vat_kind,
           case when l.kind = 'note' or l.qty is null or p.unit_sell is null then null
                else round(l.qty * p.unit_sell * (1 - coalesce(p.discount_pct, 0) / 100), 2) end as total
      from public.quote_lines l
      join r on r.id = l.revision_id
      left join public.quote_line_prices p on p.line_id = l.id
      left join public.vat_rates v on v.code = coalesce(l.vat_code, r.default_vat_code)
  )
  select jsonb_build_object(
    'company', (select jsonb_build_object('registered_name', s.registered_name, 'trading_name', s.trading_name,
        'company_number', s.company_number, 'vat_number', s.vat_number, 'address', s.address, 'phone', s.phone, 'email', s.email,
        'website', s.website, 'bank_name', s.bank_name, 'bank_account_name', s.bank_account_name, 'bank_iban', s.bank_iban,
        'bank_bic', s.bank_bic, 'logo_path', s.logo_path, 'footer', s.pdf_footer,
        'confirmed', s.details_confirmed_at is not null, 'vat_signed_off', s.vat_signed_off_at is not null) from s),
    'quote', (select jsonb_build_object('ref', app.quote_ref(q.number), 'title', q.title) from q),
    'revision', (select jsonb_build_object('rev', r.rev, 'valid_until', r.valid_until, 'price_display', r.price_display,
        'intro', r.intro, 'scope', r.scope, 'terms', r.terms, 'exclusions', r.exclusions, 'assumptions', r.assumptions,
        'payment_terms', r.payment_terms, 'deposit_pct', r.deposit_pct) from r),
    'client', (select jsonb_build_object(
        'name', coalesce(c.name, o.prospect_name), 'address', c.address, 'vat_no', c.vat_no,
        'site', (select jsonb_build_object('name', st.name, 'address', st.address) from public.as_sites st where st.id = q.site_id),
        'contact', coalesce((select jsonb_build_object('name', k.name, 'email', k.email::text) from public.as_contacts k where k.id = q.contact_id),
                            case when o.prospect_contact is not null or o.prospect_email is not null
                                 then jsonb_build_object('name', o.prospect_contact, 'email', o.prospect_email) end))
        from q cross join o left join public.as_customers c on c.id = q.customer_id),
    'options', coalesce((select jsonb_agg(jsonb_build_object(
        'label', t.label, 'kind', t.kind, 'sell_excl', t.sell_excl, 'vat', t.vat, 'vat_total', t.vat_total, 'sell_incl', t.sell_incl,
        'sections', coalesce((select jsonb_agg(jsonb_build_object(
            'title', sc.title, 'description', sc.description,
            'subtotal', case when (select r.price_display from r) <> 'lump_sum'
                             then coalesce((select sum(l.total) from ln l where l.section_id = sc.id), 0) end,
            'lines', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                'kind', l.kind, 'description', l.description,
                'qty', case when l.kind <> 'note' then l.qty end, 'unit', case when l.kind <> 'note' then l.unit end,
                'unit_price', case when (select r.price_display from r) = 'itemised' and l.kind <> 'note' then l.unit_sell end,
                'discount_pct', case when (select r.price_display from r) = 'itemised' and l.discount_pct > 0 then l.discount_pct end,
                'total', case when (select r.price_display from r) = 'itemised' then l.total end,
                'vat', case when (select r.price_display from r) = 'itemised' and l.kind <> 'note' then l.vat_label end))
                order by l.position) from ln l where l.section_id = sc.id and l.show_in_pdf), '[]'::jsonb))
            order by sc.position) from public.quote_sections sc where sc.option_id = t.option_id), '[]'::jsonb))
        order by case t.kind when 'base' then 0 when 'alternative' then 1 else 2 end, t.pos)
      from app.quote_option_totals(p_rev) t), '[]'::jsonb),
    'milestones', coalesce((select jsonb_agg(jsonb_build_object('label', m.label, 'pct', m.pct, 'trigger', m.trigger, 'due_date', m.due_date)
        order by m.position) from public.quote_milestones m where m.revision_id = p_rev), '[]'::jsonb),
    'attachments', coalesce((select jsonb_agg(jsonb_build_object('name', a.name, 'kind', a.kind, 'size', a.size_bytes) order by a.created_at, a.name)
        from public.quote_attachments a where a.revision_id = p_rev and a.include_in_pack), '[]'::jsonb))
$$;
revoke all on function app.quote_customer_doc(uuid) from public, anon, authenticated;

create or replace function app.quote_doc_hash(p_doc jsonb)
returns text language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(p_doc::text, 'UTF8')), 'hex') $$;

-- What stops this revision being sent now (plain English, first is the most important). Empty: it can go.
create or replace function app.quote_send_blockers(p_rev uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  r public.quote_revisions;
  q public.quotes;
  s public.company_settings;
  out text[] := '{}';
  reasons text[];
  pct numeric;
begin
  select * into r from public.quote_revisions where id = p_rev;
  select * into q from public.quotes where id = r.quote_id;
  select * into s from public.company_settings where id;
  if r.id is null or not app.quote_visible(q.id) then return array['That quote doesn''t exist']; end if;
  if not app.quote_can(q.id, 'quote.send') then out := out || 'You don''t have permission to send quotes (Send quotes)'::text; end if;
  if not app.quote_can(q.id, 'pricing.view') then out := out || 'You can''t see this quote''s prices'::text; end if;
  if not coalesce(s.sending_enabled, false) then
    out := out || 'Sending is turned off until the company details are confirmed and the accountant has signed off the VAT (Admin → Company & PDF)'::text;
  end if;
  if q.status = 'withdrawn' then out := out || 'The quote is withdrawn — reopen it first'::text; end if;
  if r.status = 'sent' then out := out || 'This revision was already sent — share it again, or make a new revision'::text;
  elsif r.status not in ('draft', 'approved') then out := out || 'It''s waiting for approval'::text;
  elsif q.current_revision_id <> r.id then out := out || 'Only the current revision can be sent'::text;
  end if;
  reasons := app.quote_approval_reasons(r.id);
  if cardinality(reasons) > 0 and r.status = 'draft' then out := out || 'It needs approving first'::text; end if;
  if not exists (select 1 from app.quote_option_totals(r.id) t where t.kind = 'base' and t.priced_lines > 0 and t.sell_excl > 0) then
    out := out || 'The Base option has no priced lines'::text;
  end if;
  if r.valid_until is null or r.valid_until < app.malta_today() then out := out || 'Set a "valid until" date that isn''t in the past'::text; end if;
  select sum(m.pct) into pct from public.quote_milestones m where m.revision_id = r.id;
  if pct is not null and pct <> 100 then out := out || format('The payment milestones add up to %s%% — make them 100%%', trim_scale(pct))::text; end if;
  return out;
end;
$$;
revoke all on function app.quote_send_blockers(uuid) from public, anon, authenticated;

-- Notifications about a quote: never an amount. To staff who may see it (app.notify keeps to staff).
create or replace function app.quote_notify(p_user uuid, p_quote uuid, p_type text, p_title text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify(p_user, p_type, p_title, p_body, '/crm/quotes/' || p_quote);
end;
$$;
revoke all on function app.quote_notify(uuid, uuid, text, text, text) from public, anon, authenticated;

-- A new quote starts with the company's defaults (validity, payment terms).
create or replace function app.quote_start(p_quote uuid, p_title text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  r uuid := gen_random_uuid();
  o uuid := gen_random_uuid();
  s public.company_settings;
begin
  select * into s from public.company_settings where id;
  insert into public.quote_revisions (id, quote_id, seq, rev, valid_until, payment_terms)
  values (r, p_quote, 1, 'A', app.malta_today() + coalesce(s.default_validity_days, 30), s.default_payment_terms);
  insert into public.quote_options (id, quote_id, revision_id, label, kind, position) values (o, p_quote, r, 'Base', 'base', 0);
  insert into public.quote_sections (id, quote_id, revision_id, option_id, title, position) values (gen_random_uuid(), p_quote, r, o, 'Works', 0);
  update public.quotes set current_revision_id = r where id = p_quote;
end;
$$;
revoke all on function app.quote_start(uuid, text) from public, anon, authenticated;

-- ------------------------------------------------------------------ 9. 0080's functions, for the new statuses
-- Saving: only a draft revision (not one waiting for approval, approved or sent). A sent quote's new draft
-- revision can be changed.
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
  if q.status = 'withdrawn' then
    raise exception 'QUO-% is withdrawn — reopen it to change it', q.number using errcode = '22023';
  end if;
  if r.frozen_at is not null then
    raise exception 'Revision % is locked — make a new revision to change it', r.rev using errcode = '42501';
  end if;
  if r.status <> 'draft' then
    raise exception 'Revision % is % — take it back to draft to change it', r.rev,
      case r.status when 'approved' then 'approved' else 'waiting for approval' end using errcode = '42501';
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

-- New revision: also from a sent revision (which stays as sent), cancelling an approval still waiting.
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
  if q.status = 'withdrawn' then
    raise exception 'QUO-% is withdrawn — reopen it first', q.number using errcode = '22023';
  end if;
  select * into r from public.quote_revisions where id = q.current_revision_id for update;
  if r.seq >= 702 then raise exception 'Too many revisions' using errcode = '22023'; end if;
  -- Lock the current one (a sent one is locked already). An approval still waiting is cancelled.
  if r.frozen_at is null then
    update public.quote_approvals set status = 'cancelled', decided_at = now(), decided_by = auth.uid(), decision_note = 'A new revision was made'
     where revision_id = r.id and status = 'pending';
    update public.quote_revisions set status = 'superseded', frozen_at = now(), frozen_by = auth.uid() where id = r.id;
  end if;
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

-- "May change": the current revision is a draft.
-- One more column, manage: may change the quote at all (New revision, Withdraw, Reopen) whatever step its
-- current revision is at — edit is only for a draft revision. A new result column needs drop + create.
drop function public.quote_summaries(uuid[]);
create function public.quote_summaries(p_ids uuid[])
returns table (id uuid, edit boolean, pricing_view boolean, pricing_edit boolean, cost_view boolean, sell_excl numeric, sell_incl numeric, manage boolean)
language sql stable security definer set search_path = '' as $$
  select q.id,
         app.quote_editable(q.id) and q.status <> 'withdrawn' and coalesce(cr.status = 'draft', false),
         app.quote_can(q.id, 'pricing.view'),
         app.quote_editable(q.id) and q.status <> 'withdrawn' and coalesce(cr.status = 'draft', false) and app.quote_can(q.id, 'pricing.edit'),
         app.quote_can(q.id, 'cost.view'),
         case when app.quote_can(q.id, 'pricing.view') then t.sell_excl end,
         case when app.quote_can(q.id, 'pricing.view') then t.sell_incl end,
         app.quote_editable(q.id)
    from public.quotes q
    left join public.quote_revisions cr on cr.id = q.current_revision_id
    left join lateral (select x.sell_excl, x.sell_incl from app.quote_option_totals(q.current_revision_id) x where x.kind = 'base' limit 1) t on true
   where q.id = any (coalesce(p_ids, '{}')) and app.quote_visible(q.id)
$$;
revoke all on function public.quote_summaries(uuid[]) from public, anon;
grant execute on function public.quote_summaries(uuid[]) to authenticated;

-- Search shows Sent too (still never a price).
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
         concat_ws(' · ', c.name, 'rev ' || r.rev, case x.status when 'withdrawn' then 'Withdrawn' when 'sent' then 'Sent' else 'Draft' end),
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

-- ------------------------------------------------------------------ 10. Approval
-- What the builder needs to show the approval and sending steps. Reasons are rule names, never amounts.
create or replace function public.quote_workflow(p_revision uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.quote_revisions;
  q public.quotes;
  a public.quote_approvals;
  s public.company_settings;
  reasons text[];
  edited_by_me boolean;
begin
  select * into r from public.quote_revisions where id = p_revision;
  select * into q from public.quotes where id = r.quote_id;
  if r.id is null or not app.quote_visible(q.id) then return null; end if;
  select * into s from public.company_settings where id;
  select * into a from public.quote_approvals where revision_id = r.id order by requested_at desc limit 1;
  reasons := app.quote_approval_reasons(r.id);
  edited_by_me := exists (select 1 from public.quote_events e where e.revision_id = r.id and e.kind = 'edited' and e.created_by = auth.uid());
  return jsonb_build_object(
    'status', r.status, 'quote_status', q.status, 'current', q.current_revision_id = r.id,
    'reasons', to_jsonb(reasons),
    'approval', case when a.id is null then null else jsonb_build_object(
        'id', a.id, 'status', a.status, 'reasons', to_jsonb(a.reasons), 'note', a.note,
        'requested_by', app.person_name(a.requested_by), 'requested_at', a.requested_at, 'mine', a.requested_by = auth.uid(),
        'decided_by', app.person_name(a.decided_by), 'decided_at', a.decided_at, 'decision_note', a.decision_note) end,
    'may', jsonb_build_object(
        'request', app.quote_editable(q.id) and q.status <> 'withdrawn' and r.status = 'draft' and q.current_revision_id = r.id,
        'decide', a.status = 'pending' and app.quote_can(q.id, 'quote.approve') and app.quote_can(q.id, 'pricing.view') and a.requested_by is distinct from auth.uid() and not edited_by_me,
        'back_to_draft', app.quote_editable(q.id) and r.status in ('pending_approval', 'approved') and q.current_revision_id = r.id,
        'send', r.status in ('draft', 'approved') and app.quote_can(q.id, 'quote.send') and app.quote_can(q.id, 'pricing.view'),
        'share', r.status = 'sent' and q.status = 'sent' and app.quote_can(q.id, 'quote.send') and app.quote_can(q.id, 'pricing.view'),
        'pdf', app.quote_can(q.id, 'pricing.view') and (app.quote_editable(q.id) or app.quote_can(q.id, 'quote.export') or app.quote_can(q.id, 'quote.send')),
        'remind', q.status = 'sent' and (app.quote_editable(q.id) or app.quote_can(q.id, 'quote.send'))),
    'self_approval', a.status = 'pending' and app.quote_can(q.id, 'quote.approve') and (a.requested_by = auth.uid() or edited_by_me),
    'blockers', case when r.status in ('draft', 'approved') then to_jsonb(app.quote_send_blockers(r.id)) else '[]'::jsonb end,
    'sending_enabled', coalesce(s.sending_enabled, false),
    'company_confirmed', s.details_confirmed_at is not null,
    'vat_signed_off', s.vat_signed_off_at is not null,
    'link', (select jsonb_build_object('created_at', l.created_at, 'first_viewed_at', l.first_viewed_at, 'last_viewed_at', l.last_viewed_at,
                                       'view_count', l.view_count)
               from public.quote_links l where l.revision_id = r.id and l.revoked_at is null),
    'sent', case when r.status = 'sent' then jsonb_build_object('at', r.sent_at, 'by', app.person_name(r.sent_by)) end);
end;
$$;
revoke all on function public.quote_workflow(uuid) from public, anon;
grant execute on function public.quote_workflow(uuid) to authenticated;

create or replace function public.quote_request_approval(p_revision uuid, p_version integer, p_note text default null)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  r public.quote_revisions;
  q public.quotes;
  reasons text[];
  a uuid := gen_random_uuid();
  who uuid;
  n integer := 0;
  me text := coalesce(app.person_name(auth.uid()), 'Someone');
begin
  select * into r from public.quote_revisions where id = p_revision for update;
  select * into q from public.quotes where id = r.quote_id;
  if r.id is null or not app.quote_visible(q.id) then raise exception 'That quote doesn''t exist' using errcode = 'P0002'; end if;
  if not app.quote_editable(q.id) then raise exception 'You can''t change this quote' using errcode = '42501'; end if;
  if q.status = 'withdrawn' then raise exception 'QUO-% is withdrawn — reopen it first', q.number using errcode = '22023'; end if;
  if r.status <> 'draft' or q.current_revision_id <> r.id then
    raise exception 'Only the current draft revision can be sent for approval' using errcode = '22023';
  end if;
  if p_version is distinct from r.version then
    raise exception 'Someone else changed this quote — reload to see their changes' using errcode = 'PT409';
  end if;
  reasons := app.quote_approval_reasons(r.id);
  if cardinality(reasons) = 0 then reasons := array['asked']; end if;
  update public.quote_revisions set status = 'pending_approval' where id = r.id;
  insert into public.quote_approvals (id, quote_id, revision_id, reasons, note, content_hash)
  values (a, q.id, r.id, reasons, nullif(left(btrim(coalesce(p_note, '')), 1000), ''), app.quote_doc_hash(app.quote_customer_doc(r.id)));
  insert into public.quote_events (quote_id, revision_id, kind, note, detail)
  values (q.id, r.id, 'approval_requested', nullif(left(btrim(coalesce(p_note, '')), 1000), ''), jsonb_build_object('reasons', to_jsonb(reasons)));
  perform app.audit('approval requested', 'quote', q.id, null, app.quote_ref(q.number) || ' rev ' || r.rev || ' · ' || q.title,
    jsonb_build_object('reasons', to_jsonb(reasons)));
  for who in select app.quote_approvers(q.id, r.id, auth.uid()) loop
    perform app.quote_notify(who, q.id, 'quote_approval', me || ' asks you to approve ' || app.quote_ref(q.number) || ' rev ' || r.rev,
      q.title || ' · ' || array_to_string(array(select case x when 'discount' then 'discount over the limit' when 'margin' then 'margin under the limit'
        when 'margin_unknown' then 'margin can''t be checked (missing costs)' when 'value' then 'value over the limit' else 'asked to check' end
        from unnest(reasons) x), ', '));
    n := n + 1;
  end loop;
  if n = 0 then
    raise exception 'Nobody else may approve this quote — ask an administrator to give someone "Approve quotes"' using errcode = '22023';
  end if;
  return a;
end;
$$;
revoke all on function public.quote_request_approval(uuid, integer, text) from public, anon;
grant execute on function public.quote_request_approval(uuid, integer, text) to authenticated;

create or replace function public.quote_decide_approval(p_approval uuid, p_decision text, p_note text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  a public.quote_approvals;
  r public.quote_revisions;
  q public.quotes;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 1000), '');
  me text := coalesce(app.person_name(auth.uid()), 'Someone');
  label text;
begin
  select * into a from public.quote_approvals where id = p_approval for update;
  select * into q from public.quotes where id = a.quote_id;
  if a.id is null or not app.quote_visible(q.id) then raise exception 'That approval doesn''t exist' using errcode = 'P0002'; end if;
  if not app.quote_can(q.id, 'quote.approve') then raise exception 'You can''t approve quotes' using errcode = '42501'; end if;
  if not app.quote_can(q.id, 'pricing.view') then raise exception 'You can''t see this quote''s prices, so you can''t approve it' using errcode = '42501'; end if;
  if a.status <> 'pending' then raise exception 'It was already decided' using errcode = '22023'; end if;
  if a.requested_by = auth.uid() then raise exception 'You asked for this approval — someone else must decide it' using errcode = '42501'; end if;
  if exists (select 1 from public.quote_events e where e.revision_id = a.revision_id and e.kind = 'edited' and e.created_by = auth.uid()) then
    raise exception 'You changed this revision — someone else must approve it' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'rejected', 'changes_requested') then
    raise exception 'Approve, reject or ask for changes' using errcode = '22023';
  end if;
  if p_decision <> 'approved' and char_length(coalesce(v_note, '')) < 3 then
    raise exception 'Say why' using errcode = '22023';
  end if;
  select * into r from public.quote_revisions where id = a.revision_id for update;
  if r.status <> 'pending_approval' or app.quote_doc_hash(app.quote_customer_doc(r.id)) <> a.content_hash then
    raise exception 'The quote changed since it was sent for approval' using errcode = '22023';
  end if;
  update public.quote_approvals set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = v_note where id = a.id;
  update public.quote_revisions set status = case p_decision when 'approved' then 'approved' else 'draft' end where id = r.id;
  insert into public.quote_events (quote_id, revision_id, kind, note) values (q.id, r.id, p_decision, v_note);
  perform app.audit(replace(p_decision, '_', ' '), 'quote', q.id, null, app.quote_ref(q.number) || ' rev ' || r.rev || ' · ' || q.title,
    jsonb_strip_nulls(jsonb_build_object('reason', v_note)));
  label := case p_decision when 'approved' then 'approved' when 'rejected' then 'rejected' else 'asked for changes to' end;
  perform app.quote_notify(a.requested_by, q.id, 'quote_decision', me || ' ' || label || ' ' || app.quote_ref(q.number) || ' rev ' || r.rev, coalesce(v_note, q.title));
  if q.owner_id is distinct from a.requested_by then
    perform app.quote_notify(q.owner_id, q.id, 'quote_decision', me || ' ' || label || ' ' || app.quote_ref(q.number) || ' rev ' || r.rev, coalesce(v_note, q.title));
  end if;
end;
$$;
revoke all on function public.quote_decide_approval(uuid, text, text) from public, anon;
grant execute on function public.quote_decide_approval(uuid, text, text) to authenticated;

-- Take a revision that's waiting for approval (or approved) back to draft, to change it. It needs approving again.
create or replace function public.quote_back_to_draft(p_revision uuid, p_note text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  r public.quote_revisions;
  q public.quotes;
begin
  select * into r from public.quote_revisions where id = p_revision for update;
  select * into q from public.quotes where id = r.quote_id;
  if r.id is null or not app.quote_visible(q.id) then raise exception 'That quote doesn''t exist' using errcode = 'P0002'; end if;
  if not app.quote_editable(q.id) then raise exception 'You can''t change this quote' using errcode = '42501'; end if;
  if r.status not in ('pending_approval', 'approved') then raise exception 'It''s already a draft' using errcode = '22023'; end if;
  update public.quote_approvals set status = 'cancelled', decided_at = now(), decided_by = auth.uid(),
         decision_note = coalesce(nullif(left(btrim(coalesce(p_note, '')), 1000), ''), 'Taken back to draft')
   where revision_id = r.id and status = 'pending';
  update public.quote_revisions set status = 'draft' where id = r.id;
  insert into public.quote_events (quote_id, revision_id, kind, note)
  values (q.id, r.id, case r.status when 'pending_approval' then 'approval_cancelled' else 'back_to_draft' end, nullif(left(btrim(coalesce(p_note, '')), 1000), ''));
  perform app.audit('back to draft', 'quote', q.id, null, app.quote_ref(q.number) || ' rev ' || r.rev || ' · ' || q.title, jsonb_build_object('was', r.status));
end;
$$;
revoke all on function public.quote_back_to_draft(uuid, text) from public, anon;
grant execute on function public.quote_back_to_draft(uuid, text) to authenticated;

-- Approvals waiting for me (the Inbox and My Work): not ones I asked for or revisions I changed.
create or replace function public.quote_approvals_waiting()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select a.id from public.quote_approvals a
   where a.status = 'pending' and a.requested_by is distinct from auth.uid()
     and not exists (select 1 from public.quote_events e where e.revision_id = a.revision_id and e.kind = 'edited' and e.created_by = auth.uid())
     and app.quote_can(a.quote_id, 'quote.approve') and app.quote_can(a.quote_id, 'pricing.view')
$$;
revoke all on function public.quote_approvals_waiting() from public, anon;
grant execute on function public.quote_approvals_waiting() to authenticated;

-- ------------------------------------------------------------------ 11. PDF (customer version) and sending
-- The customer version for the PDF: a draft preview (marked DRAFT), or exactly what was sent. Needs the
-- prices and the right to change, export or send the quote. Audited (at most every 10 minutes per person).
create or replace function public.quote_pdf_doc(p_revision uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  r public.quote_revisions;
  q public.quotes;
  d public.quote_sent_docs;
begin
  select * into r from public.quote_revisions where id = p_revision;
  select * into q from public.quotes where id = r.quote_id;
  if r.id is null or not app.quote_visible(q.id) then raise exception 'That quote doesn''t exist' using errcode = 'P0002'; end if;
  if not (app.quote_can(q.id, 'pricing.view')
          and (app.quote_editable(q.id) or app.quote_can(q.id, 'quote.export') or app.quote_can(q.id, 'quote.send'))) then
    raise exception 'You can''t make this quote''s PDF' using errcode = '42501';
  end if;
  select * into d from public.quote_sent_docs where revision_id = r.id;
  if not exists (select 1 from public.quote_events e where e.revision_id = r.id and e.kind = 'exported' and e.created_by = auth.uid()
                  and e.created_at > now() - interval '10 minutes') then
    insert into public.quote_events (quote_id, revision_id, kind, detail) values (q.id, r.id, 'exported', jsonb_build_object('rev', r.rev, 'sent', d.revision_id is not null));
    perform app.audit('exported', 'quote', q.id, null, app.quote_ref(q.number) || ' rev ' || r.rev || ' · ' || q.title, jsonb_build_object('pdf', case when d.revision_id is null then 'draft preview' else 'as sent' end));
  end if;
  if d.revision_id is not null then
    return jsonb_build_object('sent', true, 'doc', d.doc, 'hash', d.content_hash, 'pdf_path', d.pdf_path, 'pdf_sha256', d.pdf_sha256,
                              'file_name', app.quote_ref(q.number) || '-' || r.rev || '.pdf');
  end if;
  return jsonb_build_object('sent', false, 'doc', app.quote_customer_doc(r.id), 'file_name', app.quote_ref(q.number) || '-' || r.rev || '-DRAFT.pdf');
end;
$$;
revoke all on function public.quote_pdf_doc(uuid) from public, anon;
grant execute on function public.quote_pdf_doc(uuid) to authenticated;

-- Step 1 of sending: may it go? The customer version and its hash, for the server to make the PDF from.
create or replace function public.quote_send_prepare(p_revision uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  b text[] := app.quote_send_blockers(p_revision);
  r public.quote_revisions;
  q public.quotes;
  d jsonb;
begin
  if cardinality(b) > 0 then raise exception '%', b[1] using errcode = '22023'; end if;
  select * into r from public.quote_revisions where id = p_revision;
  select * into q from public.quotes where id = r.quote_id;
  d := app.quote_customer_doc(r.id);
  return jsonb_build_object('doc', d, 'hash', app.quote_doc_hash(d), 'quote_id', q.id, 'rev', r.rev,
                            'file_name', app.quote_ref(q.number) || '-' || r.rev || '.pdf');
end;
$$;
revoke all on function public.quote_send_prepare(uuid) from public, anon;
grant execute on function public.quote_send_prepare(uuid) to authenticated;

-- Opportunity after sending: Quoted (never backwards, never a closed one), value from the Base option where
-- the sender may change pricing (cost too with cost.view and every priced line costed), next action: chase.
create or replace function app.quote_pipeline_sent(p_quote uuid, p_rev uuid, p_follow_up date)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  q public.quotes;
  r public.quote_revisions;
  o public.crm_opportunities;
  t record;
begin
  select * into q from public.quotes where id = p_quote;
  select * into r from public.quote_revisions where id = p_rev;
  select * into o from public.crm_opportunities where id = q.opportunity_id for update;
  if o.stage in ('won', 'lost') then return; end if;
  select * into t from app.quote_option_totals(p_rev) x where x.kind = 'base' limit 1;
  update public.crm_opportunities set
    stage = case when stage in ('lead', 'enquiry', 'survey') then 'quote' else stage end,
    next_action = case when p_follow_up is not null then left('Chase ' || app.quote_ref(q.number) || ' rev ' || r.rev || ' with the client', 200) else next_action end,
    next_action_at = case when p_follow_up is not null then (p_follow_up + time '09:00') at time zone 'Europe/Malta' else next_action_at end
   where id = o.id;
  if t.sell_excl is not null and app.opportunity_pricing_can(o.id, 'pricing.edit', t.sell_excl) then
    insert into public.crm_opportunity_pricing (opportunity_id, value, cost)
    values (o.id, t.sell_excl, case when app.quote_can(q.id, 'cost.view') and t.cost is not null and t.costed_lines >= t.priced_lines then t.cost end)
    on conflict (opportunity_id) do update set value = excluded.value,
      cost = case when excluded.cost is not null then excluded.cost else public.crm_opportunity_pricing.cost end;
  end if;
end;
$$;
revoke all on function app.quote_pipeline_sent(uuid, uuid, date) from public, anon, authenticated;

-- Step 2 of sending: the server made the PDF from exactly this version (same hash) and stored it. The
-- revision is locked for good, its link made, the quote is Sent and the pipeline follows.
create or replace function public.quote_send_commit(p_revision uuid, p_hash text, p_pdf_path text, p_pdf_sha256 text, p_pdf_bytes integer,
  p_channel text, p_name text default null, p_email text default null, p_message text default null, p_follow_up date default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  b text[];
  r public.quote_revisions;
  q public.quotes;
  d jsonb;
  link public.quote_links;
  sid uuid := gen_random_uuid();
  previous uuid;
begin
  select * into r from public.quote_revisions where id = p_revision for update;
  select * into q from public.quotes where id = r.quote_id for update;
  b := app.quote_send_blockers(p_revision);
  if cardinality(b) > 0 then raise exception '%', b[1] using errcode = '22023'; end if;
  d := app.quote_customer_doc(r.id);
  if app.quote_doc_hash(d) is distinct from p_hash then
    raise exception 'The quote changed while the PDF was being made — try again' using errcode = 'PT409';
  end if;
  if p_pdf_path is null or split_part(p_pdf_path, '/', 1) <> q.id::text or split_part(p_pdf_path, '/', 2) <> 'sent' then
    raise exception 'The PDF isn''t stored in the right place' using errcode = '22023';
  end if;
  if p_channel not in ('email', 'whatsapp', 'link', 'download') then raise exception 'Choose how to send it' using errcode = '22023'; end if;
  if p_channel = 'email' and coalesce(p_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter the client''s email address' using errcode = '22023';
  end if;
  if p_follow_up is not null and p_follow_up < app.malta_today() then raise exception 'The follow-up date is in the past' using errcode = '22023'; end if;
  previous := q.sent_revision_id;

  insert into public.quote_sent_docs (revision_id, quote_id, doc, content_hash, pdf_path, pdf_sha256, pdf_bytes, sent_by)
  values (r.id, q.id, d, p_hash, p_pdf_path, lower(p_pdf_sha256), p_pdf_bytes, auth.uid());
  update public.quote_revisions set status = 'sent', frozen_at = now(), frozen_by = auth.uid(), sent_at = now(), sent_by = auth.uid() where id = r.id;
  update public.quotes set status = 'sent', sent_revision_id = r.id, last_sent_at = now() where id = q.id;
  -- The previous revision's link tells the client a newer one exists (it isn't turned off).
  insert into public.quote_links (quote_id, revision_id) values (q.id, r.id) returning * into link;
  insert into public.quote_sends (id, quote_id, revision_id, link_id, channel, first, recipient_name, recipient_email, message, email_status)
  values (sid, q.id, r.id, link.id, p_channel, true, nullif(left(btrim(coalesce(p_name, '')), 160), ''), nullif(lower(btrim(coalesce(p_email, ''))), ''),
          nullif(left(btrim(coalesce(p_message, '')), 4000), ''), case when p_channel = 'email' then 'pending' else 'not_needed' end);
  insert into public.quote_events (quote_id, revision_id, kind, detail)
  values (q.id, r.id, 'sent', jsonb_strip_nulls(jsonb_build_object('rev', r.rev, 'channel', p_channel, 'to', nullif(lower(btrim(coalesce(p_email, ''))), ''),
          'pdf_sha256', lower(p_pdf_sha256), 'replaces', (select x.rev from public.quote_revisions x where x.id = previous))));
  perform app.audit('sent', 'quote', q.id, null, app.quote_ref(q.number) || ' rev ' || r.rev || ' · ' || q.title,
    jsonb_strip_nulls(jsonb_build_object('channel', p_channel, 'to', nullif(lower(btrim(coalesce(p_email, ''))), ''), 'pdf_sha256', lower(p_pdf_sha256))));
  perform app.quote_pipeline_sent(q.id, r.id, p_follow_up);
  return jsonb_build_object('send_id', sid, 'token', link.token);
end;
$$;
revoke all on function public.quote_send_commit(uuid, text, text, text, integer, text, text, text, text, date) from public, anon;
grant execute on function public.quote_send_commit(uuid, text, text, text, integer, text, text, text, text, date) to authenticated;

-- Share a sent revision again (email it again, copy the link, WhatsApp, download). Nothing changes in it.
create or replace function public.quote_share(p_revision uuid, p_channel text, p_name text default null, p_email text default null, p_message text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  r public.quote_revisions;
  q public.quotes;
  link public.quote_links;
  sid uuid := gen_random_uuid();
begin
  select * into r from public.quote_revisions where id = p_revision;
  select * into q from public.quotes where id = r.quote_id;
  if r.id is null or not app.quote_visible(q.id) then raise exception 'That quote doesn''t exist' using errcode = 'P0002'; end if;
  if not (app.quote_can(q.id, 'quote.send') and app.quote_can(q.id, 'pricing.view')) then
    raise exception 'You don''t have permission to send quotes (Send quotes)' using errcode = '42501';
  end if;
  if r.status <> 'sent' or q.status <> 'sent' then raise exception 'Only a sent revision of a live quote can be shared' using errcode = '22023'; end if;
  if not coalesce((select s.sending_enabled from public.company_settings s where s.id), false) then
    raise exception 'Sending is turned off (Admin → Company & PDF)' using errcode = '22023';
  end if;
  if p_channel not in ('email', 'whatsapp', 'link', 'download') then raise exception 'Choose how to share it' using errcode = '22023'; end if;
  if p_channel = 'email' and coalesce(p_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter the client''s email address' using errcode = '22023';
  end if;
  select * into link from public.quote_links where revision_id = r.id and revoked_at is null;
  if link.id is null then
    insert into public.quote_links (quote_id, revision_id) values (q.id, r.id) returning * into link;
  end if;
  insert into public.quote_sends (id, quote_id, revision_id, link_id, channel, recipient_name, recipient_email, message, email_status)
  values (sid, q.id, r.id, link.id, p_channel, nullif(left(btrim(coalesce(p_name, '')), 160), ''), nullif(lower(btrim(coalesce(p_email, ''))), ''),
          nullif(left(btrim(coalesce(p_message, '')), 4000), ''), case when p_channel = 'email' then 'pending' else 'not_needed' end);
  insert into public.quote_events (quote_id, revision_id, kind, detail)
  values (q.id, r.id, 'shared', jsonb_strip_nulls(jsonb_build_object('rev', r.rev, 'channel', p_channel, 'to', nullif(lower(btrim(coalesce(p_email, ''))), ''))));
  perform app.audit('shared', 'quote', q.id, null, app.quote_ref(q.number) || ' rev ' || r.rev || ' · ' || q.title,
    jsonb_strip_nulls(jsonb_build_object('channel', p_channel, 'to', nullif(lower(btrim(coalesce(p_email, ''))), ''))));
  return jsonb_build_object('send_id', sid, 'token', link.token);
end;
$$;
revoke all on function public.quote_share(uuid, text, text, text, text) from public, anon;
grant execute on function public.quote_share(uuid, text, text, text, text) to authenticated;

-- The server reports whether the email went (only for a sending of mine).
create or replace function public.quote_send_email_result(p_send uuid, p_ok boolean, p_error text default null)
returns void language sql volatile security definer set search_path = '' as $$
  update public.quote_sends set email_status = case when p_ok then 'sent' else 'failed' end,
         email_error = case when p_ok then null else left(coalesce(p_error, 'It didn''t send'), 500) end
   where id = p_send and sent_by = auth.uid() and channel = 'email' and email_status = 'pending'
$$;
revoke all on function public.quote_send_email_result(uuid, boolean, text) from public, anon;
grant execute on function public.quote_send_email_result(uuid, boolean, text) to authenticated;

-- The link's token (a secret): only for people who may send.
create or replace function public.quote_link_token(p_revision uuid)
returns text language sql stable security definer set search_path = '' as $$
  select l.token from public.quote_links l
   where l.revision_id = p_revision and l.revoked_at is null
     and app.quote_can(l.quote_id, 'quote.send') and app.quote_can(l.quote_id, 'pricing.view')
$$;
revoke all on function public.quote_link_token(uuid) from public, anon;
grant execute on function public.quote_link_token(uuid) to authenticated;

create or replace function public.quote_link_revoke(p_revision uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  l public.quote_links;
  q public.quotes;
begin
  select * into l from public.quote_links where revision_id = p_revision and revoked_at is null for update;
  if l.id is null then raise exception 'There''s no live link' using errcode = 'P0002'; end if;
  select * into q from public.quotes where id = l.quote_id;
  if not app.quote_can(q.id, 'quote.send') then raise exception 'You don''t have permission to send quotes (Send quotes)' using errcode = '42501'; end if;
  update public.quote_links set revoked_at = now(), revoked_by = auth.uid() where id = l.id;
  insert into public.quote_events (quote_id, revision_id, kind) values (q.id, l.revision_id, 'link_revoked');
  perform app.audit('link turned off', 'quote', q.id, null, app.quote_ref(q.number) || ' · ' || q.title, '{}'::jsonb);
end;
$$;
revoke all on function public.quote_link_revoke(uuid) from public, anon;
grant execute on function public.quote_link_revoke(uuid) to authenticated;

-- ------------------------------------------------------------------ 12. The client's link (no login)
-- What was sent (never costs), and whether a newer revision replaced it or it expired. A withdrawn quote or
-- a turned-off link shows nothing. p_count: false when one of our staff opens it (the server knows).
create or replace function public.quote_link_open(p_token text, p_count boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  l public.quote_links;
  q public.quotes;
  r public.quote_revisions;
  d public.quote_sent_docs;
  latest text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return null; end if;
  select * into l from public.quote_links where token = p_token and revoked_at is null;
  if l.id is null then return null; end if;
  select * into q from public.quotes where id = l.quote_id;
  if q.status = 'withdrawn' then return null; end if;
  select * into r from public.quote_revisions where id = l.revision_id;
  select * into d from public.quote_sent_docs where revision_id = l.revision_id;
  if d.revision_id is null then return null; end if;
  if p_count then
    update public.quote_links set view_count = view_count + 1, last_viewed_at = now(), first_viewed_at = coalesce(first_viewed_at, now()) where id = l.id;
    if l.first_viewed_at is null then
      insert into public.quote_events (quote_id, revision_id, kind, created_by) values (q.id, r.id, 'viewed', null);
      perform app.notify(q.owner_id, 'quote_viewed', 'The client opened ' || app.quote_ref(q.number) || ' rev ' || r.rev, q.title, '/crm/quotes/' || q.id, null, null, null);
    end if;
  end if;
  select x.rev into latest from public.quote_revisions x where x.id = q.sent_revision_id and x.id <> r.id;
  return jsonb_build_object('doc', d.doc, 'sent_at', d.sent_at, 'valid_until', r.valid_until,
    'expired', r.valid_until < app.malta_today(), 'replaced_by', latest,
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'kind', a.kind, 'size', a.size_bytes) order by a.created_at, a.name)
                         from public.quote_attachments a where a.revision_id = r.id and a.include_in_pack), '[]'::jsonb));
end;
$$;
revoke all on function public.quote_link_open(text, boolean) from public;
grant execute on function public.quote_link_open(text, boolean) to anon, authenticated;

-- A file from the link: the sent PDF (p_file null) or an attachment the client may see. Logged (at most once
-- an hour per file) in the quote's history.
create or replace function public.quote_link_file(p_token text, p_file uuid default null)
returns table (storage_path text, file_name text) language plpgsql volatile security definer set search_path = '' as $$
declare
  l public.quote_links;
  q public.quotes;
  r public.quote_revisions;
  v_path text;
  v_name text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return; end if;
  select * into l from public.quote_links where token = p_token and revoked_at is null;
  if l.id is null then return; end if;
  select * into q from public.quotes where id = l.quote_id;
  if q.status = 'withdrawn' then return; end if;
  select * into r from public.quote_revisions where id = l.revision_id;
  if p_file is null then
    select d.pdf_path, app.quote_ref(q.number) || '-' || r.rev || '.pdf' into v_path, v_name from public.quote_sent_docs d where d.revision_id = r.id;
  else
    select a.storage_path, a.name into v_path, v_name from public.quote_attachments a where a.id = p_file and a.revision_id = r.id and a.include_in_pack;
  end if;
  if v_path is null then return; end if;
  if not exists (select 1 from public.quote_events e where e.revision_id = r.id and e.kind = 'downloaded' and e.created_by is null
                  and e.detail ->> 'file' = v_name and e.created_at > now() - interval '1 hour') then
    insert into public.quote_events (quote_id, revision_id, kind, detail, created_by) values (q.id, r.id, 'downloaded', jsonb_build_object('file', v_name, 'by', 'client'), null);
  end if;
  return query select v_path, v_name;
end;
$$;
revoke all on function public.quote_link_file(text, uuid) from public;
grant execute on function public.quote_link_file(text, uuid) to anon, authenticated;

-- ------------------------------------------------------------------ 13. Attachments (draft revisions only)
create or replace function public.quote_attachment_add(p_revision uuid, p_path text, p_name text, p_kind text default 'other',
  p_size bigint default null, p_visible boolean default true)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  r public.quote_revisions;
  q public.quotes;
  f uuid := gen_random_uuid();
begin
  select * into r from public.quote_revisions where id = p_revision;
  select * into q from public.quotes where id = r.quote_id;
  if r.id is null or not app.quote_visible(q.id) then raise exception 'That quote doesn''t exist' using errcode = 'P0002'; end if;
  if not app.quote_editable(q.id) then raise exception 'You can''t change this quote' using errcode = '42501'; end if;
  if r.status <> 'draft' then raise exception 'Revision % is locked — files can''t be added', r.rev using errcode = '42501'; end if;
  if p_path is null or split_part(p_path, '/', 1) <> q.id::text or split_part(p_path, '/', 2) <> 'files' or p_path ~ '\.\.' then
    raise exception 'That file isn''t this quote''s' using errcode = '22023';
  end if;
  if (select count(*) from public.quote_attachments a where a.revision_id = r.id) >= 30 then
    raise exception 'A revision has at most 30 files' using errcode = '22023';
  end if;
  insert into public.quote_attachments (id, quote_id, revision_id, storage_path, name, kind, size_bytes, include_in_pack)
  values (f, q.id, r.id, p_path, left(btrim(p_name), 200), coalesce(nullif(p_kind, ''), 'other'), p_size, coalesce(p_visible, true));
  insert into public.quote_events (quote_id, revision_id, kind, detail)
  values (q.id, r.id, 'file_added', jsonb_build_object('file', left(btrim(p_name), 200), 'customer', coalesce(p_visible, true)));
  perform app.audit('file added', 'quote', q.id, null, app.quote_ref(q.number) || ' rev ' || r.rev || ' · ' || q.title,
    jsonb_build_object('file', left(btrim(p_name), 200), 'customer can see', coalesce(p_visible, true)));
  return f;
end;
$$;
revoke all on function public.quote_attachment_add(uuid, text, text, text, bigint, boolean) from public, anon;
grant execute on function public.quote_attachment_add(uuid, text, text, text, bigint, boolean) to authenticated;

create or replace function public.quote_attachment_update(p_file uuid, p_visible boolean, p_kind text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  a public.quote_attachments;
  q public.quotes;
begin
  select * into a from public.quote_attachments where id = p_file;
  select * into q from public.quotes where id = a.quote_id;
  if a.id is null or not app.quote_visible(q.id) then raise exception 'That file doesn''t exist' using errcode = 'P0002'; end if;
  if not app.quote_editable(q.id) then raise exception 'You can''t change this quote' using errcode = '42501'; end if;
  update public.quote_attachments set include_in_pack = coalesce(p_visible, include_in_pack), kind = coalesce(nullif(p_kind, ''), kind) where id = a.id;
  insert into public.quote_events (quote_id, revision_id, kind, detail)
  values (q.id, a.revision_id, 'file_changed', jsonb_build_object('file', a.name, 'customer', coalesce(p_visible, a.include_in_pack)));
  perform app.audit('file changed', 'quote', q.id, null, app.quote_ref(q.number) || ' · ' || q.title,
    jsonb_build_object('file', a.name, 'customer can see', coalesce(p_visible, a.include_in_pack)));
end;
$$;
revoke all on function public.quote_attachment_update(uuid, boolean, text) from public, anon;
grant execute on function public.quote_attachment_update(uuid, boolean, text) to authenticated;

-- Returns the stored file to delete, or null while another revision still uses it (revisions share files).
create or replace function public.quote_attachment_remove(p_file uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  a public.quote_attachments;
  q public.quotes;
begin
  select * into a from public.quote_attachments where id = p_file;
  select * into q from public.quotes where id = a.quote_id;
  if a.id is null or not app.quote_visible(q.id) then raise exception 'That file doesn''t exist' using errcode = 'P0002'; end if;
  if not app.quote_editable(q.id) then raise exception 'You can''t change this quote' using errcode = '42501'; end if;
  delete from public.quote_attachments where id = a.id;
  insert into public.quote_events (quote_id, revision_id, kind, detail) values (q.id, a.revision_id, 'file_removed', jsonb_build_object('file', a.name));
  perform app.audit('file removed', 'quote', q.id, null, app.quote_ref(q.number) || ' · ' || q.title, jsonb_build_object('file', a.name));
  if exists (select 1 from public.quote_attachments x where x.storage_path = a.storage_path) then return null; end if;
  return a.storage_path;
end;
$$;
revoke all on function public.quote_attachment_remove(uuid) from public, anon;
grant execute on function public.quote_attachment_remove(uuid) to authenticated;

-- Staff download: anyone who sees the quote. Audited, at most once every 10 minutes per file and person.
create or replace function public.quote_attachment_download(p_file uuid)
returns table (storage_path text, file_name text) language plpgsql volatile security definer set search_path = '' as $$
declare
  a public.quote_attachments;
  q public.quotes;
begin
  select * into a from public.quote_attachments where id = p_file;
  select * into q from public.quotes where id = a.quote_id;
  if a.id is null or not app.quote_visible(q.id) then return; end if;
  if not exists (select 1 from public.quote_events e where e.revision_id = a.revision_id and e.kind = 'downloaded' and e.created_by = auth.uid()
                  and e.detail ->> 'file' = a.name and e.created_at > now() - interval '10 minutes') then
    insert into public.quote_events (quote_id, revision_id, kind, detail) values (q.id, a.revision_id, 'downloaded', jsonb_build_object('file', a.name));
    perform app.audit('downloaded', 'quote file', q.id, null, app.quote_ref(q.number) || ' · ' || a.name, '{}'::jsonb);
  end if;
  return query select a.storage_path, a.name;
end;
$$;
revoke all on function public.quote_attachment_download(uuid) from public, anon;
grant execute on function public.quote_attachment_download(uuid) to authenticated;

-- ------------------------------------------------------------------ 14. Reminders, withdraw / reopen
-- "I reminded the client" (by phone, email or WhatsApp — reminding is manual). Quiets the reminder for 3 days.
create or replace function public.quote_record_reminder(p_quote uuid, p_channel text, p_note text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  q public.quotes;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or not app.quote_visible(q.id) then raise exception 'That quote doesn''t exist' using errcode = 'P0002'; end if;
  if not (app.quote_editable(q.id) or app.quote_can(q.id, 'quote.send')) then raise exception 'You can''t change this quote' using errcode = '42501'; end if;
  if q.status <> 'sent' then raise exception 'Only a sent quote can be chased' using errcode = '22023'; end if;
  if p_channel not in ('phone', 'email', 'whatsapp', 'meeting', 'other') then raise exception 'How did you remind them?' using errcode = '22023'; end if;
  update public.quotes set last_reminded_at = now() where id = q.id;
  insert into public.quote_events (quote_id, revision_id, kind, note, detail)
  values (q.id, q.sent_revision_id, 'reminded', nullif(left(btrim(coalesce(p_note, '')), 1000), ''), jsonb_build_object('channel', p_channel));
  perform app.audit('reminded', 'quote', q.id, null, app.quote_ref(q.number) || ' · ' || q.title, jsonb_build_object('channel', p_channel));
end;
$$;
revoke all on function public.quote_record_reminder(uuid, text, text) from public, anon;
grant execute on function public.quote_record_reminder(uuid, text, text) to authenticated;

-- Withdraw (the client's link stops working, an approval still waiting is cancelled, the opportunity gets a
-- next action) or reopen (back to Sent if it was sent, otherwise Draft).
create or replace function public.quote_set_status(p_quote uuid, p_status text, p_note text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  q public.quotes;
  target text;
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
  target := case when p_status = 'withdrawn' then 'withdrawn' when q.sent_revision_id is not null then 'sent' else 'draft' end;
  if (p_status = 'withdrawn') = (q.status = 'withdrawn') then return; end if;
  if p_status = 'withdrawn' then
    update public.quote_approvals set status = 'cancelled', decided_at = now(), decided_by = auth.uid(), decision_note = 'Quote withdrawn'
     where quote_id = q.id and status = 'pending';
    update public.quote_revisions set status = 'draft' where quote_id = q.id and status in ('pending_approval', 'approved');
    if q.sent_revision_id is not null then
      update public.crm_opportunities set next_action = left(app.quote_ref(q.number) || ' was withdrawn — decide the next step', 200), next_action_at = now()
       where id = q.opportunity_id and stage not in ('won', 'lost');
    end if;
  end if;
  update public.quotes set status = target where id = q.id;
  insert into public.quote_events (quote_id, revision_id, kind, note)
  values (q.id, q.current_revision_id, case p_status when 'withdrawn' then 'withdrawn' else 'reopened' end, nullif(left(btrim(coalesce(p_note, '')), 1000), ''));
  perform app.audit(case p_status when 'withdrawn' then 'withdrawn' else 'reopened' end, 'quote', q.id, null, app.quote_ref(q.number) || ' · ' || q.title, '{}'::jsonb);
end;
$$;
revoke all on function public.quote_set_status(uuid, text, text) from public, anon;
grant execute on function public.quote_set_status(uuid, text, text) to authenticated;

-- ------------------------------------------------------------------ 15. RLS (reading; every change goes through the functions)
alter table public.company_settings enable row level security;
alter table public.quote_terms_library enable row level security;
alter table public.quote_approvals enable row level security;
alter table public.quote_sent_docs enable row level security;
alter table public.quote_links enable row level security;
alter table public.quote_sends enable row level security;

-- Company details are printed on every quote: CRM users read them; administrators change them.
create policy "company settings: CRM reads" on public.company_settings for select to authenticated using (app.has_crm() or app.is_admin());
create policy "company settings: administrators change" on public.company_settings for update to authenticated using (app.is_admin()) with check (app.is_admin());
create policy "quote terms: CRM reads" on public.quote_terms_library for select to authenticated using (app.has_crm());
create policy "quote terms: CRM managers change" on public.quote_terms_library for all to authenticated
  using (app.is_admin() or app.is_crm_manager()) with check (app.is_admin() or app.is_crm_manager());
create policy "quote approvals: who sees the quote" on public.quote_approvals for select to authenticated using (app.quote_visible(quote_id));
-- What was sent carries the prices: pricing.view.
create policy "quote sent docs: pricing.view" on public.quote_sent_docs for select to authenticated using (app.quote_can(quote_id, 'pricing.view'));
create policy "quote links: who sees the quote" on public.quote_links for select to authenticated using (app.quote_visible(quote_id));
create policy "quote sends: who sees the quote" on public.quote_sends for select to authenticated using (app.quote_visible(quote_id));

revoke all on public.company_settings, public.quote_terms_library, public.quote_approvals, public.quote_sent_docs,
  public.quote_links, public.quote_sends from public, anon, authenticated;
grant select, update on public.company_settings to authenticated;
grant select, insert, update, delete on public.quote_terms_library to authenticated;
grant select on public.quote_approvals, public.quote_sent_docs, public.quote_sends to authenticated;
-- Never the token (a secret): quote_link_token gives it to people who may send.
grant select (id, quote_id, revision_id, created_by, created_at, revoked_at, revoked_by, first_viewed_at, last_viewed_at, view_count)
  on public.quote_links to authenticated;
grant all on public.company_settings, public.quote_terms_library, public.quote_approvals, public.quote_sent_docs,
  public.quote_links, public.quote_sends to service_role;
