-- =====================================================================
-- Orion Projects — 0070 One customer list, step 2
--
-- The Aftersales customer list becomes THE customer list:
-- * Projects pick a customer. Behind the scenes each customer used on a
--   project keeps one "client" record (name + logo) so project screens,
--   client links and exports work as before, and project people who don't
--   use Aftersales can still see the customer's name — never its sites,
--   contacts or phone numbers.
-- * Every client now has exactly one customer: clients not combined in
--   step 1 get a new customer; a client linked twice keeps the first one.
--   Nothing is deleted.
-- * Sites: "Original project" (as_sites.project_id, already there) can be
--   picked from every project, and "Flat sold" moves a site to its new
--   owner. Tickets stay with whoever raised them, so the developer never
--   sees the new owner's tickets (and the owner doesn't see the developer's).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tidy the links: one customer per client, one client per customer.
-- ---------------------------------------------------------------------
do $$
declare
  twice integer;
  made integer;
begin
  with ranked as (
    select id, row_number() over (partition by client_id order by created_at, id) as n
    from public.as_customers where client_id is not null
  )
  update public.as_customers c set client_id = null from ranked r where r.id = c.id and r.n > 1;
  get diagnostics twice = row_count;

  insert into public.as_customers (name, kind, phone, notes, client_id, created_by)
  select cl.name, 'company', nullif(trim(cl.contact_phone), ''), nullif(trim(cl.notes), ''), cl.id, cl.created_by
  from public.clients cl
  where not exists (select 1 from public.as_customers c where c.client_id = cl.id);
  get diagnostics made = row_count;

  raise notice 'One customer list: % new customers made from clients, % second links removed', made, twice;
end $$;

create unique index if not exists as_customers_client_key on public.as_customers (client_id) where client_id is not null;

-- ---------------------------------------------------------------------
-- 2. The link is kept by the app, not typed in: only these functions (or an
--    admin) change it.
-- ---------------------------------------------------------------------
create or replace function app.as_customer_link_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.customer_link', true), '') = 'on' or app.is_admin() or auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.client_id := null;
  elsif new.client_id is distinct from old.client_id then
    new.client_id := old.client_id;
  end if;
  return new;
end;
$$;
drop trigger if exists as_customers_link_guard on public.as_customers;
create trigger as_customers_link_guard before insert or update of client_id on public.as_customers
  for each row execute function app.as_customer_link_guard();

-- Combining (0069) keeps working with the unique link: the old link goes first.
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

  -- One customer per client (database update 0070 keeps it unique): unlink the others first.
  update public.as_customers set client_id = null where client_id = c.id and (target is null or id <> target);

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

-- A client added anywhere (e.g. "+ New customer" on a project) is a customer too.
create or replace function app.client_makes_customer()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.customer_link', true), '') = 'on' then return null; end if;
  if not exists (select 1 from public.as_customers c where c.client_id = new.id) then
    perform set_config('app.customer_link', 'on', true);
    insert into public.as_customers (name, kind, phone, notes, client_id, created_by)
    values (new.name, 'company', nullif(trim(new.contact_phone), ''), nullif(trim(new.notes), ''), new.id, new.created_by);
    perform set_config('app.customer_link', '', true);
  end if;
  return null;
end;
$$;
drop trigger if exists clients_make_customer on public.clients;
create trigger clients_make_customer after insert on public.clients
  for each row execute function app.client_makes_customer();

-- Who may pick customers for projects: managers, and Aftersales users.
create or replace function app.can_pick_customers()
returns boolean
language sql stable
set search_path = ''
as $$ select app.is_manager_or_above() or app.has_module('aftersales') $$;

-- ---------------------------------------------------------------------
-- 3. For project screens: the customer list (names only), and the project
--    record of a customer (made the first time it's needed).
-- ---------------------------------------------------------------------
create or replace function public.customer_options()
returns table (id uuid, name text, kind text, client_id uuid)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.name, c.kind, c.client_id from public.as_customers c
  where app.can_pick_customers()
  order by lower(c.name)
$$;
revoke all on function public.customer_options() from public, anon;
grant execute on function public.customer_options() to authenticated;

create or replace function public.customer_client(p_customer uuid)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  c public.as_customers;
  made uuid;
begin
  if not app.can_pick_customers() then
    raise exception 'You can''t choose customers' using errcode = '42501';
  end if;
  select * into c from public.as_customers where id = p_customer;
  if not found then raise exception 'That customer no longer exists' using errcode = 'P0002'; end if;
  if c.client_id is not null then return c.client_id; end if;
  perform set_config('app.customer_link', 'on', true);
  insert into public.clients (name, contact_phone, created_by) values (c.name, c.phone, auth.uid()) returning id into made;
  update public.as_customers set client_id = made where id = c.id;
  perform set_config('app.customer_link', '', true);
  return made;
end;
$$;
revoke all on function public.customer_client(uuid) from public, anon;
grant execute on function public.customer_client(uuid) to authenticated;

create or replace function public.add_customer(p_name text, p_kind text default 'company')
returns table (customer_id uuid, client_id uuid)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  cl uuid;
  cu uuid;
begin
  if not app.can_pick_customers() then
    raise exception 'You can''t add customers' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 160 then
    raise exception 'Write the customer''s name' using errcode = '22023';
  end if;
  insert into public.clients (name, created_by) values (trim(p_name), auth.uid()) returning id into cl;
  select c.id into cu from public.as_customers c where c.client_id = cl;
  if p_kind = 'person' then update public.as_customers set kind = 'person' where id = cu; end if;
  return query select cu, cl;
end;
$$;
revoke all on function public.add_customer(text, text) from public, anon;
grant execute on function public.add_customer(text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. For Aftersales screens: every project's name (for "Original project"
--    and the customer's projects), even projects you're not a member of.
-- ---------------------------------------------------------------------
create or replace function public.as_project_options()
returns table (id uuid, name text, code text, client_id uuid, status text)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.name, p.code, p.client_id, p.status::text from public.projects p
  where not p.is_template and (app.has_module('aftersales') or app.is_manager_or_above())
  order by lower(p.name)
$$;
revoke all on function public.as_project_options() from public, anon;
grant execute on function public.as_project_options() to authenticated;

-- ---------------------------------------------------------------------
-- 5. Flat sold: the site moves to its new owner.
-- ---------------------------------------------------------------------
alter table public.as_sites
  add column if not exists previous_customer_id uuid references public.as_customers (id) on delete set null,
  add column if not exists owner_since date;

create or replace function public.as_site_sold(
  p_site uuid,
  p_customer uuid default null,       -- an existing customer, or null to make one:
  p_name text default null,
  p_kind text default 'person',
  p_email text default null,
  p_phone text default null,
  p_on date default null
)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  s public.as_sites;
  owner uuid := p_customer;
  taken text;
begin
  if not app.as_can_work() then
    raise exception 'You can''t change who owns a site' using errcode = '42501';
  end if;
  select * into s from public.as_sites where id = p_site;
  if not found then raise exception 'That site no longer exists' using errcode = 'P0002'; end if;

  if owner is null then
    if char_length(trim(coalesce(p_name, ''))) not between 1 and 160 then
      raise exception 'Write the new owner''s name' using errcode = '22023';
    end if;
    if nullif(trim(p_email), '') is not null then
      select c.name into taken from public.as_contacts x join public.as_customers c on c.id = x.customer_id
      where x.email = trim(p_email)::extensions.citext;
      if found then
        raise exception 'That email is already a contact of %', taken using errcode = '23505';
      end if;
    end if;
    insert into public.as_customers (name, kind, phone)
    values (trim(p_name), case when p_kind = 'company' then 'company' else 'person' end, nullif(trim(p_phone), ''))
    returning id into owner;
    if nullif(trim(p_email), '') is not null or nullif(trim(p_phone), '') is not null then
      insert into public.as_contacts (customer_id, name, email, phone)
      values (owner, trim(p_name), nullif(trim(p_email), ''), nullif(trim(p_phone), ''));
    end if;
  elsif not exists (select 1 from public.as_customers where id = owner) then
    raise exception 'That customer no longer exists' using errcode = 'P0002';
  end if;

  if owner = s.customer_id then
    raise exception 'That''s already the owner' using errcode = '22023';
  end if;

  update public.as_sites
     set customer_id = owner,
         previous_customer_id = s.customer_id,
         owner_since = coalesce(p_on, public.malta_today())
   where id = s.id;
  perform app.audit('sold', 'site', s.id, null, s.name,
    jsonb_build_object('from', (select name from public.as_customers where id = s.customer_id), 'to', (select name from public.as_customers where id = owner)));
  return owner;
end;
$$;
revoke all on function public.as_site_sold(uuid, uuid, text, text, text, text, date) from public, anon;
grant execute on function public.as_site_sold(uuid, uuid, text, text, text, text, date) to authenticated;
