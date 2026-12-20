import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/jev.js';

function responseRecorder() {
  return {
    code: null, headers: {}, body: null,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

const teams = [
  { team: 2471, total: 90, auto: 20, teleop: 55, endgame: 15, rank: 4 },
  { team: 1114, total: 100, auto: 30, teleop: 50, endgame: 20, rank: 1 },
  { team: 2974, total: 80, auto: 10, teleop: 50, endgame: 20, rank: 3 },
  { team: 4909, total: 70, auto: 15, teleop: 35, endgame: 20, rank: 6 }
];

test('returns a configuration error when the TypeSafe key is missing', async () => {
  const previous = process.env.TYPESAFE_API_KEY;
  delete process.env.TYPESAFE_API_KEY;
  const res = responseRecorder();
  await handler({ method: 'POST', body: { teams, anchorTeam: 2471 } }, res);
  assert.equal(res.code, 503);
  assert.match(res.body.error, /TYPESAFE_API_KEY/);
  if (previous !== undefined) process.env.TYPESAFE_API_KEY = previous;
});

test('rejects non-POST requests', async () => {
  const res = responseRecorder();
  await handler({ method: 'GET' }, res);
  assert.equal(res.code, 405);
  assert.equal(res.headers.Allow, 'POST');
});

test('returns the selected pair and only supplied Jev probabilities', async () => {
  const previousKey = process.env.TYPESAFE_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.TYPESAFE_API_KEY = 'test-key';
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.typesafe.ai/v1/systemone');
    assert.equal(options.headers.Authorization, 'Bearer test-key');
    const body = JSON.parse(options.body);
    assert.equal(body.questions.best_pair.type, 'choice');
    const keys = Object.keys(body.questions.best_pair.criteria);
    return new Response(JSON.stringify({
      model: 'jev-test',
      answers: { best_pair: { type: 'choice', choice: keys[0], confidence: 0.8, probabilities: { [keys[0]]: 0.8, [keys[1]]: null } } },
      usage: { input_tokens: 123 }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const res = responseRecorder();
    await handler({ method: 'POST', body: { teams, anchorTeam: 2471 } }, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.selectedPair.first.team, 1114);
    assert.equal(res.body.model, 'jev-test');
    assert.equal(res.body.rankedPairs.length, 1);
    assert.equal(res.body.rankedPairs[0].probability, 0.8);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previousKey;
  }
});

test('limits repeated Jev requests from the same client IP', async () => {
  const previousKey = process.env.TYPESAFE_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.TYPESAFE_API_KEY = 'test-key';
  globalThis.fetch = async (_url, options) => {
    const keys = Object.keys(JSON.parse(options.body).questions.best_pair.criteria);
    return new Response(JSON.stringify({
      model: 'jev-test',
      answers: { best_pair: { type: 'choice', choice: keys[0], confidence: 1, probabilities: { [keys[0]]: 1 } } }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    for (let i = 0; i < 12; i++) {
      const res = responseRecorder();
      await handler({ method: 'POST', headers: { 'x-forwarded-for': '203.0.113.77' }, body: { teams, anchorTeam: 2471 } }, res);
      assert.equal(res.code, 200);
    }
    const limited = responseRecorder();
    await handler({ method: 'POST', headers: { 'x-forwarded-for': '203.0.113.77' }, body: { teams, anchorTeam: 2471 } }, limited);
    assert.equal(limited.code, 429);
    assert.equal(limited.headers['Retry-After'], '60');
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previousKey;
  }
});
