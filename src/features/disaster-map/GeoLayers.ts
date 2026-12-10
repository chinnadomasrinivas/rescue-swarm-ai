import { divIcon, marker, polyline } from 'leaflet';
import type { LayerGroup } from 'leaflet';
import { optimizeRoute } from '../../../shared/routing.mjs';
import type { RoadConditions, RoutingInput } from '../../../shared/routing.mjs';
import type { Snapshot } from '../../data/database';

export const mapLayers = [
  ['zones', 'Disaster zones'], ['warehouses', 'Warehouses'], ['vehicles', 'Vehicles'], ['destinations', 'Relief destinations'],
  ['routes', 'Candidate routes'], ['assignments', 'Mission routes'], ['closures', 'Road closures'],
] as const;
export type MapLayer = typeof mapLayers[number][0];

type Position = [number, number];
type Asset = { label: string; detail: string; position: Position };
export const demoWarehouses: Asset[] = [
  { label: 'Malakpet medical depot', detail: 'Exercise warehouse', position: [17.378, 78.496] },
  { label: 'Uppal staging hub', detail: 'Exercise warehouse', position: [17.404, 78.555] },
];
export const demoVehicles: Asset[] = [{ label: 'HYD-AMB-01', detail: 'Ambulance · Simulated position', position: [17.378, 78.496] }];
type Corridor = RoutingInput & { id: string; label: string; conditions: RoadConditions | null };
export type MapDetail = { title: string; description: string; metrics?: { label: string; value: string }[] };
const normalize = (value: string) => value.trim().toLowerCase();

const demoCorridor: Corridor = {
  id: 'demo-clinic', label: 'Amberpet clinic approach', operational: true, max_water_cm: 40, distance_km: 4.2,
  road_segments: ['malakpet-high-road', 'amberpet-clinic-road'],
  conditions: { water_cm: 24, blocked_segments: ['amberpet-clinic-road'] },
  road_graph: {
    origin: 'depot', destination: 'relief',
    nodes: [{ id: 'depot', lat: 17.378, lng: 78.496 }, { id: 'junction', lat: 17.387, lng: 78.506 },
      { id: 'detour', lat: 17.393, lng: 78.496 }, { id: 'relief', lat: 17.397, lng: 78.516 }],
    edges: [
      { id: 'malakpet-high-road', from: 'depot', to: 'junction', distance_km: 2, speed_kph: 28, max_water_cm: 40 },
      { id: 'amberpet-clinic-road', from: 'junction', to: 'relief', distance_km: 2.2, speed_kph: 26, max_water_cm: 40 },
      { id: 'clinic-north-detour', from: 'depot', to: 'detour', distance_km: 2.7, speed_kph: 22, max_water_cm: 40 },
      { id: 'clinic-east-detour', from: 'detour', to: 'relief', distance_km: 2.8, speed_kph: 22, max_water_cm: 40 },
    ],
  },
};

function assetMarker(asset: Asset, text: string, category: MapLayer, onSelect: (detail: MapDetail) => void) {
  return marker(asset.position, {
    title: asset.label, alt: asset.label,
    icon: divIcon({ className: `geo-marker geo-${category}`, html: `<span>${text}</span>`, iconSize: [20, 20] }),
  }).bindPopup(popup(asset.label, asset.detail)).on('click', () => onSelect({ title: asset.label, description: asset.detail }));
}

function popup(title: string, description: string) {
  const content = document.createElement('div');
  const heading = document.createElement('strong');
  heading.textContent = title;
  content.style.whiteSpace = 'pre-line';
  content.append(heading, document.createElement('br'), description);
  return content;
}

function plotted(latitude: number | null | undefined, longitude: number | null | undefined, label: string, detail: string): Asset[] {
  return latitude == null || longitude == null ? [] : [{ label, detail, position: [latitude, longitude] }];
}

export function renderGeoLayers(group: LayerGroup, enabled: readonly MapLayer[], snapshot: Snapshot | null,
  observations: readonly (RoadConditions & { disaster_id: string })[], zoneNames: readonly string[],
  onSelect: (detail: MapDetail) => void) {
  const activeZones = new Set(snapshot?.disasters.filter((d) => d.active && zoneNames.includes(d.name)).map(({ id }) => id));
  const liveAssignments = snapshot?.deliveries.filter(({ status }) => status === 'Planned' || status === 'In progress') ?? [];
  const warehouses = snapshot ? snapshot.warehouses.flatMap((row) => plotted(row.latitude, row.longitude, row.name, row.area + ' · Exercise warehouse'))
    : demoWarehouses;
  const vehicles = snapshot ? snapshot.vehicles.flatMap((row) => plotted(row.latitude, row.longitude, row.code,
    `${row.type} · ${liveAssignments.some(({ vehicle_id }) => vehicle_id === row.id) ? 'Assigned' : row.condition} · Simulated position`))
    : demoVehicles;
  const destinations = snapshot ? snapshot.disasters.flatMap((zone) => {
    if (!activeZones.has(zone.id)) return [];
    const requests = snapshot.relief_requests.filter(({ disaster_id, status }) => disaster_id === zone.id && status !== 'Delivered');
    return requests.length ? plotted(zone.latitude, zone.longitude, `${zone.name} relief destination`,
      `${requests.length} open request(s) · ${[...new Set(requests.map(({ kind }) => kind))].join(', ')} · Simulated destination`) : [];
  }) : zoneNames.includes('Amberpet') ? [{ label: 'Amberpet clinic delivery', detail: 'Simulated relief destination', position: [17.397, 78.516] as Position }] : [];
  const corridors: Corridor[] = snapshot ? snapshot.routes.filter(({ disaster_id }) => activeZones.has(disaster_id))
    .map((row) => ({ ...row, label: row.name, operational: row.operational ?? true, max_water_cm: row.max_water_cm ?? 0,
      road_segments: row.road_segments ?? [], conditions: observations.find(({ disaster_id }) => disaster_id === row.disaster_id) ?? null }))
    : zoneNames.includes('Amberpet') ? [demoCorridor] : [];

  for (const corridor of corridors) {
    const optimized = optimizeRoute(corridor, corridor.conditions);
    const baseline = corridor.conditions && optimizeRoute(corridor, { ...corridor.conditions, blocked_segments: [] });
    const routeMetric = (result: typeof optimized | null) => result && !('reason' in result)
      ? `${result.distance_km} km · ${result.travel_minutes} min` : 'Unavailable';
    const detail: MapDetail = { title: corridor.label, description: 'Simulated comparison. Actual road safety is unverified.',
      metrics: [{ label: 'Without reported closures', value: routeMetric(baseline) }, { label: 'Current candidate', value: routeMetric(optimized) }] };
    if (enabled.includes('routes') && !('reason' in optimized) && optimized.coordinates.length) {
      polyline(optimized.coordinates, { color: '#07847b', weight: 5 })
        .bindPopup(popup(corridor.label, `${optimized.distance_km} km · Estimated ${optimized.travel_minutes} min · Simulated candidate path`))
        .on('click', () => onSelect(detail))
        .addTo(group);
    }
    if (enabled.includes('routes') && baseline && !('reason' in baseline) && baseline.coordinates.length
      && ('reason' in optimized || baseline.path_segments.join('|') !== optimized.path_segments.join('|'))) {
      polyline(baseline.coordinates, { color: '#123c69', dashArray: '6 7', weight: 3, opacity: 0.72 })
        .bindPopup(popup(corridor.label, 'Simulated baseline before reported closures'))
        .on('click', () => onSelect(detail)).addTo(group);
    }
    if (!corridor.road_graph) continue;
    const nodes = new Map(corridor.road_graph.nodes.map((node) => [node.id, node]));
    if (enabled.includes('assignments')) for (const mission of liveAssignments.filter(({ route_id }) => route_id === corridor.id)) {
      const segments = new Set(mission.planned_segments);
      const coordinates = corridor.road_graph.edges.flatMap((edge) => {
        const from = nodes.get(edge.from);
        const to = nodes.get(edge.to);
        return segments.has(edge.id) && from && to ? [[[from.lat, from.lng], [to.lat, to.lng]] as Position[]] : [];
      });
      if (!coordinates.length) continue;
      const description = `${mission.status} · Saved exercise route · Check current closures separately`;
      polyline(coordinates, { color: '#1d4ed8', dashArray: '2 7', weight: 6 })
        .bindPopup(popup(mission.name, description)).on('click', () => onSelect({ title: mission.name, description })).addTo(group);
    }
    if (enabled.includes('closures') && corridor.conditions) {
      const blocked = new Set(corridor.conditions.blocked_segments.map(normalize));
      for (const edge of corridor.road_graph.edges) {
        const closed = blocked.has(normalize(edge.id));
        if (!closed && !(corridor.conditions.water_cm > edge.max_water_cm)) continue;
        const start = nodes.get(edge.from);
        const end = nodes.get(edge.to);
        if (!start || !end) continue;
        polyline([[start.lat, start.lng], [end.lat, end.lng]], { color: '#b7253b', dashArray: '5 5', weight: 5 })
          .bindPopup(popup(edge.id, closed ? 'Simulated road closure' : 'Simulated water exceeds segment limit'))
          .on('click', () => onSelect({ title: edge.id, description: closed ? 'Simulated road closure' : 'Simulated water exceeds segment limit' })).addTo(group);
      }
    }
  }
  if (enabled.includes('warehouses')) warehouses.forEach((asset) => assetMarker(asset, 'W', 'warehouses', onSelect).addTo(group));
  if (enabled.includes('vehicles')) {
    const byPosition = new Map<string, Asset[]>();
    for (const asset of vehicles) {
      const key = asset.position.join(',');
      byPosition.set(key, [...(byPosition.get(key) ?? []), asset]);
    }
    for (const assets of byPosition.values()) {
      const [first] = assets;
      const markerAsset = assets.length === 1 ? first : {
        label: `${assets.length} vehicles at this position`, position: first.position,
        detail: assets.map((asset) => `${asset.label} · ${asset.detail}`).join('\n'),
      };
      assetMarker(markerAsset, assets.length === 1 ? 'V' : String(assets.length), 'vehicles', onSelect).addTo(group);
    }
  }
  if (enabled.includes('destinations')) destinations.forEach((asset) => assetMarker(asset, 'R', 'destinations', onSelect).addTo(group));
}
