import type { Snapshot } from './database';

export function filterWorkspace(snapshot: Snapshot, scope: string | null, disasters: Snapshot['disasters']): Snapshot {
  const warehouses = snapshot.warehouses.filter((row) => (row.simulation_id ?? null) === scope);
  const zones = new Set(disasters.map(({ id }) => id));
  const depots = new Set(warehouses.map(({ id }) => id));
  return {
    disasters, warehouses,
    relief_requests: snapshot.relief_requests.filter(({ disaster_id }) => zones.has(disaster_id)),
    inventory: snapshot.inventory.filter(({ warehouse_id }) => depots.has(warehouse_id)),
    vehicles: snapshot.vehicles.filter(({ warehouse_id }) => depots.has(warehouse_id)),
    routes: snapshot.routes.filter(({ disaster_id }) => zones.has(disaster_id)),
    deliveries: snapshot.deliveries.filter(({ disaster_id }) => zones.has(disaster_id)),
    agent_logs: snapshot.agent_logs.filter(({ disaster_id }) => zones.has(disaster_id)),
    alerts: snapshot.alerts.filter(({ disaster_id }) => zones.has(disaster_id)),
  };
}
