import test from 'node:test';
import assert from 'node:assert/strict';
import { createGatewayServer } from './server.js';

async function withServer(options, run) {
  const server = createGatewayServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try {
    await run('http://127.0.0.1:' + address.port);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test('requires the gateway bearer token and only forwards approved API paths', async () => {
  let upstreamCalls = 0;
  await withServer({
    token: 'gateway-test-token',
    fetchImpl: async () => {
      upstreamCalls += 1;
      return new Response('{"ok":true}', { status: 200 });
    }
  }, async (base) => {
    const denied = await fetch(base + '/api/event/2026test');
    assert.equal(denied.status, 401);
    const rejected = await fetch(base + '/api/anything/arbitrary', {
      headers: { Authorization: 'Bearer gateway-test-token' }
    });
    assert.equal(rejected.status, 404);
    assert.equal(upstreamCalls, 0);
  });
});

test('forwards approved requests, API keys, and caches successful responses', async () => {
  const calls = [];
  await withServer({
    token: 'gateway-test-token',
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), headers: options.headers });
      return new Response('{"event":"2026test"}', { status: 200, headers: { 'content-type': 'application/json' } });
    }
  }, async (base) => {
    const headers = {
      Authorization: 'Bearer gateway-test-token',
      'X-API-Key': 'agame-key-test'
    };
    const first = await fetch(base + '/api/event/2026test', { headers });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('x-agame-gateway-cache'), 'MISS');
    assert.deepEqual(await first.json(), { event: '2026test' });
    const second = await fetch(base + '/api/event/2026test', { headers });
    assert.equal(second.headers.get('x-agame-gateway-cache'), 'HIT');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://frc.agameserver.org/api/event/2026test');
    assert.equal(calls[0].headers['X-API-Key'], 'agame-key-test');
  });
});

test('preserves a recognizable Cloudflare challenge response', async () => {
  await withServer({
    token: 'gateway-test-token',
    fetchImpl: async () => new Response('<html>challenge</html>', {
      status: 403,
      headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' }
    })
  }, async (base) => {
    const response = await fetch(base + '/api/event/2026blocked', {
      headers: { Authorization: 'Bearer gateway-test-token' }
    });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('cf-mitigated'), 'challenge');
    assert.equal((await response.json()).code, 'CLOUDFLARE_CHALLENGE');
  });
});

test('exposes a non-secret health endpoint', async () => {
  await withServer({ token: 'gateway-test-token' }, async (base) => {
    const response = await fetch(base + '/health');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, service: 'bionicsdraft-agame-gateway' });
  });
});
