import { executeAgent } from './model.mjs';
import { currentWeather } from './weather.mjs';
import { optimizeRoute } from '../shared/routing.mjs';

export function demandFor({ kind, people }) {
  switch (kind) {
    case 'Evacuation': return { product: null, quantity: 0, passengers: people };
    case 'Drinking water': return { product: 'Drinking water', quantity: people * 2, passengers: 0 };
    case 'Food kits': return { product: 'Food kits', quantity: people, passengers: 0 };
    case 'Medical supplies': return { product: 'Medical kits', quantity: Math.ceil(people / 10), passengers: 0 };
    case 'Temporary shelter': return { product: 'Shelter kits', quantity: Math.ceil(people / 4), passengers: 0 };
    default: throw new Error('Unsupported request type.');
  }
}

export function weatherAgent({ conditions, weather }, model, logs) {
  const live = currentWeather(weather);
  const exerciseRisk = !conditions ? 'unknown'
    : conditions.water_cm >= 60 || Number(conditions.rainfall_mm) >= 90 ? 'severe'
      : conditions.water_cm >= 30 || Number(conditions.rainfall_mm) >= 50 ? 'elevated' : 'low';
  const risk = live?.risk ?? exerciseRisk;
  return executeAgent({
    name: 'Weather Agent', instruction: 'Explain the live OpenWeather hazard if available, and distinguish it from simulated standing water and road observations. Weather never verifies road safety.',
    key: 'risk', expected: risk, facts: { conditions, live, source: live ? 'OpenWeather' : 'Simulated', exerciseRisk },
    fallback: live ? `OpenWeather ${risk} hazard: ${live.temperature_c} °C, ${live.wind_mps} m/s wind, and ${live.rainfall_mm ?? 'unavailable'} mm hourly rainfall; road observations remain simulated.`
      : conditions ? `${risk} flood risk with ${conditions.rainfall_mm} mm rainfall and ${conditions.water_cm} cm standing water (simulated).`
      : 'Simulated weather observations are missing, so route feasibility cannot be confirmed.',
  }, model, logs);
}

export function inventoryAgent({ request, inventory }, model, logs) {
  const demand = demandFor(request);
  const stock = inventory.filter(({ name }) => name === demand.product)
    .map(({ id, warehouse_id, available }) => ({ id, warehouse_id, available, shortage: Math.max(0, demand.quantity - available) }));
  const availability = !demand.product ? 'not-required' : stock.some(({ shortage }) => !shortage) ? 'available' : 'shortage';
  return executeAgent({
    name: 'Inventory Agent', instruction: 'Explain which warehouse stock can satisfy the demand and describe any shortage. Inventory is never split across warehouses in one proposal.',
    key: 'availability', expected: availability, facts: { demand, stock },
    fallback: demand.product ? `Need ${demand.quantity} ${demand.product} units. ${stock.filter(({ shortage }) => !shortage).length} of ${stock.length} stocking warehouses can fill the request.`
      : `Evacuation requires ${demand.passengers} seats and no supply allocation.`,
  }, model, logs);
}

export function fleetAgent({ request, vehicles, deliveries }, model, logs) {
  const demand = demandFor(request);
  const assigned = new Set(deliveries.filter(({ status }) => ['Planned', 'In progress'].includes(status)).map(({ vehicle_id }) => vehicle_id));
  const candidates = vehicles.filter((vehicle) => vehicle.condition === 'Ready' && !assigned.has(vehicle.id)
    && vehicle.capacity_people >= demand.passengers && vehicle.capacity_units >= demand.quantity);
  const readiness = candidates.length ? 'ready' : 'unavailable';
  return executeAgent({
    name: 'Fleet Agent', instruction: 'Assess idle vehicle capacity and locations from the supplied table records.',
    key: 'readiness', expected: readiness, facts: { candidates, demand, assignedCount: assigned.size },
    fallback: `${candidates.length} of ${vehicles.length} vehicles are ready, unassigned, and have space for ${demand.passengers} people and ${demand.quantity} cargo units.`,
  }, model, logs);
}

export function priorityAgent({ request, pending, disasters }, model, logs) {
  const priorityWeight = { Critical: 3, High: 2, Standard: 1 };
  const severityWeight = { Critical: 3, Warning: 2, Stable: 1 };
  const zoneSeverity = new Map(disasters.map(({ id, severity }) => [id, severityWeight[severity] ?? 0]));
  const ranked = [...pending].sort((a, b) =>
    priorityWeight[b.priority] - priorityWeight[a.priority]
    || (zoneSeverity.get(b.disaster_id) ?? 0) - (zoneSeverity.get(a.disaster_id) ?? 0)
    || Number(b.kind === 'Evacuation') - Number(a.kind === 'Evacuation')
    || Date.parse(a.created_at) - Date.parse(b.created_at)
    || b.people - a.people || a.id.localeCompare(b.id));
  const rank = ranked.findIndex(({ id }) => id === request.id) + 1;
  return executeAgent({
    name: 'Priority Agent', instruction: 'Explain the request rank using reported priority, zone severity, evacuation needs, and waiting time.',
    key: 'rank', expected: String(rank), facts: { rankPosition: rank, pendingCount: ranked.length, priority: request.priority,
      zoneSeverity: zoneSeverity.get(request.disaster_id), kind: request.kind, people: request.people, createdAt: request.created_at },
    fallback: `${request.priority} ${request.kind.toLowerCase()} request for ${request.people} people ranks ${rank} of ${ranked.length} eligible requests.`,
  }, model, logs);
}

export function routeAgent({ routes }, weather, model, logs) {
  const assessment = routes.map(({ id, warehouse_id, name, ...route }) => ({
    id, warehouse_id, name, ...optimizeRoute(route, weather.conditions),
  }));
  const feasibility = assessment.some(({ reason }) => !reason) ? 'eligible-in-simulation' : 'unavailable';
  return executeAgent({
    name: 'Route Agent', instruction: 'Explain simulated route feasibility and exclusions. Never suggest blocked, disabled, unmapped or inundated roads.',
    key: 'feasibility', expected: feasibility, facts: { assessment, simulated: true, weatherRisk: weather.risk },
    fallback: `${assessment.filter(({ reason }) => !reason).length} of ${assessment.length} corridors have a path after simulated closure and floodwater checks. Travel times are estimates.`,
  }, model, logs);
}

function distanceFromZone(vehicle, zone) {
  if (vehicle.latitude == null || vehicle.longitude == null) return null;
  const north = (vehicle.latitude - zone.latitude) * 111;
  const east = (vehicle.longitude - zone.longitude) * 111 * Math.cos(zone.latitude * Math.PI / 180);
  return Math.hypot(north, east);
}

export async function coordinationAgent({ zone, warehouses }, inventory, fleet, priority, route, model, logs) {
  const warehouseNames = new Map(warehouses.map(({ id, name }) => [id, name]));
  const candidates = [];
  const { demand } = inventory;
  for (const path of route.assessment.filter(({ reason }) => !reason)) {
    const stock = inventory.stock.find(({ warehouse_id, shortage }) => warehouse_id === path.warehouse_id && !shortage);
    if (demand.product && !stock) continue;
    for (const vehicle of fleet.candidates.filter(({ warehouse_id }) => warehouse_id === path.warehouse_id)) {
      candidates.push({
        route_id: path.id, route_name: path.name, warehouse_name: warehouseNames.get(path.warehouse_id) ?? 'Warehouse',
        vehicle_id: vehicle.id, vehicle_code: vehicle.code, inventory_id: stock?.id ?? null, ...demand,
        distance_km: Number(path.distance_km), travel_minutes: path.travel_minutes, path_segments: path.path_segments,
        proximity: distanceFromZone(vehicle, zone),
      });
    }
  }
  candidates.sort((a, b) => a.travel_minutes - b.travel_minutes || a.distance_km - b.distance_km || (a.proximity ?? Infinity) - (b.proximity ?? Infinity)
    || a.route_id.localeCompare(b.route_id) || a.vehicle_id.localeCompare(b.vehicle_id));
  const eligible = candidates.filter(({ travel_minutes }) => travel_minutes <= (candidates[0]?.travel_minutes ?? 0) * 1.1).slice(0, 5);
  const options = eligible.map((candidate, index) => ({ choice: String(index + 1), ...candidate }));
  const result = await executeAgent({
    name: 'Relief Coordination Agent', instruction: 'Select a feasible simulated candidate. Prefer lower travel time, distance, and known nearby vehicle location. Every proposal requires human approval.',
    key: 'choice', expected: options[0]?.choice ?? 'none', options: options.length ? options.map(({ choice }) => choice) : ['none'],
    facts: { options, rank: priority.rankPosition, stock: inventory.availability, fleet: fleet.readiness, routes: route.feasibility },
    fallback: candidates.length
      ? `${candidates[0].vehicle_code} can serve ${candidates[0].route_name} over ${candidates[0].distance_km} km, around ${candidates[0].travel_minutes} minutes in simulation. Human approval required.`
      : `No complete assignment satisfies all constraints (stock: ${inventory.availability}, fleet: ${fleet.readiness}, routes: ${route.feasibility}).`,
  }, model, logs);
  return { candidate: options.find(({ choice }) => choice === result.choice) ?? null, explanation: result.explanation };
}
