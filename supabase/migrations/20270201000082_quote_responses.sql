-- =====================================================================
-- 0082 · Quotes, step 3: the client answers online (Prompt 25C)
--   1. On the quote link the client can Accept, Decline or Ask for changes for the sent revision that is
--      still current (not withdrawn, not expired, not replaced by a newer one). Accepting needs one of the
--      main options (Base or an alternative) and any add-ons they want.
--   2. Proof it was them: the name they typed plus a 6-digit code emailed to an address the quote was sent to
--      (or the quote's contact). The code is made and checked only by the server (service role): a browser with
--      the link can't ask the database for it. 15 minutes, 5 tries, 5 codes an hour per link.
--   3. What they answered is kept for good and never changes: the options chosen and their totals (from the
--      customer version that was sent, so they match the PDF), the PDF's SHA-256, the time, the IP address and
--      the browser (user agent) — enough to show who answered, nothing more.
--   4. The quote shows the answer (Accepted / Declined / Changes requested). Accepted and Declined are final
--      for that revision; after Ask for changes the client can still accept or decline it. An accepted quote
--      can't get a new revision (make a new quote for extra work).
--   5. Staff: the owner (and whoever sent it) is told, without amounts. The opportunity gets a next action due
--      now; the value follows what was accepted. Won / lost stay a person's decision (they need a reason).
-- Rollback (tested; refuses once a client has answered): supabase/rollbacks/20270201000082_quote_responses.sql
-- =====================================================================

-- ------------------------------------------------------------------ 1. The answer on the quote
alter table public.quotes
  add column client_response    text check (client_response in ('accepted', 'declined', 'changes_requested')),
  add column client_response_at timestamptz;

alter table public.quote_events drop constraint quote_events_kind_check;
alter table public.quote_events add constraint quote_events_kind_check check (kind in (
  'created', 'revision', 'edited', 'withdrawn', 'reopened', 'owner',
  'approval_requested', 'approved', 'rejected', 'changes_requested', 'approval_cancelled', 'back_to_draft',
  'sent', 'shared', 'viewed', 'link_revoked', 'reminded', 'exported', 'downloaded', 'file_added', 'file_changed', 'file_removed',
  'client_accepted', 'client_declined', 'client_changes'));

-- ------------------------------------------------------------------ 2. Tables
-- One row per answer. Never changed or deleted.
create table public.quote_responses (
  id            uuid primary key default gen_random_uuid(),
  quote_id      uuid not null references public.quotes (id) on delete cascade,
  revision_id   uuid not null references public.quote_revisions (id) on delete cascade,
  link_id       uuid references public.quote_links (id) on delete set null,
  kind          text not null check (kind in ('accepted', 'declined', 'changes_requested')),
  rev           text not null,
  options       jsonb not null default '[]'::jsonb,   -- [{ index, label, kind, sell_excl, vat_total, sell_incl }] as sent
  sell_excl     numeric(14, 2),
  vat_total     numeric(14, 2),
  sell_incl     numeric(14, 2),
  signer_name   text not null check (char_length(btrim(signer_name)) between 2 and 120),
  signer_email  text not null check (char_length(signer_email) <= 254),
  message       text check (char_length(message) <= 2000),
  content_hash  text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  pdf_sha256    text not null check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  ip            text check (char_length(ip) <= 64),
  user_agent    text check (char_length(user_agent) <= 300),
  created_at    timestamptz not null default clock_timestamp(),
  constraint quote_responses_accepts_an_option check (kind <> 'accepted' or jsonb_array_length(options) >= 1),
  constraint quote_responses_changes_say_what check (kind <> 'changes_requested' or char_length(btrim(coalesce(message, ''))) >= 3)
);
create index quote_responses_quote on public.quote_responses (quote_id, created_at);
-- Accepted or declined once per revision.
create unique index quote_responses_one_final on public.quote_responses (revision_id) where kind in ('accepted', 'declined');

-- Codes waiting to be typed in. Only the server reads or writes these (no grants to people or the link).
create table public.quote_response_codes (
  id           uuid primary key default gen_random_uuid(),
  link_id      uuid not null references public.quote_links (id) on delete cascade,
  quote_id     uuid not null references public.quotes (id) on delete cascade,
  revision_id  uuid not null references public.quote_revisions (id) on delete cascade,
  kind         text not null check (kind in ('accepted', 'declined', 'changes_requested')),
  options      integer[] not null default '{}',
  signer_name  text not null check (char_length(btrim(signer_name)) between 2 and 120),
  signer_email text not null check (char_length(signer_email) <= 254),
  message      text check (char_length(message) <= 2000),
  code_hash    text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  attempts     integer not null default 0 check (attempts between 0 and 5),
  expires_at   timestamptz not null,
  used_at      timestamptz,
  void_at      timestamptz,
  ip           text check (char_length(ip) <= 64),
  user_agent   text check (char_length(user_agent) <= 300),
  created_at   timestamptz not null default now()
);
create index quote_response_codes_link on public.quote_response_codes (link_id, created_at);

-- ------------------------------------------------------------------ 3. Locked is locked
create or replace function app.quote_response_locked()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('app.quote_cascade', true), '') = 'on' then return old; end if;
  raise exception 'A client''s answer can''t be changed or deleted' using errcode = '42501';
end;
$$;
create trigger quote_responses_locked before update or delete on public.quote_responses
  for each row execute function app.quote_response_locked();

-- The answer on the quote moves only through the functions below; a newly sent revision clears it.
create or replace function app.quote_client_response_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.sent_revision_id is distinct from old.sent_revision_id then
    new.client_response := null; new.client_response_at := null;
  elsif (new.client_response is distinct from old.client_response or new.client_response_at is distinct from old.client_response_at)
        and coalesce(current_setting('app.quote_client', true), '') <> 'on' then
    raise exception 'Only the client can answer a quote (on their link)' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger quotes_client_response before update on public.quotes
  for each row execute function app.quote_client_response_before();

-- An accepted quote keeps what was accepted: no new revision.
create or replace function app.quote_revision_after_accept()
returns trigger language plpgsql set search_path = '' as $$
declare
  q public.quotes;
begin
  select * into q from public.quotes where id = new.quote_id;
  if q.client_response = 'accepted' then
    raise exception 'QUO-% was accepted by the client — make a new quote for any extra work', q.number using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger quote_revisions_not_after_accept before insert on public.quote_revisions
  for each row execute function app.quote_revision_after_accept();

-- ------------------------------------------------------------------ 4. Helpers
create or replace function app.mask_email(p_email text)
returns text language sql immutable set search_path = '' as $$
  select case when p_email is null or position('@' in p_email) < 2 then null
              else left(p_email, 1) || '•••' || substr(p_email, position('@' in p_email) - 1, 1) || substr(p_email, position('@' in p_email)) end
$$;

-- Where the code may go: the addresses this revision was emailed to, and the quote's contact. Sorted, so the
-- page can refer to them by position without ever showing them in full.
create or replace function app.quote_response_emails(p_rev uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(e order by e), '{}') from (
    select distinct lower(btrim(x.e)) as e from (
      select s.recipient_email as e from public.quote_sends s where s.revision_id = p_rev and s.channel = 'email' and s.recipient_email is not null
      union all
      select d.doc -> 'client' -> 'contact' ->> 'email' from public.quote_sent_docs d where d.revision_id = p_rev
    ) x where x.e ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ) y
$$;
revoke all on function app.quote_response_emails(uuid) from public, anon, authenticated;

-- Can the client answer on this link now? Empty: yes; otherwise why not (plain English for the page).
create or replace function app.quote_link_answerable(p_link uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  l public.quote_links;
  q public.quotes;
  r public.quote_revisions;
begin
  select * into l from public.quote_links where id = p_link;
  if l.id is null or l.revoked_at is not null then return 'This link was turned off'; end if;
  select * into q from public.quotes where id = l.quote_id;
  select * into r from public.quote_revisions where id = l.revision_id;
  if q.status = 'withdrawn' then return 'This quotation was withdrawn'; end if;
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

-- The options chosen, checked against what was sent: [{ index, label, kind, sell_excl, vat_total, sell_incl }].
create or replace function app.quote_response_options(p_doc jsonb, p_kind text, p_options integer[])
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  n integer := jsonb_array_length(coalesce(p_doc -> 'options', '[]'::jsonb));
  mains integer := 0;
  has_main boolean;
  i integer;
  o jsonb;
  out jsonb := '[]'::jsonb;
begin
  select count(*) > 0 into has_main from jsonb_array_elements(coalesce(p_doc -> 'options', '[]'::jsonb)) e where e ->> 'kind' in ('base', 'alternative');
  foreach i in array coalesce(p_options, '{}') loop
    if i is null or i < 0 or i >= n then raise exception 'Choose from the options on the quotation' using errcode = '22023'; end if;
    if out @> jsonb_build_array(jsonb_build_object('index', i)) then continue; end if;
    o := p_doc -> 'options' -> i;
    if o ->> 'kind' in ('base', 'alternative') then mains := mains + 1; end if;
    out := out || jsonb_build_array(jsonb_build_object('index', i, 'label', o ->> 'label', 'kind', o ->> 'kind',
      'sell_excl', (o ->> 'sell_excl')::numeric, 'vat_total', (o ->> 'vat_total')::numeric, 'sell_incl', (o ->> 'sell_incl')::numeric));
  end loop;
  if mains > 1 then raise exception 'Choose one main option (the base price or one alternative)' using errcode = '22023'; end if;
  if p_kind = 'accepted' then
    if has_main and mains = 0 then raise exception 'Choose the base price or an alternative to accept' using errcode = '22023'; end if;
    if jsonb_array_length(out) = 0 then raise exception 'Choose what you accept' using errcode = '22023'; end if;
  end if;
  return out;
end;
$$;
revoke all on function app.quote_response_options(jsonb, text, integer[]) from public, anon, authenticated;

-- ------------------------------------------------------------------ 5. The link (what the page shows)
-- As 0081, plus: a withdrawn quote says so (no prices), the client's answer so far, and whether / where a code
-- can be sent (masked addresses only).
create or replace function public.quote_link_open(p_token text, p_count boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  l public.quote_links;
  q public.quotes;
  r public.quote_revisions;
  d public.quote_sent_docs;
  latest text;
  why text;
  emails text[];
  last public.quote_responses;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return null; end if;
  select * into l from public.quote_links where token = p_token and revoked_at is null;
  if l.id is null then return null; end if;
  select * into q from public.quotes where id = l.quote_id;
  select * into r from public.quote_revisions where id = l.revision_id;
  if q.status = 'withdrawn' then
    return jsonb_build_object('withdrawn', true, 'ref', app.quote_ref(q.number), 'rev', r.rev, 'title', q.title);
  end if;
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
  why := app.quote_link_answerable(l.id);
  emails := app.quote_response_emails(r.id);
  select * into last from public.quote_responses x where x.revision_id = r.id order by x.created_at desc limit 1;
  return jsonb_build_object('doc', d.doc, 'sent_at', d.sent_at, 'valid_until', r.valid_until,
    'expired', r.valid_until < app.malta_today(), 'replaced_by', latest,
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'kind', a.kind, 'size', a.size_bytes) order by a.created_at, a.name)
                         from public.quote_attachments a where a.revision_id = r.id and a.include_in_pack), '[]'::jsonb),
    'respond', jsonb_build_object(
      'open', why = '' and cardinality(emails) > 0,
      'why', case when why <> '' then why when cardinality(emails) = 0 then 'To answer, reply to the email or message this quotation came with' end,
      'emails', (select coalesce(jsonb_agg(app.mask_email(e) order by n), '[]'::jsonb) from unnest(emails) with ordinality as t(e, n)),
      'last', case when last.id is not null then jsonb_build_object('kind', last.kind, 'at', last.created_at, 'name', last.signer_name,
                'options', (select coalesce(jsonb_agg(o ->> 'label' order by (o ->> 'index')::int), '[]'::jsonb) from jsonb_array_elements(last.options) o),
                'sell_excl', last.sell_excl, 'vat_total', last.vat_total, 'sell_incl', last.sell_incl, 'message', last.message) end));
end;
$$;
revoke all on function public.quote_link_open(text, boolean) from public;
grant execute on function public.quote_link_open(text, boolean) to anon, authenticated;

-- ------------------------------------------------------------------ 6. Answering (server only)
-- Step 1: checks the answer and makes a code for the chosen address. Returns the code so the server can email
-- it — which is why only the service role may call this.
create or replace function public.quote_response_start(p_token text, p_kind text, p_options integer[], p_name text, p_email_index integer,
  p_message text default null, p_ip text default null, p_user_agent text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  l public.quote_links;
  q public.quotes;
  r public.quote_revisions;
  d public.quote_sent_docs;
  why text;
  emails text[];
  v_email text;
  v_code text;
  v_id uuid := gen_random_uuid();
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 120);
  v_msg text := nullif(left(btrim(coalesce(p_message, '')), 2000), '');
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then raise exception 'This link isn''t available' using errcode = 'P0002'; end if;
  select * into l from public.quote_links where token = p_token and revoked_at is null for update;
  if l.id is null then raise exception 'This link isn''t available' using errcode = 'P0002'; end if;
  why := app.quote_link_answerable(l.id);
  if why <> '' then raise exception '%', why using errcode = '22023'; end if;
  if p_kind not in ('accepted', 'declined', 'changes_requested') then raise exception 'Choose Accept, Decline or Ask for changes' using errcode = '22023'; end if;
  if char_length(v_name) < 2 then raise exception 'Type your full name' using errcode = '22023'; end if;
  if p_kind = 'changes_requested' and char_length(coalesce(v_msg, '')) < 3 then raise exception 'Say what you''d like changed' using errcode = '22023'; end if;
  select * into q from public.quotes where id = l.quote_id;
  select * into r from public.quote_revisions where id = l.revision_id;
  select * into d from public.quote_sent_docs where revision_id = r.id;
  perform app.quote_response_options(d.doc, p_kind, p_options);
  emails := app.quote_response_emails(r.id);
  if p_email_index is null or p_email_index < 0 or p_email_index >= cardinality(emails) then
    raise exception 'Choose where to send the code' using errcode = '22023';
  end if;
  v_email := emails[p_email_index + 1];
  if (select count(*) from public.quote_response_codes c where c.link_id = l.id and c.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many codes for this quotation — try again in an hour' using errcode = 'P0001';
  end if;
  update public.quote_response_codes set void_at = now() where link_id = l.id and used_at is null and void_at is null;
  v_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.quote_response_codes (id, link_id, quote_id, revision_id, kind, options, signer_name, signer_email, message, code_hash,
                                           expires_at, ip, user_agent)
  values (v_id, l.id, q.id, r.id, p_kind, coalesce(p_options, '{}'), v_name, v_email, v_msg,
          encode(sha256(convert_to(v_id::text || ':' || v_code, 'UTF8')), 'hex'), now() + interval '15 minutes',
          nullif(left(btrim(coalesce(p_ip, '')), 64), ''), nullif(left(btrim(coalesce(p_user_agent, '')), 300), ''));
  return jsonb_build_object('code_id', v_id, 'code', v_code, 'email', v_email, 'masked', app.mask_email(v_email),
    'ref', app.quote_ref(q.number), 'rev', r.rev, 'title', q.title);
end;
$$;
revoke all on function public.quote_response_start(text, text, integer[], text, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.quote_response_start(text, text, integer[], text, integer, text, text, text) to service_role;

-- The server couldn't email the code: it doesn't count against the client.
create or replace function public.quote_response_void(p_code uuid)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.quote_response_codes where id = p_code and used_at is null
$$;
revoke all on function public.quote_response_void(uuid) from public, anon, authenticated;
grant execute on function public.quote_response_void(uuid) to service_role;

-- What an answer does to the pipeline: a next action due now, the value from what was accepted.
create or replace function app.quote_pipeline_response(p_quote uuid, p_rev uuid, p_kind text, p_value numeric)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  q public.quotes;
  r public.quote_revisions;
  o public.crm_opportunities;
  ref text;
begin
  select * into q from public.quotes where id = p_quote;
  select * into r from public.quote_revisions where id = p_rev;
  select * into o from public.crm_opportunities where id = q.opportunity_id for update;
  if o.id is null or o.stage in ('won', 'lost') then return; end if;
  ref := app.quote_ref(q.number) || ' rev ' || r.rev;
  update public.crm_opportunities set
    stage = case when p_kind in ('accepted', 'changes_requested') and stage in ('lead', 'enquiry', 'survey', 'quote') then 'negotiation' else stage end,
    next_action = left(case p_kind
      when 'accepted' then 'Client accepted ' || ref || ' — mark it won and convert'
      when 'declined' then 'Client declined ' || ref || ' — ask why, revise or mark it lost'
      else 'Client asked for changes to ' || ref || ' — make a new revision' end, 200),
    next_action_at = now()
   where id = o.id;
  if p_kind = 'accepted' and p_value is not null then
    insert into public.crm_opportunity_pricing (opportunity_id, value) values (o.id, p_value)
    on conflict (opportunity_id) do update set value = excluded.value;
  end if;
end;
$$;
revoke all on function app.quote_pipeline_response(uuid, uuid, text, numeric) from public, anon, authenticated;

-- Step 2: the client typed the code. Wrong codes count (5 tries) — so this returns a result rather than an
-- error, which would undo the count.
create or replace function public.quote_response_confirm(p_token text, p_code_id uuid, p_code text, p_ip text default null, p_user_agent text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  l public.quote_links;
  c public.quote_response_codes;
  q public.quotes;
  r public.quote_revisions;
  d public.quote_sent_docs;
  why text;
  opts jsonb;
  v_excl numeric;
  v_vat numeric;
  v_incl numeric;
  rid uuid := gen_random_uuid();
  ref text;
  labels text;
  told uuid[] := '{}';
  who uuid;
begin
  select * into l from public.quote_links where token = p_token and revoked_at is null for update;
  if l.id is null then return jsonb_build_object('ok', false, 'reason', 'This link isn''t available'); end if;
  select * into c from public.quote_response_codes where id = p_code_id and link_id = l.id for update;
  if c.id is null or c.void_at is not null or c.used_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'That code is no longer valid — ask for a new one', 'again', true);
  end if;
  if c.expires_at < now() then
    return jsonb_build_object('ok', false, 'reason', 'That code has expired — ask for a new one', 'again', true);
  end if;
  if c.attempts >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'Too many wrong tries — ask for a new code', 'again', true);
  end if;
  if coalesce(p_code, '') !~ '^[0-9]{6}$' or encode(sha256(convert_to(c.id::text || ':' || p_code, 'UTF8')), 'hex') <> c.code_hash then
    update public.quote_response_codes set attempts = attempts + 1, void_at = case when attempts + 1 >= 5 then now() end where id = c.id;
    return jsonb_build_object('ok', false, 'reason', case when c.attempts + 1 >= 5 then 'Too many wrong tries — ask for a new code'
      else 'That code isn''t right — check the email and try again' end, 'again', c.attempts + 1 >= 5, 'left', greatest(0, 4 - c.attempts));
  end if;
  why := app.quote_link_answerable(l.id);
  if why <> '' then
    update public.quote_response_codes set void_at = now() where id = c.id;
    return jsonb_build_object('ok', false, 'reason', why);
  end if;

  select * into q from public.quotes where id = l.quote_id for update;
  select * into r from public.quote_revisions where id = l.revision_id;
  select * into d from public.quote_sent_docs where revision_id = r.id;
  opts := app.quote_response_options(d.doc, c.kind, c.options);
  select sum((o ->> 'sell_excl')::numeric), sum((o ->> 'vat_total')::numeric), sum((o ->> 'sell_incl')::numeric)
    into v_excl, v_vat, v_incl from jsonb_array_elements(opts) o;
  update public.quote_response_codes set used_at = now() where id = c.id;
  insert into public.quote_responses (id, quote_id, revision_id, link_id, kind, rev, options, sell_excl, vat_total, sell_incl,
                                      signer_name, signer_email, message, content_hash, pdf_sha256, ip, user_agent)
  values (rid, q.id, r.id, l.id, c.kind, r.rev, opts, v_excl, v_vat, v_incl, c.signer_name, c.signer_email, c.message,
          d.content_hash, d.pdf_sha256,
          coalesce(nullif(left(btrim(coalesce(p_ip, '')), 64), ''), c.ip), coalesce(nullif(left(btrim(coalesce(p_user_agent, '')), 300), ''), c.user_agent));
  perform set_config('app.quote_client', 'on', true);
  update public.quotes set client_response = c.kind, client_response_at = now() where id = q.id;
  perform set_config('app.quote_client', 'off', true);
  insert into public.quote_events (quote_id, revision_id, kind, note, detail, created_by)
  values (q.id, r.id, case c.kind when 'accepted' then 'client_accepted' when 'declined' then 'client_declined' else 'client_changes' end,
          c.message, jsonb_build_object('by', 'client', 'name', c.signer_name, 'email', app.mask_email(c.signer_email),
            'options', (select coalesce(jsonb_agg(o ->> 'label' order by (o ->> 'index')::int), '[]'::jsonb) from jsonb_array_elements(opts) o)), null);
  ref := app.quote_ref(q.number) || ' rev ' || r.rev;
  insert into public.audit_log (actor_id, actor_name, action, entity, entity_id, title, changes)
  values (null, left('Client · ' || c.signer_name, 120), case c.kind when 'accepted' then 'accepted' when 'declined' then 'declined' else 'changes requested' end,
          'quote', q.id, left(ref || ' · ' || q.title, 300),
          jsonb_strip_nulls(jsonb_build_object('email', c.signer_email, 'options', (select jsonb_agg(o ->> 'label') from jsonb_array_elements(opts) o),
            'pdf_sha256', d.pdf_sha256, 'ip', coalesce(nullif(left(btrim(coalesce(p_ip, '')), 64), ''), c.ip))));
  perform app.quote_pipeline_response(q.id, r.id, c.kind, v_excl);

  -- Told: the owner, whoever sent it and the opportunity's owner. Never an amount.
  select string_agg(o ->> 'label', ' + ' order by (o ->> 'index')::int) into labels from jsonb_array_elements(opts) o;
  for who in
    select x from unnest(array[q.owner_id, r.sent_by, (select o.owner_id from public.crm_opportunities o where o.id = q.opportunity_id)]) x where x is not null
  loop
    if who = any (told) then continue; end if;
    told := told || who;
    perform app.notify(who, 'quote_response',
      case c.kind when 'accepted' then 'The client accepted ' when 'declined' then 'The client declined ' else 'The client asked for changes to ' end || ref,
      left(concat_ws(' · ', q.title, c.signer_name, case when c.kind = 'accepted' then labels end,
                     case when c.kind <> 'accepted' then left(c.message, 140) end), 300),
      '/crm/quotes/' || q.id, null, null, null);
  end loop;
  return jsonb_build_object('ok', true, 'kind', c.kind, 'ref', ref, 'name', c.signer_name, 'email', app.mask_email(c.signer_email),
    'options', (select coalesce(jsonb_agg(o ->> 'label' order by (o ->> 'index')::int), '[]'::jsonb) from jsonb_array_elements(opts) o),
    'sell_excl', v_excl, 'vat_total', v_vat, 'sell_incl', v_incl, 'at', now());
end;
$$;
revoke all on function public.quote_response_confirm(text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.quote_response_confirm(text, uuid, text, text, text) to service_role;

-- ------------------------------------------------------------------ 7. Staff read the answers
-- Amounts only with pricing.view; the IP address and browser only for people who may change the quote.
create or replace function public.quote_responses_for(p_quote uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  money boolean;
  evidence boolean;
begin
  if not app.quote_visible(p_quote) then return '[]'::jsonb; end if;
  money := app.quote_can(p_quote, 'pricing.view');
  evidence := app.quote_editable(p_quote) or app.is_admin();
  return coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', x.id, 'revision_id', x.revision_id, 'rev', x.rev, 'kind', x.kind, 'at', x.created_at,
      'name', x.signer_name, 'email', x.signer_email, 'message', x.message,
      'options', case when money then x.options
                      else (select coalesce(jsonb_agg(jsonb_build_object('index', o -> 'index', 'label', o -> 'label', 'kind', o -> 'kind')), '[]'::jsonb)
                              from jsonb_array_elements(x.options) o) end,
      'sell_excl', case when money then x.sell_excl end, 'vat_total', case when money then x.vat_total end,
      'sell_incl', case when money then x.sell_incl end,
      'pdf_sha256', x.pdf_sha256, 'content_hash', x.content_hash,
      'ip', case when evidence then x.ip end, 'user_agent', case when evidence then x.user_agent end))
    order by x.created_at desc) from public.quote_responses x where x.quote_id = p_quote), '[]'::jsonb);
end;
$$;
revoke all on function public.quote_responses_for(uuid) from public, anon;
grant execute on function public.quote_responses_for(uuid) to authenticated;

-- ------------------------------------------------------------------ 8. RLS: nobody reads these directly
alter table public.quote_responses enable row level security;
alter table public.quote_response_codes enable row level security;
revoke all on public.quote_responses, public.quote_response_codes from public, anon, authenticated;
grant all on public.quote_responses, public.quote_response_codes to service_role;
