-- Rollback of 0083 · Quotes, step 4 (win, convert, milestones, variations). NOT a migration.
-- Refuses once anything was converted, a variation made or a milestone / draft exists: those are records of
-- what a client agreed. Puts 0082's link check and history kinds back exactly.
begin;

do $$
begin
  if exists (select 1 from public.quote_contracts) or exists (select 1 from public.quote_contract_changes)
     or exists (select 1 from public.quote_contract_milestones) or exists (select 1 from public.quote_material_drafts)
     or exists (select 1 from public.quotes where variation_of is not null) then
    raise exception 'A quote was already converted or has a variation — 0083 can''t be rolled back without losing that record';
  end if;
end $$;

drop function if exists public.material_draft_close(uuid, uuid);
drop function if exists public.project_material_drafts(uuid);
drop function if exists public.quote_milestones_export(uuid);
drop function if exists public.quote_contract_for(uuid);
drop function if exists app.quote_milestone_due(text, date, text, uuid);
drop function if exists public.quote_milestone_set(uuid, text, text, text);
drop trigger if exists crm_opportunities_quotes_closed on public.crm_opportunities;
drop function if exists app.quote_opportunity_closed();
drop trigger if exists quote_responses_variation on public.quote_responses;
drop function if exists app.quote_variation_answered();
drop function if exists public.quote_variation_create(uuid, text);
drop function if exists public.quote_win_convert(uuid, text, text, jsonb, jsonb, jsonb, uuid, jsonb, uuid[]);
drop function if exists public.quote_contract_finish(uuid, uuid[], uuid);
drop function if exists public.quote_contract_make(uuid, text, text);
drop function if exists app.quote_contract_value(uuid);
drop function if exists app.quote_contract_add_milestones(uuid, uuid, jsonb, numeric, numeric, numeric, text);
drop function if exists app.quote_contract_of(uuid);

drop table if exists public.quote_material_drafts;
drop table if exists public.quote_contract_milestones;
drop table if exists public.quote_contract_changes;
drop table if exists public.quote_contracts;
drop function if exists app.quote_contract_locked();

drop index if exists public.quotes_variation_no;
alter table public.quotes drop constraint if exists quotes_variation_pair;
alter table public.quotes drop column if exists variation_no, drop column if exists variation_of;

-- 0082's history kinds.
alter table public.quote_events drop constraint quote_events_kind_check;
alter table public.quote_events add constraint quote_events_kind_check check (kind in (
  'created', 'revision', 'edited', 'withdrawn', 'reopened', 'owner',
  'approval_requested', 'approved', 'rejected', 'changes_requested', 'approval_cancelled', 'back_to_draft',
  'sent', 'shared', 'viewed', 'link_revoked', 'reminded', 'exported', 'downloaded', 'file_added', 'file_changed', 'file_removed',
  'client_accepted', 'client_declined', 'client_changes'));

-- 0082's link check (as it was).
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

notify pgrst, 'reload schema';
commit;
