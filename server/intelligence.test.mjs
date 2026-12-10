import assert from 'node:assert/strict';
import test from 'node:test';
import { optimizeRoute } from '../shared/routing.mjs';
import { currentWeather, fetchOpenWeather } from './weather.mjs';

const road = {
  operational: true, max_water_cm: 40,
  road_graph: {
    origin: 'depot', destination: 'shelter',
    nodes: [{ id: 'depot', lat: 17.4, lng: 78.5 }, { id: 'high-road', lat: 17.42, lng: 78.53 }, { id: 'shelter', lat: 17.45, lng: 78.52 }],
    edges: [
      { id: 'direct', from: 'depot', to: 'shelter', distance_km: 3, speed_kph: 10, max_water_cm: 20 },
      { id: 'north-1', from: 'depot', to: 'high-road', distance_km: 2, speed_kph: 40, max_water_cm: 35 },
      { id: 'north-2', from: 'high-road', to: 'shelter', distance_km: 2, speed_kph: 40, max_water_cm: 35 },
    ],
  },
};

test('Dijkstra selects the fastest path and recalculates distance and time after closures', () => {
  const fastest = optimizeRoute(road, { water_cm: 12, blocked_segments: [] });
  assert.deepEqual(fastest.path_segments, ['north-1', 'north-2']);
  assert.equal(fastest.travel_minutes, 6);
  assert.equal(fastest.distance_km, 4);
  assert.equal(fastest.coordinates.length, 3);
  const detour = optimizeRoute(road, { water_cm: 12, blocked_segments: [' NORTH-2 '] });
  assert.deepEqual(detour.path_segments, ['direct']);
  assert.equal(detour.travel_minutes, 18);
  assert.equal(detour.distance_km, 3);
  assert.ok(optimizeRoute(road, { water_cm: 21, blocked_segments: ['north-2'] }).reason);
  assert.ok(optimizeRoute(road, null).reason);
});

test('OpenWeather normalizes metric readings and alerts and keeps source timestamps', async () => {
  const now = new Date('2026-12-10T03:30:00Z');
  const dt = now.getTime() / 1000 - 60;
  const zone = { id: 'amberpet', latitude: 17.397, longitude: 78.516 };
  const fetcher = async (url) => {
    const endpoint = new URL(url);
    assert.equal(endpoint.searchParams.get('units'), 'metric');
    assert.equal(endpoint.searchParams.get('lat'), '17.397');
    return new Response(JSON.stringify(endpoint.pathname.endsWith('onecall')
      ? { alerts: [{ event: 'Heavy rain', sender_name: 'Test agency', start: dt, end: dt + 800 }] }
      : { dt, main: { temp: 25 }, wind: { speed: 22 }, rain: { '1h': 15 }, weather: [{ description: 'rain' }] }));
  };
  const weather = await fetchOpenWeather(zone, { key: 'test', alertsEnabled: true, fetcher, now });
  assert.deepEqual([weather.temperature_c, weather.wind_mps, weather.rainfall_mm, weather.risk, weather.source], [25, 22, 15, 'severe', 'OpenWeather']);
  assert.equal(weather.alerts[0].event, 'Heavy rain');
  assert.equal(weather.fetched_at, now.toISOString());
  assert.equal(currentWeather(weather, now.getTime()), weather);
  assert.equal(currentWeather(weather, now.getTime() + 3600000), null);
});

test('alerts failure is independent of current weather; upstream failures are sanitized', async () => {
  const now = new Date('2026-12-10T03:30:00Z');
  const zone = { id: 'test', latitude: 17, longitude: 78 };
  const fetcher = async (url) => url.includes('onecall') ? new Response('alerts unavailable', { status: 401 })
    : new Response(JSON.stringify({ dt: now.getTime() / 1000, main: { temp: 26 }, wind: { speed: 4 } }));
  const weather = await fetchOpenWeather(zone, { key: 'private-test-key', alertsEnabled: true, fetcher, now });
  assert.equal(weather.alerts, null);
  assert.equal(weather.risk, 'low');
  await assert.rejects(
    fetchOpenWeather(zone, { key: 'private-test-key', fetcher: async () => new Response('quota', { status: 429 }) }),
    { message: 'OpenWeather responded with status 429.' },
  );
});
