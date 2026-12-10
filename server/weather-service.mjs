import { createServer } from 'node:http';
import { createClient } from '@supabase/supabase-js';
import { fetchOpenWeather } from './weather.mjs';
import { unwrap } from './repository.mjs';

const { SUPABASE_URL, SUPABASE_SECRET_KEY, OPENWEATHER_API_KEY, OPENWEATHER_ONE_CALL_ALERTS } = process.env;
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY?.startsWith('sb_secret_')) throw new Error('Set the server Supabase URL and secret key.');
const db = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(10000) }) },
});

let refreshInFlight;
let lastAttempt = 0;
const minimumRefreshMs = 5 * 60 * 1000;

function refreshWeather() {
  if (refreshInFlight) return refreshInFlight;
  if (!OPENWEATHER_API_KEY || Date.now() - lastAttempt < minimumRefreshMs) return Promise.resolve({ refreshed: 0, unavailable: 0, skipped: true });
  lastAttempt = Date.now();
  refreshInFlight = (async () => {
    const counts = { refreshed: 0, unavailable: 0, skipped: false };
    for (let offset = 0; ; offset += 100) {
      const zones = await unwrap(db.from('disasters').select('id,latitude,longitude').eq('active', true).is('simulation_id', null).order('id').range(offset, offset + 99));
      for (let start = 0; start < zones.length; start += 4) {
        const outcomes = await Promise.allSettled(zones.slice(start, start + 4).map(async (zone) => {
          const reading = await fetchOpenWeather(zone, { key: OPENWEATHER_API_KEY, alertsEnabled: OPENWEATHER_ONE_CALL_ALERTS === 'true' });
          await unwrap(db.from('weather_observations').upsert(reading, { onConflict: 'disaster_id' }));
        }));
        for (const outcome of outcomes) counts[outcome.status === 'fulfilled' ? 'refreshed' : 'unavailable']++;
      }
      if (zones.length < 100) return counts;
    }
  })().finally(() => { refreshInFlight = undefined; });
  return refreshInFlight;
}

function reply(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

const service = createServer(async (request, response) => {
  if (request.method === 'GET' && request.url === '/healthz') return reply(response, 200, { status: 'ok' });
  if (request.url !== '/api/weather') return reply(response, 404, { error: 'Not found.' });
  if (!['GET', 'POST'].includes(request.method)) return reply(response, 405, { error: 'Use GET or POST.' });
  const token = request.headers.authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return reply(response, 401, { error: 'Sign in to access weather observations.' });
  try {
    const { data, error } = await db.auth.getUser(token);
    if (error) {
      if (!error.status || error.status >= 500) return reply(response, 503, { error: 'Session verification is temporarily unavailable.' });
      return reply(response, 401, { error: 'Invalid session.' });
    }
    const role = data.user?.app_metadata.rescueswarm_role;
    if (role !== 'admin' && role !== 'operator') return reply(response, 403, { error: 'Workspace access required.' });
    if (request.method === 'POST') {
      if (!OPENWEATHER_API_KEY) return reply(response, 503, { error: 'OpenWeather is not configured on the server.' });
      return reply(response, 200, await refreshWeather());
    }
    const observations = await unwrap(db.from('weather_observations').select('*'));
    return reply(response, 200, { observations });
  } catch {
    return reply(response, 503, { error: 'Weather service is temporarily unavailable.' });
  }
});

const scheduledRefresh = () => {
  void refreshWeather().then((result) => {
    if (result.unavailable) console.warn(`Weather unavailable for ${result.unavailable} zone(s); retained prior observations.`);
  }).catch(() => console.warn('Weather refresh could not reach Supabase.'));
};
const timer = setInterval(scheduledRefresh, minimumRefreshMs);
service.listen(Number(process.env.WEATHER_PORT || process.env.PORT || 8788), process.env.WEATHER_HOST || '127.0.0.1', () => {
  console.info('Weather service is ready.');
  scheduledRefresh();
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  clearInterval(timer);
  service.close();
});
