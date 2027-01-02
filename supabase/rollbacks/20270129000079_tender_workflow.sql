-- =====================================================================
-- Rollback of 0079 · the rest of the tender workflow. NOT a migration — run by hand only if 0079 must be
-- undone. It refuses while any 24D work exists (messages written after 0079, clarifications, checklist
-- ticks or items, sign-offs, submissions, outcomes, No bid, maintenance links, shared or message files, or
-- checklist templates an administrator made): that would be lost. Restores every function, policy and
-- constraint exactly as 0078 left them. (The opportunity next actions 0079 cleared stay cleared.)
-- =====================================================================
do $$
begin
  if exists (select 1 from public.tender_messages where from_note is null)
     or exists (select 1 from public.tender_clarifications)
     or exists (select 1 from public.tender_checklist_items)
     or exists (select 1 from public.tender_submissions)
     or exists (select 1 from public.tender_outcomes)
     or exists (select 1 from public.tenders where status = 'no_bid' or maint_plan_id is not null)
     or exists (select 1 from public.tender_files where message_id is not null or visibility = 'shared')
     or exists (select 1 from public.tender_checklist_templates where created_by is not null) then
    raise exception 'Tender workflow data (24D) would be lost — export it, then delete the messages, clarifications, checklists, submissions and outcomes first';
  end if;
end;
$$;

select extensions.similarity('', '');

-- The history 0078 doesn't know (exports, messages, checklist ticks…).
delete from public.tender_events where kind in ('message', 'clarification', 'checklist', 'signed_off', 'submitted', 'outcome', 'converted', 'exported', 'file_shared');

-- History: 0078's policy.
drop policy "tender events: who may see it" on public.tender_events;
create policy "tender events: who sees the tender" on public.tender_events for select to authenticated using (app.tender_visible(tender_id));
drop function app.tender_event_shared(text, jsonb);

-- Files and storage: 0078's policies.
drop policy "tender files: who may see it" on public.tender_files;
drop policy "tender files: editors, or a message's author" on public.tender_files;
drop policy "tender files: editors, or who uploaded it" on public.tender_files;
create policy "tender files: who sees the tender" on public.tender_files for select to authenticated using (app.tender_visible(tender_id));
create policy "tender files: editors add" on public.tender_files for insert to authenticated
  with check (uploaded_by = auth.uid() and app.tender_can(tender_id, 'tender.edit'));
create policy "tender files: editors delete" on public.tender_files for delete to authenticated
  using (app.is_admin() or app.tender_can(tender_id, 'tender.edit'));
drop policy "tender files: editors, or message attachments" on storage.objects;
drop policy "tender files: editors, or who uploaded it, remove" on storage.objects;
create policy "tender files: editors upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'tenders' and app.tender_can(app.try_uuid(split_part(name, '/', 1)), 'tender.edit'));
create policy "tender files: editors remove" on storage.objects for delete to authenticated
  using (bucket_id = 'tenders' and app.tender_can(app.try_uuid(split_part(name, '/', 1)), 'tender.edit'));

-- Functions as 0078 left them.
create or replace function app.tender_status_label(p text)
returns text language sql immutable set search_path = '' as $$
  select case p when 'new' then 'New' when 'watch' then 'Watching' when 'accepted' then 'Accepted' when 'rejected' then 'Rejected'
                when 'submitted' then 'Submitted' when 'won' then 'Won' when 'lost' then 'Lost' else p end
$$;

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

drop function public.tender_rights(uuid[]);
create function public.tender_rights(p_ids uuid[])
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
revoke all on function public.tender_rights(uuid[]) from public, anon;
grant execute on function public.tender_rights(uuid[]) to authenticated;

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

drop function public.tender_export_log(uuid[], text, text);
drop function public.tender_message_people(uuid, text);
drop function public.tender_file_share(uuid, text);
drop function public.tender_convert(uuid, jsonb, jsonb, jsonb, jsonb);
drop function app.tender_link_made(uuid, uuid, uuid, uuid, jsonb);
drop function public.tender_record_outcome(uuid, text, text, text, text, numeric, text);
drop function public.tender_submit(uuid, text, timestamptz, text, uuid);
drop function public.tender_sign_off(uuid, text, boolean);
drop function public.tender_checklist_tick(uuid, boolean, uuid);
drop function public.tender_checklist_apply(uuid, uuid);
drop function app.tender_checklist_fill(uuid, uuid);

drop table public.tender_outcomes;
drop table public.tender_submissions;
drop table public.tender_checklist_items;
drop table public.tender_checklist_template_items;
drop table public.tender_checklist_templates;
drop table public.tender_clarifications;
drop function app.tender_clarification_after();
drop function app.tender_clarification_before();
alter table public.tender_files drop column message_id;
alter table public.tender_files drop column visibility;
drop table public.tender_messages;
drop function app.tender_message_after();
drop function app.tender_message_before();

drop function app.tender_tell_internal(uuid, text, text, text);
drop function app.tender_sees(uuid, text);
drop function app.tender_user_sees(uuid, uuid, text);
drop function app.tender_internal(uuid);
drop function app.tender_user_internal(uuid, uuid);

alter table public.tender_events drop constraint tender_events_kind_check;
alter table public.tender_events add constraint tender_events_kind_check
  check (kind in ('created', 'updated', 'cancelled', 'status', 'accepted', 'rejected', 'watched',
                                            'person_added', 'person_removed', 'file_added', 'file_downloaded', 'task_done'));
alter table public.tenders drop column maint_plan_id;
alter table public.tenders drop constraint tenders_status_check;
alter table public.tenders add constraint tenders_status_check
  check (status in ('new', 'watch', 'accepted', 'rejected', 'submitted', 'won', 'lost'));
