-- =====================================================================
-- 0079 · The rest of the tender workflow (Prompt 24D)
--
--   1. Messages: one thread per tender. Each message is Internal (Orion: staff and tender-only
--      specialists who see the tender) or Shared with partners (also the external / JV people on it —
--      whose own messages are always shared). @mentions only of people who can see the message; they're
--      told. Attachments are tender files with the message's visibility, downloaded only through the
--      checked, audited function. The old notes are copied in as internal messages.
--   2. Clarifications log: question, when asked, answer, deadline (the tender's by default), owner and
--      status (to ask → asked → answered / closed). Owners hear when it's theirs and two days before an
--      unasked one's deadline.
--   3. Submission checklist: templates by work category (administrators keep them; one general template
--      is seeded). Accept fills the tender's checklist; required documents can point at a tender file.
--      Sign-off needs tender.approve (the named approver, if there is one) and every required item
--      ticked. The submission needs tender.submit, the sign-off, and the receipt reference, date and time
--      (and optionally the receipt file). "Mark submitted" without a receipt is gone.
--   4. Outcome: Won, Lost or No bid (after accepting) with the reason; if known the competitor and the
--      winning price (public award information — not Orion's pricing); lessons learned. Internal only.
--      A won tender converts through its opportunity (client, site, project, ticket) and can start a
--      maintenance plan — each under its own module's rules — and the tender is linked to them.
--   5. Exports: public.tender_export_log decides which tenders this person may export (tender.export),
--      which with pricing (pricing.view), and writes the audit entry; the app exports only those.
--   6. Fixes: Accept no longer sets the opportunity's next action (the tender tasks are the plan — it
--      showed twice in My Work; existing ones are cleared); search finds "TND-10…" and partial
--      references typed with other separators ("2027-01" finds "CT 2027/012").
--
-- Rollback (tested): supabase/rollbacks/20270129000079_tender_workflow.sql
-- =====================================================================

-- Load pg_trgm's settings in this session first (search_all is redefined below; the SQL Editor isn't a superuser).
select extensions.similarity('', '');

-- ------------------------------------------------------------------ 1. Statuses, history kinds, links
alter table public.tenders drop constraint tenders_status_check;
alter table public.tenders add constraint tenders_status_check
  check (status in ('new', 'watch', 'accepted', 'rejected', 'submitted', 'won', 'lost', 'no_bid'));
-- The maintenance plan started from a won tender (client and project already have columns).
alter table public.tenders add column maint_plan_id uuid references public.as_maint_plans (id) on delete set null;

alter table public.tender_events drop constraint tender_events_kind_check;
alter table public.tender_events add constraint tender_events_kind_check
  check (kind in ('created', 'updated', 'cancelled', 'status', 'accepted', 'rejected', 'watched',
                  'person_added', 'person_removed', 'file_added', 'file_downloaded', 'task_done',
                  'message', 'clarification', 'checklist', 'signed_off', 'submitted', 'outcome', 'converted', 'exported', 'file_shared'));

create or replace function app.tender_status_label(p text)
returns text language sql immutable set search_path = '' as $$
  select case p when 'new' then 'New' when 'watch' then 'Watching' when 'accepted' then 'Accepted' when 'rejected' then 'Rejected'
                when 'submitted' then 'Submitted' when 'won' then 'Won' when 'lost' then 'Lost' when 'no_bid' then 'No bid' else p end
$$;

-- ------------------------------------------------------------------ 2. Internal vs shared
-- Orion-internal work on a tender (internal messages, clarifications, checklist, submission, outcome): the
-- people who see the tender, except external (JV) accounts.
create or replace function app.tender_user_internal(p_user uuid, p_tender uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.tender_user_can(p_user, p_tender, 'tender.view')
     and exists (select 1 from public.profiles p where p.id = p_user and p.account_kind <> 'external')
$$;

create or replace function app.tender_internal(p_tender uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_account_active() and app.tender_user_internal(auth.uid(), p_tender)
$$;

-- May this person see something with this visibility on the tender?
create or replace function app.tender_user_sees(p_user uuid, p_tender uuid, p_visibility text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_visibility = 'shared' then app.tender_user_can(p_user, p_tender, 'tender.view')
              else app.tender_user_internal(p_user, p_tender) end
$$;

create or replace function app.tender_sees(p_tender uuid, p_visibility text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_account_active() and app.tender_user_sees(auth.uid(), p_tender, p_visibility)
$$;

-- Tell only the Orion-internal people on the tender (sign-off, submission receipt): never external partners.
create or replace function app.tender_tell_internal(p_tender uuid, p_type text, p_title text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  u uuid;
begin
  for u in select * from app.tender_audience(p_tender) loop
    if app.tender_user_internal(u, p_tender) then
      perform app.notify(u, p_type, p_title, p_body, '/tenders/' || p_tender);
    end if;
  end loop;
end;
$$;
revoke all on function app.tender_tell_internal(uuid, text, text, text) from public, anon, authenticated;

-- ------------------------------------------------------------------ 3. Messages
create table public.tender_messages (
  id          uuid primary key default gen_random_uuid(),
  tender_id   uuid not null references public.tenders (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 4000),
  visibility  text not null default 'internal' check (visibility in ('internal', 'shared')),
  mentions    uuid[] not null default '{}' check (cardinality(mentions) <= 20),
  author_id   uuid references public.profiles (id) on delete set null default auth.uid(),
  -- Copied from the 24C notes (the rollback keeps those).
  from_note   uuid unique,
  created_at  timestamptz not null default now()
);
create index tender_messages_tender_idx on public.tender_messages (tender_id, created_at);

-- External (JV) people's messages are always shared; mentions only of people who can see the message.
create or replace function app.tender_message_before()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m uuid;
  clean uuid[] := '{}';
begin
  new.body := btrim(new.body);
  if new.author_id is not null and exists (select 1 from public.profiles p where p.id = new.author_id and p.account_kind = 'external') then
    new.visibility := 'shared';
  end if;
  foreach m in array coalesce(new.mentions, '{}') loop
    if m is distinct from new.author_id and not (m = any (clean)) then
      if not app.tender_user_sees(m, new.tender_id, new.visibility) then
        raise exception '% can''t see this message — share it with partners, or add them to the tender first', coalesce(app.person_name(m), 'That person')
          using errcode = '42501';
      end if;
      clean := clean || m;
    end if;
  end loop;
  new.mentions := clean;
  return new;
end;
$$;
create trigger tender_messages_before before insert on public.tender_messages for each row execute function app.tender_message_before();

create or replace function app.tender_message_after()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  t public.tenders;
  u uuid;
  who text;
begin
  select * into t from public.tenders where id = coalesce(new.tender_id, old.tender_id);
  if t.id is null then return null; end if;
  if tg_op = 'DELETE' then
    perform app.audit('deleted', 'tender message', t.id, null, 'TND-' || t.number || ' · ' || left(old.body, 80),
      jsonb_build_object('visibility', old.visibility, 'written_by', app.person_name(old.author_id)));
    return null;
  end if;
  if new.from_note is not null then return null; end if;
  insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'message', jsonb_build_object('visibility', new.visibility), auth.uid());
  who := coalesce(app.person_name(new.author_id), 'Someone');
  foreach u in array new.mentions loop
    perform app.notify(u, 'tender_mention', who || ' mentioned you on ' || t.reference, left(new.body, 300), '/tenders/' || t.id || '#messages');
  end loop;
  -- The owner and backup hear about new messages (if they can see them and weren't mentioned).
  for u in select distinct x from (select t.owner_id as x union all select t.backup_id) y
           where x is not null and not (x = any (new.mentions)) and app.tender_user_sees(x, t.id, new.visibility) loop
    perform app.notify(u, 'tender_message', who || ' wrote on ' || t.reference, left(new.body, 300), '/tenders/' || t.id || '#messages');
  end loop;
  return null;
end;
$$;
create trigger tender_messages_after after insert or delete on public.tender_messages for each row execute function app.tender_message_after();

-- The 24C notes become internal messages (copied: the notes stay, for the rollback).
insert into public.tender_messages (tender_id, body, visibility, author_id, from_note, created_at)
select n.tender_id, n.body, 'internal', n.author_id, n.id, n.created_at from public.tender_notes n;

-- Files: internal unless shared with partners; a message's attachments take its visibility.
alter table public.tender_files add column visibility text not null default 'internal' check (visibility in ('internal', 'shared'));
alter table public.tender_files add column message_id uuid references public.tender_messages (id) on delete cascade;
create index tender_files_message_idx on public.tender_files (message_id) where message_id is not null;

-- ------------------------------------------------------------------ 4. Clarifications log
create table public.tender_clarifications (
  id           uuid primary key default gen_random_uuid(),
  tender_id    uuid not null references public.tenders (id) on delete cascade,
  number       integer not null,
  question     text not null check (char_length(btrim(question)) between 1 and 4000),
  asked_at     timestamptz,
  answer       text check (char_length(answer) <= 8000),
  answered_at  timestamptz,
  deadline     timestamptz,
  owner_id     uuid references public.profiles (id) on delete set null,
  status       text not null default 'draft' check (status in ('draft', 'asked', 'answered', 'closed')),
  visibility   text not null default 'internal' check (visibility in ('internal', 'shared')),
  created_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (tender_id, number),
  constraint tender_clarifications_answered check (status <> 'answered' or nullif(btrim(answer), '') is not null)
);
create index tender_clarifications_owner_idx on public.tender_clarifications (owner_id) where status in ('draft', 'asked');
create trigger tender_clarifications_touch before update on public.tender_clarifications for each row execute function app.touch_updated_at();

create or replace function app.tender_clarification_before()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.question := btrim(new.question);
  new.answer := nullif(btrim(coalesce(new.answer, '')), '');
  if tg_op = 'INSERT' then
    select coalesce(max(c.number), 0) + 1 into new.number from public.tender_clarifications c where c.tender_id = new.tender_id;
    new.deadline := coalesce(new.deadline, (select t.clarification_deadline from public.tenders t where t.id = new.tender_id));
  elsif new.tender_id <> old.tender_id or new.number <> old.number then
    raise exception 'A clarification stays on its tender' using errcode = '22023';
  end if;
  if new.status = 'answered' and new.answer is null then raise exception 'Write the answer first' using errcode = '22023'; end if;
  if new.status in ('asked', 'answered') and new.asked_at is null then new.asked_at := now(); end if;
  if new.answer is not null and new.answered_at is null then new.answered_at := now(); end if;
  if new.answer is null then new.answered_at := null; end if;
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and not app.tender_user_sees(new.owner_id, new.tender_id, new.visibility) then
    raise exception 'That person can''t see this tender''s internal work — add them to the tender first' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger tender_clarifications_before before insert or update on public.tender_clarifications
  for each row execute function app.tender_clarification_before();

create or replace function app.tender_clarification_after()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  t public.tenders;
  r public.tender_clarifications := coalesce(new, old);
  label text;
begin
  select * into t from public.tenders where id = r.tender_id;
  if t.id is null then return null; end if;
  label := 'Q' || r.number || ' · TND-' || t.number;
  if tg_op = 'DELETE' then
    perform app.audit('deleted', 'tender clarification', t.id, null, label, jsonb_build_object('question', left(old.question, 200)));
    return null;
  end if;
  insert into public.tender_events (tender_id, kind, detail, actor_id)
  values (t.id, 'clarification', jsonb_build_object('number', new.number, 'status', new.status, 'visibility', new.visibility), auth.uid());
  if tg_op = 'INSERT' then
    perform app.audit('created', 'tender clarification', t.id, null, label, jsonb_build_object('question', left(new.question, 200)));
  else
    perform app.audit('updated', 'tender clarification', t.id, null, label,
      app.diff(to_jsonb(old), to_jsonb(new), array['question', 'answer', 'deadline', 'owner_id', 'status', 'visibility']));
  end if;
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) then
    perform app.notify(new.owner_id, 'tender_clarification', 'Clarification Q' || new.number || ' on ' || t.reference || ' is yours',
      left(new.question, 300), '/tenders/' || t.id || '#clarifications');
  end if;
  return null;
end;
$$;
create trigger tender_clarifications_after after insert or update or delete on public.tender_clarifications
  for each row execute function app.tender_clarification_after();

-- ------------------------------------------------------------------ 5. Submission checklist
create table public.tender_checklist_templates (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 1 and 120),
  -- No category: the general template, used when a category has none of its own.
  category_id  text references public.crm_categories (id) on delete set null,
  archived_at  timestamptz,
  created_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger tender_checklist_templates_touch before update on public.tender_checklist_templates for each row execute function app.touch_updated_at();

create table public.tender_checklist_template_items (
  id           uuid primary key default gen_random_uuid(),
  template_id  uuid not null references public.tender_checklist_templates (id) on delete cascade,
  position     integer not null default 0,
  title        text not null check (char_length(btrim(title)) between 1 and 200),
  kind         text not null default 'document' check (kind in ('document', 'step')),
  required     boolean not null default true,
  hint         text check (char_length(hint) <= 500)
);
create index tender_checklist_template_items_idx on public.tender_checklist_template_items (template_id, position);

create table public.tender_checklist_items (
  id                uuid primary key default gen_random_uuid(),
  tender_id         uuid not null references public.tenders (id) on delete cascade,
  template_item_id  uuid references public.tender_checklist_template_items (id) on delete set null,
  position          integer not null default 0,
  title             text not null check (char_length(btrim(title)) between 1 and 200),
  kind              text not null default 'document' check (kind in ('document', 'step')),
  required          boolean not null default true,
  hint              text check (char_length(hint) <= 500),
  done_at           timestamptz,
  done_by           uuid references public.profiles (id) on delete set null,
  -- The file that is this document (a tender file).
  file_id           uuid references public.tender_files (id) on delete set null,
  created_by        uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now()
);
create index tender_checklist_items_tender_idx on public.tender_checklist_items (tender_id, position);
create unique index tender_checklist_items_once on public.tender_checklist_items (tender_id, template_item_id) where template_item_id is not null;

-- The general template (administrators change it, or add one per category).
with t as (
  insert into public.tender_checklist_templates (name, category_id, created_by) values ('Standard e-PPS submission', null, null) returning id
)
insert into public.tender_checklist_template_items (template_id, position, title, kind, required, hint)
select t.id, x.pos, x.title, x.kind, x.req, x.hint from t, (values
  (1, 'ESPD completed',                              'document', true,  'The European Single Procurement Document on e-PPS'),
  (2, 'Tender form / form of tender signed',         'document', true,  null),
  (3, 'Bill of quantities / financial bid',          'document', true,  'Priced, with the totals checked'),
  (4, 'Technical offer and literature',              'document', true,  'Data sheets, compliance statement, method statement'),
  (5, 'Company, tax and social security compliance', 'document', true,  null),
  (6, 'Bid bond / bank guarantee',                   'document', false, 'Only if the tender asks for one'),
  (7, 'JV / subcontractor declarations',             'document', false, 'Only if a partner is involved'),
  (8, 'Final review of the whole bid',               'step',     true,  'Everything uploaded, signed and matching the clarifications')
) as x(pos, title, kind, req, hint);

-- ------------------------------------------------------------------ 6. Submission and outcome
create table public.tender_submissions (
  tender_id          uuid primary key references public.tenders (id) on delete cascade,
  signed_off_by      uuid references public.profiles (id) on delete set null,
  signed_off_at      timestamptz,
  sign_off_note      text check (char_length(sign_off_note) <= 1000),
  submitted_by       uuid references public.profiles (id) on delete set null,
  submitted_at       timestamptz,
  receipt_reference  text check (char_length(receipt_reference) <= 120),
  receipt_file_id    uuid references public.tender_files (id) on delete set null,
  note               text check (char_length(note) <= 1000),
  updated_at         timestamptz not null default now()
);

create table public.tender_outcomes (
  tender_id      uuid primary key references public.tenders (id) on delete cascade,
  outcome        text not null check (outcome in ('won', 'lost', 'no_bid')),
  reason         text not null,
  note           text check (char_length(note) <= 1000),
  -- From the award notice, if known (public information — not Orion's pricing).
  competitor     text check (char_length(competitor) <= 200),
  winning_price  numeric(14, 2) check (winning_price >= 0),
  lessons        text check (char_length(lessons) <= 4000),
  recorded_by    uuid references public.profiles (id) on delete set null,
  recorded_at    timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint tender_outcomes_reason check (
    case outcome
      when 'won'    then reason in ('price', 'relationship', 'quality', 'speed', 'technical', 'other')
      when 'lost'   then reason in ('price', 'lost_to_competitor', 'no_decision', 'timing', 'scope_changed', 'not_qualified', 'other')
      else               reason in ('no_capacity', 'deadline', 'requirements', 'low_margin', 'risk', 'partner', 'other') end)
);

-- ------------------------------------------------------------------ 7. Row level security
alter table public.tender_messages enable row level security;
alter table public.tender_clarifications enable row level security;
alter table public.tender_checklist_templates enable row level security;
alter table public.tender_checklist_template_items enable row level security;
alter table public.tender_checklist_items enable row level security;
alter table public.tender_submissions enable row level security;
alter table public.tender_outcomes enable row level security;

create policy "tender messages: who may see it" on public.tender_messages for select to authenticated
  using (app.tender_sees(tender_id, visibility));
create policy "tender messages: write as yourself" on public.tender_messages for insert to authenticated
  with check (author_id = auth.uid() and from_note is null and app.tender_sees(tender_id, visibility));
create policy "tender messages: author or admin deletes" on public.tender_messages for delete to authenticated
  using ((author_id = auth.uid() and app.tender_visible(tender_id)) or app.is_admin());

create policy "tender clarifications: who may see it" on public.tender_clarifications for select to authenticated
  using (app.tender_sees(tender_id, visibility));
create policy "tender clarifications: editors add" on public.tender_clarifications for insert to authenticated
  with check (app.tender_can(tender_id, 'tender.edit') and app.tender_internal(tender_id));
create policy "tender clarifications: editors or the owner change" on public.tender_clarifications for update to authenticated
  using ((app.tender_can(tender_id, 'tender.edit') or owner_id = auth.uid()) and app.tender_internal(tender_id))
  with check ((app.tender_can(tender_id, 'tender.edit') or owner_id = auth.uid()) and app.tender_internal(tender_id));
create policy "tender clarifications: editors delete" on public.tender_clarifications for delete to authenticated
  using (app.tender_can(tender_id, 'tender.edit') and app.tender_internal(tender_id));

create policy "checklist templates: Orion staff read" on public.tender_checklist_templates for select to authenticated using (app.is_active());
create policy "checklist templates: administrators" on public.tender_checklist_templates for all to authenticated
  using (app.is_admin()) with check (app.is_admin());
create policy "checklist template items: Orion staff read" on public.tender_checklist_template_items for select to authenticated using (app.is_active());
create policy "checklist template items: administrators" on public.tender_checklist_template_items for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy "tender checklist: internal" on public.tender_checklist_items for select to authenticated using (app.tender_internal(tender_id));
create policy "tender checklist: editors add" on public.tender_checklist_items for insert to authenticated
  with check (app.tender_can(tender_id, 'tender.edit') and app.tender_internal(tender_id) and done_at is null);
create policy "tender checklist: editors delete" on public.tender_checklist_items for delete to authenticated
  using (app.tender_can(tender_id, 'tender.edit') and app.tender_internal(tender_id));

create policy "tender submissions: internal" on public.tender_submissions for select to authenticated using (app.tender_internal(tender_id));
create policy "tender outcomes: internal" on public.tender_outcomes for select to authenticated using (app.tender_internal(tender_id));
-- Submissions and outcomes are written only by their functions (sign-off, submit, outcome).

-- Files: internal ones never reach external (JV) people; a message's attachments are uploaded by its author.
drop policy "tender files: who sees the tender" on public.tender_files;
drop policy "tender files: editors add" on public.tender_files;
drop policy "tender files: editors delete" on public.tender_files;
create policy "tender files: who may see it" on public.tender_files for select to authenticated
  using (app.tender_sees(tender_id, visibility));
create policy "tender files: editors, or a message's author" on public.tender_files for insert to authenticated
  with check (uploaded_by = auth.uid() and app.tender_sees(tender_id, visibility) and (
    (message_id is null and app.tender_can(tender_id, 'tender.edit'))
    or exists (select 1 from public.tender_messages m where m.id = message_id and m.tender_id = tender_files.tender_id
               and m.author_id = auth.uid() and m.visibility = tender_files.visibility)));
create policy "tender files: editors, or who uploaded it" on public.tender_files for delete to authenticated
  using (app.tender_sees(tender_id, visibility)
         and (app.is_admin() or app.tender_can(tender_id, 'tender.edit') or uploaded_by = auth.uid()));

-- History: external (JV) people see only what is theirs to see — never the checklist, sign-off, submission,
-- outcome, exports, internal messages / clarifications, or the names of internal files.
create or replace function app.tender_event_shared(p_kind text, p_detail jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select p_kind in ('created', 'updated', 'cancelled', 'status', 'rejected', 'watched', 'person_added', 'person_removed', 'task_done')
      or (p_kind in ('message', 'clarification', 'file_shared') and p_detail ->> 'visibility' = 'shared');
$$;
drop policy "tender events: who sees the tender" on public.tender_events;
create policy "tender events: who may see it" on public.tender_events for select to authenticated
  using (app.tender_visible(tender_id) and (app.tender_internal(tender_id) or app.tender_event_shared(kind, detail)));

-- Storage: still no read policy. Message attachments go under <tender>/m/… and may be uploaded by anyone
-- who sees the tender (the row above then needs their own message); other files by editors.
drop policy "tender files: editors upload" on storage.objects;
drop policy "tender files: editors remove" on storage.objects;
create policy "tender files: editors, or message attachments" on storage.objects for insert to authenticated
  with check (bucket_id = 'tenders' and (
    app.tender_can(app.try_uuid(split_part(name, '/', 1)), 'tender.edit')
    or (split_part(name, '/', 2) = 'm' and app.tender_visible(app.try_uuid(split_part(name, '/', 1))))));
create policy "tender files: editors, or who uploaded it, remove" on storage.objects for delete to authenticated
  using (bucket_id = 'tenders' and (
    app.tender_can(app.try_uuid(split_part(name, '/', 1)), 'tender.edit')
    or (owner_id = auth.uid()::text and app.tender_visible(app.try_uuid(split_part(name, '/', 1))))));

-- ------------------------------------------------------------------ 8. Checklist: fill, tick
-- Fill the tender's checklist from a template (the category's, else the general one); never twice.
create or replace function app.tender_checklist_fill(p_tender uuid, p_template uuid default null)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  tpl uuid := p_template;
  n integer;
begin
  if tpl is null then
    select x.id into tpl from public.tender_checklist_templates x
     where x.archived_at is null
       and (x.category_id = (select t.category_id from public.tenders t where t.id = p_tender) or x.category_id is null)
     order by (x.category_id is null), x.updated_at desc limit 1;
  end if;
  if tpl is null then return 0; end if;
  insert into public.tender_checklist_items (tender_id, template_item_id, position, title, kind, required, hint, created_by)
  select p_tender, i.id, i.position, i.title, i.kind, i.required, i.hint, auth.uid()
    from public.tender_checklist_template_items i
   where i.template_id = tpl
  on conflict (tender_id, template_item_id) where template_item_id is not null do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.tender_checklist_apply(p_tender uuid, p_template uuid default null)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  n integer;
begin
  if not app.tender_internal(p_tender) then raise exception 'That tender doesn''t exist' using errcode = 'P0002'; end if;
  if not app.tender_can(p_tender, 'tender.edit') then raise exception 'You can''t change this tender' using errcode = '42501'; end if;
  if p_template is not null and not exists (select 1 from public.tender_checklist_templates x where x.id = p_template and x.archived_at is null) then
    raise exception 'That checklist template doesn''t exist' using errcode = 'P0002';
  end if;
  n := app.tender_checklist_fill(p_tender, p_template);
  if n > 0 then
    insert into public.tender_events (tender_id, kind, detail, actor_id) values (p_tender, 'checklist', jsonb_build_object('added', n), auth.uid());
  end if;
  return n;
end;
$$;

create or replace function public.tender_checklist_tick(p_item uuid, p_done boolean default true, p_file uuid default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  i public.tender_checklist_items;
  t public.tenders;
  s public.tender_submissions;
begin
  select * into i from public.tender_checklist_items where id = p_item for update;
  if i.id is null or not app.tender_internal(i.tender_id) then raise exception 'That checklist item doesn''t exist' using errcode = 'P0002'; end if;
  if not app.tender_can(i.tender_id, 'tender.edit') then raise exception 'You can''t change this tender' using errcode = '42501'; end if;
  select * into t from public.tenders where id = i.tender_id;
  if t.status in ('submitted', 'won', 'lost', 'no_bid') then raise exception 'It was submitted or closed — the checklist is closed' using errcode = '22023'; end if;
  select * into s from public.tender_submissions where tender_id = t.id;
  if not p_done and i.required and s.signed_off_at is not null then
    raise exception 'The bid was signed off — undo the sign-off first' using errcode = '22023';
  end if;
  if p_file is not null and not exists (select 1 from public.tender_files f where f.id = p_file and f.tender_id = t.id) then
    raise exception 'That file isn''t on this tender' using errcode = '22023';
  end if;
  update public.tender_checklist_items
     set done_at = case when p_done then coalesce(done_at, now()) end,
         done_by = case when p_done then coalesce(done_by, auth.uid()) end,
         file_id = case when p_done then coalesce(p_file, file_id) end
   where id = i.id;
  insert into public.tender_events (tender_id, kind, detail, actor_id)
  values (t.id, 'checklist', jsonb_build_object('item', i.title, 'done', p_done), auth.uid());
end;
$$;

-- ------------------------------------------------------------------ 9. Accept (no opportunity next action; fills the checklist)
create or replace function public.tender_accept(p_tender uuid)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.tenders;
  opp uuid;
  opp_no integer;
  owner uuid;
  doer uuid;
  appr uuid;
  sub timestamptz;
  clar timestamptz;
begin
  select * into t from public.tenders where id = p_tender for update;
  if t.id is null or not app.tender_visible(t.id) then raise exception 'That tender doesn''t exist' using errcode = 'P0002'; end if;
  if t.opportunity_id is not null then
    raise exception 'It was already accepted — OPP-%', (select o.number from public.crm_opportunities o where o.id = t.opportunity_id) using errcode = '23505';
  end if;
  if t.status not in ('new', 'watch') then raise exception 'Only a New or Watching tender can be accepted' using errcode = '22023'; end if;
  if t.cancelled_at is not null then raise exception 'The authority cancelled this tender' using errcode = '22023'; end if;
  if not app.tender_can(t.id, 'tender.accept_reject') then
    raise exception 'You can''t accept or reject this tender' using errcode = '42501';
  end if;
  if not app.can_edit_crm() then
    raise exception 'Accepting makes a CRM opportunity — you need CRM (agent or manager)' using errcode = '42501';
  end if;
  owner := case when coalesce(app.crm_level_of(t.owner_id) in ('agent', 'manager'), false) then t.owner_id else auth.uid() end;
  sub := t.submission_deadline;
  clar := t.clarification_deadline;
  -- No next action on the opportunity: the tender's tasks are the plan (it showed twice in My Work).
  insert into public.crm_opportunities (title, category_id, source, stage, customer_id, prospect_name, owner_id, team_id, expected_close,
                                        published_estimate, notes, created_by)
  values (left(t.title, 200), (select c.id from public.crm_categories c where c.id = t.category_id and c.archived_at is null), 'tender', 'enquiry',
          (select c.id from public.as_customers c where c.id = t.customer_id and c.merged_into_id is null),
          left(coalesce(t.authority, 'Tender ' || t.reference), 160),
          owner, (select m.id from public.access_teams m where m.id = t.team_id and m.archived_at is null), (sub at time zone 'Europe/Malta')::date,
          t.published_estimate, 'From tender TND-' || t.number || ' · ' || t.reference || coalesce(' · ' || t.url, ''), auth.uid())
  returning id, number into opp, opp_no;
  doer := case when app.tender_user_can(owner, t.id, 'tender.view') then owner end;
  appr := case when app.tender_user_can(t.approver_id, t.id, 'tender.view') then t.approver_id else doer end;
  insert into public.tender_tasks (tender_id, kind, title, position, due_at, assignee_id, created_by) values
    (t.id, 'documents',      'Download the tender documents',        1, least(now() + interval '1 day', coalesce(sub, now() + interval '1 day')), doer, auth.uid()),
    (t.id, 'clarifications', 'Send clarification questions',         2, clar - interval '1 day', doer, auth.uid()),
    (t.id, 'site_visit',     'Site visit',                           3, coalesce(clar, sub) - interval '2 days', doer, auth.uid()),
    (t.id, 'pricing',        'Price the bid',                        4, sub - interval '5 days', doer, auth.uid()),
    (t.id, 'approval',       'Internal approval of the bid',         5, sub - interval '2 days', appr, auth.uid()),
    (t.id, 'submission',     'Submit the bid on e-PPS',              6, sub, doer, auth.uid());
  perform app.tender_checklist_fill(t.id, null);
  perform app.tender_decide_on();
  update public.tenders set status = 'accepted', opportunity_id = opp, decided_by = auth.uid(), decided_at = now() where id = t.id;
  perform app.tender_decide_off();
  insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'accepted', jsonb_build_object('opportunity', 'OPP-' || opp_no), auth.uid());
  perform app.tender_tell(t.id, 'tender_accepted', coalesce(app.person_name(auth.uid()), 'Someone') || ' accepted tender ' || t.reference,
    t.title || ' — OPP-' || opp_no || ', its six tasks and the submission checklist are ready');
  return opp;
end;
$$;

-- ------------------------------------------------------------------ 10. Sign-off and submission
create or replace function public.tender_sign_off(p_tender uuid, p_note text default null, p_on boolean default true)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.tenders;
  s public.tender_submissions;
  missing text;
begin
  select * into t from public.tenders where id = p_tender for update;
  if t.id is null or not app.tender_internal(t.id) then raise exception 'That tender doesn''t exist' using errcode = 'P0002'; end if;
  if not app.tender_can(t.id, 'tender.approve') then raise exception 'Only someone allowed to approve tenders signs off the bid' using errcode = '42501'; end if;
  if t.approver_id is not null and t.approver_id <> auth.uid() and not app.is_admin() then
    raise exception 'Only its approver (%) or an administrator signs off this bid', coalesce(app.person_name(t.approver_id), 'named on the tender') using errcode = '42501';
  end if;
  if t.status <> 'accepted' then raise exception 'Only an accepted tender, before submission, is signed off' using errcode = '22023'; end if;
  select * into s from public.tender_submissions where tender_id = t.id;
  if p_on then
    select string_agg(i.title, ', ' order by i.position) into missing
      from (select x.title, x.position from public.tender_checklist_items x where x.tender_id = t.id and x.required and x.done_at is null
            order by x.position limit 3) i;
    if missing is not null then raise exception 'Tick the required checklist items first: %', missing using errcode = '22023'; end if;
    insert into public.tender_submissions (tender_id, signed_off_by, signed_off_at, sign_off_note)
    values (t.id, auth.uid(), now(), left(nullif(btrim(coalesce(p_note, '')), ''), 1000))
    on conflict (tender_id) do update set signed_off_by = excluded.signed_off_by, signed_off_at = excluded.signed_off_at,
                                          sign_off_note = excluded.sign_off_note, updated_at = now();
    update public.tender_tasks set done_at = now(), done_by = auth.uid() where tender_id = t.id and kind = 'approval' and done_at is null;
    insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'signed_off', '{"on": true}'::jsonb, auth.uid());
    perform app.audit('signed off', 'tender submission', t.id, null, 'TND-' || t.number || ' · ' || t.title,
      jsonb_strip_nulls(jsonb_build_object('note', nullif(btrim(coalesce(p_note, '')), ''))));
    perform app.tender_tell_internal(t.id, 'tender_status', 'Bid signed off: ' || t.reference, coalesce(app.person_name(auth.uid()), 'Someone') || ' signed off ' || t.title);
  else
    if s.signed_off_at is null then return; end if;
    update public.tender_submissions set signed_off_by = null, signed_off_at = null, sign_off_note = null, updated_at = now() where tender_id = t.id;
    update public.tender_tasks set done_at = null, done_by = null where tender_id = t.id and kind = 'approval';
    insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'signed_off', '{"on": false}'::jsonb, auth.uid());
    perform app.audit('sign-off undone', 'tender submission', t.id, null, 'TND-' || t.number || ' · ' || t.title, '{}'::jsonb);
  end if;
end;
$$;

-- The submission: signed off, every required item ticked, the receipt reference and when (not in the future).
create or replace function public.tender_submit(p_tender uuid, p_reference text, p_at timestamptz default null, p_note text default null,
  p_file uuid default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.tenders;
  s public.tender_submissions;
  at timestamptz := coalesce(p_at, now());
begin
  select * into t from public.tenders where id = p_tender for update;
  if t.id is null or not app.tender_internal(t.id) then raise exception 'That tender doesn''t exist' using errcode = 'P0002'; end if;
  if not app.tender_can(t.id, 'tender.submit') then raise exception 'You can''t record this tender''s submission' using errcode = '42501'; end if;
  if t.status <> 'accepted' then raise exception 'Only an accepted tender can be submitted' using errcode = '22023'; end if;
  if t.cancelled_at is not null then raise exception 'The authority cancelled this tender' using errcode = '22023'; end if;
  select * into s from public.tender_submissions where tender_id = t.id;
  if s.signed_off_at is null then raise exception 'The bid needs its sign-off first' using errcode = '22023'; end if;
  if exists (select 1 from public.tender_checklist_items x where x.tender_id = t.id and x.required and x.done_at is null) then
    raise exception 'A required checklist item isn''t ticked' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_reference, '')), '') is null then raise exception 'Type the submission receipt reference from e-PPS' using errcode = '22023'; end if;
  if char_length(btrim(p_reference)) > 120 then raise exception 'The receipt reference is too long' using errcode = '22023'; end if;
  if at > now() + interval '10 minutes' then raise exception 'The submission time can''t be in the future' using errcode = '22023'; end if;
  if p_file is not null and not exists (select 1 from public.tender_files f where f.id = p_file and f.tender_id = t.id) then
    raise exception 'That file isn''t on this tender' using errcode = '22023';
  end if;
  update public.tender_submissions
     set submitted_by = auth.uid(), submitted_at = at, receipt_reference = btrim(p_reference), receipt_file_id = p_file,
         note = left(nullif(btrim(coalesce(p_note, '')), ''), 1000), updated_at = now()
   where tender_id = t.id;
  perform app.tender_decide_on();
  update public.tenders set status = 'submitted', decided_by = auth.uid(), decided_at = now() where id = t.id;
  perform app.tender_decide_off();
  update public.tender_tasks set done_at = now(), done_by = auth.uid() where tender_id = t.id and kind = 'submission' and done_at is null;
  insert into public.tender_events (tender_id, kind, detail, actor_id)
  values (t.id, 'submitted', jsonb_build_object('reference', btrim(p_reference), 'at', at, 'late', t.submission_deadline is not null and at > t.submission_deadline), auth.uid());
  perform app.audit('submitted', 'tender submission', t.id, null, 'TND-' || t.number || ' · ' || t.title,
    jsonb_build_object('reference', btrim(p_reference), 'at', at));
  perform app.tender_tell_internal(t.id, 'tender_status', 'Tender ' || t.reference || ': Submitted', t.title || ' — receipt ' || btrim(p_reference));
end;
$$;

-- ------------------------------------------------------------------ 11. Outcome: Won / Lost / No bid
create or replace function public.tender_record_outcome(p_tender uuid, p_outcome text, p_reason text, p_note text default null,
  p_competitor text default null, p_winning_price numeric default null, p_lessons text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.tenders;
  o public.crm_opportunities;
  note text := left(nullif(btrim(coalesce(p_note, '')), ''), 1000);
begin
  select * into t from public.tenders where id = p_tender for update;
  if t.id is null or not app.tender_internal(t.id) then raise exception 'That tender doesn''t exist' using errcode = 'P0002'; end if;
  if not app.tender_can(t.id, 'tender.outcome') then raise exception 'You can''t record this tender''s outcome' using errcode = '42501'; end if;
  if p_outcome not in ('won', 'lost', 'no_bid') then raise exception 'Choose Won, Lost or No bid' using errcode = '22023'; end if;
  if p_outcome = 'won' and coalesce(p_reason in ('price', 'relationship', 'quality', 'speed', 'technical', 'other'), false) = false
     or p_outcome = 'lost' and coalesce(p_reason in ('price', 'lost_to_competitor', 'no_decision', 'timing', 'scope_changed', 'not_qualified', 'other'), false) = false
     or p_outcome = 'no_bid' and coalesce(p_reason in ('no_capacity', 'deadline', 'requirements', 'low_margin', 'risk', 'partner', 'other'), false) = false then
    raise exception 'Choose why' using errcode = '22023';
  end if;
  if p_winning_price is not null and p_winning_price < 0 then raise exception 'The winning price can''t be negative' using errcode = '22023'; end if;
  if t.status <> p_outcome then
    if p_outcome = 'no_bid' and t.status <> 'accepted' then
      raise exception 'No bid is for an accepted tender that won''t be submitted (reject a New one instead)' using errcode = '22023';
    end if;
    if p_outcome in ('won', 'lost') and t.status not in ('accepted', 'submitted') then
      raise exception 'Only an accepted or submitted tender can be won or lost' using errcode = '22023';
    end if;
    perform app.tender_decide_on();
    update public.tenders set status = p_outcome, decision_note = note, decided_by = auth.uid(), decided_at = now() where id = t.id;
    perform app.tender_decide_off();
    if t.opportunity_id is not null then
      select * into o from public.crm_opportunities where id = t.opportunity_id for update;
      if o.stage not in ('won', 'lost') then
        update public.crm_opportunities
           set stage = case when p_outcome = 'won' then 'won' else 'lost' end,
               outcome_reason = case when p_outcome = 'no_bid' then 'other' else p_reason end,
               outcome_note = left(case when p_outcome = 'no_bid' then 'No bid — ' || replace(p_reason, '_', ' ') || coalesce(': ' || note, '') else note end, 1000)
         where id = o.id;
      end if;
    end if;
    insert into public.tender_events (tender_id, kind, detail, actor_id)
    values (t.id, 'outcome', jsonb_strip_nulls(jsonb_build_object('from', t.status, 'to', p_outcome, 'reason', p_reason)), auth.uid());
    perform app.tender_tell(t.id, 'tender_status', 'Tender ' || t.reference || ': ' || app.tender_status_label(p_outcome), t.title);
  end if;
  insert into public.tender_outcomes (tender_id, outcome, reason, note, competitor, winning_price, lessons, recorded_by)
  values (t.id, p_outcome, p_reason, note, left(nullif(btrim(coalesce(p_competitor, '')), ''), 200), p_winning_price,
          left(nullif(btrim(coalesce(p_lessons, '')), ''), 4000), auth.uid())
  on conflict (tender_id) do update set outcome = excluded.outcome, reason = excluded.reason, note = excluded.note,
    competitor = excluded.competitor, winning_price = excluded.winning_price, lessons = excluded.lessons, updated_at = now();
  perform app.audit(case when t.status = p_outcome then 'updated' else 'recorded' end, 'tender outcome', t.id, null,
    'TND-' || t.number || ' · ' || t.title,
    jsonb_strip_nulls(jsonb_build_object('outcome', p_outcome, 'reason', p_reason, 'competitor', nullif(btrim(coalesce(p_competitor, '')), ''),
      'lessons', case when nullif(btrim(coalesce(p_lessons, '')), '') is not null then true end)));
end;
$$;

-- Back to New as before; Submitted now needs its receipt (tender_submit); Won / Lost / No bid record the outcome.
create or replace function public.tender_set_status(p_tender uuid, p_status text, p_reason text default null, p_note text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.tenders;
begin
  if p_status in ('won', 'lost', 'no_bid') then
    perform public.tender_record_outcome(p_tender, p_status, p_reason, p_note);
    return;
  end if;
  if p_status = 'submitted' then
    raise exception 'Record the submission — its receipt reference, date and time — instead' using errcode = '22023';
  end if;
  if p_status <> 'new' then raise exception 'Use Accept or Reject for that' using errcode = '22023'; end if;
  select * into t from public.tenders where id = p_tender for update;
  if t.id is null or not app.tender_visible(t.id) then raise exception 'That tender doesn''t exist' using errcode = 'P0002'; end if;
  if t.status not in ('rejected', 'watch') or t.opportunity_id is not null then raise exception 'Only a rejected or watched tender goes back to New' using errcode = '22023'; end if;
  if not app.tender_can(t.id, 'tender.accept_reject') then raise exception 'You can''t accept or reject this tender' using errcode = '42501'; end if;
  perform app.tender_decide_on();
  update public.tenders set status = 'new', reject_reason = null, decided_by = auth.uid(), decided_at = now() where id = t.id;
  perform app.tender_decide_off();
  insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'status', jsonb_build_object('from', t.status, 'to', 'new'), auth.uid());
end;
$$;

-- ------------------------------------------------------------------ 12. A won tender: convert through its opportunity
-- Links the tender to what was made. Runs as the person through crm_convert_opportunity (client, site,
-- project, ticket under their own rules) and the maintenance plan insert (Aftersales maintenance managers).
create or replace function app.tender_link_made(p_tender uuid, p_customer uuid, p_project uuid, p_plan uuid, p_made jsonb)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.tenders;
begin
  select * into t from public.tenders where id = p_tender for update;
  if t.id is null or not app.tender_can(t.id, 'tender.outcome') then raise exception 'You can''t change this tender' using errcode = '42501'; end if;
  update public.tenders set customer_id = coalesce(p_customer, customer_id), project_id = coalesce(p_project, project_id),
         maint_plan_id = coalesce(p_plan, maint_plan_id)
   where id = t.id;
  insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'converted', coalesce(p_made, '{}'::jsonb), auth.uid());
  perform app.audit('converted', 'tender', t.id, null, 'TND-' || t.number || ' · ' || t.title, coalesce(p_made, '{}'::jsonb));
end;
$$;

create or replace function public.tender_convert(p_tender uuid, p_site jsonb default null, p_project jsonb default null,
  p_ticket jsonb default null, p_maintenance jsonb default null)
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  t public.tenders;
  o public.crm_opportunities;
  r jsonb := '{}'::jsonb;
  cu uuid;
  si uuid;
  pr uuid;
  plan uuid;
  made jsonb := '{}'::jsonb;
begin
  select * into t from public.tenders where id = p_tender;
  if t.id is null then raise exception 'That tender doesn''t exist' using errcode = 'P0002'; end if;
  if t.status <> 'won' then raise exception 'Only a won tender is converted' using errcode = '22023'; end if;
  if not app.tender_can(t.id, 'tender.outcome') then raise exception 'You can''t change this tender' using errcode = '42501'; end if;
  if t.opportunity_id is null then raise exception 'It has no opportunity to convert' using errcode = '22023'; end if;
  select * into o from public.crm_opportunities where id = t.opportunity_id;
  if o.id is null then raise exception 'You need CRM access to its opportunity to convert it' using errcode = '42501'; end if;
  if p_maintenance is not null and t.maint_plan_id is not null then raise exception 'It already has a maintenance plan' using errcode = '23505'; end if;
  if p_site is not null or p_project is not null or p_ticket is not null or o.customer_id is null then
    r := public.crm_convert_opportunity(o.id, p_site, p_project, p_ticket);
    made := coalesce(r -> 'made', '{}'::jsonb);
  end if;
  cu := coalesce((r ->> 'customer_id')::uuid, o.customer_id);
  si := coalesce((r ->> 'site_id')::uuid, o.site_id);
  pr := coalesce((r ->> 'project_id')::uuid, o.project_id);
  if p_maintenance is not null then
    insert into public.as_maint_plans (customer_id, site_id, project_id, kind, title, every_unit, every_count, next_due, created_by)
    values (cu, si, pr, 'visit', coalesce(nullif(btrim(p_maintenance ->> 'title'), ''), left('Maintenance · ' || t.title, 200)),
            nullif(p_maintenance ->> 'every_unit', ''), nullif(p_maintenance ->> 'every_count', '')::integer,
            coalesce(nullif(p_maintenance ->> 'next_due', '')::date, (now() at time zone 'Europe/Malta')::date + 30), auth.uid())
    returning id into plan;
    made := made || jsonb_build_object('maintenance', plan);
  end if;
  perform app.tender_link_made(t.id, cu, pr, plan, made);
  return jsonb_build_object('customer_id', cu, 'site_id', si, 'project_id', pr, 'ticket_id', coalesce((r ->> 'ticket_id')::uuid, o.ticket_id),
                            'maint_plan_id', coalesce(plan, t.maint_plan_id), 'made', made);
end;
$$;

-- ------------------------------------------------------------------ 13. Files: visibility, downloads
create or replace function public.tender_file_download(p_file uuid)
returns table (storage_path text, file_name text, mime_type text)
language plpgsql volatile security definer set search_path = '' as $$
declare
  f public.tender_files;
  t public.tenders;
begin
  select * into f from public.tender_files where id = p_file;
  if f.id is null or not app.tender_sees(f.tender_id, f.visibility) then raise exception 'That file doesn''t exist' using errcode = 'P0002'; end if;
  if not app.tender_can(f.tender_id, 'tender.download') then
    raise exception 'You can''t download this tender''s files' using errcode = '42501';
  end if;
  select * into t from public.tenders where id = f.tender_id;
  insert into public.tender_events (tender_id, kind, detail, actor_id)
  values (t.id, 'file_downloaded', jsonb_strip_nulls(jsonb_build_object('file', f.file_name, 'message', case when f.message_id is not null then true end)), auth.uid());
  perform app.audit('downloaded', 'tender file', t.id, null, f.file_name || ' · TND-' || t.number,
    jsonb_build_object('file', f.id, 'visibility', f.visibility));
  return query select f.storage_path, f.file_name, f.mime_type;
end;
$$;

-- Share a file with partners (or make it internal again): editors who are Orion-internal.
create or replace function public.tender_file_share(p_file uuid, p_visibility text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  f public.tender_files;
  t public.tenders;
begin
  select * into f from public.tender_files where id = p_file for update;
  if f.id is null or not app.tender_internal(f.tender_id) then raise exception 'That file doesn''t exist' using errcode = 'P0002'; end if;
  if not app.tender_can(f.tender_id, 'tender.edit') then raise exception 'You can''t change this tender' using errcode = '42501'; end if;
  if p_visibility not in ('internal', 'shared') then raise exception 'Choose internal or shared' using errcode = '22023'; end if;
  if f.message_id is not null then raise exception 'A message''s attachment follows its message' using errcode = '22023'; end if;
  if f.visibility = p_visibility then return; end if;
  update public.tender_files set visibility = p_visibility where id = f.id;
  select * into t from public.tenders where id = f.tender_id;
  insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'file_shared', jsonb_build_object('file', f.file_name, 'visibility', p_visibility), auth.uid());
  perform app.audit(case when p_visibility = 'shared' then 'shared' else 'made internal' end, 'tender file', t.id, null, f.file_name || ' · TND-' || t.number, '{}'::jsonb);
end;
$$;

-- ------------------------------------------------------------------ 14. For the screens
-- Whom a message (or clarification) could mention / be given to: only people on the tender who can see it.
create or replace function public.tender_message_people(p_tender uuid, p_visibility text default 'internal')
returns table (id uuid, name text, kind text)
language sql stable security definer set search_path = '' as $$
  select distinct x.u, app.person_name(x.u), p.account_kind
  from (
    select tp.user_id as u from public.tender_people tp where tp.tender_id = p_tender
    union all select t.owner_id from public.tenders t where t.id = p_tender
    union all select t.backup_id from public.tenders t where t.id = p_tender
    union all select t.approver_id from public.tenders t where t.id = p_tender
    union all select w.user_id from public.tender_watchers w where w.tender_id = p_tender
  ) x join public.profiles p on p.id = x.u and p.status = 'active'
  where x.u is not null and app.tender_sees(p_tender, p_visibility) and app.tender_user_sees(x.u, p_tender, p_visibility)
  order by 2
$$;

drop function public.tender_rights(uuid[]);
create function public.tender_rights(p_ids uuid[])
returns table (id uuid, edit boolean, assign boolean, decide boolean, submit boolean, outcome boolean, approve boolean,
               download boolean, pricing_view boolean, pricing_edit boolean, remove boolean, watching boolean,
               export boolean, internal boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, app.tender_can(t.id, 'tender.edit'), app.is_admin() or app.tender_can(t.id, 'tender.assign'),
         app.tender_can(t.id, 'tender.accept_reject'), app.tender_can(t.id, 'tender.submit'), app.tender_can(t.id, 'tender.outcome'),
         app.tender_can(t.id, 'tender.approve'), app.tender_can(t.id, 'tender.download'),
         app.tender_can(t.id, 'pricing.view'), app.tender_can(t.id, 'pricing.edit'),
         app.is_admin() or app.tender_can(t.id, 'tender.delete'),
         exists (select 1 from public.tender_watchers w where w.tender_id = t.id and w.user_id = auth.uid()),
         app.tender_can(t.id, 'tender.export'), app.tender_internal(t.id)
  from public.tenders t
  where t.id = any (p_ids) and app.tender_visible(t.id)
$$;

create or replace function public.tender_inbox_rights()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'admin', app.is_admin(),
    'staff', app.is_active(),
    'create', app.is_admin() or (app.is_active() and exists (
      select 1 from public.access_grants g
      where g.permission = 'tender.create' and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
        and g.scope_type in ('module', 'category') and (g.scope_type <> 'module' or g.scope_id = 'tenders')
        and (g.user_id = auth.uid() or g.team_id in (
          select m.team_id from public.access_team_members m join public.access_teams tm on tm.id = m.team_id
          where m.user_id = auth.uid() and tm.archived_at is null and (m.expires_at is null or m.expires_at > now()))))),
    'export', app.is_admin() or (app.is_account_active() and exists (
      select 1 from public.access_grants g
      where g.permission = 'tender.export' and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
        and (g.user_id = auth.uid() or g.team_id in (
          select m.team_id from public.access_team_members m join public.access_teams tm on tm.id = m.team_id
          where m.user_id = auth.uid() and tm.archived_at is null and (m.expires_at is null or m.expires_at > now()))))))
$$;

-- ------------------------------------------------------------------ 15. Exports: decided and audited here
-- Of the tenders asked for, which may this person export (tender.export on each), and which with pricing
-- (pricing.view on each)? Writes the audit entry; the app then exports exactly these.
create or replace function public.tender_export_log(p_ids uuid[], p_format text, p_what text default 'list')
returns table (id uuid, pricing boolean, internal boolean)
language plpgsql volatile security definer set search_path = '' as $$
declare
  ok uuid[];
  priced integer;
  n integer;
  one public.tenders;
begin
  if p_format not in ('csv', 'pdf') then raise exception 'Choose CSV or PDF' using errcode = '22023'; end if;
  if cardinality(coalesce(p_ids, '{}')) > 2000 then raise exception 'At most 2,000 tenders at a time' using errcode = '22023'; end if;
  select coalesce(array_agg(t.id), '{}') into ok from public.tenders t
   where t.id = any (coalesce(p_ids, '{}')) and app.tender_visible(t.id) and app.tender_can(t.id, 'tender.export');
  n := cardinality(ok);
  if n = 0 then raise exception 'You can''t export these tenders' using errcode = '42501'; end if;
  select count(*) into priced from unnest(ok) x where app.tender_can(x, 'pricing.view');
  perform app.audit('exported', 'tender export', case when n = 1 then ok[1] end, null,
    n || case when n = 1 then ' tender' else ' tenders' end || ' · ' || upper(p_format),
    jsonb_build_object('format', p_format, 'what', left(coalesce(p_what, 'list'), 20), 'count', n, 'with_pricing', priced,
                       'left_out', cardinality(coalesce(p_ids, '{}')) - n));
  if n = 1 then
    select * into one from public.tenders where public.tenders.id = ok[1];
    insert into public.tender_events (tender_id, kind, detail, actor_id) values (one.id, 'exported', jsonb_build_object('format', p_format), auth.uid());
  end if;
  return query select x, app.tender_can(x, 'pricing.view'), app.tender_internal(x) from unnest(ok) x;
end;
$$;

-- ------------------------------------------------------------------ 16. Daily run: + clarifications about to close
create or replace function public.tender_deadline_run()
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.tenders;
  k public.tender_tasks;
  c record;
  today date := (now() at time zone 'Europe/Malta')::date;
  n integer := 0;
  u uuid;
begin
  for t in select * from public.tenders x where x.cancelled_at is null and x.status in ('new', 'watch', 'accepted') loop
    if t.submission_deadline > now() and t.submission_deadline <= now() + interval '3 days' and t.status = 'accepted' then
      insert into public.tender_alerts_sent values (t.id, 'submission', today) on conflict do nothing;
      if found then
        perform app.tender_tell(t.id, 'tender_deadline', 'Tender due ' || to_char(t.submission_deadline at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI') || ': ' || t.reference, t.title);
        n := n + 1;
      end if;
    end if;
    if t.clarification_deadline > now() and t.clarification_deadline <= now() + interval '2 days' and t.status in ('watch', 'accepted') then
      insert into public.tender_alerts_sent values (t.id, 'clarification', today) on conflict do nothing;
      if found then
        perform app.tender_tell(t.id, 'tender_deadline', 'Clarifications close ' || to_char(t.clarification_deadline at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI') || ': ' || t.reference, t.title);
        n := n + 1;
      end if;
    end if;
    if t.status in ('new', 'watch') and t.submission_deadline > now() and t.submission_deadline <= now() + interval '7 days'
       and not exists (select 1 from public.tender_alerts_sent a where a.tender_id = t.id and a.kind = 'decide') then
      insert into public.tender_alerts_sent values (t.id, 'decide', today) on conflict do nothing;
      perform app.tender_tell(t.id, 'tender_deadline', 'Accept or reject: ' || t.reference || ' closes ' || to_char(t.submission_deadline at time zone 'Europe/Malta', 'DD Mon'), t.title);
      n := n + 1;
    end if;
  end loop;
  for k in select x.* from public.tender_tasks x join public.tenders y on y.id = x.tender_id
           where x.done_at is null and x.assignee_id is not null and y.cancelled_at is null and y.status = 'accepted'
             and (x.due_at at time zone 'Europe/Malta')::date = today + 1 loop
    insert into public.tender_alerts_sent values (k.tender_id, 'task:' || k.id, today) on conflict do nothing;
    if found and app.tender_user_can(k.assignee_id, k.tender_id, 'tender.view') then
      perform app.notify(k.assignee_id, 'tender_task', 'Tomorrow: ' || k.title, (select y.reference || ' · ' || y.title from public.tenders y where y.id = k.tender_id),
        '/tenders/' || k.tender_id, null, null, null);
      n := n + 1;
    end if;
  end loop;
  -- Questions not asked yet, whose deadline is within two days: their owner (or, with no owner, the
  -- tender's owner and backup) — once a day, only people who can see it.
  for c in select q.*, y.reference, y.owner_id as t_owner, y.backup_id as t_backup from public.tender_clarifications q join public.tenders y on y.id = q.tender_id
           where q.status = 'draft' and y.cancelled_at is null and y.status in ('watch', 'accepted')
             and q.deadline > now() and q.deadline <= now() + interval '2 days' loop
    insert into public.tender_alerts_sent values (c.tender_id, 'clar:' || c.id, today) on conflict do nothing;
    if found then
      for u in select distinct x from (select c.owner_id as x union all select case when c.owner_id is null then c.t_owner end
                                       union all select case when c.owner_id is null then c.t_backup end) z
               where x is not null and app.tender_user_sees(x, c.tender_id, c.visibility) loop
        perform app.notify(u, 'tender_clarification', 'Ask by ' || to_char(c.deadline at time zone 'Europe/Malta', 'Dy DD Mon HH24:MI') || ': Q' || c.number || ' on ' || c.reference,
          left(c.question, 300), '/tenders/' || c.tender_id || '#clarifications', null, null, null);
        n := n + 1;
      end loop;
    end if;
  end loop;
  return n;
end;
$$;

-- ------------------------------------------------------------------ 17. The duplicate in My Work: clear the next action Accept set
update public.crm_opportunities o set next_action = null, next_action_at = null
 where o.source = 'tender' and o.next_action = 'Download the tender documents'
   and exists (select 1 from public.tenders t where t.opportunity_id = o.id);

-- ------------------------------------------------------------------ 18. Search: partial tender numbers and references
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
  tnd integer;
  rk text;
  lim integer := least(greatest(coalesce(p_limit, 5), 1), 20);
begin
  if char_length(q) < 2 and q !~ '^\d+$' then return; end if;
  q := left(q, 100);
  pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  digits := regexp_replace(q, '\D', '', 'g');
  if q ~ '^(ogt|tkt)?[\s#-]*\d{1,9}$' then num := digits::integer; end if;
  if q ~ '^opp[\s#-]*\d{1,9}$' then opp := digits::integer; end if;
  if q ~ '^tnd[\s#-]*\d{1,9}$' then tnd := digits::integer; end if;
  -- A reference with the separators left out: "2027-01" finds "CT 2027/012".
  rk := regexp_replace(app.tender_ref_key(p_q), '[^a-z0-9]', '', 'g');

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

  -- Tenders (only those the person may see; never pricing): "TND-12" (or the start of the number), the
  -- reference (in part, whatever the separators), the title or the authority.
  return query
  select 'tender', t.id::text, 'TND-' || t.number || ' · ' || t.title,
         concat_ws(' · ', t.reference, t.authority, app.tender_status_label(t.status)),
         '/tenders/' || t.id,
         case when t.number = tnd then 2::real
              when t.ref_key = app.tender_ref_key(p_q) then 1.5::real
              when tnd is not null and t.number::text like tnd::text || '%' then 1.2::real
              when app.fold(t.title) like q || '%' then 0.9::real
              when app.fold(t.title) like pat or t.ref_key like '%' || app.tender_ref_key(p_q) || '%'
                   or (char_length(rk) >= 3 and regexp_replace(t.ref_key, '[^a-z0-9]', '', 'g') like '%' || rk || '%') then 0.8::real
              when app.fold(coalesce(t.authority, '')) like pat then 0.75::real
              else extensions.word_similarity(q, app.fold(t.title)) end
  from public.tenders t
  where (tnd is not null and t.number::text like tnd::text || '%')
     or t.ref_key like '%' || app.tender_ref_key(p_q) || '%'
     or (char_length(rk) >= 3 and regexp_replace(t.ref_key, '[^a-z0-9]', '', 'g') like '%' || rk || '%')
     or app.fold(t.title) like pat
     or app.fold(coalesce(t.authority, '')) like pat
     or q operator(extensions.<%) app.fold(t.title)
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

-- ------------------------------------------------------------------ 19. Grants
grant select, insert, delete on public.tender_messages to authenticated;
grant select, insert, update, delete on public.tender_clarifications to authenticated;
grant select, insert, update, delete on public.tender_checklist_templates, public.tender_checklist_template_items to authenticated;
grant select, insert, delete on public.tender_checklist_items to authenticated;
grant select on public.tender_submissions, public.tender_outcomes to authenticated;
grant all on public.tender_messages, public.tender_clarifications, public.tender_checklist_templates, public.tender_checklist_template_items,
             public.tender_checklist_items, public.tender_submissions, public.tender_outcomes to service_role;

revoke all on function public.tender_checklist_apply(uuid, uuid) from public, anon;
revoke all on function public.tender_checklist_tick(uuid, boolean, uuid) from public, anon;
revoke all on function public.tender_sign_off(uuid, text, boolean) from public, anon;
revoke all on function public.tender_submit(uuid, text, timestamptz, text, uuid) from public, anon;
revoke all on function public.tender_record_outcome(uuid, text, text, text, text, numeric, text) from public, anon;
revoke all on function public.tender_convert(uuid, jsonb, jsonb, jsonb, jsonb) from public, anon;
revoke all on function public.tender_file_share(uuid, text) from public, anon;
revoke all on function public.tender_message_people(uuid, text) from public, anon;
revoke all on function public.tender_rights(uuid[]) from public, anon;
revoke all on function public.tender_export_log(uuid[], text, text) from public, anon;
grant execute on function public.tender_checklist_apply(uuid, uuid), public.tender_checklist_tick(uuid, boolean, uuid),
  public.tender_sign_off(uuid, text, boolean), public.tender_submit(uuid, text, timestamptz, text, uuid),
  public.tender_record_outcome(uuid, text, text, text, text, numeric, text), public.tender_convert(uuid, jsonb, jsonb, jsonb, jsonb),
  public.tender_file_share(uuid, text), public.tender_message_people(uuid, text), public.tender_rights(uuid[]),
  public.tender_export_log(uuid[], text, text) to authenticated;
-- Internal helpers.
revoke all on function app.tender_checklist_fill(uuid, uuid) from public, anon, authenticated;
revoke all on function app.tender_link_made(uuid, uuid, uuid, uuid, jsonb) from public, anon;
-- tender_convert runs as the person and calls it; it checks tender.outcome itself.
grant execute on function app.tender_link_made(uuid, uuid, uuid, uuid, jsonb) to authenticated;
