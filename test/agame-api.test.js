import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAgameEventData, fetchAgameTeamContext, fetchAgameSeasonData } from '../src/agame-api.js';

test('fetches the event analytics, rankings, schedule, alliance, and prediction endpoints', async () => {
  const previous = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify({ event: '2026orore', value: 12 }), { status: 200 });
  };
  try {
    const result = await fetchAgameEventData('2026orore', 'agame-test-key');
    assert.equal(result.available, true);
    assert.equal(result.availableCount, 15);
    assert.equal(result.endpointCount, 15);
    assert.equal(calls.length, 15);
    assert.ok(calls.every((call) => call.options.headers['X-API-Key'] === 'agame-test-key'));
    for (const endpoint of ['teams', 'matches', 'rankings', 'details', 'alliances', 'insights', 'schedule_strength', 'chaos', 'upsets', 'webcasts/live', 'live', 'schedule']) {
      assert.ok(calls.some((call) => call.url.endsWith('/event/2026orore/' + endpoint)));
    }
    assert.ok(calls.some((call) => call.url.endsWith('/predict/event/2026orore')));
  } finally {
    globalThis.fetch = previous;
  }
});

test('isolates unavailable AGame endpoints', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).endsWith('/chaos')
    ? new Response('upstream unavailable', { status: 503 })
    : new Response(JSON.stringify({ ok: true }), { status: 200 });
  try {
    const result = await fetchAgameEventData('2026test', '');
    assert.equal(result.available, true);
    assert.equal(result.configured, false);
    assert.equal(result.availableCount, 14);
    assert.equal(result.endpoints.chaos.available, false);
    assert.match(result.endpoints.chaos.error, /503/);
  } finally {
    globalThis.fetch = previous;
  }
});

test('loads selected alliance team season summaries and pairwise comparisons', async () => {
  const previous = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  try {
    const result = await fetchAgameTeamContext([4909, 2471, 1425, 1425], 2026, 'key');
    assert.deepEqual(Object.keys(result.teams).sort(), ['1425', '2471', '4909']);
    assert.equal(Object.keys(result.comparisons).length, 3);
    assert.equal(calls.length, 30);
    assert.ok(calls.every((call) => call.options.headers['X-API-Key'] === 'key'));
  } finally {
    globalThis.fetch = previous;
  }
});

test('loads AGame season intelligence and regional pool data', async () => {
  const previous = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  try {
    const result = await fetchAgameSeasonData(2026, 'season-key');
    assert.equal(result.availableCount, 7);
    assert.equal(result.endpointCount, 7);
    assert.ok(calls.some((url) => url.endsWith('/insights/season/2026/weekly')));
    assert.ok(calls.some((url) => url.endsWith('/insights/season/2026/alliances')));
    assert.ok(calls.some((url) => url.endsWith('/insights/top_teams_copr/2026')));
  } finally {
    globalThis.fetch = previous;
  }
});
