export type RoadEdge = { id: string; from: string; to: string; distance_km: number; speed_kph: number; max_water_cm: number };
export type RoadGraph = { origin: string; destination: string; nodes: { id: string; lat: number; lng: number }[]; edges: RoadEdge[] };
export type RoadConditions = { water_cm: number; blocked_segments: string[] };
export type RoutingInput = { operational: boolean; max_water_cm: number; distance_km: number; road_segments: string[]; road_graph?: RoadGraph | null };
export type RoutingResult = { reason: string } | {
  path_segments: string[]; distance_km: number; travel_minutes: number; coordinates: [number, number][]; optimized: boolean;
};
export function optimizeRoute(route: RoutingInput, conditions: RoadConditions | null): RoutingResult;
