-- =====================================================================
-- Orion Projects — 0051 Material requests split into deliveries
--
-- A worker's request can now be split by where each item comes from:
-- a supplier (typed, remembered) or Our stores. Each part is a delivery
-- with its own progress:
--   supplier: Waiting → Ordered (PO, expected date) → Delivered / Partly delivered
--   our stores: Waiting → Picked → Delivered / Partly delivered
-- and its own "received on site" and documents. The request's own status
-- follows its deliveries. Workers may suggest a source per item; the
-- project's managers and administrators decide (they split and order).
-- A request that isn't split works exactly as before.
-- Needs 0029.
-- =====================================================================

create table public.material_deliveries (
  id            uuid primary key default gen_random_uuid(),
  request_id    uuid not null references public.material_requests (id) on delete cascade,
  number        integer not null,
  source        text not null check (source in ('supplier', 'stores')),
  supplier      text check (char_length(supplier) <= 200),
  po_number     text check (char_length(po_number) <= 100),
  expected_date date,
  status        text not null default 'waiting' check (status in ('waiting', 'ordered', 'picked', 'partly_delivered', 'delivered', 'cancelled')),
  ordered_at    timestamptz,
  delivered_at  timestamptz,
  received_by   uuid references public.profiles (id) on delete set null,
  received_at   timestamptz,
  created_at    timestamptz not null default now(),
  unique (request_id, number),
  check (source = 'stores' or nullif(trim(supplier), '') is not null)
);
create index material_deliveries_request_idx on public.material_deliveries (request_id, number);
create index material_deliveries_open_idx on public.material_deliveries (source, status) where status in ('waiting', 'ordered', 'picked', 'partly_delivered');

alter table public.material_request_items
  add column if not exists delivery_id uuid references public.material_deliveries (id) on delete set null,
  add column if not exists suggested_source text check (suggested_source in ('supplier', 'stores')),
  add column if not exists suggested_supplier text check (char_length(suggested_supplier) <= 200);
alter table public.material_request_documents
  add column if not exists delivery_id uuid references public.material_deliveries (id) on delete set null;

alter table public.material_deliveries enable row level security;
create policy "material deliveries: read" on public.material_deliveries
  for select to authenticated using (app.can_view_project(app.material_project(request_id)));
revoke all on public.material_deliveries from public, anon, authenticated;
grant select on public.material_deliveries to authenticated;   -- changes go through the functions below
grant all on public.material_deliveries to service_role;

-- ---------------------------------------------------------------------
-- The request's status follows its deliveries (once it's split).
-- ---------------------------------------------------------------------
create or replace function app.material_sync_status(p_request uuid)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.material_requests%rowtype;
  n integer;
  done integer;
  started integer;
  moving integer;
  st text;
begin
  select * into r from public.material_requests where id = p_request for update;
  if not found or r.status in ('rejected', 'cancelled') then return r.status; end if;
  select count(*) filter (where status <> 'cancelled'),
         count(*) filter (where status = 'delivered'),
         count(*) filter (where status in ('delivered', 'partly_delivered')),
         count(*) filter (where status in ('ordered', 'picked'))
    into n, done, started, moving
  from public.material_deliveries where request_id = p_request;
  if n = 0 then return r.status; end if;
  st := case when done = n then 'delivered' when started > 0 then 'partly_delivered' when moving > 0 then 'ordered' else 'requested' end;
  if st <> r.status then
    update public.material_requests set status = st where id = p_request;
  end if;
  return st;
end;
$$;

-- A split request tells the requester about each delivery instead (see below), so its
-- own status changes only go into the history.
create or replace function app.on_material_request_status()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  link text := '/projects/' || new.project_id || '/materials?request=' || new.id;
  label text;
  body text;
  split boolean := exists (select 1 from public.material_deliveries d where d.request_id = new.id);
begin
  if new.status = old.status then
    return null;
  end if;
  label := case new.status
    when 'ordered' then 'was ordered'
    when 'partly_delivered' then 'was partly delivered'
    when 'delivered' then 'was delivered'
    when 'rejected' then 'was rejected'
    when 'cancelled' then 'was cancelled'
    else 'was reopened' end;
  body := case new.status
    when 'ordered' then concat_ws(' · ', nullif(new.supplier, ''), case when new.expected_date is not null then 'expected ' || to_char(new.expected_date, 'FMDD Mon') end, case when new.po_number is not null then 'PO ' || new.po_number end)
    when 'rejected' then new.reject_reason
    else null end;
  insert into public.material_request_events (request_id, actor_id, kind, detail) values (new.id, auth.uid(), new.status, nullif(body, ''));
  if not split or new.status in ('delivered', 'rejected', 'cancelled') then
    perform app.notify(new.requested_by, 'material.status', 'Your material request #' || new.number || ' ' || label,
      coalesce(nullif(body, ''), app.material_summary(new.id)), link, new.project_id, null, auth.uid());
  end if;
  return null;
end;
$$;

-- "Electro Ltd" / "Our stores"
create or replace function app.delivery_label(d public.material_deliveries)
returns text language sql immutable set search_path = ''
as $$ select case when d.source = 'stores' then 'Our stores' else coalesce(nullif(trim(d.supplier), ''), 'Supplier') end $$;

-- ---------------------------------------------------------------------
-- Split: managers group the items by source.
-- p_groups: [{ "id": uuid|null, "source": "supplier"|"stores", "supplier": text, "items": [item ids] }]
-- Every item must be in a group. Deliveries already on their way keep their status.
-- ---------------------------------------------------------------------
create or replace function public.split_material_request(p_request uuid, p_groups jsonb)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r public.material_requests%rowtype;
  g jsonb;
  did uuid;
  kept uuid[] := '{}';
  next_no integer;
  total integer;
  placed integer;
begin
  select * into r from public.material_requests where id = p_request for update;
  if not found or not app.can_manage_project(r.project_id) then
    raise exception 'Only the project''s managers and administrators split requests' using errcode = '42501';
  end if;
  if r.status in ('rejected', 'cancelled') then raise exception 'This request is closed' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) = 0 or jsonb_array_length(p_groups) > 20 then
    raise exception 'Choose where the items come from' using errcode = 'P0001';
  end if;
  select count(*) into total from public.material_request_items where request_id = p_request;
  select count(distinct x) into placed
  from jsonb_array_elements(p_groups) g2, jsonb_array_elements_text(g2 -> 'items') x
  where x::uuid in (select id from public.material_request_items where request_id = p_request);
  if placed <> total then raise exception 'Choose a source for every item' using errcode = 'P0001'; end if;

  select coalesce(max(number), 0) into next_no from public.material_deliveries where request_id = p_request;
  for g in select * from jsonb_array_elements(p_groups) loop
    if (g ->> 'source') not in ('supplier', 'stores') then raise exception 'Invalid source' using errcode = 'P0001'; end if;
    if g ->> 'source' = 'supplier' and nullif(trim(g ->> 'supplier'), '') is null then
      raise exception 'Write the supplier''s name' using errcode = 'P0001';
    end if;
    did := null;
    if nullif(g ->> 'id', '') is not null then
      update public.material_deliveries
         set source = g ->> 'source',
             supplier = case when g ->> 'source' = 'supplier' then left(trim(g ->> 'supplier'), 200) end
       where id = (g ->> 'id')::uuid and request_id = p_request
      returning id into did;
    end if;
    if did is null then
      next_no := next_no + 1;
      insert into public.material_deliveries (request_id, number, source, supplier)
      values (p_request, next_no, g ->> 'source', case when g ->> 'source' = 'supplier' then left(trim(g ->> 'supplier'), 200) end)
      returning id into did;
    end if;
    kept := kept || did;
    update public.material_request_items set delivery_id = did
     where request_id = p_request and id in (select x::uuid from jsonb_array_elements_text(g -> 'items') x);
  end loop;
  -- Deliveries left without items: removed if nothing happened yet, otherwise cancelled.
  delete from public.material_deliveries d
   where d.request_id = p_request and not (d.id = any (kept)) and d.status = 'waiting';
  update public.material_deliveries d set status = 'cancelled'
   where d.request_id = p_request and not (d.id = any (kept)) and d.status <> 'cancelled';

  insert into public.material_request_events (request_id, actor_id, kind, detail)
  values (p_request, auth.uid(), 'split',
          (select string_agg(app.delivery_label(d), ', ' order by d.number) from public.material_deliveries d where d.request_id = p_request and d.status <> 'cancelled'));
  perform app.material_sync_status(p_request);
end;
$$;

-- ---------------------------------------------------------------------
-- Managers move a delivery on: ordered (PO, expected date) / picked / back to waiting / cancelled.
-- ---------------------------------------------------------------------
create or replace function public.update_material_delivery(p_delivery uuid, p_status text, p_po text default null, p_expected date default null)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  d public.material_deliveries%rowtype;
  r public.material_requests%rowtype;
  label text;
begin
  select * into d from public.material_deliveries where id = p_delivery for update;
  if not found then raise exception 'Delivery not found' using errcode = 'P0002'; end if;
  select * into r from public.material_requests where id = d.request_id;
  if not app.can_manage_project(r.project_id) then
    raise exception 'Only the project''s managers and administrators order materials' using errcode = '42501';
  end if;
  if p_status not in ('waiting', 'ordered', 'picked', 'cancelled') then raise exception 'Invalid status' using errcode = 'P0001'; end if;
  if p_status = 'ordered' and d.source <> 'supplier' then raise exception 'Items from our stores are picked, not ordered' using errcode = 'P0001'; end if;
  if p_status = 'picked' and d.source <> 'stores' then raise exception 'Only items from our stores are picked' using errcode = 'P0001'; end if;

  update public.material_deliveries set
    status = p_status,
    po_number = case when p_status = 'ordered' then nullif(left(trim(p_po), 100), '') else po_number end,
    expected_date = case when p_status in ('ordered', 'picked') then p_expected else expected_date end,
    ordered_at = case when p_status in ('ordered', 'picked') then coalesce(ordered_at, now()) else ordered_at end
  where id = p_delivery
  returning * into d;

  label := app.delivery_label(d);
  insert into public.material_request_events (request_id, actor_id, kind, detail)
  values (r.id, auth.uid(), 'delivery_' || p_status,
          concat_ws(' · ', label, case when d.expected_date is not null and p_status in ('ordered', 'picked') then 'expected ' || to_char(d.expected_date, 'FMDD Mon') end,
                    case when d.po_number is not null and p_status = 'ordered' then 'PO ' || d.po_number end));
  if p_status in ('ordered', 'picked', 'cancelled') then
    perform app.notify(r.requested_by, 'material.status',
      'Material request #' || r.number || ': ' || label || case p_status when 'ordered' then ' — ordered' when 'picked' then ' — picked from our stores' else ' — cancelled' end,
      concat_ws(' · ',
        (select string_agg(i.name, ', ' order by i.position) from public.material_request_items i where i.delivery_id = d.id),
        case when d.expected_date is not null and p_status in ('ordered', 'picked') then 'expected on site ' || to_char(d.expected_date, 'FMDD Mon') end),
      '/projects/' || r.project_id || '/materials?request=' || r.id, r.project_id, null, auth.uid());
  end if;
  perform app.material_sync_status(r.id);
end;
$$;

-- ---------------------------------------------------------------------
-- On site (technicians too) or managers: one delivery arrived, with the quantities.
-- ---------------------------------------------------------------------
create or replace function public.receive_material_delivery(p_delivery uuid, p_items jsonb, p_note text default null)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  d public.material_deliveries%rowtype;
  r public.material_requests%rowtype;
  x record;
  all_in boolean;
  st text;
  u uuid;
begin
  select * into d from public.material_deliveries where id = p_delivery for update;
  if not found then raise exception 'Delivery not found' using errcode = 'P0002'; end if;
  select * into r from public.material_requests where id = d.request_id;
  if not app.can_edit_project(r.project_id) then raise exception 'Delivery not found' using errcode = 'P0002'; end if;
  if d.status = 'cancelled' or r.status in ('rejected', 'cancelled') then raise exception 'This delivery is closed' using errcode = '22023'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'Say how much arrived' using errcode = '22023'; end if;

  for x in select (v ->> 'item_id')::uuid as item_id, greatest(0, (v ->> 'delivered_qty')::numeric) as qty from jsonb_array_elements(p_items) v loop
    update public.material_request_items set delivered_qty = x.qty where id = x.item_id and delivery_id = p_delivery;
  end loop;
  select bool_and(delivered_qty >= quantity) into all_in from public.material_request_items where delivery_id = p_delivery;
  st := case when coalesce(all_in, false) then 'delivered' else 'partly_delivered' end;
  update public.material_deliveries
     set status = st, received_by = auth.uid(), received_at = now(), delivered_at = case when st = 'delivered' then now() else delivered_at end
   where id = p_delivery;
  update public.material_requests set received_by = auth.uid(), received_at = now() where id = r.id;

  insert into public.material_request_events (request_id, actor_id, kind, detail)
  values (r.id, auth.uid(), 'delivery_' || st, app.delivery_label(d));
  if nullif(trim(coalesce(p_note, '')), '') is not null then
    insert into public.material_request_comments (request_id, author_id, body) values (r.id, auth.uid(), left(trim(p_note), 4000));
  end if;
  -- The requester and the managers hear it arrived.
  for u in select r.requested_by union select app.material_handlers(r.project_id) loop
    perform app.notify(u, 'material.status',
      'Received: material request #' || r.number || ' · ' || app.delivery_label(d),
      app.person_name(auth.uid()) || case when st = 'delivered' then ' received everything from ' else ' received part of what came from ' end || app.delivery_label(d)
        || case when st = 'delivered' then '.' else ' — some items are short.' end,
      '/projects/' || r.project_id || '/materials?request=' || r.id, r.project_id, null, auth.uid());
  end loop;
  perform app.material_sync_status(r.id);
  return st;
end;
$$;

-- Suppliers used before (for suggestions), most used first.
create or replace function public.material_suppliers()
returns setof text
language sql stable security definer
set search_path = ''
as $$
  select s from (
    select trim(supplier) as s, count(*) as n from public.material_deliveries where source = 'supplier' and nullif(trim(supplier), '') is not null group by trim(supplier)
    union all
    select trim(supplier), count(*) from public.material_requests where nullif(trim(supplier), '') is not null group by trim(supplier)
    union all
    select trim(suggested_supplier), count(*) from public.material_request_items where nullif(trim(suggested_supplier), '') is not null group by trim(suggested_supplier)
  ) x
  where app.is_active()
  group by s order by sum(n) desc, s limit 200
$$;

-- ---------------------------------------------------------------------
-- Creating a request: the worker can suggest a source per item.
-- ---------------------------------------------------------------------
create or replace function public.create_material_request(
  p_id uuid, p_project uuid, p_needed_by date, p_urgent boolean, p_note text, p_items jsonb, p_copied_from uuid default null
)
returns jsonb
language plpgsql volatile security invoker
set search_path = ''
as $$
declare
  existing public.material_requests%rowtype;
  r public.material_requests%rowtype;
begin
  select * into existing from public.material_requests where id = p_id;
  if found then
    if existing.requested_by <> auth.uid() then
      raise exception 'This request could not be saved. Please try again.';
    end if;
    return jsonb_build_object('id', existing.id, 'number', existing.number, 'project_id', existing.project_id);
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one item';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'A request can have up to 100 items';
  end if;

  insert into public.material_requests (id, project_id, requested_by, needed_by, urgent, delivery_note, copied_from)
  values (p_id, p_project, auth.uid(), p_needed_by, coalesce(p_urgent, false), nullif(trim(p_note), ''), p_copied_from)
  returning * into r;

  insert into public.material_request_items (request_id, position, name, quantity, unit, note, product_id, suggested_source, suggested_supplier)
  select r.id, x.ord::integer, trim(x.v->>'name'), (x.v->>'quantity')::numeric, coalesce(nullif(trim(x.v->>'unit'), ''), 'pcs'), nullif(trim(x.v->>'note'), ''),
         (select p.id from public.products p where p.id::text = nullif(x.v->>'product_id', '')),
         case when x.v->>'suggested_source' in ('supplier', 'stores') then x.v->>'suggested_source' end,
         case when x.v->>'suggested_source' = 'supplier' then nullif(left(trim(x.v->>'suggested_supplier'), 200), '') end
  from jsonb_array_elements(p_items) with ordinality as x(v, ord);

  return jsonb_build_object('id', r.id, 'number', r.number, 'project_id', r.project_id);
end;
$$;

-- The list: each request now also says how it's split.
create or replace function public.get_material_requests(p_project uuid default null, p_open_only boolean default false)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by (x->>'sort_group')::int, x->>'sort_date', (x->>'number')::int desc), '[]')
  from (
    select jsonb_build_object(
      'id', r.id, 'number', r.number, 'status', r.status, 'needed_by', r.needed_by, 'urgent', r.urgent,
      'supplier', r.supplier, 'po_number', r.po_number, 'expected_date', r.expected_date,
      'created_at', r.created_at, 'updated_at', r.updated_at, 'delivered_at', r.delivered_at,
      'project', jsonb_build_object('id', p.id, 'name', p.name, 'color', p.color),
      'requested_by', jsonb_build_object('id', pr.id, 'first_name', pr.first_name, 'last_name', pr.last_name),
      'item_count', (select count(*) from public.material_request_items i where i.request_id = r.id),
      'summary', app.material_summary(r.id),
      'photo_count', (select count(*) from public.material_request_photos f where f.request_id = r.id),
      'comment_count', (select count(*) from public.material_request_comments c where c.request_id = r.id),
      'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'number', d.number, 'source', d.source, 'supplier', d.supplier,
                       'status', d.status, 'expected_date', d.expected_date,
                       'items', (select string_agg(i.name, ', ' order by i.position) from public.material_request_items i where i.delivery_id = d.id))
                     order by d.number) from public.material_deliveries d where d.request_id = r.id and d.status <> 'cancelled'), '[]'),
      'late', r.status in ('requested', 'ordered', 'partly_delivered') and r.needed_by is not null and r.needed_by < public.malta_today(),
      'sort_group', case when r.status in ('requested', 'ordered', 'partly_delivered') then 0 else 1 end,
      'sort_date', case when r.status in ('requested', 'ordered', 'partly_delivered') then coalesce(r.needed_by::text, '9999') else to_char(9999999999 - extract(epoch from r.updated_at), 'FM0000000000') end
    ) as x
    from public.material_requests r
    join public.projects p on p.id = r.project_id
    left join public.profiles pr on pr.id = r.requested_by
    where (p_project is null or r.project_id = p_project)
      and (not p_open_only or r.status in ('requested', 'ordered', 'partly_delivered'))
    order by r.created_at desc
    limit 500
  ) s
$$;

-- One request: plus its deliveries.
create or replace function public.get_material_request(p_id uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select to_jsonb(r) || jsonb_build_object(
    'project', jsonb_build_object('id', p.id, 'name', p.name, 'color', p.color, 'code', p.code,
                 'client', (select c.name from public.clients c where c.id = p.client_id)),
    'requester', (select jsonb_build_object('id', pr.id, 'first_name', pr.first_name, 'last_name', pr.last_name, 'phone', pr.phone, 'email', pr.email) from public.profiles pr where pr.id = r.requested_by),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.position) from public.material_request_items i where i.request_id = r.id), '[]'),
    'deliveries', coalesce((select jsonb_agg(to_jsonb(d) || jsonb_build_object('received_by_name', app.person_name(d.received_by)) order by d.number)
                 from public.material_deliveries d where d.request_id = r.id), '[]'),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'storage_path', f.storage_path, 'width', f.width, 'height', f.height) order by f.created_at) from public.material_request_photos f where f.request_id = r.id), '[]'),
    'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'created_at', c.created_at, 'author_id', c.author_id,
                   'author', (select jsonb_build_object('first_name', a.first_name, 'last_name', a.last_name) from public.profiles a where a.id = c.author_id)) order by c.created_at)
                 from public.material_request_comments c where c.request_id = r.id), '[]'),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'detail', e.detail, 'created_at', e.created_at,
                   'actor', (select jsonb_build_object('first_name', a.first_name, 'last_name', a.last_name) from public.profiles a where a.id = e.actor_id)) order by e.created_at)
                 from public.material_request_events e where e.request_id = r.id), '[]')
  )
  from public.material_requests r
  join public.projects p on p.id = r.project_id
  where r.id = p_id
$$;

-- The materials report: also where things came from.
create or replace function public.get_material_report(p_project uuid, p_from date default null, p_to date default null)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with lines as (
    select i.*, r.number,
           p.name as product_name, p.category, p.code,
           coalesce(case when d.source = 'stores' then 'Our stores' else nullif(trim(d.supplier), '') end, nullif(trim(r.supplier), '')) as source_name,
           (coalesce(d.delivered_at, d.received_at, r.delivered_at,
                     (select max(e.created_at) from public.material_request_events e
                      where e.request_id = r.id and e.kind in ('delivered', 'partly_delivered')),
                     r.updated_at) at time zone 'Europe/Malta')::date as delivered_on
    from public.material_request_items i
    join public.material_requests r on r.id = i.request_id
    left join public.material_deliveries d on d.id = i.delivery_id
    left join public.products p on p.id = i.product_id
    where r.project_id = p_project and r.status not in ('rejected', 'cancelled') and i.delivered_qty > 0
  )
  select coalesce(jsonb_agg(x order by x->>'category' nulls last, x->>'name'), '[]')
  from (
    select jsonb_build_object(
      'product_id', min(product_id::text),
      'name', coalesce(min(product_name), min(name)),
      'unit', min(unit),
      'category', min(category),
      'code', min(code),
      'in_catalogue', bool_or(product_id is not null),
      'delivered', sum(delivered_qty),
      'requested', sum(quantity),
      'requests', jsonb_agg(distinct number),
      'sources', coalesce(jsonb_agg(distinct source_name) filter (where source_name is not null), '[]'),
      'first_delivered', min(delivered_on),
      'last_delivered', max(delivered_on)
    ) as x
    from lines
    where (p_from is null or delivered_on >= p_from) and (p_to is null or delivered_on <= p_to)
    group by coalesce(product_id::text, 'typed:' || lower(trim(name)) || '|' || unit)
  ) s
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'split_material_request(uuid, jsonb)', 'update_material_delivery(uuid, text, text, date)',
    'receive_material_delivery(uuid, jsonb, text)', 'material_suppliers()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Only managers record delivered quantities or move items between deliveries.
-- Runs as the caller (not "security definer"), so app.is_service_role() tells the server apart from people.
create or replace function app.material_item_guard()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if not app.is_service_role() and not app.can_manage_project(app.material_project(new.request_id)) then
    new.delivered_qty := case when tg_op = 'UPDATE' then old.delivered_qty else 0 end;
    new.delivery_id := case when tg_op = 'UPDATE' then old.delivery_id else null end;
  end if;
  if tg_op = 'UPDATE' then new.request_id := old.request_id; end if;
  return new;
end;
$$;
