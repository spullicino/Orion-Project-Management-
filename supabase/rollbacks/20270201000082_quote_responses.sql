-- Rollback for 20270201000082_quote_responses.sql (Prompt 25C: the client answers online).
-- NOT a migration: run by hand in the SQL Editor. Puts the database back exactly as it was after 0081
-- (tested: schema after 0082 + this = schema after 0081).
--
-- NEVER runs once a client has answered a quote (accepted, declined or asked for changes) — not even by hand:
-- that is the record of what they agreed to. Codes still waiting to be typed in are dropped.

begin;

do $$
begin
  if exists (select 1 from public.quote_responses) or exists (select 1 from public.quotes where client_response is not null) then
    raise exception 'A client has already answered a quote — 0082 can''t be rolled back without losing that record';
  end if;
end;
$$;

drop function if exists public.quote_responses_for(uuid);
drop function if exists public.quote_response_confirm(text, uuid, text, text, text);
drop function if exists app.quote_pipeline_response(uuid, uuid, text, numeric);
drop function if exists public.quote_response_void(uuid);
drop function if exists public.quote_response_start(text, text, integer[], text, integer, text, text, text);
drop function if exists app.quote_response_options(jsonb, text, integer[]);
drop function if exists app.quote_link_answerable(uuid);
drop function if exists app.quote_response_emails(uuid);
drop function if exists app.mask_email(text);

drop trigger if exists quote_revisions_not_after_accept on public.quote_revisions;
drop function if exists app.quote_revision_after_accept();
drop trigger if exists quotes_client_response on public.quotes;
drop function if exists app.quote_client_response_before();

drop table if exists public.quote_response_codes;
drop table if exists public.quote_responses;
drop function if exists app.quote_response_locked();

alter table public.quotes drop column if exists client_response_at, drop column if exists client_response;

-- 0081's kinds and link page, exactly.
alter table public.quote_events drop constraint quote_events_kind_check;
alter table public.quote_events add constraint quote_events_kind_check check (kind in (
  'created', 'revision', 'edited', 'withdrawn', 'reopened', 'owner',
  'approval_requested', 'approved', 'rejected', 'changes_requested', 'approval_cancelled', 'back_to_draft',
  'sent', 'shared', 'viewed', 'link_revoked', 'reminded', 'exported', 'downloaded', 'file_added', 'file_changed', 'file_removed'));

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

notify pgrst, 'reload schema';

commit;
