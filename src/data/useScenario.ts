import { useMemo } from 'react';
import { alerts, fleet, operations, supplies, zones } from '../features/scenario';
import type { Severity } from '../features/scenario';
import { useDatabase } from './DatabaseProvider';

const ist = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
export type Zone = { name: string; coords: readonly [number, number]; severity: Severity; affected: number };

export function useZones(): readonly Zone[] {
  const { snapshot } = useDatabase();
  const records = snapshot?.disasters;
  return useMemo(() => records ? records.filter(({ active }) => active).map((row) => ({
    name: row.name, coords: [row.latitude, row.longitude], severity: row.severity, affected: row.affected,
  })) : zones, [records]);
}

export function useScenario() {
  const { snapshot } = useDatabase();
  if (!snapshot) return { agentActivity: [], alerts, fleet, operations, supplies };

  const locations = new Map(snapshot.disasters.map((row) => [row.id, row.name]));
  const hubs = new Map(snapshot.warehouses.map((row) => [row.id, row.name]));
  const deployedIds = new Set(snapshot.deliveries.filter(({ status }) => status === 'In progress' || status === 'Planned').map(({ vehicle_id }) => vehicle_id));
  const fleetByType = new Map<string, { type: string; available: number; deployed: number; maintenance: number }>();
  for (const vehicle of snapshot.vehicles) {
    const count = fleetByType.get(vehicle.type) ?? { type: vehicle.type, available: 0, deployed: 0, maintenance: 0 };
    if (vehicle.condition === 'Maintenance') count.maintenance++;
    else if (deployedIds.has(vehicle.id)) count.deployed++;
    else count.available++;
    fleetByType.set(vehicle.type, count);
  }

  return {
    fleet: [...fleetByType.values()],
    supplies: snapshot.inventory.map((row) => ({
      name: row.name, unit: row.unit, available: row.available, target: row.target,
      hub: hubs.get(row.warehouse_id) ?? 'Unlisted hub', coverage: Math.round(row.available / row.target * 100),
    })),
    operations: snapshot.deliveries.map((row) => ({
      id: row.id, name: row.name, area: locations.get(row.disaster_id) ?? 'Unlisted zone', lead: row.lead, status: row.status,
    })),
    alerts: [...snapshot.alerts].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)).map((row) => ({
      title: row.title, area: locations.get(row.disaster_id) ?? 'Unlisted zone', severity: row.severity,
      detail: row.detail, time: ist.format(new Date(row.occurred_at)),
    })),
    agentActivity: snapshot.agent_logs.filter((row) => row.run_id != null)
      .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)).slice(0, 12).map((row) => ({
      id: row.id, name: row.name, status: row.status, detail: row.detail,
      time: ist.format(new Date(row.occurred_at)), mode: row.mode,
    })),
  };
}

export function useFleetTotals() {
  return useScenario().fleet.reduce((total, row) => ({
    available: total.available + row.available,
    deployed: total.deployed + row.deployed,
    maintenance: total.maintenance + row.maintenance,
  }), { available: 0, deployed: 0, maintenance: 0 });
}
