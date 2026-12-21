import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAgameEventData } from '../src/agame-api.js';

test('fetches AGame event insights, schedule strength, chaos, and upsets with API key', async () => {
  const previous = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify({ event: '2026orore', value: 12 }), { status: 200 });
  };
  try {
    const result = await fetchAgameEventData('2026orore', 'agame-test-key');
    assert.equal(result.available, true);
    assert.equal(result.availableCount, 4);
    assert.equal(result.endpointCount, 4);
    assert.equal(calls.length, 4);
    assert.ok(calls.every((call) => call.options.headers['X-API-Key'] === 'agame-test-key'));
    assert.ok(calls.some((call) => call.url.endsWith('/event/2026orore/insights')));
    assert.ok(calls.some((call) => call.url.endsWith('/event/2026orore/schedule_strength')));
    assert.ok(calls.some((call) => call.url.endsWith('/event/2026orore/chaos')));
    assert.ok(calls.some((call) => call.url.endsWith('/event/2026orore/upsets')));
  } finally {
    globalThis.fetch = previous;
  }
});

test('keeps AGame endpoint failures isolated instead of failing the whole event', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).endsWith('/chaos')
    ? new Response('upstream unavailable', { status: 503 })
    : new Response(JSON.stringify({ ok: true }), { status: 200 });
  try {
    const result = await fetchAgameEventData('2026orore', '');
    assert.equal(result.available, true);
    assert.equal(result.configured, false);
    assert.equal(result.availableCount, 3);
    assert.equal(result.endpoints.chaos.available, false);
    assert.match(result.endpoints.chaos.error, /503/);
  } finally {
    globalThis.fetch = previous;
  }
});
