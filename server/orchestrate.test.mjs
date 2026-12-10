import assert from 'node:assert/strict';
import test from 'node:test';
import { orchestrate } from './orchestrate.mjs';
import { coordinationAgent, fleetAgent, inventoryAgent, priorityAgent, routeAgent, weatherAgent } from './agents.mjs';

function fixture() {
  const zone = { id: 'amberpet', active: true, severity: 'Warning', latitude: 17.397, longitude: 78.516 };
  const request = { id: 'medical', disaster_id: zone.id, kind: 'Medical supplies', people: 65, priority: 'High', status: 'Pending', created_at: '2026-12-10T09:17:00+05:30' };
  return {
    zone, request, disasters: [zone], pending: [request],
    conditions: { rainfall_mm: 53, water_cm: 24, blocked_segments: [], source: 'Simulated' },
    inventory: [{ id: 'stock', warehouse_id: 'depot', name: 'Medical kits', available: 360 }],
    routes: [{ id: 'clinic', name: 'Clinic approach', warehouse_id: 'depot', distance_km: 4.2, road_segments: ['clinic-road'], max_water_cm: 40, operational: true }],
    vehicles: [{ id: 'ambulance', code: 'HYD-AMB-01', warehouse_id: 'depot', condition: 'Ready', capacity_units: 75, capacity_people: 2, latitude: 17.378, longitude: 78.496 }],
    deliveries: [], warehouses: [{ id: 'depot', name: 'Malakpet medical depot' }],
  };
}

test('fallback agents compute a constrained plan and six timestamped executions', async () => {
  const result = await orchestrate(fixture(), null);
  assert.equal(result.outcome, 'proposed');
  assert.equal(result.execution_mode, 'fallback');
  assert.equal(result.plan.quantity, 7);
  assert.equal(result.plan.route_id, 'clinic');
  assert.equal(result.plan.vehicle_id, 'ambulance');
  assert.equal(new Set(result.executions.map((log) => log.name)).size, 6);
  assert.ok(result.executions.every(({ mode, started_at, finished_at, explanation }) =>
    mode === 'fallback' && Date.parse(started_at) <= Date.parse(finished_at) && explanation.length > 0));
});

test('each specialist produces its expected stage output', async () => {
  const input = fixture();
  input.pending.push({ ...input.request, id: 'critical', priority: 'Critical' });
  const logs = [];
  const weather = await weatherAgent(input, null, logs);
  const inventory = await inventoryAgent(input, null, logs);
  const fleet = await fleetAgent(input, null, logs);
  const priority = await priorityAgent(input, null, logs);
  const route = await routeAgent(input, weather, null, logs);
  const coordination = await coordinationAgent(input, inventory, fleet, priority, route, null, logs);
  assert.equal(weather.risk, 'elevated');
  assert.equal(inventory.demand.quantity, 7);
  assert.equal(fleet.candidates[0].id, 'ambulance');
  assert.equal(priority.rankPosition, 2);
  assert.equal(route.assessment[0].path_segments[0], 'clinic-road');
  assert.equal(coordination.candidate.vehicle_id, 'ambulance');
  assert.equal(logs.length, 6);
});

test('a closed road, capacity shortage, missing observations, stock shortage and existing assignment prevent a proposal', async () => {
  for (const modify of [
    (input) => { input.conditions.blocked_segments = [' CLINIC-ROAD ']; },
    (input) => { input.conditions.water_cm = 41; },
    (input) => { input.conditions = null; },
    (input) => { input.inventory[0].available = 6; },
    (input) => { input.vehicles[0].capacity_units = 6; },
    (input) => { input.deliveries = [{ vehicle_id: 'ambulance', status: 'Planned' }]; },
  ]) {
    const input = fixture();
    modify(input);
    const result = await orchestrate(input, null);
    assert.equal(result.outcome, 'unfulfilled');
    assert.equal(result.plan, null);
  }
});

test('independent Gemini calls overlap, downstream agents receive facts, and quota or invalid results fall back', async () => {
  let simultaneous = 0;
  let peak = 0;
  const model = async (_instruction, facts, schema) => {
    simultaneous++;
    peak = Math.max(peak, simultaneous);
    await new Promise((resolve) => setImmediate(resolve));
    simultaneous--;
    const [key] = schema.required;
    if (key === 'risk') throw Object.assign(new Error('quota'), { status: 429 });
    if (key === 'choice') return { choice: 'not-a-candidate', explanation: 'Invalid route choice' };
    if (key === 'feasibility') assert.equal(facts.weatherRisk, 'elevated');
    return { [key]: schema.properties[key].enum[0], explanation: `Structured result for ${key}.` };
  };
  const result = await orchestrate(fixture(), model);
  assert.ok(peak >= 4);
  assert.equal(result.execution_mode, 'mixed');
  assert.equal(result.plan.route_id, 'clinic');
  assert.equal(result.executions.find(({ name }) => name === 'Weather Agent').output.diagnostic, 'Gemini quota or rate limit reached.');
  assert.equal(result.executions.find(({ name }) => name === 'Relief Coordination Agent').mode, 'fallback');
});
