const normalize = (value) => value.trim().toLowerCase();

export function optimizeRoute(route, conditions) {
  if (!conditions) return { reason: 'missing simulated road observations' };
  if (!route.operational) return { reason: 'route disabled' };
  if (route.max_water_cm < conditions.water_cm) return { reason: 'floodwater exceeds route limit' };
  const closed = new Set(conditions.blocked_segments.map(normalize));
  const graph = route.road_graph;
  if (!graph) {
    const segments = route.road_segments;
    if (!segments.length || segments.some((id) => !normalize(id))) return { reason: 'road segments missing' };
    if (segments.some((id) => closed.has(normalize(id)))) return { reason: 'blocked road segment' };
    const distance_km = Number(route.distance_km);
    return { path_segments: segments, distance_km, travel_minutes: Math.ceil(distance_km * 60 / 25), coordinates: [], optimized: false };
  }

  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  if (!nodes.has(graph.origin) || !nodes.has(graph.destination) || graph.origin === graph.destination) {
    return { reason: 'route endpoints are invalid' };
  }
  const neighbors = new Map();
  for (const edge of graph.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to) || !(edge.distance_km > 0) || !(edge.speed_kph > 0)
      || conditions.water_cm > edge.max_water_cm || closed.has(normalize(edge.id))) continue;
    if (!neighbors.has(edge.from)) neighbors.set(edge.from, []);
    neighbors.get(edge.from).push(edge);
  }
  const distances = new Map([[graph.origin, 0]]);
  const frontier = new Set([graph.origin]);
  const previous = new Map();
  while (frontier.size) {
    const current = [...frontier].sort((a, b) => distances.get(a) - distances.get(b) || a.localeCompare(b))[0];
    frontier.delete(current);
    if (current === graph.destination) break;
    for (const edge of neighbors.get(current) ?? []) {
      const candidate = distances.get(current) + edge.distance_km * 60 / edge.speed_kph;
      if (candidate >= (distances.get(edge.to) ?? Infinity)) continue;
      distances.set(edge.to, candidate);
      previous.set(edge.to, edge);
      frontier.add(edge.to);
    }
  }
  if (!previous.has(graph.destination)) return { reason: 'no open path through the simulated road network' };
  const path = [];
  for (let node = graph.destination; node !== graph.origin;) {
    const edge = previous.get(node);
    path.unshift(edge);
    node = edge.from;
  }
  return {
    path_segments: path.map(({ id }) => id),
    distance_km: Number(path.reduce((total, edge) => total + Number(edge.distance_km), 0).toFixed(2)),
    travel_minutes: Math.ceil(distances.get(graph.destination)),
    coordinates: [graph.origin, ...path.map(({ to }) => to)].map((id) => [Number(nodes.get(id).lat), Number(nodes.get(id).lng)]),
    optimized: true,
  };
}
