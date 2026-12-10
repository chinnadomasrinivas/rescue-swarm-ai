create table public.disasters (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  severity text not null check (severity in ('Critical', 'Warning', 'Stable')),
  affected integer not null check (affected >= 0),
  active boolean not null default true
);

create table public.relief_requests (
  id uuid primary key default gen_random_uuid(),
  disaster_id uuid not null references public.disasters(id),
  kind text not null check (kind in ('Drinking water', 'Food kits', 'Medical supplies', 'Evacuation', 'Temporary shelter')),
  priority text not null check (priority in ('Critical', 'High', 'Standard')),
  people integer not null check (people between 1 and 1000000),
  notes text not null default '' check (char_length(notes) <= 500),
  status text not null default 'Pending' check (status in ('Pending', 'Assigned', 'Delivered')),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, disaster_id)
);

create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  area text not null check (btrim(area) <> '')
);

create table public.inventory (
  id uuid primary key default gen_random_uuid(),
  warehouse_id uuid not null references public.warehouses(id),
  name text not null check (btrim(name) <> ''),
  unit text not null check (btrim(unit) <> ''),
  available integer not null check (available >= 0),
  target integer not null check (target > 0),
  unique (warehouse_id, name)
);

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (btrim(code) <> ''),
  type text not null check (type in ('Rescue boats', 'Ambulances', 'Supply trucks')),
  warehouse_id uuid not null references public.warehouses(id),
  condition text not null default 'Ready' check (condition in ('Ready', 'Maintenance'))
);

create table public.routes (
  id uuid primary key default gen_random_uuid(),
  disaster_id uuid not null references public.disasters(id),
  warehouse_id uuid not null references public.warehouses(id),
  name text not null check (btrim(name) <> ''),
  distance_km numeric(7,2) not null check (distance_km > 0),
  unique (id, disaster_id)
);

create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  disaster_id uuid not null references public.disasters(id),
  request_id uuid not null,
  route_id uuid not null,
  vehicle_id uuid not null references public.vehicles(id),
  name text not null check (btrim(name) <> ''),
  lead text not null check (btrim(lead) <> ''),
  status text not null default 'Planned' check (status in ('Planned', 'In progress', 'Completed', 'Cancelled')),
  foreign key (request_id, disaster_id) references public.relief_requests(id, disaster_id),
  foreign key (route_id, disaster_id) references public.routes(id, disaster_id)
);

create table public.agent_logs (
  id uuid primary key default gen_random_uuid(),
  disaster_id uuid not null references public.disasters(id),
  name text not null check (btrim(name) <> ''),
  status text not null check (status in ('Review', 'Completed', 'Monitoring')),
  detail text not null check (btrim(detail) <> ''),
  occurred_at timestamptz not null default now()
);

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  disaster_id uuid not null references public.disasters(id),
  title text not null check (btrim(title) <> ''),
  severity text not null check (severity in ('Critical', 'Warning', 'Stable')),
  detail text not null check (btrim(detail) <> ''),
  occurred_at timestamptz not null default now()
);

create index relief_requests_disaster_idx on public.relief_requests(disaster_id);
create index relief_requests_status_idx on public.relief_requests(status, created_at desc);
create index relief_requests_creator_idx on public.relief_requests(created_by);
create index vehicles_warehouse_idx on public.vehicles(warehouse_id);
create index routes_disaster_idx on public.routes(disaster_id);
create index routes_warehouse_idx on public.routes(warehouse_id);
create index deliveries_disaster_idx on public.deliveries(disaster_id);
create index deliveries_request_idx on public.deliveries(request_id, disaster_id);
create index deliveries_route_idx on public.deliveries(route_id, disaster_id);
create index deliveries_vehicle_idx on public.deliveries(vehicle_id);
create unique index deliveries_one_active_vehicle_idx on public.deliveries(vehicle_id)
  where status in ('Planned', 'In progress');
create index agent_logs_disaster_idx on public.agent_logs(disaster_id, occurred_at desc);
create index alerts_disaster_idx on public.alerts(disaster_id, occurred_at desc);

-- Lock before setting a vehicle assignment or changing its condition so concurrent
-- writes cannot introduce an active delivery for a vehicle under maintenance.
create function public.require_ready_delivery_vehicle() returns trigger
language plpgsql set search_path = '' as $$
declare current_condition text;
begin
  if new.status in ('Planned', 'In progress') then
    select condition into current_condition from public.vehicles
      where id = new.vehicle_id for update;
    if current_condition is distinct from 'Ready' then
      raise exception 'Active deliveries require a ready vehicle' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger delivery_vehicle_ready before insert or update of vehicle_id, status
on public.deliveries for each row execute function public.require_ready_delivery_vehicle();

create function public.require_unassigned_maintenance_vehicle() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.condition = 'Maintenance' and exists (
    select 1 from public.deliveries where vehicle_id = new.id and status in ('Planned', 'In progress')
  ) then
    raise exception 'Release the active delivery before setting maintenance' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger vehicle_maintenance_unassigned before update of condition
on public.vehicles for each row execute function public.require_unassigned_maintenance_vehicle();

create policy rescueswarm_receive_updates on realtime.messages for select to authenticated
using (
  extension = 'broadcast'
  and (select realtime.topic()) = 'rescueswarm:workspace'
  and (select auth.jwt() -> 'app_metadata' ->> 'rescueswarm_role') in ('admin', 'operator')
);

create function public.notify_response_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'records_changed', 'rescueswarm:workspace', true);
  return null;
end;
$$;

revoke all on function public.notify_response_change() from public, anon, authenticated;

-- Supabase app_metadata is assigned by an administrator. User-editable
-- user_metadata never confers access.
do $$
declare table_name text;
begin
  foreach table_name in array array[
    'disasters', 'relief_requests', 'warehouses', 'inventory',
    'vehicles', 'routes', 'deliveries', 'agent_logs', 'alerts'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from anon, authenticated', table_name);
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
    execute format($policy$
      create policy workspace_read on public.%I for select to authenticated
      using ((select auth.jwt() -> 'app_metadata' ->> 'rescueswarm_role') in ('admin', 'operator'))
    $policy$, table_name);
    execute format($policy$
      create policy administrator_write on public.%I for all to authenticated
      using ((select auth.jwt() -> 'app_metadata' ->> 'rescueswarm_role') = 'admin')
      with check ((select auth.jwt() -> 'app_metadata' ->> 'rescueswarm_role') = 'admin')
    $policy$, table_name);
    execute format(
      'create trigger notify_response_change after insert or update or delete on public.%I
       for each statement execute function public.notify_response_change()', table_name
    );
  end loop;
end;
$$;

create policy operator_submit_request on public.relief_requests for insert to authenticated
with check (
  (select auth.jwt() -> 'app_metadata' ->> 'rescueswarm_role') = 'operator'
  and created_by = (select auth.uid())
  and status = 'Pending'
  and exists (select 1 from public.disasters where id = relief_requests.disaster_id and active)
);
