import assert from 'node:assert/strict';
import test from 'node:test';
import { processNextRun } from '../server/worker.mjs';
import { admin, operator, amberpet, medical, databaseFixture } from './postgresFixture.mjs';

test('migrations seed all nine core tables and enforce workspace authorization and constraints', async (t) => {
  const { db, rows, value, role } = await databaseFixture();
  t.after(() => db.close());
  await role('anon');
  await assert.rejects(value('select public.response_workspace_snapshot()'), /permission denied/);
  await role('authenticated', undefined, operator, { rescueswarm_role: 'admin' });
  assert.equal((await value('select public.response_workspace_snapshot()')).disasters.length, 0);
  assert.equal(await value('select count(*)::int from realtime.messages'), 0);
  await role('authenticated', 'operator', operator);
  const workspace = await value('select public.response_workspace_snapshot()');
  for (const [table, count] of Object.entries({ disasters: 3, relief_requests: 4, warehouses: 2, inventory: 4,
    vehicles: 5, routes: 4, deliveries: 3, alerts: 3, agent_logs: 3 })) {
    assert.equal(workspace[table].length, count, table);
  }
  assert.equal('output' in workspace.agent_logs[0], false);
  assert.ok(await value('select count(*)::int from realtime.messages'));
  const request = "insert into public.relief_requests(disaster_id,kind,priority,people) values ($1,'Medical supplies','High',12) returning id";
  const id = await value(request, [amberpet]);
  assert.equal(await value('select created_by from public.relief_requests where id=$1', [id]), operator);
  assert.equal((await rows("update public.relief_requests set status='Delivered' where id=$1 returning id", [id])).length, 0);
  await assert.rejects(db.query("insert into public.relief_requests(disaster_id,kind,priority,people,created_at) values($1,'Food kits','High',2,now()-interval '1 year')", [amberpet]), /permission denied/);
  await assert.rejects(db.query('select claim_token from public.agent_runs'), /permission denied/);
  await assert.rejects(value('select public.response_planning_inputs($1)', [medical]), /permission denied/);
  await assert.rejects(value('select public.start_response_simulation()'), /Administrator access/);
  await role('authenticated', 'admin', admin);
  assert.equal(await value("update public.relief_requests set notes='Updated' where id=$1 returning notes", [id]), 'Updated');
  await db.query('delete from public.relief_requests where id=$1', [id]);
  await assert.rejects(db.query('update public.inventory set available=-1'), /check constraint/);
  await assert.rejects(db.query(`insert into public.deliveries(disaster_id,request_id,route_id,vehicle_id,name,lead,status)
    select disaster_id,request_id,route_id,vehicle_id,'Duplicate',lead,'Planned' from public.deliveries where status='In progress'`), /deliveries_one_active_vehicle_idx/);
});

test('a request disrupted after dispatch receives a new plan and explicit approval', async (t) => {
  const { db, value, role, client } = await databaseFixture();
  t.after(() => db.close());
  const setAdmin = () => role('authenticated', 'admin', admin);
  async function drainWorker() {
    await role('service_role');
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!(await processNextRun(client, null))) { await setAdmin(); return; }
    }
    assert.fail('Agent queue did not drain');
  }
  await setAdmin();
  const scope = await value('select public.start_response_simulation()');
  const zone = await value('select id from public.disasters where simulation_id=$1', [scope]);
  const request = await value(`insert into public.relief_requests(disaster_id,kind,priority,people)
    values ($1,'Medical supplies','Critical',30) returning id`, [zone]);
  const currentPlan = async () => (await value('select public.simulation_state($1)', [scope])).plans.find(({ id }) => id === request);
  const inventoryAvailable = (id) => value('select available from public.inventory where id=$1', [id]);
  const approve = (id) => value('select public.approve_agent_plan($1)', [id]);

  await drainWorker();
  const first = await currentPlan();
  assert.equal(first.run_status, 'proposed');
  assert.equal(first.proposal.quantity, 3);
  assert.equal(first.proposal.priority_rank, 1);
  const startingStock = await inventoryAvailable(first.proposal.inventory_id);
  const delivery = await approve(first.run_id);
  await db.query("update public.deliveries set status='In progress' where id=$1", [delivery]);
  await value("select public.apply_response_simulation($1,'breakdown',jsonb_build_object('vehicle_id',$2::uuid))", [scope, first.proposal.vehicle_id]);
  assert.equal(await value('select status from public.deliveries where id=$1', [delivery]), 'Cancelled');
  assert.equal(await inventoryAvailable(first.proposal.inventory_id), startingStock - 3);
  await assert.rejects(approve(first.run_id), /no longer current/);

  await drainWorker();
  const revised = await currentPlan();
  assert.equal(revised.run_status, 'proposed');
  assert.notEqual(revised.run_id, first.run_id);
  assert.notEqual(revised.proposal.vehicle_id, first.proposal.vehicle_id);
  assert.ok(revised.proposal.path_segments.length > 0);
  assert.equal(await value("select count(*)::int from public.deliveries where request_id=$1 and status in ('Planned','In progress')", [request]), 0);
  const replacement = await approve(revised.run_id);
  assert.equal(await value('select status from public.deliveries where id=$1', [replacement]), 'Planned');
  await db.query("update public.deliveries set status='In progress' where id=$1", [replacement]);
  await db.query("update public.deliveries set status='Completed' where id=$1", [replacement]);
  assert.equal((await currentPlan()).status, 'Delivered');
});

test('administrators can create, read, update and delete all nine data types and weather rejects older writes', async (t) => {
  const { db, value, role } = await databaseFixture();
  t.after(() => db.close());
  await role('authenticated', 'admin', admin);
  const disaster = await value("insert into public.disasters(name,latitude,longitude,severity,affected) values ('Audit zone',17,78,'Stable',10) returning id");
  const warehouse = await value("insert into public.warehouses(name,area) values ('Audit depot','Audit') returning id");
  const request = await value("insert into public.relief_requests(disaster_id,kind,priority,people) values ($1,'Food kits','Standard',4) returning id", [disaster]);
  const inventory = await value("insert into public.inventory(warehouse_id,name,unit,available,target) values ($1,'Audit stock','kits',20,30) returning id", [warehouse]);
  const vehicle = await value("insert into public.vehicles(warehouse_id,code,type) values ($1,'AUDIT-1','Supply trucks') returning id", [warehouse]);
  const route = await value("insert into public.routes(disaster_id,warehouse_id,name,distance_km) values ($1,$2,'Audit route',2) returning id", [disaster, warehouse]);
  const delivery = await value(`insert into public.deliveries(disaster_id,request_id,route_id,vehicle_id,name,lead,status)
    values ($1,$2,$3,$4,'Audit delivery','Audit team','Completed') returning id`, [disaster, request, route, vehicle]);
  const log = await value("insert into public.agent_logs(disaster_id,name,status,detail) values ($1,'Audit record','Review','Fixture record') returning id", [disaster]);
  const alert = await value("insert into public.alerts(disaster_id,title,severity,detail) values ($1,'Audit alert','Stable','Fixture alert') returning id", [disaster]);
  const snapshot = await value('select public.response_workspace_snapshot()');
  const records = [
    ['deliveries', delivery, 'name'], ['agent_logs', log, 'detail'], ['alerts', alert, 'detail'],
    ['routes', route, 'name'], ['vehicles', vehicle, 'code'], ['inventory', inventory, 'name'],
    ['relief_requests', request, 'notes'], ['warehouses', warehouse, 'name'], ['disasters', disaster, 'name'],
  ];
  for (const [table, id, field] of records) {
    assert.ok(snapshot[table].some((row) => row.id === id), table);
    assert.equal(await value(`update public.${table} set ${field}='Audit updated' where id=$1 returning ${field}`, [id]), 'Audit updated');
    assert.equal(await value(`delete from public.${table} where id=$1 returning id`, [id]), id);
  }
  await role('service_role');
  await db.query(`insert into public.weather_observations(disaster_id,temperature_c,wind_mps,description,observed_at,fetched_at,risk)
    values ($1,26,4,'Current',now(),now(),'low')`, [amberpet]);
  await db.query("update public.weather_observations set observed_at=observed_at-interval '2 hours', temperature_c=99 where disaster_id=$1", [amberpet]);
  assert.equal(Number(await value('select temperature_c from public.weather_observations where disaster_id=$1', [amberpet])), 26);
});

test('all six exercise scenarios, real worker logs, approval, reset, and operational Amberpet regression', async (t) => {
  const { db, rows, value, role, client } = await databaseFixture();
  t.after(() => db.close());
  const setAdmin = () => role('authenticated', 'admin', admin);
  const state = (scope) => value('select public.simulation_state($1)', [scope]);
  const apply = (scope, scenario, input) => value('select public.apply_response_simulation($1,$2,$3)', [scope, scenario, JSON.stringify(input)]);
  const approve = (id) => value('select public.approve_agent_plan($1)', [id]);
  async function drain() {
    await role('service_role');
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!(await processNextRun(client, null))) { await setAdmin(); return; }
    }
    assert.fail('Agent queue did not drain');
  }
  await drain();
  const baseline = (await rows('select id,proposal from public.agent_runs where request_id=$1', [medical]))[0];
  assert.equal(baseline.proposal.quantity, 7);
  const liveDelivery = await approve(baseline.id);
  assert.equal(await value("select available from public.inventory where name='Medical kits'"), 353);
  await db.query("update public.response_conditions set blocked_segments=array['amberpet-clinic-road'] where disaster_id=$1", [amberpet]);
  assert.equal(await value('select status from public.deliveries where id=$1', [liveDelivery]), 'Cancelled');
  assert.equal(await value("select available from public.inventory where name='Medical kits'"), 360);
  await drain();
  assert.ok((await value('select proposal from public.agent_runs where request_id=$1 order by id desc limit 1', [medical]))
    .path_segments.includes('malakpet-high-road-detour'));
  const operational = await value('select public.response_workspace_snapshot()');
  const scope = await value('select public.start_response_simulation()');
  const zone = await value('select id from public.disasters where simulation_id=$1', [scope]);
  await drain();
  const first = (await state(scope)).plans[0];
  assert.equal(first.proposal.quantity, 7);
  assert.ok(first.proposal.vehicle_code.startsWith('AMB'));
  await role('authenticated', 'operator', operator);
  assert.equal((await value('select public.response_workspace_snapshot()')).disasters.length, 3);
  await assert.rejects(approve(first.run_id), /Administrator approval required/);
  await setAdmin();
  const delivery = await approve(first.run_id);

  await t.test('road blockage generates a detour and invalidates approval', async () => {
    await apply(scope, 'block', { zone_id: zone, segment: 'amberpet-clinic-road' });
    assert.equal(await value('select status from public.deliveries where id=$1', [delivery]), 'Cancelled');
    await assert.rejects(approve(first.run_id), /no longer current/);
    await drain();
    const report = await state(scope);
    assert.equal(report.rerouted, 1);
    assert.ok(report.plans[0].proposal.path_segments.includes('malakpet-high-road-detour'));
    await approve(report.plans[0].run_id);
  });
  await t.test('road reopening restores the main path for fresh approval', async () => {
    await apply(scope, 'reopen', { zone_id: zone, segment: 'amberpet-clinic-road' });
    await drain();
    const latest = (await state(scope)).plans[0];
    assert.deepEqual(latest.proposal.path_segments, first.proposal.path_segments);
    await approve(latest.run_id);
  });
  await t.test('vehicle breakdown finds a replacement without using operational vehicles', async () => {
    await apply(scope, 'breakdown', { vehicle_id: first.proposal.vehicle_id });
    assert.equal(await value('select condition from public.vehicles where id=$1', [first.proposal.vehicle_id]), 'Maintenance');
    await drain();
    const plan = (await state(scope)).plans[0];
    assert.ok(plan.proposal.vehicle_code.startsWith('RESCUE'));
    await approve(plan.run_id);
  });
  await t.test('warehouse shortage moves the allocation to the reserve depot', async () => {
    await apply(scope, 'shortage', { inventory_id: first.proposal.inventory_id, remaining: 0 });
    assert.equal(await value('select available from public.inventory where id=$1', [first.proposal.inventory_id]), 0);
    await drain();
    const plan = (await state(scope)).plans[0];
    assert.ok(plan.proposal.warehouse_name.startsWith('Uppal'));
    await approve(plan.run_id);
  });
  await t.test('medical emergency reprioritizes competing requests and can be dispatched and completed', async () => {
    await apply(scope, 'medical', { zone_id: zone, people: 30 });
    await drain();
    const plan = (await state(scope)).plans[0];
    assert.equal(plan.priority, 'Critical');
    assert.equal(plan.proposal.priority_rank, 1);
    const assigned = await approve(plan.run_id);
    await db.query("update public.deliveries set status='In progress' where id=$1", [assigned]);
    await db.query("update public.deliveries set status='Completed' where id=$1", [assigned]);
    assert.equal((await state(scope)).fulfilled, 1);
  });
  await t.test('flash flood creates two requests and real timestamped agent runs', async () => {
    await apply(scope, 'flood', { people: 20 });
    await drain();
    const report = await state(scope);
    assert.equal(report.plans.filter(({ area }) => area.startsWith('Musi flash flood')).length, 2);
    assert.ok(report.logs.filter(({ detail, started_at, occurred_at }) => detail && started_at && occurred_at).length >= 12);
    assert.equal(await value('select count(*)::int from public.simulation_events where simulation_id=$1', [scope]), 7);
  });
  await t.test('reset replaces only the owned exercise and preserves operational data', async () => {
    await role('authenticated', 'admin', operator);
    const second = await value('select public.start_response_simulation()');
    await assert.rejects(value('select public.reset_response_simulation($1)', [scope]), /Administrator access/);
    await setAdmin();
    const renewed = await value('select public.reset_response_simulation($1)', [scope]);
    assert.notEqual(renewed, scope);
    assert.equal(await value('select count(*)::int from public.simulation_events where simulation_id=$1', [renewed]), 1);
    assert.equal(await value('select count(*)::int from public.disasters where simulation_id=$1', [second]), 0);
    const after = await value('select public.response_workspace_snapshot()');
    for (const table of Object.keys(operational)) {
      assert.deepEqual(after[table].filter((row) => operational[table].some(({ id }) => id === row.id)), operational[table]);
    }
  });
});
