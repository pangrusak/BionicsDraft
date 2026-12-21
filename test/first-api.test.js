import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchFirstEventData } from '../src/first-api.js';

test('reports FIRST integration as unconfigured without credentials', async () => {
  const result = await fetchFirstEventData('2026orore', {});
  assert.equal(result.configured, false);
  assert.equal(result.available, false);
});

test('uses FIRST Basic auth and requests event teams and qualification matches', async () => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify({ sample: true }), { status: 200 });
  };
  try {
    const result = await fetchFirstEventData('2026orore', {
      FIRST_API_USERNAME: 'pangrusak',
      FIRST_API_TOKEN: 'test-token'
    });
    assert.equal(result.configured, true);
    assert.equal(result.available, true);
    assert.deepEqual(result.teams, { sample: true });
    assert.deepEqual(result.matches, { sample: true });
    assert.deepEqual(result.scores, { sample: true });
    assert.equal(calls.length, 4);
    assert.ok(calls.some((call) => call.url.includes('/2026/teams?eventCode=ORORE')));
    assert.ok(calls.some((call) => call.url.includes('/2026/matches/ORORE?tournamentLevel=Qualification')));
    assert.ok(calls.some((call) => call.url.includes('/2026/scores/ORORE/Qualification')));
    assert.ok(calls.some((call) => call.url.includes('/2026/rankings/ORORE')));
    const expected = 'Basic ' + Buffer.from('pangrusak:test-token').toString('base64');
    assert.ok(calls.every((call) => call.options.headers.Authorization === expected));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('keeps FIRST failures optional instead of failing the event load', async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('not found', { status: 404 });
  try {
    const result = await fetchFirstEventData('2026orore', {
      FIRST_API_USERNAME: 'pangrusak',
      FIRST_API_TOKEN: 'test-token'
    });
    assert.equal(result.configured, true);
    assert.equal(result.available, false);
    assert.equal(result.errors.length, 4);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
