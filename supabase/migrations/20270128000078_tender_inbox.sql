-- =====================================================================
-- 0078 · Tender Inbox (Prompt 24C)
--
--   1. tenders: one row per published tender (source + reference, de-duplicated), with the authority,
--      title, work category, the PUBLISHED estimate (public — not Orion's price), publication,
--      clarification and submission deadlines, the notice URL and document links, why it fits (reason
--      and score), and its status: New → Watch → Accepted / Rejected → Submitted → Won / Lost.
--      A cancellation by the authority is a flag (cancelled_at), not a status.
--   2. Import (CSV / JSON pasted or uploaded, previewed first; or a write-only token for a feed):
--      new tenders are added, known ones updated (what changed is kept and people are told) and
--      cancellations noticed. Orion never reads e-PPS, registers, bids or contacts anyone: Scott (or a
--      feed he runs) brings the list in.
--   3. Routing: a new tender in a work category gets that category's owner, backup, approver and team.
--      Only people whose access rights cover it see it or hear about it.
--   4. Who sees a tender: administrators all; staff with a tender.view grant whose scope covers it (all
--      tenders, its category, team, client, project, or that tender; value limit on the published
--      estimate); tender-only / external people only a tender they're on (assigned inside their
--      pre-approved scope) or given by name. Managers with tender.assign add people only inside that.
--   5. Accept (tender.accept_reject + CRM agent) makes exactly one CRM opportunity and six tasks
--      (documents, clarifications, site visit, pricing, internal approval, submission) — locked, so a
--      double tap can't make two. Reject needs a reason. Watch follows its updates.
--   6. Private: people, contacts, files, notes and pricing only for those who see the tender; bid price,
--      cost and margin only with a pricing grant (euro excl. VAT). Files have no storage read policy at
--      all: downloads go through a checked, audited function (the app's server route).
--   7. Deadlines, updates and cancellations: notifications (daily run + on import), and the app's
--      Today / My Work / Needs attention / Inbox. Search finds tenders (never pricing).
--
-- Rollback (tested): supabase/rollbacks/20270128000078_tender_inbox.sql
-- =====================================================================

-- ------------------------------------------------------------------ 1. Notifications for tender people
-- Tender-only / external people now also hear about their tenders (the callers check they may see it).
create or replace function app.notify(p_user uuid, p_type text, p_title text, p_body text, p_link text,
  p_project uuid default null, p_task uuid default null, p_actor uuid default auth.uid())
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_user is not distinct from p_actor then
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_user and status = 'active') then
    return;
  end if;
  if not app.is_staff_user(p_user) and p_type not like 'access%' and p_type not like 'tender%' then
    return;
  end if;
  -- Managers-only tasks: only the project's managers and administrators hear about them.
  if p_task is not null and exists (
    select 1 from public.tasks t where t.id = p_task and t.managers_only and not app.user_manages_project(p_user, t.project_id)
  ) then
    return;
  end if;
  if exists (select 1 from public.notification_preferences np where np.user_id = p_user and (np.types ->> p_type) = 'false') then
    return;
  end if;
  insert into public.notifications (user_id, type, title, body, link, project_id, task_id, actor_id)
  values (p_user, p_type, left(p_title, 200), left(p_body, 1000), left(p_link, 500), p_project, p_task, p_actor);
end;
$$;

-- ------------------------------------------------------------------ 2. Tenders
create sequence public.tender_number_seq;

create table public.tenders (
  id                     uuid primary key default gen_random_uuid(),
  number                 integer not null unique default nextval('public.tender_number_seq'),
  source                 text not null default 'manual' check (source ~ '^[a-z0-9_]{2,30}$'),
  reference              text not null check (char_length(btrim(reference)) between 1 and 120),
  -- "CT 2027/012" and "ct2027/012 " are the same tender.
  ref_key                text not null,
  authority              text check (char_length(authority) <= 200),
  customer_id            uuid references public.as_customers (id) on delete set null,
  project_id             uuid references public.projects (id) on delete set null,
  title                  text not null check (char_length(btrim(title)) between 1 and 300),
  category_id            text references public.crm_categories (id) on delete set null,
  -- Published with the notice (public information) — NOT Orion's bid price (that's tender_pricing).
  published_estimate     numeric(14, 2) check (published_estimate >= 0),
  published_on           date,
  clarification_deadline timestamptz,
  submission_deadline    timestamptz,
  url                    text check (url ~* '^https?://' and char_length(url) <= 1000),
  -- Links to the public documents: [{"name": "...", "url": "https://..."}]
  documents              jsonb not null default '[]'::jsonb check (jsonb_typeof(documents) = 'array'),
  fit_score              integer check (fit_score between 0 and 100),
  fit_reason             text check (char_length(fit_reason) <= 1000),
  status                 text not null default 'new' check (status in ('new', 'watch', 'accepted', 'rejected', 'submitted', 'won', 'lost')),
  reject_reason          text check (reject_reason in ('not_our_work', 'too_small', 'too_big', 'no_capacity', 'deadline', 'requirements',
                                                        'low_margin', 'risk', 'other')),
  decision_note          text check (char_length(decision_note) <= 1000),
  decided_by             uuid references public.profiles (id) on delete set null,
  decided_at             timestamptz,
  cancelled_at           timestamptz,
  -- Routing (from the category when it arrives; changeable by those allowed).
  owner_id               uuid references public.profiles (id) on delete set null,
  backup_id              uuid references public.profiles (id) on delete set null,
  approver_id            uuid references public.profiles (id) on delete set null,
  team_id                uuid references public.access_teams (id) on delete set null,
  opportunity_id         uuid unique references public.crm_opportunities (id) on delete set null,
  -- The last import that changed it: what changed ({"field": [old, new]}), when, and how many times.
  changed_fields         jsonb not null default '{}'::jsonb,
  changed_at             timestamptz,
  update_count           integer not null default 0,
  created_by             uuid references public.profiles (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint tenders_reject_reason check (status <> 'rejected' or reject_reason is not null)
);
create unique index tenders_source_ref_key on public.tenders (source, ref_key);
create index tenders_status_idx on public.tenders (status);
create index tenders_submission_idx on public.tenders (submission_deadline);
create index tenders_owner_idx on public.tenders (owner_id);
create index tenders_category_idx on public.tenders (category_id);
create index tenders_search_idx on public.tenders using gin (app.fold(title) extensions.gin_trgm_ops);

create trigger tenders_touch before update on public.tenders for each row execute function app.touch_updated_at();
create trigger tenders_owner_staff_only before insert or update of owner_id on public.tenders
  for each row execute function app.staff_only_person('owner_id');
create trigger tenders_backup_staff_only before insert or update of backup_id on public.tenders
  for each row execute function app.staff_only_person('backup_id');
create trigger tenders_approver_staff_only before insert or update of approver_id on public.tenders
  for each row execute function app.staff_only_person('approver_id');

create or replace function app.tender_ref_key(p text)
returns text language sql immutable set search_path = '' as $$
  select lower(regexp_replace(btrim(coalesce(p, '')), '\s+', '', 'g'))
$$;

create or replace function app.tender_status_label(p text)
returns text language sql immutable set search_path = '' as $$
  select case p when 'new' then 'New' when 'watch' then 'Watching' when 'accepted' then 'Accepted' when 'rejected' then 'Rejected'
                when 'submitted' then 'Submitted' when 'won' then 'Won' when 'lost' then 'Lost' else p end
$$;

-- People on a tender (the assignment that lets a tender-only / external person see it).
create table public.tender_people (
  tender_id   uuid not null references public.tenders (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  role        text not null default 'member' check (role in ('lead', 'member', 'reviewer')),
  added_by    uuid references public.profiles (id) on delete set null,
  added_at    timestamptz not null default now(),
  primary key (tender_id, user_id)
);
create index tender_people_user_idx on public.tender_people (user_id);

-- People who follow a tender's updates.
create table public.tender_watchers (
  tender_id   uuid not null references public.tenders (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (tender_id, user_id)
);

-- The tender's own contacts (the authority's contact person…): private to the tender.
create table public.tender_contacts (
  id            uuid primary key default gen_random_uuid(),
  tender_id     uuid not null references public.tenders (id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 160),
  organisation  text check (char_length(organisation) <= 160),
  role          text check (char_length(role) <= 120),
  email         text check (char_length(email) <= 254),
  phone         text check (char_length(phone) <= 40),
  note          text check (char_length(note) <= 1000),
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index tender_contacts_tender_idx on public.tender_contacts (tender_id);

-- The bid's steps (Accept makes the six).
create table public.tender_tasks (
  id           uuid primary key default gen_random_uuid(),
  tender_id    uuid not null references public.tenders (id) on delete cascade,
  kind         text not null default 'other' check (kind in ('documents', 'clarifications', 'site_visit', 'pricing', 'approval', 'submission', 'other')),
  title        text not null check (char_length(btrim(title)) between 1 and 200),
  position     integer not null default 0,
  due_at       timestamptz,
  assignee_id  uuid references public.profiles (id) on delete set null,
  done_at      timestamptz,
  done_by      uuid references public.profiles (id) on delete set null,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index tender_tasks_tender_idx on public.tender_tasks (tender_id);
create index tender_tasks_assignee_idx on public.tender_tasks (assignee_id) where done_at is null;
-- Accept makes each of the six once.
create unique index tender_tasks_one_of_each on public.tender_tasks (tender_id, kind) where kind <> 'other';
create trigger tender_tasks_touch before update on public.tender_tasks for each row execute function app.touch_updated_at();

-- Files (private bucket "tenders", path <tender_id>/<name>).
create table public.tender_files (
  id            uuid primary key default gen_random_uuid(),
  tender_id     uuid not null references public.tenders (id) on delete cascade,
  storage_path  text not null unique check (split_part(storage_path, '/', 1) = tender_id::text),
  file_name     text not null check (char_length(file_name) between 1 and 255),
  mime_type     text,
  size_bytes    bigint check (size_bytes >= 0),
  uploaded_by   uuid references public.profiles (id) on delete set null,
  uploaded_at   timestamptz not null default now()
);
create index tender_files_tender_idx on public.tender_files (tender_id);

-- Internal notes / messages about the tender (never sent to anyone outside).
create table public.tender_notes (
  id          uuid primary key default gen_random_uuid(),
  tender_id   uuid not null references public.tenders (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 4000),
  author_id   uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index tender_notes_tender_idx on public.tender_notes (tender_id);

-- Orion's bid: price, cost and margin (euro, excluding VAT). Pricing grants only.
create table public.tender_pricing (
  tender_id   uuid primary key references public.tenders (id) on delete cascade,
  bid_price   numeric(14, 2) check (bid_price >= 0),
  cost        numeric(14, 2) check (cost >= 0),
  margin      numeric(14, 2) generated always as (bid_price - cost) stored,
  note        text check (char_length(note) <= 1000),
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);

-- What happened (the tender's history).
create table public.tender_events (
  id          uuid primary key default gen_random_uuid(),
  tender_id   uuid not null references public.tenders (id) on delete cascade,
  kind        text not null check (kind in ('created', 'updated', 'cancelled', 'status', 'accepted', 'rejected', 'watched',
                                            'person_added', 'person_removed', 'file_added', 'file_downloaded', 'task_done')),
  detail      jsonb not null default '{}'::jsonb,
  actor_id    uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index tender_events_tender_idx on public.tender_events (tender_id, created_at desc);

-- Each import (a file, a paste, or the feed).
create table public.tender_imports (
  id          uuid primary key default gen_random_uuid(),
  source      text not null,
  via         text not null check (via in ('paste', 'upload', 'token', 'manual')),
  file_name   text check (char_length(file_name) <= 255),
  total       integer not null default 0,
  added       integer not null default 0,
  updated     integer not null default 0,
  unchanged   integer not null default 0,
  cancelled   integer not null default 0,
  errors      integer not null default 0,
  token_id    uuid,
  imported_by uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

-- Write-only feed tokens (only the SHA-256 of the token is kept; administrators make and revoke them).
create table public.tender_import_tokens (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  source        text not null default 'feed' check (source ~ '^[a-z0-9_]{2,30}$'),
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  revoked_by    uuid references public.profiles (id) on delete set null
);

-- Deadline alerts sent (one per tender, kind and Malta day).
create table public.tender_alerts_sent (
  tender_id  uuid not null references public.tenders (id) on delete cascade,
  kind       text not null,
  day        date not null,
  primary key (tender_id, kind, day)
);

-- ------------------------------------------------------------------ 3. Who sees and does what
-- The access context of a tender (what a grant's scope and value limit are compared with).
create or replace function app.tender_row_ctx(p_id uuid, p_category text, p_team uuid, p_customer uuid, p_project uuid, p_value numeric)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('module', 'tenders', 'tender', p_id, 'category', p_category, 'team', p_team,
           'client', p_customer, 'project', p_project, 'value', p_value))
$$;

create or replace function app.tender_ctx(p_tender uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.tender_row_ctx(t.id, t.category_id, t.team_id, t.customer_id, t.project_id, t.published_estimate)
  from public.tenders t where t.id = p_tender
$$;

-- Does a live grant of this person (or their team) cover the context? The same rule as app.user_can,
-- without the account type — used to check an assignment stays inside the person's pre-approved scope.
create or replace function app.grant_covers(p_user uuid, p_permission text, p_ctx jsonb)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.access_grants g
    where g.permission = p_permission and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
      and (g.user_id = p_user or g.team_id in (
        select m.team_id from public.access_team_members m join public.access_teams t on t.id = m.team_id
        where m.user_id = p_user and t.archived_at is null and (m.expires_at is null or m.expires_at > now())))
      and (case g.scope_type
             when 'module' then g.scope_id = coalesce(p_ctx ->> 'module', 'tenders')
             else g.scope_id = p_ctx ->> g.scope_type end)
      and (g.max_value is null or (jsonb_typeof(p_ctx -> 'value') = 'number' and (p_ctx ->> 'value')::numeric <= g.max_value)))
$$;

-- 0075 left this empty: now a tender-only / external person is "assigned" when they're on its people list.
create or replace function app.tender_assigned(p_user uuid, p_tender text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tender_people tp where tp.user_id = p_user and tp.tender_id = app.try_uuid(p_tender))
$$;

create or replace function app.tender_user_can(p_user uuid, p_tender uuid, p_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(app.user_can(p_user, p_permission, app.tender_ctx(p_tender)), false)
$$;

create or replace function app.tender_can(p_tender uuid, p_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_account_active() and app.tender_user_can(auth.uid(), p_tender, p_permission)
$$;

create or replace function app.tender_visible(p_tender uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.tender_can(p_tender, 'tender.view')
$$;

-- May this person be put on the tender? Active, and their own access must already cover it: staff by
-- their grants (administrators always); tender-only / external by a live tender.view grant whose scope
-- covers it (a manager can't widen anyone's access by assigning them).
create or replace function app.tender_assignable(p_user uuid, p_tender uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when p.account_kind = 'staff' then app.tender_user_can(p.id, p_tender, 'tender.view')
                else app.grant_covers(p.id, 'tender.view', app.tender_ctx(p_tender)) end
    from public.profiles p where p.id = p_user and p.status = 'active'), false)
$$;

-- People who should hear about a tender: owner, backup, approver, the people on it and its watchers —
-- only those who may see it.
create or replace function app.tender_audience(p_tender uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct u from (
    select t.owner_id as u from public.tenders t where t.id = p_tender
    union all select t.backup_id from public.tenders t where t.id = p_tender
    union all select t.approver_id from public.tenders t where t.id = p_tender
    union all select tp.user_id from public.tender_people tp where tp.tender_id = p_tender
    union all select w.user_id from public.tender_watchers w where w.tender_id = p_tender
  ) x
  where u is not null and app.tender_user_can(u, p_tender, 'tender.view')
$$;

create or replace function app.tender_tell(p_tender uuid, p_type text, p_title text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  u uuid;
begin
  for u in select * from app.tender_audience(p_tender) loop
    perform app.notify(u, p_type, p_title, p_body, '/tenders/' || p_tender);
  end loop;
end;
$$;

-- A scope must name something real: a tender now has to exist.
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

-- ------------------------------------------------------------------ 4. Rules on every change
-- Status, the decision and the opportunity link only change through Accept / Reject / Watch / Submitted /
-- Won / Lost (they set app.tender_decide); routing only by administrators or people with tender.assign.
create or replace function app.tender_before()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  deciding boolean := coalesce(current_setting('app.tender_decide', true), '') = 'on';
  c public.crm_categories;
begin
  new.reference := btrim(new.reference);
  new.ref_key := app.tender_ref_key(new.reference);
  new.title := btrim(new.title);
  new.authority := nullif(btrim(coalesce(new.authority, '')), '');
  if tg_op = 'INSERT' then
    if new.status <> 'new' and not deciding then
      raise exception 'A new tender starts as New' using errcode = '22023';
    end if;
    if new.opportunity_id is not null and not deciding then
      raise exception 'Use Accept to make its opportunity' using errcode = '42501';
    end if;
    -- Routing: the work category's owner, backup, approver and team (unless chosen already).
    if new.category_id is not null then
      select * into c from public.crm_categories where id = new.category_id;
      new.owner_id := coalesce(new.owner_id, c.owner_id);
      new.backup_id := coalesce(new.backup_id, c.backup_id);
      new.approver_id := coalesce(new.approver_id, c.approver_id);
      new.team_id := coalesce(new.team_id, c.team_id);
    end if;
    return new;
  end if;
  if not deciding and (new.status is distinct from old.status or new.reject_reason is distinct from old.reject_reason
      or new.decided_by is distinct from old.decided_by or new.decided_at is distinct from old.decided_at
      or new.opportunity_id is distinct from old.opportunity_id) then
    raise exception 'Use Accept, Reject, Watch, Submitted, Won or Lost to change its status' using errcode = '42501';
  end if;
  if (new.owner_id, new.backup_id, new.approver_id, new.team_id) is distinct from (old.owner_id, old.backup_id, old.approver_id, old.team_id)
     and auth.uid() is not null and not app.is_admin() and not app.tender_user_can(auth.uid(), old.id, 'tender.assign') then
    raise exception 'Only an administrator or someone allowed to assign tenders can change who it''s routed to' using errcode = '42501';
  end if;
  if new.customer_id is not null and new.customer_id is distinct from old.customer_id
     and exists (select 1 from public.as_customers x where x.id = new.customer_id and x.merged_into_id is not null) then
    raise exception 'That client was merged into another — choose that one' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger tenders_before before insert or update on public.tenders for each row execute function app.tender_before();

create or replace function app.tender_after()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ref text;
  d jsonb;
  u uuid;
  cat text;
begin
  if tg_op = 'DELETE' then
    perform app.audit('deleted', 'tender', old.id, null, 'TND-' || old.number || ' · ' || old.reference || ' · ' || old.title,
      jsonb_build_object('status', old.status, 'authority', old.authority));
    return null;
  end if;
  ref := 'TND-' || new.number || ' · ' || new.title;
  if tg_op = 'INSERT' then
    insert into public.tender_events (tender_id, kind, detail, actor_id)
    values (new.id, 'created', jsonb_build_object('source', new.source, 'reference', new.reference), auth.uid());
    perform app.audit('created', 'tender', new.id, null, ref, jsonb_build_object('source', new.source, 'reference', new.reference));
    -- Routed: the category's people (and its team) hear about it — only those whose access covers it.
    select name into cat from public.crm_categories where id = new.category_id;
    for u in
      select distinct x from (
        select new.owner_id as x union all select new.backup_id union all select new.approver_id
        union all select m.user_id from public.access_team_members m where m.team_id = new.team_id
      ) y where x is not null and app.tender_user_can(x, new.id, 'tender.view')
    loop
      perform app.notify(u, 'tender_new', 'New tender' || coalesce(' in ' || cat, '') || ': ' || new.reference,
        new.title || coalesce(' · submission ' || to_char(new.submission_deadline at time zone 'Europe/Malta', 'DD Mon HH24:MI'), ''),
        '/tenders/' || new.id);
    end loop;
    return null;
  end if;
  d := app.diff(to_jsonb(old), to_jsonb(new), array['reference', 'authority', 'customer_id', 'project_id', 'title', 'category_id',
    'published_estimate', 'published_on', 'clarification_deadline', 'submission_deadline', 'url', 'documents', 'fit_score', 'fit_reason',
    'status', 'reject_reason', 'cancelled_at', 'owner_id', 'backup_id', 'approver_id', 'team_id', 'opportunity_id']);
  if d <> '{}'::jsonb then
    perform app.audit('updated', 'tender', new.id, null, ref, d);
  end if;
  return null;
end;
$$;
create trigger tenders_after after insert or update or delete on public.tenders for each row execute function app.tender_after();

-- People on a tender: only inside the pre-approved scope (the policy checks it); they're told.
create or replace function app.tender_people_after()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  t public.tenders;
begin
  select * into t from public.tenders where id = coalesce(new.tender_id, old.tender_id);
  if t.id is null then return null; end if;
  if tg_op = 'INSERT' then
    insert into public.tender_events (tender_id, kind, detail, actor_id)
    values (t.id, 'person_added', jsonb_build_object('person', app.person_name(new.user_id), 'role', new.role), auth.uid());
    perform app.audit('added', 'tender person', t.id, null, app.person_name(new.user_id) || ' on TND-' || t.number || ' · ' || t.title,
      jsonb_build_object('role', new.role));
    perform app.notify(new.user_id, 'tender_assigned', coalesce(app.person_name(auth.uid()), 'Someone') || ' added you to a tender: ' || t.reference,
      t.title, '/tenders/' || t.id);
  else
    insert into public.tender_events (tender_id, kind, detail, actor_id)
    values (t.id, 'person_removed', jsonb_build_object('person', app.person_name(old.user_id)), auth.uid());
    perform app.audit('removed', 'tender person', t.id, null, app.person_name(old.user_id) || ' on TND-' || t.number || ' · ' || t.title, '{}'::jsonb);
  end if;
  return null;
end;
$$;
create trigger tender_people_after after insert or delete on public.tender_people for each row execute function app.tender_people_after();

create or replace function app.tender_files_after()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  t public.tenders;
begin
  select * into t from public.tenders where id = coalesce(new.tender_id, old.tender_id);
  if t.id is null then return null; end if;
  if tg_op = 'INSERT' then
    insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'file_added', jsonb_build_object('file', new.file_name), auth.uid());
    perform app.audit('added', 'tender file', t.id, null, new.file_name || ' · TND-' || t.number, jsonb_build_object('size', new.size_bytes));
  else
    perform app.audit('deleted', 'tender file', t.id, null, old.file_name || ' · TND-' || t.number, '{}'::jsonb);
  end if;
  return null;
end;
$$;
create trigger tender_files_after after insert or delete on public.tender_files for each row execute function app.tender_files_after();

create or replace function app.tender_pricing_after()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  t public.tenders;
  d jsonb;
begin
  select * into t from public.tenders where id = coalesce(new.tender_id, old.tender_id);
  if t.id is null then return null; end if;
  if tg_op = 'DELETE' then
    perform app.audit('deleted', 'tender pricing', t.id, null, 'TND-' || t.number || ' · ' || t.title, jsonb_build_object('bid_price', old.bid_price));
    return null;
  end if;
  d := case when tg_op = 'INSERT' then jsonb_strip_nulls(jsonb_build_object('bid_price', new.bid_price, 'cost', new.cost))
            else app.diff(to_jsonb(old), to_jsonb(new), array['bid_price', 'cost', 'note']) end;
  if d <> '{}'::jsonb then
    perform app.audit(case when tg_op = 'INSERT' then 'created' else 'updated' end, 'tender pricing', t.id, null, 'TND-' || t.number || ' · ' || t.title, d);
  end if;
  return null;
end;
$$;
create trigger tender_pricing_after after insert or update or delete on public.tender_pricing for each row execute function app.tender_pricing_after();

create or replace function app.tender_pricing_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
create trigger tender_pricing_before before insert or update on public.tender_pricing for each row execute function app.tender_pricing_before();

-- A task's assignee must be able to see the tender.
create or replace function app.tender_task_before()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.assignee_id is not null and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and not app.tender_user_can(new.assignee_id, new.tender_id, 'tender.view') then
    raise exception 'That person can''t see this tender — add them to it first' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and new.assignee_id is not null and new.assignee_id is distinct from old.assignee_id then
    perform app.notify(new.assignee_id, 'tender_task', 'Tender task for you: ' || new.title,
      (select t.reference || ' · ' || t.title from public.tenders t where t.id = new.tender_id), '/tenders/' || new.tender_id);
  end if;
  return new;
end;
$$;
create trigger tender_tasks_before before insert or update on public.tender_tasks for each row execute function app.tender_task_before();

-- ------------------------------------------------------------------ 5. Row level security
alter table public.tenders enable row level security;
alter table public.tender_people enable row level security;
alter table public.tender_watchers enable row level security;
alter table public.tender_contacts enable row level security;
alter table public.tender_tasks enable row level security;
alter table public.tender_files enable row level security;
alter table public.tender_notes enable row level security;
alter table public.tender_pricing enable row level security;
alter table public.tender_events enable row level security;
alter table public.tender_imports enable row level security;
alter table public.tender_import_tokens enable row level security;
alter table public.tender_alerts_sent enable row level security;

create policy "tenders: who may see" on public.tenders for select to authenticated using (app.tender_visible(id));
create policy "tenders: add with tender.create" on public.tenders for insert to authenticated
  with check (created_by = auth.uid() and app.is_active()
              and app.can('tender.create', app.tender_row_ctx(null, category_id, team_id, customer_id, project_id, published_estimate)));
create policy "tenders: change with tender.edit" on public.tenders for update to authenticated
  using (app.tender_can(id, 'tender.edit'))
  with check (app.can('tender.edit', app.tender_row_ctx(id, category_id, team_id, customer_id, project_id, published_estimate)));
create policy "tenders: delete" on public.tenders for delete to authenticated
  using (app.is_admin() or app.tender_can(id, 'tender.delete'));

create policy "tender people: who sees the tender" on public.tender_people for select to authenticated using (app.tender_visible(tender_id));
create policy "tender people: add inside the approved scope" on public.tender_people for insert to authenticated
  with check (added_by = auth.uid() and (app.is_admin() or app.tender_can(tender_id, 'tender.assign'))
              and app.tender_assignable(user_id, tender_id));
create policy "tender people: remove" on public.tender_people for delete to authenticated
  using (app.is_admin() or app.tender_can(tender_id, 'tender.assign'));

create policy "tender watchers: who sees the tender" on public.tender_watchers for select to authenticated using (app.tender_visible(tender_id));
create policy "tender watchers: follow" on public.tender_watchers for insert to authenticated
  with check (user_id = auth.uid() and app.tender_visible(tender_id));
create policy "tender watchers: stop following" on public.tender_watchers for delete to authenticated using (user_id = auth.uid());

create policy "tender contacts: who sees the tender" on public.tender_contacts for select to authenticated using (app.tender_visible(tender_id));
create policy "tender contacts: editors add" on public.tender_contacts for insert to authenticated
  with check (created_by = auth.uid() and app.tender_can(tender_id, 'tender.edit'));
create policy "tender contacts: editors change" on public.tender_contacts for update to authenticated
  using (app.tender_can(tender_id, 'tender.edit')) with check (app.tender_can(tender_id, 'tender.edit'));
create policy "tender contacts: editors delete" on public.tender_contacts for delete to authenticated using (app.tender_can(tender_id, 'tender.edit'));

create policy "tender tasks: who sees the tender" on public.tender_tasks for select to authenticated using (app.tender_visible(tender_id));
create policy "tender tasks: editors add" on public.tender_tasks for insert to authenticated
  with check (created_by = auth.uid() and app.tender_can(tender_id, 'tender.edit'));
create policy "tender tasks: editors change" on public.tender_tasks for update to authenticated
  using (app.tender_can(tender_id, 'tender.edit')) with check (app.tender_can(tender_id, 'tender.edit'));
create policy "tender tasks: editors delete" on public.tender_tasks for delete to authenticated using (app.tender_can(tender_id, 'tender.edit'));

create policy "tender files: who sees the tender" on public.tender_files for select to authenticated using (app.tender_visible(tender_id));
create policy "tender files: editors add" on public.tender_files for insert to authenticated
  with check (uploaded_by = auth.uid() and app.tender_can(tender_id, 'tender.edit'));
create policy "tender files: editors delete" on public.tender_files for delete to authenticated
  using (app.is_admin() or app.tender_can(tender_id, 'tender.edit'));

create policy "tender notes: who sees the tender" on public.tender_notes for select to authenticated using (app.tender_visible(tender_id));
create policy "tender notes: write" on public.tender_notes for insert to authenticated
  with check (author_id = auth.uid() and app.tender_visible(tender_id));
create policy "tender notes: author or admin deletes" on public.tender_notes for delete to authenticated
  using ((author_id = auth.uid() and app.tender_visible(tender_id)) or app.is_admin());

create policy "tender pricing: pricing.view" on public.tender_pricing for select to authenticated using (app.tender_can(tender_id, 'pricing.view'));
create policy "tender pricing: pricing.edit adds" on public.tender_pricing for insert to authenticated with check (app.tender_can(tender_id, 'pricing.edit'));
create policy "tender pricing: pricing.edit changes" on public.tender_pricing for update to authenticated
  using (app.tender_can(tender_id, 'pricing.edit')) with check (app.tender_can(tender_id, 'pricing.edit'));
create policy "tender pricing: pricing.edit deletes" on public.tender_pricing for delete to authenticated using (app.tender_can(tender_id, 'pricing.edit'));

create policy "tender events: who sees the tender" on public.tender_events for select to authenticated using (app.tender_visible(tender_id));

create policy "tender imports: administrators and the importer" on public.tender_imports for select to authenticated
  using (app.is_admin() or (imported_by = auth.uid() and app.is_active()));

create policy "tender import tokens: administrators" on public.tender_import_tokens for all to authenticated
  using (app.is_admin()) with check (app.is_admin());
-- tender_alerts_sent: no policies (only the daily run writes it).

-- Files: a private bucket with NO read policy — downloads only through public.tender_file_download (checked
-- and audited) and the app's server route, which then signs a short-lived link.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tenders', 'tenders', false, 52428800, null)
on conflict (id) do nothing;
create policy "tender files: editors upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'tenders' and app.tender_can(app.try_uuid(split_part(name, '/', 1)), 'tender.edit'));
create policy "tender files: editors remove" on storage.objects for delete to authenticated
  using (bucket_id = 'tenders' and app.tender_can(app.try_uuid(split_part(name, '/', 1)), 'tender.edit'));

-- ------------------------------------------------------------------ 6. Reading what people type or import
-- A deadline: "2027-02-10 12:00" or "10/02/2027 12:00" is Malta time; an ISO time with an offset is taken
-- as given; a date alone is 09:00 Malta (the app says so — check it against the notice).
create or replace function app.tender_time(p text)
returns timestamptz language plpgsql immutable set search_path = '' as $$
declare
  v text := btrim(coalesce(p, ''));
  m text[];
begin
  if v = '' then return null; end if;
  m := regexp_match(v, '^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$');
  if m is null then
    m := regexp_match(v, '^(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::\d{2})?)?$');
    if m is not null then m := array[m[3], m[2], m[1], m[4], m[5]]; end if;
  end if;
  if m is not null then
    return make_timestamp(m[1]::int, m[2]::int, m[3]::int, coalesce(m[4], '9')::int, coalesce(m[5], '0')::int, 0) at time zone 'Europe/Malta';
  end if;
  if v ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$' then return v::timestamptz; end if;
  raise exception 'Couldn''t read the date "%" (use 2027-02-10 12:00 or 10/02/2027 12:00)', left(v, 40) using errcode = '22007';
end;
$$;

create or replace function app.tender_date(p text)
returns date language plpgsql immutable set search_path = '' as $$
declare
  v text := btrim(coalesce(p, ''));
  m text[];
begin
  if v = '' then return null; end if;
  m := regexp_match(v, '^(\d{4})-(\d{1,2})-(\d{1,2})');
  if m is not null then return make_date(m[1]::int, m[2]::int, m[3]::int); end if;
  m := regexp_match(v, '^(\d{1,2})[/.](\d{1,2})[/.](\d{4})');
  if m is not null then return make_date(m[3]::int, m[2]::int, m[1]::int); end if;
  raise exception 'Couldn''t read the date "%"', left(v, 40) using errcode = '22007';
end;
$$;

-- "€ 48,500.00", "48500", "EUR 48 500" → 48500.00
create or replace function app.tender_amount(p text)
returns numeric language plpgsql immutable set search_path = '' as $$
declare
  v text := regexp_replace(coalesce(p, ''), '(€|eur|\s|,)', '', 'gi');
begin
  if v = '' then return null; end if;
  if v !~ '^\d{1,12}(\.\d{1,2})?$' then
    raise exception 'Couldn''t read the amount "%" (euro, excl. VAT, e.g. 48500)', left(p, 40) using errcode = '22P02';
  end if;
  return v::numeric(14, 2);
end;
$$;

-- Document links: an array of {"name", "url"} or "url | url" → [{"name": "Document 1", "url": "…"}]. Only http(s).
create or replace function app.tender_documents(p jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(d) filter (where d ->> 'url' ~* '^https?://'), '[]'::jsonb)
  from (
    select case when jsonb_typeof(e) = 'object'
                  then jsonb_build_object('name', left(coalesce(nullif(btrim(e ->> 'name'), ''), 'Document ' || n), 200), 'url', left(btrim(e ->> 'url'), 1000))
                else jsonb_build_object('name', 'Document ' || n, 'url', left(btrim(e #>> '{}'), 1000)) end as d
    from jsonb_array_elements(case jsonb_typeof(p)
                                when 'array' then p
                                when 'string' then to_jsonb(regexp_split_to_array(p #>> '{}', '\s*[|\n]\s*'))
                                else '[]'::jsonb end) with ordinality as x(e, n)
  ) y
$$;

-- ------------------------------------------------------------------ 7. Import (preview, commit, feed)
-- One engine for the preview (p_commit = false: nothing written) and the import. Each row:
-- new / updated (what changed) / unchanged / cancelled / error (why). Source + reference is the key, so the
-- same tender is never added twice; an empty field in the import never wipes what's there.
create or replace function app.tender_import_run(p_rows jsonb, p_source text, p_via text, p_file text, p_actor uuid, p_commit boolean, p_token uuid default null)
returns table (row_no integer, action text, reference text, title text, tender_id uuid, changes jsonb, message text)
language plpgsql volatile security definer set search_path = '' as $$
declare
  r jsonb;
  i integer := 0;
  seen text[] := '{}';
  src text;
  key text;
  cat text;
  ctx jsonb;
  prev public.tenders;
  nw public.tenders;
  d jsonb;
  cancel boolean;
  tid uuid;
  counts jsonb := '{"new": 0, "updated": 0, "unchanged": 0, "cancelled": 0, "error": 0}'::jsonb;
  act text;
  msg text;
  what text;
begin
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Nothing to import' using errcode = '22023'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception 'At most 1,000 tenders at a time' using errcode = '22023'; end if;
  if p_actor is null or not exists (select 1 from public.profiles p where p.id = p_actor and p.status = 'active' and p.account_kind = 'staff') then
    raise exception 'Only Orion staff import tenders' using errcode = '42501';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    row_no := i; action := null; reference := null; title := null; tender_id := null; changes := '{}'::jsonb; message := null;
    begin
      if jsonb_typeof(r) <> 'object' then raise exception 'Not a tender row'; end if;
      src := lower(btrim(coalesce(nullif(r ->> 'source', ''), p_source, 'manual')));
      if src !~ '^[a-z0-9_]{2,30}$' then raise exception 'Unknown source "%"', left(src, 30); end if;
      reference := btrim(coalesce(r ->> 'reference', r ->> 'ref', ''));
      title := nullif(btrim(coalesce(r ->> 'title', '')), '');
      if reference = '' then raise exception 'No reference'; end if;
      key := app.tender_ref_key(reference);
      if (src || '|' || key) = any (seen) then raise exception 'The same reference is in this list twice — only the first is used'; end if;
      seen := seen || (src || '|' || key);
      cat := null;
      if nullif(btrim(coalesce(r ->> 'category', '')), '') is not null then
        select c.id into cat from public.crm_categories c
         where c.id = lower(btrim(r ->> 'category')) or lower(c.name) = lower(btrim(r ->> 'category')) limit 1;
        if cat is null then message := 'Category "' || left(r ->> 'category', 40) || '" not known — left empty'; end if;
      end if;
      cancel := lower(coalesce(r ->> 'cancelled', '')) in ('true', 'yes', 'y', '1')
                or lower(coalesce(r ->> 'status', '')) in ('cancelled', 'canceled', 'withdrawn');
      -- What the row says (nulls: not given).
      nw := null;
      nw.authority := nullif(btrim(coalesce(r ->> 'authority', r ->> 'client', '')), '');
      nw.title := title;
      nw.category_id := cat;
      nw.published_estimate := app.tender_amount(coalesce(r ->> 'estimate', r ->> 'published_estimate'));
      nw.published_on := app.tender_date(coalesce(r ->> 'published', r ->> 'published_on'));
      nw.clarification_deadline := app.tender_time(coalesce(r ->> 'clarification_deadline', r ->> 'clarifications'));
      nw.submission_deadline := app.tender_time(coalesce(r ->> 'submission_deadline', r ->> 'deadline'));
      nw.url := nullif(btrim(coalesce(r ->> 'url', '')), '');
      if nw.url is not null and nw.url !~* '^https?://' then raise exception 'The link must start with http:// or https://'; end if;
      nw.documents := case when r ? 'documents' then app.tender_documents(r -> 'documents') end;
      nw.fit_score := case when nullif(btrim(coalesce(r ->> 'fit_score', r ->> 'score', '')), '') is not null
                           then (btrim(coalesce(r ->> 'fit_score', r ->> 'score')))::numeric::integer end;
      if nw.fit_score is not null and nw.fit_score not between 0 and 100 then raise exception 'The fit score is 0 to 100'; end if;
      nw.fit_reason := nullif(btrim(coalesce(r ->> 'fit_reason', r ->> 'reason', '')), '');

      if p_commit then
        select * into prev from public.tenders t where t.source = src and t.ref_key = key for update;
      else
        select * into prev from public.tenders t where t.source = src and t.ref_key = key;
      end if;

      if prev.id is null then
        if title is null then raise exception 'No title'; end if;
        ctx := app.tender_row_ctx(null, cat, null, null, null, nw.published_estimate);
        if p_token is null and not app.user_can(p_actor, 'tender.create', ctx) then
          raise exception 'You can''t add tenders%', coalesce(' in ' || (select c.name from public.crm_categories c where c.id = cat), '');
        end if;
        act := 'new';
        if p_commit then
          insert into public.tenders (source, reference, authority, title, category_id, published_estimate, published_on,
                                      clarification_deadline, submission_deadline, url, documents, fit_score, fit_reason, cancelled_at, created_by)
          values (src, reference, nw.authority, title, cat, nw.published_estimate, nw.published_on, nw.clarification_deadline,
                  nw.submission_deadline, nw.url, coalesce(nw.documents, '[]'::jsonb), nw.fit_score, nw.fit_reason,
                  case when cancel then now() end, p_actor)
          returning id into tid;
          tender_id := tid;
        end if;
      else
        tender_id := prev.id;
        title := coalesce(title, prev.title);
        if p_token is null and not (app.user_can(p_actor, 'tender.edit', app.tender_ctx(prev.id))
                                    or app.user_can(p_actor, 'tender.create', app.tender_row_ctx(null, prev.category_id, null, null, null, prev.published_estimate))) then
          raise exception 'You can''t change this tender (TND-%)', prev.number;
        end if;
        -- An empty field never wipes what's there.
        nw.authority := coalesce(nw.authority, prev.authority);
        nw.title := coalesce(nw.title, prev.title);
        nw.category_id := coalesce(nw.category_id, prev.category_id);
        nw.published_estimate := coalesce(nw.published_estimate, prev.published_estimate);
        nw.published_on := coalesce(nw.published_on, prev.published_on);
        nw.clarification_deadline := coalesce(nw.clarification_deadline, prev.clarification_deadline);
        nw.submission_deadline := coalesce(nw.submission_deadline, prev.submission_deadline);
        nw.url := coalesce(nw.url, prev.url);
        nw.documents := coalesce(nw.documents, prev.documents);
        nw.fit_score := coalesce(nw.fit_score, prev.fit_score);
        nw.fit_reason := coalesce(nw.fit_reason, prev.fit_reason);
        d := app.diff(to_jsonb(prev), to_jsonb(nw), array['authority', 'title', 'category_id', 'published_estimate', 'published_on',
               'clarification_deadline', 'submission_deadline', 'url', 'documents', 'fit_score', 'fit_reason']);
        changes := d;
        if cancel and prev.cancelled_at is null then act := 'cancelled';
        elsif d <> '{}'::jsonb then act := 'updated';
        else act := 'unchanged';
        end if;
        if p_commit and act <> 'unchanged' then
          update public.tenders t set authority = nw.authority, title = nw.title, category_id = nw.category_id,
                 published_estimate = nw.published_estimate, published_on = nw.published_on,
                 clarification_deadline = nw.clarification_deadline, submission_deadline = nw.submission_deadline,
                 url = nw.url, documents = nw.documents, fit_score = nw.fit_score, fit_reason = nw.fit_reason,
                 cancelled_at = case when act = 'cancelled' then now() else t.cancelled_at end,
                 changed_fields = case when d <> '{}'::jsonb then d else t.changed_fields end,
                 changed_at = now(), update_count = t.update_count + 1
           where t.id = prev.id;
          if d <> '{}'::jsonb then
            insert into public.tender_events (tender_id, kind, detail, actor_id) values (prev.id, 'updated', d, p_actor);
          end if;
          if act = 'cancelled' then
            insert into public.tender_events (tender_id, kind, detail, actor_id) values (prev.id, 'cancelled', '{}'::jsonb, p_actor);
            perform app.tender_tell(prev.id, 'tender_cancelled', 'Tender cancelled: ' || prev.reference,
              nw.title || ' — the authority cancelled it. ' || app.tender_status_label(prev.status) || ' here.');
          else
            select string_agg(replace(replace(k, '_', ' '), 'published estimate', 'estimate'), ', ') into what from jsonb_object_keys(d) k;
            perform app.tender_tell(prev.id, 'tender_updated', 'Tender updated: ' || prev.reference, nw.title || ' — changed: ' || what);
          end if;
        end if;
      end if;
      action := act;
    exception when others then
      action := 'error';
      message := sqlerrm;
    end;
    counts := jsonb_set(counts, array[action], to_jsonb((counts ->> action)::int + 1));
    return next;
  end loop;
  if p_commit then
    insert into public.tender_imports (source, via, file_name, total, added, updated, unchanged, cancelled, errors, token_id, imported_by)
    values (coalesce(p_source, 'manual'), p_via, left(p_file, 255), i, (counts ->> 'new')::int, (counts ->> 'updated')::int,
            (counts ->> 'unchanged')::int, (counts ->> 'cancelled')::int, (counts ->> 'error')::int, p_token, p_actor);
    perform app.audit('imported', 'tender import', null, null, i || ' tenders' || coalesce(' · ' || left(p_file, 80), ''),
      counts || jsonb_build_object('via', p_via, 'source', p_source));
  end if;
end;
$$;

create or replace function public.tender_import_preview(p_rows jsonb, p_source text default 'epps')
returns table (row_no integer, action text, reference text, title text, tender_id uuid, changes jsonb, message text)
language sql volatile security definer set search_path = '' as $$
  select * from app.tender_import_run(p_rows, p_source, 'paste', null, auth.uid(), false)
$$;

create or replace function public.tender_import(p_rows jsonb, p_source text default 'epps', p_via text default 'paste', p_file text default null)
returns table (row_no integer, action text, reference text, title text, tender_id uuid, changes jsonb, message text)
language sql volatile security definer set search_path = '' as $$
  select * from app.tender_import_run(p_rows, p_source, case when p_via in ('paste', 'upload', 'manual') then p_via else 'paste' end, p_file, auth.uid(), true)
$$;

-- The feed: only the app's server (service role) calls this, after reading the Bearer token. The token can
-- only add and update tenders — never read anything back. It acts for the administrator who made it, while
-- they're still an active administrator.
create or replace function public.tender_import_token(p_hash text, p_rows jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  tk public.tender_import_tokens;
  res jsonb;
begin
  select * into tk from public.tender_import_tokens where token_hash = p_hash and revoked_at is null;
  if tk.id is null or not exists (select 1 from public.profiles p where p.id = tk.created_by and p.status = 'active'
                                   and p.account_kind = 'staff' and p.role = 'admin') then
    raise exception 'Token not valid' using errcode = '28000';
  end if;
  update public.tender_import_tokens set last_used_at = now() where id = tk.id;
  select jsonb_build_object('total', count(*), 'new', count(*) filter (where action = 'new'),
           'updated', count(*) filter (where action = 'updated'), 'unchanged', count(*) filter (where action = 'unchanged'),
           'cancelled', count(*) filter (where action = 'cancelled'), 'errors', count(*) filter (where action = 'error'),
           'problems', coalesce(jsonb_agg(jsonb_build_object('row', row_no, 'reference', reference, 'message', message))
                                filter (where action = 'error'), '[]'::jsonb))
    into res
    from app.tender_import_run(p_rows, tk.source, 'token', tk.name, tk.created_by, true, tk.id);
  return res;
end;
$$;

-- ------------------------------------------------------------------ 8. Decisions
create or replace function app.tender_decide_on()
returns void language sql volatile set search_path = '' as $$ select set_config('app.tender_decide', 'on', true) $$;
create or replace function app.tender_decide_off()
returns void language sql volatile set search_path = '' as $$ select set_config('app.tender_decide', '', true) $$;

-- Accept: exactly one opportunity (the row is locked, so two taps can't make two) and the six tasks.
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
  insert into public.crm_opportunities (title, category_id, source, stage, customer_id, prospect_name, owner_id, team_id, expected_close,
                                        next_action, next_action_at, published_estimate, notes, created_by)
  values (left(t.title, 200), (select c.id from public.crm_categories c where c.id = t.category_id and c.archived_at is null), 'tender', 'enquiry',
          (select c.id from public.as_customers c where c.id = t.customer_id and c.merged_into_id is null),
          left(coalesce(t.authority, 'Tender ' || t.reference), 160),
          owner, (select m.id from public.access_teams m where m.id = t.team_id and m.archived_at is null), (sub at time zone 'Europe/Malta')::date,
          'Download the tender documents', least(now() + interval '1 day', coalesce(sub, now() + interval '1 day')),
          t.published_estimate, 'From tender ' || t.reference || coalesce(' · ' || t.url, ''), auth.uid())
  returning id, number into opp, opp_no;
  -- The six tasks, for the owner (the approval for the approver), if they can see the tender.
  doer := case when app.tender_user_can(owner, t.id, 'tender.view') then owner end;
  appr := case when app.tender_user_can(t.approver_id, t.id, 'tender.view') then t.approver_id else doer end;
  insert into public.tender_tasks (tender_id, kind, title, position, due_at, assignee_id, created_by) values
    (t.id, 'documents',      'Download the tender documents',        1, least(now() + interval '1 day', coalesce(sub, now() + interval '1 day')), doer, auth.uid()),
    (t.id, 'clarifications', 'Send clarification questions',         2, clar - interval '1 day', doer, auth.uid()),
    (t.id, 'site_visit',     'Site visit',                           3, coalesce(clar, sub) - interval '2 days', doer, auth.uid()),
    (t.id, 'pricing',        'Price the bid',                        4, sub - interval '5 days', doer, auth.uid()),
    (t.id, 'approval',       'Internal approval of the bid',         5, sub - interval '2 days', appr, auth.uid()),
    (t.id, 'submission',     'Submit the bid on e-PPS',              6, sub, doer, auth.uid());
  perform app.tender_decide_on();
  update public.tenders set status = 'accepted', opportunity_id = opp, decided_by = auth.uid(), decided_at = now() where id = t.id;
  perform app.tender_decide_off();
  insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'accepted', jsonb_build_object('opportunity', 'OPP-' || opp_no), auth.uid());
  perform app.tender_tell(t.id, 'tender_accepted', coalesce(app.person_name(auth.uid()), 'Someone') || ' accepted tender ' || t.reference,
    t.title || ' — OPP-' || opp_no || ' and its six tasks are ready');
  return opp;
end;
$$;

create or replace function public.tender_reject(p_tender uuid, p_reason text, p_note text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.tenders;
begin
  select * into t from public.tenders where id = p_tender for update;
  if t.id is null or not app.tender_visible(t.id) then raise exception 'That tender doesn''t exist' using errcode = 'P0002'; end if;
  if t.status not in ('new', 'watch') then raise exception 'Only a New or Watching tender can be rejected' using errcode = '22023'; end if;
  if not app.tender_can(t.id, 'tender.accept_reject') then raise exception 'You can''t accept or reject this tender' using errcode = '42501'; end if;
  if p_reason is null or p_reason not in ('not_our_work', 'too_small', 'too_big', 'no_capacity', 'deadline', 'requirements', 'low_margin', 'risk', 'other') then
    raise exception 'Choose why it''s rejected' using errcode = '22023';
  end if;
  perform app.tender_decide_on();
  update public.tenders set status = 'rejected', reject_reason = p_reason, decision_note = left(nullif(btrim(coalesce(p_note, '')), ''), 1000),
         decided_by = auth.uid(), decided_at = now() where id = t.id;
  perform app.tender_decide_off();
  insert into public.tender_events (tender_id, kind, detail, actor_id)
  values (t.id, 'rejected', jsonb_strip_nulls(jsonb_build_object('reason', p_reason, 'note', nullif(btrim(coalesce(p_note, '')), ''))), auth.uid());
  perform app.tender_tell(t.id, 'tender_rejected', coalesce(app.person_name(auth.uid()), 'Someone') || ' rejected tender ' || t.reference,
    t.title || ' — ' || replace(p_reason, '_', ' '));
end;
$$;

-- Watch: follow its updates (anyone who sees it). A New tender becomes Watching when someone allowed to
-- decide watches it.
create or replace function public.tender_watch(p_tender uuid, p_on boolean default true)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.tenders;
begin
  select * into t from public.tenders where id = p_tender for update;
  if t.id is null or not app.tender_visible(t.id) then raise exception 'That tender doesn''t exist' using errcode = 'P0002'; end if;
  if p_on then
    insert into public.tender_watchers (tender_id, user_id) values (t.id, auth.uid()) on conflict do nothing;
    if t.status = 'new' and app.tender_can(t.id, 'tender.accept_reject') then
      perform app.tender_decide_on();
      update public.tenders set status = 'watch', decided_by = auth.uid(), decided_at = now() where id = t.id;
      perform app.tender_decide_off();
    end if;
    insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'watched', '{"on": true}'::jsonb, auth.uid());
  else
    delete from public.tender_watchers where tender_id = t.id and user_id = auth.uid();
    insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'watched', '{"on": false}'::jsonb, auth.uid());
  end if;
end;
$$;

-- Back to New (a rejected or watched one, never an accepted one), Submitted, Won or Lost. Won / Lost move
-- its opportunity too, with the same reason.
create or replace function public.tender_set_status(p_tender uuid, p_status text, p_reason text default null, p_note text default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.tenders;
  o public.crm_opportunities;
begin
  select * into t from public.tenders where id = p_tender for update;
  if t.id is null or not app.tender_visible(t.id) then raise exception 'That tender doesn''t exist' using errcode = 'P0002'; end if;
  if p_status = 'new' then
    if t.status not in ('rejected', 'watch') or t.opportunity_id is not null then raise exception 'Only a rejected or watched tender goes back to New' using errcode = '22023'; end if;
    if not app.tender_can(t.id, 'tender.accept_reject') then raise exception 'You can''t accept or reject this tender' using errcode = '42501'; end if;
  elsif p_status = 'submitted' then
    if t.status <> 'accepted' then raise exception 'Only an accepted tender can be marked submitted' using errcode = '22023'; end if;
    if not app.tender_can(t.id, 'tender.submit') then raise exception 'You can''t mark this tender submitted' using errcode = '42501'; end if;
  elsif p_status in ('won', 'lost') then
    if t.status not in ('accepted', 'submitted') then raise exception 'Only an accepted or submitted tender can be won or lost' using errcode = '22023'; end if;
    if not app.tender_can(t.id, 'tender.outcome') then raise exception 'You can''t mark this tender won or lost' using errcode = '42501'; end if;
    if p_status = 'won' and coalesce(p_reason in ('price', 'relationship', 'quality', 'speed', 'technical', 'other'), false) = false
       or p_status = 'lost' and coalesce(p_reason in ('price', 'lost_to_competitor', 'no_decision', 'timing', 'scope_changed', 'not_qualified', 'other'), false) = false then
      raise exception 'Choose why it was %', p_status using errcode = '22023';
    end if;
  else
    raise exception 'Use Accept or Reject for that' using errcode = '22023';
  end if;
  perform app.tender_decide_on();
  update public.tenders set status = p_status,
         reject_reason = case when p_status = 'new' then null else reject_reason end,
         decision_note = case when p_status in ('won', 'lost') then left(nullif(btrim(coalesce(p_note, '')), ''), 1000) else decision_note end,
         decided_by = auth.uid(), decided_at = now() where id = t.id;
  perform app.tender_decide_off();
  if p_status = 'submitted' then
    update public.tender_tasks set done_at = now(), done_by = auth.uid() where tender_id = t.id and kind = 'submission' and done_at is null;
  end if;
  if p_status in ('won', 'lost') and t.opportunity_id is not null then
    select * into o from public.crm_opportunities where id = t.opportunity_id for update;
    if o.stage not in ('won', 'lost') then
      update public.crm_opportunities set stage = p_status, outcome_reason = p_reason, outcome_note = left(nullif(btrim(coalesce(p_note, '')), ''), 1000)
       where id = o.id;
    end if;
  end if;
  insert into public.tender_events (tender_id, kind, detail, actor_id)
  values (t.id, 'status', jsonb_strip_nulls(jsonb_build_object('from', t.status, 'to', p_status, 'reason', p_reason)), auth.uid());
  if p_status <> 'new' then
    perform app.tender_tell(t.id, 'tender_status', 'Tender ' || t.reference || ': ' || app.tender_status_label(p_status), t.title);
  end if;
end;
$$;

-- Tick a task: its assignee or an editor; the internal approval needs tender.approve, the submission tender.submit.
create or replace function public.tender_task_done(p_task uuid, p_done boolean default true)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  k public.tender_tasks;
begin
  select * into k from public.tender_tasks where id = p_task for update;
  if k.id is null or not app.tender_visible(k.tender_id) then raise exception 'That task doesn''t exist' using errcode = 'P0002'; end if;
  if not (k.assignee_id = auth.uid() or app.tender_can(k.tender_id, 'tender.edit')) then
    raise exception 'Only the person it''s for, or someone who can change the tender, ticks it' using errcode = '42501';
  end if;
  if k.kind = 'approval' and not app.tender_can(k.tender_id, 'tender.approve') then
    raise exception 'Only someone allowed to approve tenders signs off the bid' using errcode = '42501';
  end if;
  if k.kind = 'submission' and not app.tender_can(k.tender_id, 'tender.submit') then
    raise exception 'Only someone allowed to submit tenders ticks this' using errcode = '42501';
  end if;
  update public.tender_tasks set done_at = case when p_done then now() end, done_by = case when p_done then auth.uid() end where id = k.id;
  insert into public.tender_events (tender_id, kind, detail, actor_id)
  values (k.tender_id, 'task_done', jsonb_build_object('task', k.title, 'done', p_done), auth.uid());
end;
$$;

-- ------------------------------------------------------------------ 9. Files: checked and audited downloads
create or replace function public.tender_file_download(p_file uuid)
returns table (storage_path text, file_name text, mime_type text)
language plpgsql volatile security definer set search_path = '' as $$
declare
  f public.tender_files;
  t public.tenders;
begin
  select * into f from public.tender_files where id = p_file;
  if f.id is null or not app.tender_visible(f.tender_id) then raise exception 'That file doesn''t exist' using errcode = 'P0002'; end if;
  if not app.tender_can(f.tender_id, 'tender.download') then
    raise exception 'You can''t download this tender''s files' using errcode = '42501';
  end if;
  select * into t from public.tenders where id = f.tender_id;
  insert into public.tender_events (tender_id, kind, detail, actor_id) values (t.id, 'file_downloaded', jsonb_build_object('file', f.file_name), auth.uid());
  perform app.audit('downloaded', 'tender file', t.id, null, f.file_name || ' · TND-' || t.number, jsonb_build_object('file', f.id));
  return query select f.storage_path, f.file_name, f.mime_type;
end;
$$;

-- ------------------------------------------------------------------ 10. People and rights (for the screens)
-- Names of the people on a tender and its routing — for those who see it (tender-only people can't read
-- profiles, and see no one outside their tenders).
create or replace function public.tender_people_list(p_tender uuid)
returns table (user_id uuid, name text, role text, kind text)
language sql stable security definer set search_path = '' as $$
  select x.user_id, app.person_name(x.user_id), x.role, p.account_kind
  from (
    select tp.user_id, tp.role from public.tender_people tp where tp.tender_id = p_tender
    union all select t.owner_id, 'owner' from public.tenders t where t.id = p_tender and t.owner_id is not null
    union all select t.backup_id, 'backup' from public.tenders t where t.id = p_tender and t.backup_id is not null
    union all select t.approver_id, 'approver' from public.tenders t where t.id = p_tender and t.approver_id is not null
  ) x join public.profiles p on p.id = x.user_id
  where app.tender_visible(p_tender)
$$;

-- Who may be put on it: only people whose own access already covers it (for administrators and tender.assign).
create or replace function public.tender_assignable_people(p_tender uuid)
returns table (id uuid, name text, kind text)
language sql stable security definer set search_path = '' as $$
  select p.id, app.person_name(p.id), p.account_kind
  from public.profiles p
  where (app.is_admin() or app.tender_can(p_tender, 'tender.assign'))
    and p.status = 'active'
    and not exists (select 1 from public.tender_people tp where tp.tender_id = p_tender and tp.user_id = p.id)
    and app.tender_assignable(p.id, p_tender)
  order by 2
$$;

create or replace function public.tender_rights(p_ids uuid[])
returns table (id uuid, edit boolean, assign boolean, decide boolean, submit boolean, outcome boolean, approve boolean,
               download boolean, pricing_view boolean, pricing_edit boolean, remove boolean, watching boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, app.tender_can(t.id, 'tender.edit'), app.is_admin() or app.tender_can(t.id, 'tender.assign'),
         app.tender_can(t.id, 'tender.accept_reject'), app.tender_can(t.id, 'tender.submit'), app.tender_can(t.id, 'tender.outcome'),
         app.tender_can(t.id, 'tender.approve'), app.tender_can(t.id, 'tender.download'),
         app.tender_can(t.id, 'pricing.view'), app.tender_can(t.id, 'pricing.edit'),
         app.is_admin() or app.tender_can(t.id, 'tender.delete'),
         exists (select 1 from public.tender_watchers w where w.tender_id = t.id and w.user_id = auth.uid())
  from public.tenders t
  where t.id = any (p_ids) and app.tender_visible(t.id)
$$;

-- The Tender Inbox's own buttons: may this person add / import tenders (in any category)?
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
          where m.user_id = auth.uid() and tm.archived_at is null and (m.expires_at is null or m.expires_at > now()))))))
$$;

-- Work category names for the tender screens (names aren't secret; CRM alone reads the full categories):
-- staff all of them; tender-only / external only those of tenders they see.
create or replace function public.tender_categories()
returns table (id text, name text, archived boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.archived_at is not null from public.crm_categories c
  where app.is_active() or exists (select 1 from public.tenders t where t.category_id = c.id and app.tender_visible(t.id))
  order by c.position, c.name
$$;

-- Tenders waiting for this person's decision (owner or backup, allowed to decide).
create or replace function public.tender_decisions_waiting()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select t.id from public.tenders t
  where t.status in ('new', 'watch') and t.cancelled_at is null and auth.uid() in (t.owner_id, t.backup_id)
    and app.tender_can(t.id, 'tender.accept_reject')
$$;

-- ------------------------------------------------------------------ 11. Deadline alerts (the daily run)
-- Submission in 3 days or less, clarifications in 2 days or less, and a decision still needed a week before
-- submission: the tender's people hear about it once a day (the decision reminder once).
create or replace function public.tender_deadline_run()
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  t public.tenders;
  k public.tender_tasks;
  today date := (now() at time zone 'Europe/Malta')::date;
  n integer := 0;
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
  -- Tasks due tomorrow: their person.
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
  return n;
end;
$$;

-- ------------------------------------------------------------------ 12. Search: tenders too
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
  tnd integer;
  lim integer := least(greatest(coalesce(p_limit, 5), 1), 20);
begin
  if char_length(q) < 2 and q !~ '^\d+$' then return; end if;
  q := left(q, 100);
  pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  digits := regexp_replace(q, '\D', '', 'g');
  if q ~ '^(ogt|tkt)?[\s#-]*\d{1,9}$' then num := digits::integer; end if;
  if q ~ '^opp[\s#-]*\d{1,9}$' then opp := digits::integer; end if;
  if q ~ '^tnd[\s#-]*\d{1,9}$' then tnd := digits::integer; end if;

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

  -- Tenders (only those the person may see; never pricing): "TND-12", the reference, the title or the authority.
  return query
  select 'tender', t.id::text, 'TND-' || t.number || ' · ' || t.title,
         concat_ws(' · ', t.reference, t.authority, app.tender_status_label(t.status)),
         '/tenders/' || t.id,
         case when t.number = tnd then 2::real
              when t.ref_key = app.tender_ref_key(p_q) then 1.5::real
              when app.fold(t.title) like q || '%' then 0.9::real
              when app.fold(t.title) like pat or t.ref_key like '%' || app.tender_ref_key(p_q) || '%' then 0.8::real
              when app.fold(coalesce(t.authority, '')) like pat then 0.75::real
              else extensions.word_similarity(q, app.fold(t.title)) end
  from public.tenders t
  where (tnd is not null and t.number = tnd)
     or t.ref_key like '%' || app.tender_ref_key(p_q) || '%'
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

-- ------------------------------------------------------------------ 13. Grants
grant select, insert, update, delete on public.tenders to authenticated;
grant select, insert, delete on public.tender_people, public.tender_watchers, public.tender_files, public.tender_notes to authenticated;
grant select, insert, update, delete on public.tender_contacts, public.tender_tasks, public.tender_pricing to authenticated;
grant select on public.tender_events, public.tender_imports to authenticated;
grant select, insert, update, delete on public.tender_import_tokens to authenticated;
grant usage on sequence public.tender_number_seq to authenticated;
grant all on public.tenders, public.tender_people, public.tender_watchers, public.tender_contacts, public.tender_tasks,
             public.tender_files, public.tender_notes, public.tender_pricing, public.tender_events, public.tender_imports,
             public.tender_import_tokens, public.tender_alerts_sent to service_role;
grant usage on sequence public.tender_number_seq to service_role;

revoke all on function public.tender_import_preview(jsonb, text) from public, anon;
revoke all on function public.tender_import(jsonb, text, text, text) from public, anon;
revoke all on function public.tender_accept(uuid) from public, anon;
revoke all on function public.tender_reject(uuid, text, text) from public, anon;
revoke all on function public.tender_watch(uuid, boolean) from public, anon;
revoke all on function public.tender_set_status(uuid, text, text, text) from public, anon;
revoke all on function public.tender_task_done(uuid, boolean) from public, anon;
revoke all on function public.tender_file_download(uuid) from public, anon;
revoke all on function public.tender_people_list(uuid) from public, anon;
revoke all on function public.tender_assignable_people(uuid) from public, anon;
revoke all on function public.tender_rights(uuid[]) from public, anon;
revoke all on function public.tender_inbox_rights() from public, anon;
revoke all on function public.tender_decisions_waiting() from public, anon;
revoke all on function public.tender_categories() from public, anon;
grant execute on function public.tender_import_preview(jsonb, text), public.tender_import(jsonb, text, text, text),
  public.tender_accept(uuid), public.tender_reject(uuid, text, text), public.tender_watch(uuid, boolean),
  public.tender_set_status(uuid, text, text, text), public.tender_task_done(uuid, boolean), public.tender_file_download(uuid),
  public.tender_people_list(uuid), public.tender_assignable_people(uuid), public.tender_rights(uuid[]),
  public.tender_inbox_rights(), public.tender_decisions_waiting(), public.tender_categories() to authenticated;
-- The feed and the daily run: the app's server only (service role), never a signed-in person.
revoke all on function public.tender_import_token(text, jsonb) from public, anon, authenticated;
revoke all on function public.tender_deadline_run() from public, anon, authenticated;
grant execute on function public.tender_import_token(text, jsonb), public.tender_deadline_run() to service_role;
-- The engine itself is internal.
revoke all on function app.tender_import_run(jsonb, text, text, text, uuid, boolean, uuid) from public, anon, authenticated;
