-- =====================================================================
-- Orion Projects — 0069 One customer list, step 1: combine Clients with
-- Aftersales customers
--
-- Each project Client is matched, by an admin, to the Aftersales customer
-- that is the same company ("same as") — or a new Aftersales customer is
-- made from it. Nothing is deleted and both lists keep working; once every
-- client is combined, projects can move onto the one list (step 2).
--
--   public.combine_client(client, customer, add_contact)
--       customer = null → a new Aftersales customer from the client.
--       Empty phone/notes on the customer are filled from the client.
--       add_contact → the client's contact person becomes a contact of the
--       customer (they can then sign in to the customer portal), unless that
--       email is already a contact somewhere.
--       Other customers linked to the same client are unlinked (kept).
--   public.uncombine_client(client)  — undo: unlink (nothing deleted).
-- While both lists exist, renaming one renames the other.
-- =====================================================================

create or replace function public.combine_client(p_client uuid, p_customer uuid default null, p_add_contact boolean default false)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c public.clients;
  target uuid := p_customer;
begin
  if not app.is_admin() then
    raise exception 'Only administrators can combine the lists' using errcode = '42501';
  end if;
  select * into c from public.clients where id = p_client;
  if not found then raise exception 'That client no longer exists' using errcode = 'P0002'; end if;

  if target is null then
    insert into public.as_customers (name, kind, phone, notes, client_id)
    values (c.name, 'company', nullif(trim(c.contact_phone), ''), nullif(trim(c.notes), ''), c.id)
    returning id into target;
  else
    if not exists (select 1 from public.as_customers where id = target) then
      raise exception 'That customer no longer exists' using errcode = 'P0002';
    end if;
    update public.as_customers
       set client_id = c.id,
           phone = coalesce(nullif(trim(phone), ''), nullif(trim(c.contact_phone), '')),
           notes = coalesce(nullif(trim(notes), ''), nullif(trim(c.notes), ''))
     where id = target;
  end if;

  -- One customer per client.
  update public.as_customers set client_id = null where client_id = c.id and id <> target;

  if p_add_contact and (nullif(trim(c.contact_name), '') is not null or nullif(trim(c.contact_email), '') is not null) then
    if nullif(trim(c.contact_email), '') is null then
      if not exists (select 1 from public.as_contacts x where x.customer_id = target and lower(x.name) = lower(trim(c.contact_name))) then
        insert into public.as_contacts (customer_id, name, phone) values (target, trim(c.contact_name), nullif(trim(c.contact_phone), ''));
      end if;
    elsif not exists (select 1 from public.as_contacts x where x.email = trim(c.contact_email)::extensions.citext) then
      insert into public.as_contacts (customer_id, name, email, phone)
      values (target, coalesce(nullif(trim(c.contact_name), ''), ''), trim(c.contact_email), nullif(trim(c.contact_phone), ''));
    end if;
  end if;

  perform app.audit('combined', 'client', c.id, null, c.name,
    jsonb_build_object('customer', (select x.name from public.as_customers x where x.id = target), 'new', p_customer is null));
  return target;
end;
$$;
revoke all on function public.combine_client(uuid, uuid, boolean) from public, anon;
grant execute on function public.combine_client(uuid, uuid, boolean) to authenticated;

create or replace function public.uncombine_client(p_client uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not app.is_admin() then
    raise exception 'Only administrators can combine the lists' using errcode = '42501';
  end if;
  update public.as_customers set client_id = null where client_id = p_client;
  perform app.audit('uncombined', 'client', p_client, null, (select c.name from public.clients c where c.id = p_client));
end;
$$;
revoke all on function public.uncombine_client(uuid) from public, anon;
grant execute on function public.uncombine_client(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- While both lists exist: a new name on one is the new name on the other.
-- ---------------------------------------------------------------------
create or replace function app.client_name_sync()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.name is distinct from old.name then
    if tg_table_name = 'clients' then
      update public.as_customers set name = new.name where client_id = new.id and name is distinct from new.name;
    elsif new.client_id is not null then
      update public.clients set name = new.name where id = new.client_id and name is distinct from new.name;
    end if;
  end if;
  return null;
end;
$$;
drop trigger if exists clients_name_sync on public.clients;
create trigger clients_name_sync after update of name on public.clients
  for each row execute function app.client_name_sync();
drop trigger if exists as_customers_name_sync on public.as_customers;
create trigger as_customers_name_sync after update of name on public.as_customers
  for each row execute function app.client_name_sync();
