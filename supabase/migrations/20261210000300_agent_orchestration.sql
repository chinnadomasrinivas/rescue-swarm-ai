alter table public.vehicles
  add column capacity_people integer not null default 0 check (capacity_people >= 0),
  add column capacity_units integer not null default 0 check (capacity_units >= 0),
  add column latitude double precision check (latitude between -90 and 90),
  add column longitude double precision check (longitude between -180 and 180);

alter table public.routes
  add column road_segments text[] not null default '{}' check (array_position(road_segments, null) is null),
  add column max_water_cm integer not null default 0 check (max_water_cm >= 0),
  add column operational boolean not null default true;

create table public.response_conditions (
  disaster_id uuid primary key references public.disasters(id) on delete cascade,
  rainfall_mm numeric not null check (rainfall_mm >= 0),
  water_cm integer not null check (water_cm >= 0),
  blocked_segments text[] not null default '{}' check (array_position(blocked_segments, null) is null),
  observed_at timestamptz not null default now(),
  source text not null default 'Simulated' check (source = 'Simulated')
);

update public.vehicles set
  capacity_people = case type when 'Rescue boats' then 24 when 'Ambulances' then 2 else 0 end,
  capacity_units = case type when 'Supply trucks' then 550 when 'Ambulances' then 75 else 65 end,
  latitude = case when code = 'HYD-AMB-01' then 17.378 else 17.404 end,
  longitude = case when code = 'HYD-AMB-01' then 78.496 else 78.555 end
where code in ('HYD-BOAT-01', 'HYD-BOAT-02', 'HYD-AMB-01', 'HYD-TRUCK-01', 'HYD-TRUCK-02');

update public.routes set road_segments = case name
  when 'East bank boat deployment' then array['east-bank-launch']
  when 'Chaderghat shelter approach' then array['uppal-main-road', 'chaderghat-flyover']
  when 'Amberpet northern approach' then array['uppal-main-road', 'amberpet-north']
  end, max_water_cm = case
  when name = 'East bank boat deployment' then 120 else 45 end
where name in ('East bank boat deployment', 'Chaderghat shelter approach', 'Amberpet northern approach');

insert into public.routes (disaster_id, warehouse_id, name, distance_km, road_segments, max_water_cm)
select d.id, w.id, 'Amberpet clinic approach', 4.2, array['malakpet-high-road', 'amberpet-clinic-road'], 40
from public.disasters d cross join public.warehouses w
where d.name = 'Amberpet' and w.name = 'Malakpet medical depot';

insert into public.response_conditions (disaster_id, rainfall_mm, water_cm, blocked_segments, observed_at)
select id, case name when 'Malakpet' then 96 when 'Chaderghat' then 74 else 53 end,
  case name when 'Malakpet' then 72 when 'Chaderghat' then 38 else 24 end,
  case name when 'Malakpet' then array['riverbank-service-road']
    when 'Chaderghat' then array['chaderghat-underpass'] else array['amberpet-underpass'] end,
  '2026-12-10T09:45:00+05:30'::timestamptz
from public.disasters where name in ('Malakpet', 'Chaderghat', 'Amberpet');

create table public.agent_runs (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.relief_requests(id) on delete cascade,
  reason text not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'proposed', 'unfulfilled', 'failed', 'approved', 'superseded')),
  mode text check (mode in ('gemini', 'fallback', 'mixed')),
  proposal jsonb,
  explanation text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  claim_token uuid,
  attempts integer not null default 0,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz
);
create index agent_runs_request_latest on public.agent_runs(request_id, id desc);
create index agent_runs_claim on public.agent_runs(id) where status in ('queued', 'running');
create unique index agent_runs_one_queued on public.agent_runs(request_id) where status = 'queued';
create index agent_runs_approved_by on public.agent_runs(approved_by);

alter table public.agent_logs
  add column run_id bigint references public.agent_runs(id) on delete cascade,
  add column mode text check (mode in ('gemini', 'fallback')),
  add column started_at timestamptz,
  add column output jsonb;
create index agent_logs_run_idx on public.agent_logs(run_id);

alter table public.deliveries
  add column agent_run_id bigint unique references public.agent_runs(id),
  add column reserved_inventory_id uuid references public.inventory(id),
  add column reserved_quantity integer not null default 0 check (reserved_quantity >= 0),
  add constraint delivery_reservation_complete check (
    (reserved_inventory_id is null and reserved_quantity = 0)
    or (agent_run_id is not null and reserved_inventory_id is not null and reserved_quantity > 0)
  );
create index deliveries_reserved_inventory_idx on public.deliveries(reserved_inventory_id);
create unique index deliveries_active_request_idx on public.deliveries(request_id)
  where agent_run_id is not null and status in ('Planned', 'In progress');

alter table public.agent_runs enable row level security;
alter table public.response_conditions enable row level security;
revoke all on public.agent_runs, public.response_conditions from anon, authenticated;
grant select on public.agent_runs, public.response_conditions to authenticated;
grant insert, update, delete on public.response_conditions to authenticated;
grant all on public.agent_runs, public.response_conditions to service_role;
grant usage, select on sequence public.agent_runs_id_seq to service_role;
grant select on public.disasters, public.relief_requests, public.warehouses, public.inventory,
  public.vehicles, public.routes, public.deliveries to service_role;

create policy agent_runs_workspace_read on public.agent_runs for select to authenticated
  using ((select auth.jwt()->'app_metadata'->>'rescueswarm_role') in ('admin', 'operator'));
create policy conditions_workspace_read on public.response_conditions for select to authenticated
  using ((select auth.jwt()->'app_metadata'->>'rescueswarm_role') in ('admin', 'operator'));
create policy conditions_admin_write on public.response_conditions for all to authenticated
  using ((select auth.jwt()->'app_metadata'->>'rescueswarm_role') = 'admin')
  with check ((select auth.jwt()->'app_metadata'->>'rescueswarm_role') = 'admin');

create function public.enqueue_agent_runs(reason text, requested uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare inserted integer;
begin
  insert into public.agent_runs (request_id, reason)
  select r.id, left(reason, 100) from public.relief_requests r
  join public.disasters d on d.id = r.disaster_id
  where r.status = 'Pending' and d.active
    and (requested is null or r.id = requested)
    and not exists (select 1 from public.deliveries x where x.request_id = r.id and x.status in ('Planned', 'In progress'))
  on conflict (request_id) where status = 'queued' do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

create function public.run_response_agents() returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt()->'app_metadata'->>'rescueswarm_role', '') not in ('admin', 'operator') then
    raise exception 'Workspace access required' using errcode = '42501';
  end if;
  return public.enqueue_agent_runs('Manual run');
end;
$$;

create function public.queue_request_agents() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'Pending' then
    perform public.enqueue_agent_runs('Request created or changed', new.id);
  end if;
  return new;
end;
$$;

create trigger relief_request_queue after insert or update of status, disaster_id, kind, priority, people, notes
on public.relief_requests for each row execute function public.queue_request_agents();

create function public.queue_replanning() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.enqueue_agent_runs('Changed ' || tg_table_name);
  return null;
end;
$$;

do $$
declare relation text;
begin
  foreach relation in array array['response_conditions','disasters','inventory','warehouses','vehicles','routes','deliveries'] loop
    execute format('create trigger agent_replanning after insert or update or delete on public.%I
      for each statement execute function public.queue_replanning()', relation);
  end loop;
end;
$$;

create trigger notify_response_change after insert or update or delete on public.agent_runs
for each row execute function public.notify_response_change();
create trigger notify_response_change after insert or update or delete on public.response_conditions
for each statement execute function public.notify_response_change();

create function public.claim_agent_run() returns setof public.agent_runs
language plpgsql security definer set search_path = '' as $$
begin
  update public.agent_runs set status = 'failed', finished_at = now(), explanation = 'Worker lease expired three times.'
  where status = 'running' and started_at < now() - interval '5 minutes' and attempts >= 3;

  return query update public.agent_runs r
  set status = 'running', started_at = now(), claim_token = gen_random_uuid(), attempts = r.attempts + 1
  where r.id = (
    select q.id from public.agent_runs q join public.relief_requests req on req.id = q.request_id
    join public.disasters zone on zone.id = req.disaster_id
    where (q.status = 'queued' or (q.status = 'running' and q.started_at < now() - interval '5 minutes'))
      and q.attempts < 3
    order by case req.priority when 'Critical' then 3 when 'High' then 2 else 1 end desc,
      case zone.severity when 'Critical' then 3 when 'Warning' then 2 else 1 end desc,
      (req.kind = 'Evacuation') desc, req.created_at, req.people desc, q.id
    limit 1 for update of q skip locked
  ) returning r.*;
end;
$$;

create function public.complete_agent_run(run_id bigint, lease uuid, outcome text, execution_mode text,
  plan jsonb, summary text, executions jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare request uuid; zone uuid;
begin
  select r.request_id into request from public.agent_runs r
  where r.id = run_id and r.claim_token = lease and r.status = 'running' for update;
  if not found then return false; end if;
  select disaster_id into zone from public.relief_requests where id = request;
  if outcome not in ('proposed', 'unfulfilled', 'failed') then
    raise exception 'Invalid worker outcome';
  end if;
  if exists (select 1 from public.agent_runs r where r.request_id = request and r.id > run_id) then
    outcome := 'superseded';
  end if;
  insert into public.agent_logs(disaster_id, name, status, detail, occurred_at, run_id, mode, started_at, output)
  select zone, e.name, case when e.mode = 'fallback' then 'Review' else 'Completed' end,
    left(e.explanation, 500), e.finished_at, run_id, e.mode, e.started_at, e.output
  from jsonb_to_recordset(executions) as e(name text, mode text, explanation text, started_at timestamptz, finished_at timestamptz, output jsonb);
  update public.agent_runs set status = outcome, mode = execution_mode, proposal = plan, explanation = left(summary, 750),
    finished_at = now(), claim_token = null where id = run_id;
  return true;
end;
$$;

create function public.approve_agent_plan(run_id bigint) returns uuid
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
    or not route.operational or cardinality(route.road_segments) = 0 or route.max_water_cm < conditions.water_cm
    or exists (select 1 from unnest(route.road_segments) s where btrim(s) = '')
    or exists (select 1 from unnest(route.road_segments) s join unnest(conditions.blocked_segments) b on lower(btrim(s)) = lower(btrim(b)))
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

create function public.response_route_is_open(route_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.routes r
    join public.disasters d on d.id = r.disaster_id
    join public.response_conditions c on c.disaster_id = r.disaster_id
    where r.id = route_id and d.active and r.operational and cardinality(r.road_segments) > 0
      and r.max_water_cm >= c.water_cm
      and not exists (select 1 from unnest(r.road_segments) s where btrim(s) = '')
      and not exists (
        select 1 from unnest(r.road_segments) s join unnest(c.blocked_segments) b on lower(btrim(s)) = lower(btrim(b))
      )
  );
$$;

create function public.guard_agent_delivery() returns trigger
language plpgsql set search_path = '' as $$
declare capacity public.vehicles; requested public.relief_requests; assigned_route public.routes;
begin
  if tg_op = 'INSERT' and new.agent_run_id is not null then
    if current_user = 'authenticated' or new.status <> 'Planned' then
      raise exception 'Agent deliveries must be created by human approval';
    end if;
  elsif tg_op = 'UPDATE' and (new.agent_run_id is not null or old.agent_run_id is not null) then
    if (new.agent_run_id, new.request_id, new.disaster_id, new.route_id, new.vehicle_id, new.reserved_inventory_id, new.reserved_quantity)
      is distinct from (old.agent_run_id, old.request_id, old.disaster_id, old.route_id, old.vehicle_id, old.reserved_inventory_id, old.reserved_quantity)
    then raise exception 'Cancel the approved assignment before making a new plan'; end if;
    if new.status is distinct from old.status then
      if old.status = 'Planned' and new.status = 'In progress' then
        select * into assigned_route from public.routes where id = new.route_id for share;
        select * into capacity from public.vehicles where id = new.vehicle_id for share;
        select * into requested from public.relief_requests where id = new.request_id for share;
        perform 1 from public.disasters where id = new.disaster_id for share;
        perform 1 from public.response_conditions where disaster_id = new.disaster_id for share;
        if not public.response_route_is_open(new.route_id) then raise exception 'This route is blocked or unverified; dispatch is unavailable'; end if;
        if capacity.warehouse_id <> assigned_route.warehouse_id or capacity.condition <> 'Ready'
          or capacity.capacity_units < new.reserved_quantity
          or (requested.kind = 'Evacuation' and capacity.capacity_people < requested.people) then
          raise exception 'Vehicle location or capacity changed; cancel this assignment and replan';
        end if;
      elsif not (old.status = 'Planned' and new.status = 'Cancelled')
        and not (old.status = 'In progress' and new.status in ('Completed', 'Cancelled')) then
        raise exception 'Invalid approved delivery status transition';
      end if;
    end if;
  end if;
  return new;
end;
$$;

create trigger guard_agent_delivery before insert or update on public.deliveries
for each row execute function public.guard_agent_delivery();

create function public.guard_reviewed_request() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.disaster_id, new.kind, new.people, new.status) is distinct from (old.disaster_id, old.kind, old.people, old.status)
    and exists (select 1 from public.deliveries where request_id = old.id and agent_run_id is not null and status in ('Planned', 'In progress'))
  then raise exception 'An approved delivery is active for this request; resolve the delivery first'; end if;
  return new;
end;
$$;

create trigger guard_reviewed_request before update of disaster_id, kind, people, status on public.relief_requests
for each row execute function public.guard_reviewed_request();

create function public.sync_agent_delivery_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.agent_run_id is null or new.status = old.status then return new; end if;
  if new.status = 'Cancelled' then
    if old.status = 'Planned' and new.reserved_inventory_id is not null then
      update public.inventory set available = available + new.reserved_quantity where id = new.reserved_inventory_id;
    end if;
    update public.agent_runs set status = 'superseded', explanation = 'The assigned delivery was cancelled. A new review is required.' where id = new.agent_run_id;
    update public.relief_requests set status = 'Pending' where id = new.request_id;
  elsif new.status = 'Completed' then
    update public.relief_requests set status = 'Delivered' where id = new.request_id;
  end if;
  return new;
end;
$$;

create trigger sync_agent_delivery_request after update of status on public.deliveries
for each row execute function public.sync_agent_delivery_request();

create function public.replan_unstarted_deliveries() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.deliveries d set status = 'Cancelled'
  from public.vehicles v, public.routes r, public.relief_requests q
  where d.agent_run_id is not null and d.status = 'Planned'
    and v.id = d.vehicle_id and r.id = d.route_id and q.id = d.request_id
    and (not public.response_route_is_open(d.route_id) or v.warehouse_id <> r.warehouse_id
      or v.capacity_units < d.reserved_quantity or (q.kind = 'Evacuation' and v.capacity_people < q.people));
  return null;
end;
$$;

create trigger replan_unstarted_deliveries after update on public.disasters
for each statement execute function public.replan_unstarted_deliveries();
create trigger replan_unstarted_deliveries after update on public.routes
for each statement execute function public.replan_unstarted_deliveries();
create trigger replan_unstarted_deliveries after update on public.vehicles
for each statement execute function public.replan_unstarted_deliveries();
create trigger replan_unstarted_deliveries after insert or update or delete on public.response_conditions
for each statement execute function public.replan_unstarted_deliveries();

create policy protected_approved_deliveries on public.deliveries as restrictive for delete to authenticated
using (agent_run_id is null);

revoke execute on function public.enqueue_agent_runs(text, uuid), public.queue_request_agents(), public.queue_replanning(),
  public.run_response_agents(), public.claim_agent_run(), public.complete_agent_run(bigint, uuid, text, text, jsonb, text, jsonb),
  public.approve_agent_plan(bigint), public.guard_agent_delivery(), public.sync_agent_delivery_request(),
  public.replan_unstarted_deliveries(), public.guard_reviewed_request() from public, anon, authenticated;
grant execute on function public.run_response_agents(), public.approve_agent_plan(bigint) to authenticated;
grant execute on function public.claim_agent_run(), public.complete_agent_run(bigint, uuid, text, text, jsonb, text, jsonb) to service_role;
revoke execute on function public.response_route_is_open(uuid) from public, anon;
grant execute on function public.response_route_is_open(uuid) to authenticated;

create policy immutable_executions_update on public.agent_logs as restrictive for update to authenticated
using (run_id is null) with check (run_id is null);
create policy immutable_executions_delete on public.agent_logs as restrictive for delete to authenticated
using (run_id is null);
create policy immutable_executions_insert on public.agent_logs as restrictive for insert to authenticated
with check (run_id is null);

select public.enqueue_agent_runs('Initial exercise planning');
