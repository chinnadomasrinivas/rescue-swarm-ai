export const maxObservationAgeMs = 60 * 60 * 1000;

export function currentWeather(observation, now = Date.now()) {
  if (!observation?.observed_at) return null;
  const age = now - Date.parse(observation.observed_at);
  return Number.isFinite(age) && age >= -300000 && age <= maxObservationAgeMs ? observation : null;
}

export async function fetchOpenWeather(zone, { key, alertsEnabled = false, fetcher = fetch, now = new Date() }) {
  if (!key) throw new Error('OpenWeather is not configured.');
  const coordinates = new URLSearchParams({ lat: zone.latitude, lon: zone.longitude, units: 'metric', appid: key });
  async function get(path, params = coordinates) {
    const result = await fetcher('https://api.openweathermap.org/data/' + path + '?' + params, { signal: AbortSignal.timeout(8000) });
    if (!result.ok) throw new Error('OpenWeather responded with status ' + result.status + '.');
    return result.json();
  }
  const alertsRequest = alertsEnabled
    ? get('3.0/onecall', new URLSearchParams({ ...Object.fromEntries(coordinates), exclude: 'current,minutely,hourly,daily' }))
      .then((data) => (data.alerts ?? []).filter((alert) => typeof alert.event === 'string' && Number.isFinite(alert.end)
        && alert.end * 1000 > now.getTime())
        .map((alert) => ({ event: alert.event.slice(0, 160), sender: String(alert.sender_name ?? '').slice(0, 160),
          start: Number.isFinite(alert.start) ? new Date(alert.start * 1000).toISOString() : null,
          end: new Date(alert.end * 1000).toISOString() })).slice(0, 12))
      .catch(() => null) : Promise.resolve(null);
  const [reading, alerts] = await Promise.all([get('2.5/weather'), alertsRequest]);
  const temperature = reading.main?.temp;
  const wind = reading.wind?.speed;
  if (!Number.isFinite(temperature) || !Number.isFinite(wind) || wind < 0 || !Number.isFinite(reading.dt)) {
    throw new Error('OpenWeather observation is incomplete.');
  }
  const rainfall = reading.rain?.['1h'] ?? (reading.rain ? null : 0);
  if (rainfall !== null && (!Number.isFinite(rainfall) || rainfall < 0)) throw new Error('Invalid rainfall measurement.');
  const risk = wind >= 20 || (rainfall ?? 0) >= 30 ? 'severe' : wind >= 10 || (rainfall ?? 0) >= 10 ? 'elevated' : 'low';
  return {
    disaster_id: zone.id, temperature_c: temperature, rainfall_mm: rainfall, wind_mps: wind,
    description: String(reading.weather?.[0]?.description ?? 'Condition description unavailable').slice(0, 160),
    observed_at: new Date(reading.dt * 1000).toISOString(), fetched_at: now.toISOString(), alerts, risk, source: 'OpenWeather',
  };
}
