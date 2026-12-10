export async function proxyWeather(request, origin, fetcher = fetch) {
  const json = (status, body, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
  if (!['GET', 'POST'].includes(request.method)) return json(405, { error: 'Use GET or POST.' }, { Allow: 'GET, POST' });
  const authorization = request.headers.get('authorization');
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) return json(401, { error: 'Sign in to access weather observations.' });

  let upstream;
  try {
    const configured = new URL(origin);
    if (configured.protocol !== 'https:' || configured.username || configured.password
      || configured.search || configured.hash || configured.pathname !== '/') throw new Error('Invalid origin');
    upstream = new URL('/api/weather', configured.origin);
  } catch {
    return json(503, { error: 'The weather service is not configured.' });
  }

  try {
    const result = await fetcher(upstream, {
      method: request.method,
      headers: { Authorization: authorization, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    if (!result.headers.get('content-type')?.includes('application/json') || ![200, 401, 403, 429, 503].includes(result.status)) {
      return json(502, { error: 'Unexpected response from the weather service.' });
    }
    return json(result.status, await result.json());
  } catch {
    return json(503, { error: 'Weather service is temporarily unavailable.' });
  }
}

export default {
  fetch(request) {
    return proxyWeather(request, process.env.WEATHER_SERVICE_ORIGIN);
  },
};
