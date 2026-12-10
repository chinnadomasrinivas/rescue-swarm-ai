-- Keep actor and priority-clock fields under PostgreSQL control.
revoke insert, update on public.relief_requests from authenticated;
grant insert (disaster_id,kind,priority,people,notes,status), update (disaster_id,kind,priority,people,notes,status)
  on public.relief_requests to authenticated;

revoke select on public.agent_runs from authenticated;
grant select (id,request_id,reason,status,mode,proposal,explanation,created_at,started_at,finished_at,approved_by,approved_at)
  on public.agent_runs to authenticated;

create function public.keep_newest_weather() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.observed_at < old.observed_at or (new.observed_at = old.observed_at and new.fetched_at < old.fetched_at) then return null; end if;
  return new;
end;
$$;
create trigger keep_newest_weather before update on public.weather_observations
for each row execute function public.keep_newest_weather();

-- An invoker-rights read keeps every relation behind its existing RLS policy.
create function public.response_workspace_snapshot() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'disasters', coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from public.disasters d), '[]'),
    'relief_requests', coalesce((select jsonb_agg(to_jsonb(q) - 'created_by' order by q.id) from public.relief_requests q), '[]'),
    'warehouses', coalesce((select jsonb_agg(to_jsonb(w) order by w.id) from public.warehouses w), '[]'),
    'inventory', coalesce((select jsonb_agg(to_jsonb(i) order by i.id) from public.inventory i), '[]'),
    'vehicles', coalesce((select jsonb_agg(to_jsonb(v) order by v.id) from public.vehicles v), '[]'),
    'routes', coalesce((select jsonb_agg(to_jsonb(r) order by r.id) from public.routes r), '[]'),
    'deliveries', coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from public.deliveries d), '[]'),
    'agent_logs', coalesce((select jsonb_agg(to_jsonb(a) - 'output' order by a.id) from public.agent_logs a), '[]'),
    'alerts', coalesce((select jsonb_agg(to_jsonb(a) order by a.id) from public.alerts a), '[]')
  );
$$;

-- One MVCC snapshot per job. Only model-facing fields are selected and every
-- input is scoped before it leaves PostgreSQL.
create function public.response_planning_inputs(request uuid) returns jsonb
language sql stable set search_path = '' as $$
  with incident as (
    select q.id,q.disaster_id,q.kind,q.priority,q.people,q.status,q.created_at,d.simulation_id
    from public.relief_requests q join public.disasters d on d.id=q.disaster_id where q.id=request
  ), zones as (
    select d.id,d.latitude,d.longitude,d.severity,d.active
    from public.disasters d join incident x on d.simulation_id is not distinct from x.simulation_id
  ), warehouses as (
    select w.id,w.name
    from public.warehouses w join incident x on w.simulation_id is not distinct from x.simulation_id
  ), vehicles as (
    select v.id,v.warehouse_id,v.code,v.type,v.condition,v.capacity_people,v.capacity_units,v.latitude,v.longitude
    from public.vehicles v join warehouses w on w.id=v.warehouse_id
  ), assignments as (
    select d.request_id,d.vehicle_id,d.status
    from public.deliveries d join vehicles v on v.id=d.vehicle_id where d.status in ('Planned','In progress')
  ), pending as (
    select q.id,q.disaster_id,q.kind,q.priority,q.people,q.created_at
    from public.relief_requests q join zones z on z.id=q.disaster_id and z.active
    where q.status='Pending' and not exists (select 1 from assignments a where a.request_id=q.id)
  )
  select jsonb_build_object(
    'request', to_jsonb(x) - 'simulation_id',
    'zone', (select to_jsonb(z) from zones z where z.id=x.disaster_id),
    'disasters', coalesce((select jsonb_agg(to_jsonb(z) order by z.id) from zones z), '[]'),
    'conditions', (select to_jsonb(c) - 'disaster_id' from public.response_conditions c where c.disaster_id=x.disaster_id),
    'weather', (select to_jsonb(o) - 'disaster_id' from public.weather_observations o where o.disaster_id=x.disaster_id and x.simulation_id is null),
    'inventory', coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'warehouse_id',i.warehouse_id,'name',i.name,'available',i.available) order by i.id)
      from public.inventory i join warehouses w on w.id=i.warehouse_id), '[]'),
    'vehicles', coalesce((select jsonb_agg(to_jsonb(v) order by v.id) from vehicles v), '[]'),
    'pending', coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from pending p), '[]'),
    'routes', coalesce((select jsonb_agg(to_jsonb(r) - 'disaster_id' order by r.id)
      from public.routes r join warehouses w on w.id=r.warehouse_id where r.disaster_id=x.disaster_id), '[]'),
    'deliveries', coalesce((select jsonb_agg(to_jsonb(a) order by a.request_id,a.vehicle_id) from assignments a), '[]'),
    'warehouses', coalesce((select jsonb_agg(to_jsonb(w) order by w.id) from warehouses w), '[]')
  ) from incident x;
$$;

revoke execute on function public.response_workspace_snapshot(), public.response_planning_inputs(uuid), public.keep_newest_weather()
  from public, anon, authenticated;
grant execute on function public.response_workspace_snapshot() to authenticated;
grant execute on function public.response_planning_inputs(uuid) to service_role;
