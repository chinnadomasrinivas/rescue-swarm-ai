import assert from 'node:assert/strict';
import test from 'node:test';
import { proxyWeather } from '../api/weather.js';
import { createModel } from './model.mjs';

test('the Vercel weather proxy validates requests and forwards only to its configured HTTPS endpoint', async () => {
  const url = 'https://app.example.test/api/weather';
  const missing = await proxyWeather(new Request(url), 'https://weather.example.test');
  assert.equal(missing.status, 401);
  const request = new Request(url, { method: 'POST', headers: { Authorization: 'Bearer fixture-token' } });
  const unsafe = await proxyWeather(request, 'https://weather.example.test/unexpected');
  assert.equal(unsafe.status, 503);
  const result = await proxyWeather(request, 'https://weather.example.test', async (target, options) => {
    assert.equal(target.href, 'https://weather.example.test/api/weather');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer fixture-token');
    assert.equal(options.method, 'POST');
    return Response.json({ refreshed: 3 });
  });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await result.json(), { refreshed: 3 });
  assert.equal((await proxyWeather(request, 'https://weather.example.test', async () => new Response('<html>'))).status, 502);
  assert.equal((await proxyWeather(request, 'https://weather.example.test', async () => { throw new Error('timeout'); })).status, 503);
  assert.equal((await proxyWeather(new Request(url, { method: 'DELETE' }), 'https://weather.example.test')).status, 405);
});

test('the Google Gen AI SDK sends structured output under server-side authentication and handles quota', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const request = new Request(input, options);
    assert.match(request.url, /^https:\/\/generativelanguage\.googleapis\.com\//);
    assert.equal(request.headers.get('x-goog-api-key'), 'fixture-gemini-key');
    const data = await request.json();
    assert.equal(data.generationConfig.responseMimeType, 'application/json');
    assert.equal(data.generationConfig.responseJsonSchema.type, 'object');
    assert.ok(data.contents[0].parts[0].text.includes('simulated'));
    calls++;
    if (calls > 1) return Response.json({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota' } }, { status: 429 });
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: '{"risk":"low"}' }] }, finishReason: 'STOP' }] });
  });
  const generate = createModel({ apiKey: 'fixture-gemini-key' });
  const args = ['Classify risk', { source: 'simulated' }, { type: 'object', properties: { risk: { type: 'string' } } }];
  assert.deepEqual(await generate(...args), { risk: 'low' });
  await assert.rejects(generate(...args), (cause) => Number(cause.status) === 429);
  const afterQuota = calls;
  await assert.rejects(generate(...args), /cooldown/);
  assert.equal(calls, afterQuota);
});
