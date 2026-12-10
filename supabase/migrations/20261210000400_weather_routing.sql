alter table public.routes add column road_graph jsonb check (
  road_graph is null or (jsonb_typeof(road_graph) = 'object'
    and jsonb_typeof(road_graph->'nodes') = 'array' and jsonb_typeof(road_graph->'edges') = 'array')
);
create function public.valid_response_graph(graph jsonb) returns boolean
language sql immutable set search_path = '' as $$
  with nodes as (
    select * from jsonb_to_recordset(graph->'nodes') as n(id text, lat numeric, lng numeric)
  ), edges as (
    select * from jsonb_to_recordset(graph->'edges')
    as e(id text, "from" text, "to" text, distance_km numeric, speed_kph numeric, max_water_cm integer)
  )
  select graph is null or (
    (select count(*) between 2 and 200 and count(*) = count(distinct id) from nodes)
    and (select count(*) between 1 and 1000 and count(*) = count(distinct lower(btrim(id))) from edges)
    and graph->>'origin' <> graph->>'destination'
    and exists (select 1 from nodes where id = graph->>'origin')
    and exists (select 1 from nodes where id = graph->>'destination')
    and not exists (select 1 from nodes where id is null or btrim(id) = ''
      or lat is null or not (lat between -90 and 90) or lng is null or not (lng between -180 and 180))
    and not exists (select 1 from edges e where e.id is null or btrim(e.id) = ''
      or e.distance_km is null or e.distance_km <= 0 or e.speed_kph is null or e.speed_kph <= 0
      or e.max_water_cm is null or e.max_water_cm < 0 or e."from" = e."to"
      or not exists (select 1 from nodes n where n.id = e."from")
      or not exists (select 1 from nodes n where n.id = e."to"))
  );
$$;
alter table public.routes add constraint routes_valid_graph check (public.valid_response_graph(road_graph));
alter table public.deliveries add column planned_segments text[];
alter table public.warehouses
  add column latitude double precision check (latitude between -90 and 90),
  add column longitude double precision check (longitude between -180 and 180);
update public.warehouses set latitude = 17.404, longitude = 78.555 where name = 'Uppal staging hub';
update public.warehouses set latitude = 17.378, longitude = 78.496 where name = 'Malakpet medical depot';

create table public.weather_observations (
  disaster_id uuid primary key references public.disasters(id) on delete cascade,
  temperature_c numeric not null,
  rainfall_mm numeric check (rainfall_mm >= 0),
  wind_mps numeric not null check (wind_mps >= 0),
  description text not null,
  observed_at timestamptz not null,
  fetched_at timestamptz not null,
  alerts jsonb check (alerts is null or jsonb_typeof(alerts) = 'array'),
  risk text not null check (risk in ('low', 'elevated', 'severe')),
  source text not null default 'OpenWeather' check (source = 'OpenWeather')
);
alter table public.weather_observations enable row level security;
revoke all on public.weather_observations from anon, authenticated;
grant select on public.weather_observations to authenticated;
grant select, insert, update on public.weather_observations to service_role;
create policy weather_workspace_read on public.weather_observations for select to authenticated
using ((select auth.jwt()->'app_metadata'->>'rescueswarm_role') in ('admin', 'operator'));

with geometry as (
  select r.*, d.latitude as finish_lat, d.longitude as finish_lng,
    case w.name when 'Malakpet medical depot' then 17.378 else 17.404 end as start_lat,
    case w.name when 'Malakpet medical depot' then 78.496 else 78.555 end as start_lng
  from public.routes r join public.disasters d on d.id = r.disaster_id
  join public.warehouses w on w.id = r.warehouse_id
  where r.name in ('East bank boat deployment', 'Chaderghat shelter approach', 'Amberpet northern approach', 'Amberpet clinic approach')
    and w.name in ('Malakpet medical depot', 'Uppal staging hub')
    and r.road_segments[1] is not null
)
update public.routes r set road_graph = jsonb_build_object(
  'origin', 'depot', 'destination', 'relief',
  'nodes', jsonb_build_array(
    jsonb_build_object('id','depot','lat',g.start_lat,'lng',g.start_lng),
    jsonb_build_object('id','junction','lat',(g.start_lat+g.finish_lat)/2+0.002,'lng',(g.start_lng+g.finish_lng)/2),
    jsonb_build_object('id','detour','lat',(g.start_lat+g.finish_lat)/2+0.009,'lng',(g.start_lng+g.finish_lng)/2+0.008),
    jsonb_build_object('id','relief','lat',g.finish_lat,'lng',g.finish_lng)),
  'edges', jsonb_build_array(
    jsonb_build_object('id',g.road_segments[1],'from','depot','to','junction','distance_km',round(g.distance_km*0.48,2),'speed_kph',28,'max_water_cm',g.max_water_cm),
    jsonb_build_object('id',coalesce(g.road_segments[2],g.road_segments[1]||'-approach'),'from','junction','to','relief','distance_km',round(g.distance_km*0.52,2),'speed_kph',26,'max_water_cm',g.max_water_cm),
    jsonb_build_object('id',g.road_segments[1]||'-detour','from','depot','to','detour','distance_km',round(g.distance_km*0.65,2),'speed_kph',22,'max_water_cm',g.max_water_cm),
    jsonb_build_object('id',case g.name
      when 'East bank boat deployment' then 'riverbank-service-road'
      when 'Chaderghat shelter approach' then 'chaderghat-underpass'
      when 'Amberpet northern approach' then 'amberpet-underpass'
      else g.road_segments[1]||'-detour-approach' end,
      'from','detour','to','relief','distance_km',round(g.distance_km*0.66,2),'speed_kph',22,'max_water_cm',g.max_water_cm)))
from geometry g where r.id = g.id;

update public.deliveries d set planned_segments = array[
  r.road_graph->'edges'->0->>'id', r.road_graph->'edges'->1->>'id'
] from public.routes r where d.route_id = r.id and d.agent_run_id is not null and r.road_graph is not null;

create function public.response_open_edges(route_id uuid)
returns table (segment text, origin_node text, destination_node text)
language sql stable set search_path = '' as $$
  select e.id, e."from", e."to"
  from public.routes r join public.disasters d on d.id = r.disaster_id
  join public.response_conditions c on c.disaster_id = r.disaster_id
  cross join lateral jsonb_to_recordset(r.road_graph->'edges')
    as e(id text, "from" text, "to" text, distance_km numeric, speed_kph numeric, max_water_cm integer)
  where r.id = route_id and d.active and r.operational and r.max_water_cm >= c.water_cm
    and c.water_cm <= e.max_water_cm and e.distance_km > 0 and e.speed_kph > 0 and btrim(e.id) <> ''
    and exists (select 1 from jsonb_array_elements(r.road_graph->'nodes') as n where n->>'id' = e."from")
    and exists (select 1 from jsonb_array_elements(r.road_graph->'nodes') as n where n->>'id' = e."to")
    and not exists (select 1 from unnest(c.blocked_segments) b where lower(btrim(b)) = lower(btrim(e.id)));
$$;

create function public.response_path_is_open(route_id uuid, segments text[])
returns boolean language plpgsql stable set search_path = '' as $$
declare r public.routes; current_node text; next_node text; edge text;
begin
  select * into r from public.routes where id = route_id;
  if not found then return false; end if;
  if r.road_graph is null then
    return exists (
      select 1 from public.disasters d join public.response_conditions c on c.disaster_id = d.id
      where d.id = r.disaster_id and d.active and r.operational and r.max_water_cm >= c.water_cm
        and cardinality(r.road_segments) > 0 and (segments is null or segments = r.road_segments)
        and not exists (select 1 from unnest(r.road_segments) s where btrim(s) = '')
        and not exists (select 1 from unnest(r.road_segments) s join unnest(c.blocked_segments) b on lower(btrim(s)) = lower(btrim(b)))
    );
  end if;
  current_node := r.road_graph->>'origin';
  if coalesce(cardinality(segments), 0) = 0 or cardinality(segments) > jsonb_array_length(r.road_graph->'edges')
    or current_node is null or current_node = r.road_graph->>'destination' then return false; end if;
  foreach edge in array segments loop
    select open_edge.destination_node into next_node from public.response_open_edges(route_id) open_edge
    where open_edge.segment = edge and open_edge.origin_node = current_node;
    if not found then return false; end if;
    current_node := next_node;
  end loop;
  return coalesce(current_node = r.road_graph->>'destination', false);
end;
$$;

create or replace function public.response_route_is_open(route_id uuid)
returns boolean language sql stable set search_path = '' as $$
  with recursive reachable(node) as (
    select road_graph->>'origin' from public.routes where id = route_id and road_graph is not null
      and road_graph->>'origin' <> road_graph->>'destination'
    union
    select e.destination_node from reachable n join public.response_open_edges(route_id) e on e.origin_node = n.node
  )
  select case when r.road_graph is null then public.response_path_is_open(r.id, null)
    else exists (select 1 from reachable where node = r.road_graph->>'destination') end
  from public.routes r where r.id = route_id;
$$;

create function public.validate_agent_path() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.agent_run_id is null then return new; end if;
  if tg_op = 'INSERT' then
    select array(select jsonb_array_elements_text(r.proposal->'path_segments'))
    into new.planned_segments from public.agent_runs r where r.id = new.agent_run_id;
    if cardinality(new.planned_segments) = 0 then new.planned_segments := null; end if;
  elsif new.planned_segments is distinct from old.planned_segments then
    raise exception 'An approved path cannot be amended; request a revised plan';
  end if;
  if (tg_op = 'INSERT' or new.status = 'In progress' and new.status is distinct from old.status)
    and not coalesce(public.response_path_is_open(new.route_id, new.planned_segments), false) then
    raise exception 'The proposed path is blocked or unverified; fresh approval is required';
  end if;
  return new;
end;
$$;
create trigger validate_agent_path before insert or update on public.deliveries
for each row execute function public.validate_agent_path();

create or replace function public.replan_unstarted_deliveries() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.deliveries d set status = 'Cancelled'
  from public.vehicles v, public.routes r, public.relief_requests q
  where d.agent_run_id is not null and d.status = 'Planned'
    and v.id = d.vehicle_id and r.id = d.route_id and q.id = d.request_id
    and (not coalesce(public.response_path_is_open(d.route_id, d.planned_segments), false)
      or v.warehouse_id <> r.warehouse_id or v.capacity_units < d.reserved_quantity
      or (q.kind = 'Evacuation' and v.capacity_people < q.people));
  return null;
end;
$$;

create function public.on_material_weather_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare previous_risk text; previous_alerts jsonb; current_alerts jsonb; request uuid;
begin
  if new.observed_at < statement_timestamp() - interval '1 hour'
    or new.observed_at > statement_timestamp() + interval '5 minutes' then return new; end if;
  select coalesce(jsonb_agg(distinct a->>'event' order by a->>'event'), '[]') into current_alerts
  from jsonb_array_elements(coalesce(new.alerts, '[]')) a;
  if tg_op = 'UPDATE' then
    previous_risk := old.risk;
    select coalesce(jsonb_agg(distinct a->>'event' order by a->>'event'), '[]') into previous_alerts
    from jsonb_array_elements(coalesce(old.alerts, '[]')) a;
    if previous_risk = new.risk and previous_alerts = current_alerts then return new; end if;
  end if;
  if (new.risk = 'severe' and previous_risk is distinct from 'severe')
    or exists (select 1 from jsonb_array_elements(current_alerts) event
      where not coalesce(previous_alerts, '[]') @> jsonb_build_array(event)) then
    update public.deliveries set status = 'Cancelled'
    where disaster_id = new.disaster_id and status = 'Planned' and agent_run_id is not null;
  end if;
  for request in select id from public.relief_requests where disaster_id = new.disaster_id and status = 'Pending' loop
    perform public.enqueue_agent_runs('Changed OpenWeather risk or alerts', request);
  end loop;
  return new;
end;
$$;
create trigger weather_replan after insert or update on public.weather_observations
for each row execute function public.on_material_weather_change();
create trigger notify_response_change after insert or update or delete on public.weather_observations
for each statement execute function public.notify_response_change();

revoke execute on function public.validate_agent_path(), public.on_material_weather_change(),
  public.response_open_edges(uuid), public.response_path_is_open(uuid, text[]) from public, anon;
grant execute on function public.response_open_edges(uuid), public.response_path_is_open(uuid, text[]) to authenticated;

select public.enqueue_agent_runs('Road network upgraded');
create or replace function public.approve_agent_plan(run_id bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare job public.agent_runs; request public.relief_requests; route public.routes;
  vehicle public.vehicles; stock public.inventory; conditions public.response_conditions;
  product text; quantity integer; delivery uuid;
begin
  if coalesce(auth.jwt()->'app_metadata'->>'rescueswarm_role', '') <> 'admin' then
    raise exception 'Administrator approval required' using errcode = '42501';
  end if;
  select * into job from public.agent_runs where id = run_id;
  if not found then raise exception 'Run not found'; end if;
  select * into request from public.relief_requests where id = job.request_id for no key update;
  select * into job from public.agent_runs where id = run_id for update;
  if job.status <> 'proposed' or request.status <> 'Pending'
    or exists (select 1 from public.agent_runs r where r.request_id = request.id and r.id > run_id)
    or exists (select 1 from public.deliveries d where d.request_id = request.id and d.status in ('Planned', 'In progress')) then
    raise exception 'This proposal is no longer current';
  end if;
  perform 1 from public.disasters where id = request.disaster_id and active for share;
  if not found then raise exception 'The disaster zone is inactive'; end if;
  select * into route from public.routes where id = (job.proposal->>'route_id')::uuid for share;
  select * into vehicle from public.vehicles where id = (job.proposal->>'vehicle_id')::uuid for update;
  select * into conditions from public.response_conditions where disaster_id = request.disaster_id for share;
  if route.id is null or vehicle.id is null or conditions.disaster_id is null
    or route.disaster_id <> request.disaster_id or route.warehouse_id <> vehicle.warehouse_id
    or vehicle.condition <> 'Ready'
    or exists (select 1 from public.deliveries d where d.vehicle_id = vehicle.id and d.status in ('Planned', 'In progress')) then
    raise exception 'Vehicle or route is no longer feasible; run the agents again';
  end if;
  product := case request.kind when 'Drinking water' then 'Drinking water' when 'Food kits' then 'Food kits'
    when 'Medical supplies' then 'Medical kits' when 'Temporary shelter' then 'Shelter kits' end;
  quantity := case request.kind when 'Drinking water' then request.people * 2 when 'Food kits' then request.people
    when 'Medical supplies' then (request.people + 9) / 10 when 'Temporary shelter' then (request.people + 3) / 4 else 0 end;
  update public.relief_requests set status = 'Assigned' where id = request.id;
  if request.kind = 'Evacuation' then
    if vehicle.capacity_people < request.people then raise exception 'Vehicle passenger capacity is insufficient'; end if;
  else
    select * into stock from public.inventory where id = (job.proposal->>'inventory_id')::uuid for update;
    if stock.id is null or stock.warehouse_id <> route.warehouse_id or stock.name <> product
      or stock.available < quantity or vehicle.capacity_units < quantity then
      raise exception 'Warehouse stock or vehicle cargo capacity is insufficient';
    end if;
    update public.inventory set available = available - quantity where id = stock.id;
  end if;
  update public.agent_runs set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = job.id;
  insert into public.deliveries(disaster_id, request_id, route_id, vehicle_id, name, lead, status, agent_run_id, reserved_inventory_id, reserved_quantity)
  values (request.disaster_id, request.id, route.id, vehicle.id, request.kind || ' delivery',
    'Dispatch team', 'Planned', job.id, stock.id, quantity) returning id into delivery;
  return delivery;
end;
$$;


