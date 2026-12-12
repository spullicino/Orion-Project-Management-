-- Aftersales: an automatic email to the customer when their ticket is resolved
-- ("Your ticket OGT-1234 has been closed"), sent from support@ in the same Gmail
-- conversation. Managers switch it on/off and change the wording; the person
-- resolving a ticket can choose not to email for that one ticket.

alter table public.as_mail_settings
  add column auto_resolved  boolean not null default true,
  add column resolved_text  text not null default
    E'Dear {name},\n\nYour ticket {ticket} "{subject}" has been resolved and closed.\n\nWe hope we have helped you to your satisfaction. If anything is still not right, just reply to this email and we will look at it again.',
  add constraint as_mail_settings_resolved_text_len check (char_length(resolved_text) <= 4000);

-- When the closing email was last sent for the ticket (the server sets it), so a
-- ticket gets one email per time it is resolved — not again when it then closes.
alter table public.as_tickets add column resolved_emailed_at timestamptz;

-- What people with Aftersales may see about the mailbox (never the keys).
create or replace function public.aftersales_mail_status()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select case when app.has_module('aftersales') then jsonb_build_object(
    'mailbox', s.mailbox,
    'connected', s.refresh_token is not null,
    'connected_at', s.connected_at,
    'connected_by', app.person_name(s.connected_by),
    'last_sync_at', s.last_sync_at,
    'last_error', s.last_error,
    'last_error_at', s.last_error_at,
    'auto_ack', s.auto_ack,
    'ack_text', s.ack_text,
    'signature', s.signature,
    'auto_resolved', s.auto_resolved,
    'resolved_text', s.resolved_text
  ) end
  from public.as_mail_settings s where s.id
$$;
revoke all on function public.aftersales_mail_status() from public, anon;
grant execute on function public.aftersales_mail_status() to authenticated;

-- Aftersales managers: the closing email on/off and its wording.
create or replace function public.set_aftersales_resolved_email(p_on boolean, p_text text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not app.is_module_manager('aftersales') then
    raise exception 'Only Aftersales managers can change the email settings' using errcode = '42501';
  end if;
  if position('{ticket}' in coalesce(p_text, '')) = 0 then
    raise exception 'The closing email must include {ticket} (the ticket number)' using errcode = '22023';
  end if;
  update public.as_mail_settings
     set auto_resolved = coalesce(p_on, true), resolved_text = left(trim(p_text), 4000), updated_at = now()
   where id;
end;
$$;
revoke all on function public.set_aftersales_resolved_email(boolean, text) from public, anon;
grant execute on function public.set_aftersales_resolved_email(boolean, text) to authenticated;
