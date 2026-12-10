create table public.simulation_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.disasters add column simulation_id uuid references public.simulation_sessions(id);
alter table public.warehouses add column simulation_id uuid references public.simulation_sessions(id);
create index disaster_simulation_idx on public.disasters(simulation_id);
create index warehouse_simulation_idx on public.warehouses(simulation_id);
-- The simulator owns workspace assignment. Direct edits keep the existing
-- administrator fields but cannot write either parent table's scope tag.
revoke insert, update on public.disasters, public.warehouses from authenticated;
grant insert (name,latitude,longitude,severity,affected,active), update (name,latitude,longitude,severity,affected,active)
  on public.disasters to authenticated;
grant insert (name,area,latitude,longitude), update (name,area,latitude,longitude)
  on public.warehouses to authenticated;

create table public.simulation_events (
  id bigint generated always as identity primary key,
  simulation_id uuid not null references public.simulation_sessions(id),
  kind text not null check (kind in ('start','flood','block','breakdown','medical','shortage','reopen')),
  detail text not null,
  before_state jsonb not null,
  occurred_at timestamptz not null default now()
);
create index simulation_event_history_idx on public.simulation_events(simulation_id, id desc);
alter table public.simulation_sessions enable row level security;
alter table public.simulation_events enable row level security;
revoke all on public.simulation_sessions, public.simulation_events from anon, authenticated;
grant select on public.simulation_sessions, public.simulation_events to authenticated;
create policy simulation_owner_read on public.simulation_sessions for select to authenticated
using (owner_id = (select auth.uid()) and (select auth.jwt()->'app_metadata'->>'rescueswarm_role') = 'admin');
create policy simulation_event_owner_read on public.simulation_events for select to authenticated
using (exists (select 1 from public.simulation_sessions s where s.id = simulation_id));

create function public.guard_simulation_boundary() returns trigger
language plpgsql security definer set search_path = '' as $$
declare next_scope uuid; old_scope uuid; linked_scope uuid;
  browser_actor boolean := current_setting('role', true) = 'authenticated';
begin
  if tg_op = 'DELETE' then
    if not browser_actor then return old; end if;
    if tg_table_name in ('disasters','warehouses') then next_scope := old.simulation_id;
    elsif tg_table_name in ('inventory','vehicles') then
      select simulation_id into next_scope from public.warehouses where id=old.warehouse_id;
    else
      select simulation_id into next_scope from public.disasters where id=old.disaster_id;
    end if;
    if next_scope is not null then perform public.require_simulation(next_scope); end if;
    return old;
  end if;
  if tg_table_name in ('disasters','warehouses') then
    if browser_actor and new.simulation_id is not null then perform public.require_simulation(new.simulation_id); end if;
    return new;
  end if;
  if tg_table_name in ('inventory','vehicles') then
    select simulation_id into next_scope from public.warehouses where id = new.warehouse_id;
    if tg_op = 'UPDATE' then
      select simulation_id into old_scope from public.warehouses where id = old.warehouse_id;
    end if;
  else
    select simulation_id into next_scope from public.disasters where id = new.disaster_id;
    if tg_op = 'UPDATE' then
      select simulation_id into old_scope from public.disasters where id = old.disaster_id;
    end if;
  end if;
  if tg_op = 'UPDATE' and next_scope is distinct from old_scope then
    raise exception 'Records cannot move between operational and simulation workspaces';
  end if;
  if browser_actor and next_scope is not null then perform public.require_simulation(next_scope); end if;
  if tg_table_name = 'routes' then
    select simulation_id into linked_scope from public.warehouses where id = new.warehouse_id;
    if next_scope is distinct from linked_scope then raise exception 'Route must stay in one workspace'; end if;
  elsif tg_table_name = 'deliveries' then
    select w.simulation_id into linked_scope from public.vehicles v join public.warehouses w on w.id = v.warehouse_id
    where v.id = new.vehicle_id;
    if next_scope is distinct from linked_scope then raise exception 'Vehicle must belong to the delivery workspace'; end if;
    if new.reserved_inventory_id is not null then
      select w.simulation_id into linked_scope from public.inventory i join public.warehouses w on w.id = i.warehouse_id
      where i.id = new.reserved_inventory_id;
      if next_scope is distinct from linked_scope then raise exception 'Inventory must belong to the delivery workspace'; end if;
    end if;
  end if;
  return new;
end;
$$;

do $$
declare relation text;
begin
  foreach relation in array array['disasters','warehouses','inventory','vehicles','routes','relief_requests','deliveries','alerts','agent_logs','response_conditions'] loop
    execute format('create trigger simulation_boundary before insert or update or delete on public.%I
      for each row execute function public.guard_simulation_boundary()', relation);
  end loop;
end;
$$;

create function public.queue_workspace_agents(scope uuid, reason text) returns integer
language plpgsql security definer set search_path = '' as $$
declare item uuid; queued integer := 0;
begin
  if scope is not null and current_setting('rescueswarm.resetting_simulation', true) = scope::text then return 0; end if;
  for item in
    select q.id from public.relief_requests q join public.disasters d on d.id = q.disaster_id
    where d.simulation_id is not distinct from scope and d.active and q.status = 'Pending'
  loop
    queued := queued + public.enqueue_agent_runs(reason, item);
  end loop;
  return queued;
end;
$$;

create or replace function public.queue_replanning() returns trigger
language plpgsql security definer set search_path = '' as $$
declare record_data jsonb; scope uuid;
begin
  record_data := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  if tg_table_name in ('disasters','warehouses') then
    scope := (record_data->>'simulation_id')::uuid;
  elsif tg_table_name in ('inventory','vehicles') then
    select simulation_id into scope from public.warehouses where id = (record_data->>'warehouse_id')::uuid;
    if not found then return null; end if;
  else
    select simulation_id into scope from public.disasters where id = (record_data->>'disaster_id')::uuid;
    if not found then return null; end if;
  end if;
  perform public.queue_workspace_agents(scope, 'Changed ' || tg_table_name);
  return null;
end;
$$;

do $$
declare relation text;
begin
  foreach relation in array array['response_conditions','disasters','inventory','warehouses','vehicles','routes','deliveries'] loop
    execute format('drop trigger agent_replanning on public.%I', relation);
    execute format('create trigger agent_replanning after insert or update or delete on public.%I
      for each row execute function public.queue_replanning()', relation);
  end loop;
end;
$$;

create function public.require_simulation(scope uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt()->'app_metadata'->>'rescueswarm_role', '') <> 'admin'
    or not exists (select 1 from public.simulation_sessions where id = scope and owner_id = auth.uid()) then
    raise exception 'Administrator access to this exercise required' using errcode = '42501';
  end if;
end;
$$;

create function public.can_read_simulation(scope uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select scope is null or (
    (select auth.jwt()->'app_metadata'->>'rescueswarm_role') = 'admin'
    and exists (select 1 from public.simulation_sessions where id=scope and owner_id=(select auth.uid()))
  );
$$;

create policy disaster_scope_read on public.disasters as restrictive for select to authenticated
using (public.can_read_simulation(simulation_id));
create policy warehouse_scope_read on public.warehouses as restrictive for select to authenticated
using (public.can_read_simulation(simulation_id));
do $$
declare item text;
begin
  foreach item in array array['relief_requests','routes','deliveries','alerts','agent_logs','response_conditions','weather_observations'] loop
    execute format('create policy simulation_scope_read on public.%I as restrictive for select to authenticated
      using (exists (select 1 from public.disasters d where d.id=disaster_id))', item);
  end loop;
  foreach item in array array['inventory','vehicles'] loop
    execute format('create policy simulation_scope_read on public.%I as restrictive for select to authenticated
      using (exists (select 1 from public.warehouses w where w.id=warehouse_id))', item);
  end loop;
end;
$$;
create policy run_scope_read on public.agent_runs as restrictive for select to authenticated
using (exists (select 1 from public.relief_requests q where q.id=request_id));

create or replace function public.run_response_agents() returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt()->'app_metadata'->>'rescueswarm_role', '') not in ('admin','operator') then
    raise exception 'Workspace access required' using errcode = '42501';
  end if;
  return public.queue_workspace_agents(null, 'Manual run');
end;
$$;

create function public.run_simulation_agents(scope uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_simulation(scope);
  return public.queue_workspace_agents(scope, 'Manual exercise run');
end;
$$;

create function public.simulation_state(scope uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform public.require_simulation(scope);
  with requests as (
    select q.*, d.name as area from public.relief_requests q
    join public.disasters d on d.id = q.disaster_id where d.simulation_id = scope
  ), plans as (
    select q.id, q.kind, q.priority, q.area, q.people, q.status, r.id as run_id, r.status as run_status,
      r.mode, r.proposal, r.explanation
    from requests q left join lateral (
      select * from public.agent_runs where request_id = q.id order by id desc limit 1
    ) r on true
  ) select jsonb_build_object(
    'plans', coalesce((select jsonb_agg(to_jsonb(p) order by
      case p.priority when 'Critical' then 0 when 'High' then 1 else 2 end, p.id) from plans p), '[]'),
    'logs', coalesce((select jsonb_agg(to_jsonb(l) order by l.occurred_at desc) from (
      select a.id,a.run_id,a.name,a.mode,a.detail,a.started_at,a.occurred_at
      from public.agent_logs a join plans p on p.run_id = a.run_id order by a.occurred_at desc limit 60
    ) l), '[]'),
    'fulfilled', (select count(*) from requests where status = 'Delivered'),
    'unmet_people', coalesce((select sum(people) from requests where status = 'Pending'),0),
    'eta_minutes', (select round(avg((proposal->>'travel_minutes')::numeric),1) from plans
      where run_status in ('proposed','approved') and status <> 'Delivered'),
    'rerouted', (select count(*) from (
      select r.request_id from public.agent_runs r join requests q on q.id = r.request_id
      where r.proposal ? 'path_segments' and r.status in ('proposed','approved','superseded')
      group by r.request_id having count(distinct r.proposal->'path_segments') > 1
    ) changed)
  ) into result;
  return result;
end;
$$;

create function public.start_response_simulation() returns uuid
language plpgsql security definer set search_path = '' as $$
declare scope uuid; suffix text; zone uuid; depot uuid; secondary uuid;
begin
  if coalesce(auth.jwt()->'app_metadata'->>'rescueswarm_role', '') <> 'admin' or auth.uid() is null then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  insert into public.simulation_sessions(owner_id) values (auth.uid())
    on conflict(owner_id) do nothing returning id into scope;
  if scope is null then
    select id into scope from public.simulation_sessions where owner_id = auth.uid();
    return scope;
  end if;
  suffix := ' · EX-' || upper(left(scope::text,8));
  insert into public.disasters(name,latitude,longitude,severity,affected,simulation_id)
    values ('Amberpet clinic'||suffix,17.397,78.516,'Warning',3210,scope) returning id into zone;
  insert into public.warehouses(name,area,latitude,longitude,simulation_id)
    values ('Malakpet medical depot'||suffix,'Malakpet',17.378,78.496,scope) returning id into depot;
  insert into public.warehouses(name,area,latitude,longitude,simulation_id)
    values ('Uppal reserve depot'||suffix,'Uppal',17.404,78.555,scope) returning id into secondary;
  insert into public.inventory(warehouse_id,name,unit,available,target) values
    (depot,'Medical kits','kits',360,1200),(secondary,'Medical kits','kits',180,400),
    (depot,'Drinking water','bottles',1200,1800),(secondary,'Food kits','kits',250,450);
  insert into public.vehicles(code,type,warehouse_id,capacity_people,capacity_units,latitude,longitude) values
    ('AMB'||suffix,'Ambulances',depot,2,75,17.378,78.496),
    ('RESCUE'||suffix,'Rescue boats',depot,24,100,17.370,78.484),
    ('TRUCK'||suffix,'Supply trucks',secondary,0,550,17.404,78.555);
  insert into public.response_conditions(disaster_id,rainfall_mm,water_cm) values (zone,53,24);
  insert into public.routes(disaster_id,warehouse_id,name,distance_km,road_segments,max_water_cm,road_graph)
  values (zone,depot,'Amberpet clinic approach',4.2,array['malakpet-high-road','amberpet-clinic-road'],40,
    '{
      "origin":"depot","destination":"clinic",
      "nodes":[{"id":"depot","lat":17.378,"lng":78.496},{"id":"junction","lat":17.3895,"lng":78.506},
        {"id":"detour","lat":17.3965,"lng":78.514},{"id":"clinic","lat":17.397,"lng":78.516}],
      "edges":[{"id":"malakpet-high-road","from":"depot","to":"junction","distance_km":2.02,"speed_kph":28,"max_water_cm":40},
        {"id":"amberpet-clinic-road","from":"junction","to":"clinic","distance_km":2.18,"speed_kph":26,"max_water_cm":40},
        {"id":"malakpet-high-road-detour","from":"depot","to":"detour","distance_km":2.73,"speed_kph":22,"max_water_cm":40},
        {"id":"malakpet-high-road-detour-approach","from":"detour","to":"clinic","distance_km":2.77,"speed_kph":22,"max_water_cm":40}]
    }');
  insert into public.routes(disaster_id,warehouse_id,name,distance_km,road_segments,max_water_cm,road_graph)
  values (zone,secondary,'Uppal reserve approach',7.1,array['uppal-reserve-road'],45,
    '{"origin":"depot","destination":"clinic","nodes":[{"id":"depot","lat":17.404,"lng":78.555},{"id":"clinic","lat":17.397,"lng":78.516}],"edges":[{"id":"uppal-reserve-road","from":"depot","to":"clinic","distance_km":7.1,"speed_kph":25,"max_water_cm":45}]}');
  insert into public.relief_requests(disaster_id,kind,priority,people,notes)
    values (zone,'Medical supplies','High',65,'Exercise baseline for the Amberpet clinic.');
  insert into public.simulation_events(simulation_id,kind,detail,before_state)
    values (scope,'start','Exercise initialized from the Amberpet clinic scenario.', '{"plans":[],"logs":[],"fulfilled":0,"unmet_people":0,"eta_minutes":null,"rerouted":0}');
  return scope;
end;
$$;

create function public.apply_response_simulation(scope uuid, scenario text, input jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare before_state jsonb; zone uuid; affected_id uuid; segment text; quantity integer; label text; event_id bigint; deferred integer;
  record_scope uuid; route public.routes; graph jsonb; suffix text;
begin
  perform public.require_simulation(scope);
  perform 1 from public.simulation_sessions where id = scope for update;
  if not found then raise exception 'Exercise no longer exists'; end if;
  before_state := public.simulation_state(scope);
  zone := nullif(input->>'zone_id','')::uuid;
  if zone is not null and not exists (select 1 from public.disasters where id = zone and simulation_id = scope and active) then
    raise exception 'Select an active disaster zone in this exercise';
  end if;
  if scenario = 'flood' then
    quantity := (input->>'people')::integer;
    if quantity is null or quantity not between 1 and 10000 then raise exception 'Enter between 1 and 10,000 affected people'; end if;
    select r.* into route from public.routes r join public.disasters d on r.disaster_id=d.id
      where d.simulation_id=scope and r.name='Amberpet clinic approach' and r.road_graph is not null limit 1;
    if route.id is null then raise exception 'Exercise clinic approach is missing'; end if;
    suffix := upper(left(gen_random_uuid()::text,8));
    insert into public.disasters(name,latitude,longitude,severity,affected,simulation_id)
      values ('Musi flash flood · '||suffix,17.391,78.510,'Critical',quantity,scope) returning id into zone;
    insert into public.response_conditions(disaster_id,rainfall_mm,water_cm) values (zone,92,30);
    select jsonb_set(route.road_graph,'{nodes}',jsonb_agg(case when n->>'id'=route.road_graph->>'destination'
      then n||'{"lat":17.391,"lng":78.510}'::jsonb else n end)) into graph
    from jsonb_array_elements(route.road_graph->'nodes') n;
    insert into public.routes(disaster_id,warehouse_id,name,distance_km,road_segments,max_water_cm,road_graph)
      values (zone,route.warehouse_id,'Musi flood relief approach',route.distance_km,route.road_segments,route.max_water_cm,graph);
    insert into public.relief_requests(disaster_id,kind,priority,people,notes) values
      (zone,'Drinking water','High',quantity,'Flash flood shelter water request.'),
      (zone,'Evacuation','Critical',least(quantity,20),'Urgent evacuation for the first group.');
    label := 'Created a flash flood zone and two relief requests for '||quantity||' affected people.';
  elsif scenario = 'medical' then
    quantity := (input->>'people')::integer;
    if zone is null or quantity is null or quantity not between 1 and 10000 then raise exception 'Select a zone and enter between 1 and 10,000 patients'; end if;
    insert into public.relief_requests(disaster_id,kind,priority,people,notes)
      values (zone,'Medical supplies','Critical',quantity,'Critical medical incident in the simulation.');
    update public.deliveries d set status='Cancelled' from public.relief_requests q
    where d.request_id=q.id and d.disaster_id=zone and d.agent_run_id is not null and d.status='Planned'
      and q.kind='Medical supplies' and q.priority<>'Critical';
    get diagnostics deferred = row_count;
    label := 'Created a critical medical request for '||quantity||' people; returned '||deferred||' lower-priority planned medical delivery(s) for review.';
  elsif scenario in ('block','reopen') then
    segment := lower(btrim(input->>'segment'));
    if zone is null or segment is null or not exists (
      select 1 from public.routes r where r.disaster_id=zone and
      (exists (select 1 from unnest(r.road_segments) s where lower(btrim(s))=segment)
        or exists (select 1 from jsonb_array_elements(r.road_graph->'edges') e where lower(btrim(e->>'id'))=segment))
    ) then raise exception 'Select a mapped road in this exercise'; end if;
    if scenario = 'block' then
      update public.response_conditions set blocked_segments=array_append(blocked_segments,segment),observed_at=now()
      where disaster_id=zone and not exists (select 1 from unnest(blocked_segments) s where lower(btrim(s))=segment);
      if not found then raise exception 'The road is already blocked or road observations are missing'; end if;
      label := 'Blocked '||segment||' in the simulated road network.';
    else
      update public.response_conditions c set blocked_segments=array(select s from unnest(c.blocked_segments) s where lower(btrim(s))<>segment),observed_at=now()
      where disaster_id=zone and exists (select 1 from unnest(blocked_segments) s where lower(btrim(s))=segment);
      if not found then raise exception 'The road is not currently blocked'; end if;
      update public.deliveries set status='Cancelled'
      where disaster_id=zone and agent_run_id is not null and status='Planned'
        and exists (select 1 from public.routes r where r.id=route_id
          and (exists (select 1 from jsonb_array_elements(r.road_graph->'edges') e where lower(btrim(e->>'id'))=segment)
            or exists (select 1 from unnest(r.road_segments) s where lower(btrim(s))=segment)));
      label := 'Reopened '||segment||' for candidates that pass simulated constraints.';
    end if;
  elsif scenario = 'breakdown' then
    affected_id := (input->>'vehicle_id')::uuid;
    select w.simulation_id into record_scope from public.vehicles v join public.warehouses w on w.id=v.warehouse_id where v.id=affected_id for update of v;
    if record_scope is distinct from scope then raise exception 'Select a vehicle in this exercise'; end if;
    update public.deliveries set status='Cancelled' where vehicle_id=affected_id and agent_run_id is not null and status in ('Planned','In progress');
    if not found then raise exception 'Select an assigned exercise vehicle'; end if;
    update public.vehicles set condition='Maintenance' where id=affected_id;
    label := 'Took the assigned vehicle out of service and queued a replacement plan.';
  elsif scenario = 'shortage' then
    affected_id := (input->>'inventory_id')::uuid;
    quantity := (input->>'remaining')::integer;
    select w.simulation_id into record_scope from public.inventory i join public.warehouses w on w.id=i.warehouse_id where i.id=affected_id for update of i;
    if record_scope is distinct from scope or quantity is null or quantity<0 then raise exception 'Select exercise inventory and enter a nonnegative quantity'; end if;
    update public.deliveries set status='Cancelled' where reserved_inventory_id=affected_id and agent_run_id is not null and status='Planned';
    update public.inventory set available=quantity where id=affected_id and available>quantity;
    if not found then raise exception 'Remaining stock must be below the available quantity after releasing planned reservations'; end if;
    label := 'Reduced selected warehouse stock to '||quantity||' units and queued new supply plans.';
  else
    raise exception 'Unknown simulation scenario';
  end if;
  perform public.queue_workspace_agents(scope, 'Exercise event: '||scenario);
  insert into public.simulation_events(simulation_id,kind,detail,before_state)
    values(scope,scenario,label,before_state) returning id into event_id;
  return event_id;
end;
$$;

create function public.reset_response_simulation(scope uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_simulation(scope);
  perform 1 from public.simulation_sessions where id = scope for update;
  if not found then raise exception 'Exercise no longer exists'; end if;
  perform set_config('rescueswarm.resetting_simulation',scope::text,true);
  delete from public.deliveries where disaster_id in (select id from public.disasters where simulation_id=scope);
  delete from public.agent_logs where disaster_id in (select id from public.disasters where simulation_id=scope);
  delete from public.alerts where disaster_id in (select id from public.disasters where simulation_id=scope);
  delete from public.relief_requests where disaster_id in (select id from public.disasters where simulation_id=scope);
  delete from public.routes where disaster_id in (select id from public.disasters where simulation_id=scope);
  delete from public.inventory where warehouse_id in (select id from public.warehouses where simulation_id=scope);
  delete from public.vehicles where warehouse_id in (select id from public.warehouses where simulation_id=scope);
  delete from public.disasters where simulation_id=scope;
  delete from public.warehouses where simulation_id=scope;
  delete from public.simulation_events where simulation_id=scope;
  delete from public.simulation_sessions where id=scope;
  return public.start_response_simulation();
end;
$$;

create trigger notify_response_change after insert or update or delete on public.simulation_events
for each statement execute function public.notify_response_change();
create trigger notify_response_change after insert or update or delete on public.simulation_sessions
for each statement execute function public.notify_response_change();

revoke execute on function public.guard_simulation_boundary(), public.queue_workspace_agents(uuid,text),
  public.require_simulation(uuid), public.run_simulation_agents(uuid), public.simulation_state(uuid),
  public.start_response_simulation(), public.apply_response_simulation(uuid,text,jsonb), public.reset_response_simulation(uuid)
from public, anon, authenticated;
grant execute on function public.run_simulation_agents(uuid), public.simulation_state(uuid),
  public.start_response_simulation(), public.apply_response_simulation(uuid,text,jsonb), public.reset_response_simulation(uuid) to authenticated;
revoke execute on function public.can_read_simulation(uuid) from public, anon;
grant execute on function public.can_read_simulation(uuid), public.require_simulation(uuid) to authenticated;
create or replace function public.approve_agent_plan(run_id bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare job public.agent_runs; request public.relief_requests; route public.routes;
  vehicle public.vehicles; stock public.inventory; conditions public.response_conditions;
  product text; quantity integer; delivery uuid; exercise uuid;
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
  select simulation_id into exercise from public.disasters where id = request.disaster_id and active for share;
  if not found then raise exception 'The disaster zone is inactive'; end if;
  if exercise is not null then perform public.require_simulation(exercise); end if;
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
