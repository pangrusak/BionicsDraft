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

const teamEvents = [
  { team: 2471, year: 2026, team_name: 'Mean Machine', epa: { total_points: 90, breakdown: { total_points: 90, auto_points: 20, teleop_points: 55, endgame_points: 15, auto_fuel: 20, teleop_fuel: 55, endgame_fuel: 15 } }, record: { qual: { wins: 8, losses: 4, ties: 0, count: 12, winrate: 0.667, rps: 38, rps_per_match: 3.16, rank: 4, num_teams: 4 } } },
  { team: 1114, year: 2026, team_name: 'Partner A', epa: { total_points: 100, breakdown: { total_points: 100, auto_points: 30, teleop_points: 50, endgame_points: 20, auto_fuel: 30, teleop_fuel: 50, endgame_fuel: 20 } }, record: { qual: { wins: 10, losses: 2, ties: 0, count: 12, winrate: 0.833, rps: 45, rps_per_match: 3.75, rank: 1, num_teams: 4 } } },
  { team: 2974, year: 2026, team_name: 'Partner B', epa: { total_points: 80, breakdown: { total_points: 80, auto_points: 10, teleop_points: 50, endgame_points: 20, auto_fuel: 10, teleop_fuel: 50, endgame_fuel: 20 } }, record: { qual: { wins: 8, losses: 4, ties: 0, count: 12, winrate: 0.667, rps: 36, rps_per_match: 3, rank: 2, num_teams: 4 } } },
  { team: 4909, year: 2026, team_name: 'Partner C', epa: { total_points: 70, breakdown: { total_points: 70, auto_points: 15, teleop_points: 35, endgame_points: 20, auto_fuel: 15, teleop_fuel: 35, endgame_fuel: 20 } }, record: { qual: { wins: 6, losses: 6, ties: 0, count: 12, winrate: 0.5, rps: 30, rps_per_match: 2.5, rank: 3, num_teams: 4 } } }
];

const tbaTeams = teamEvents.map((team) => ({ key: 'frc' + team.team, nickname: team.team_name }));
const tbaMatches = [{
  comp_level: 'qm',
  alliances: {
    red: { team_keys: ['frc2471', 'frc1114', 'frc2974'], dq_team_keys: ['frc2471'], surrogate_team_keys: [] },
    blue: { team_keys: ['frc4909', 'frc1', 'frc2'], dq_team_keys: [], surrogate_team_keys: [] }
  }
}];

async function runHandler({ method = 'POST', body = { event: '2026orore', anchorTeam: 2471 }, ip = '203.0.113.81' } = {}) {
  const res = responseRecorder();
  await handler({ method, headers: { 'x-forwarded-for': ip }, body }, res);
  return res;
}

function installFetchMock() {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).includes('/team_events?')) {
      return new Response(JSON.stringify(teamEvents), { status: 200 });
    }
    if (String(url).includes('/matches?')) {
      return new Response(JSON.stringify([
        { comp_level: 'qm', pred: { red_score: 100, blue_score: 90 }, result: { red_score: 110, blue_score: 80 } }
      ]), { status: 200 });
    }
    if (String(url).endsWith('/teams/simple')) {
      return new Response(JSON.stringify(tbaTeams), { status: 200 });
    }
    if (String(url).endsWith('/matches/simple')) {
      return new Response(JSON.stringify(tbaMatches), { status: 200 });
    }
    if (String(url).includes('/rankings/')) {
      return new Response(JSON.stringify({ Rankings: [
        { teamNumber: 2471, rank: 2, record: { wins: 8, losses: 4, ties: 0 }, rankingPoints: 38 },
        { teamNumber: 1114, rank: 1, record: { wins: 10, losses: 2, ties: 0 }, rankingPoints: 45 },
        { teamNumber: 2974, rank: 3, record: { wins: 8, losses: 4, ties: 0 }, rankingPoints: 36 },
        { teamNumber: 4909, rank: 4, record: { wins: 6, losses: 6, ties: 0 }, rankingPoints: 30 }
      ] }), { status: 200 });
    }
    if (String(url) === 'https://api.typesafe.ai/v1/systemone') {
      const body = JSON.parse(options.body);
      const keys = Object.keys(body.questions.best_pair.criteria).filter((key) => key !== 'insufficient_evidence');
      const selected = keys[0];
      return new Response(JSON.stringify({
        model: 'jev-test',
        answers: {
          best_pair: { type: 'choice', choice: selected, confidence: 0.72, probabilities: Object.fromEntries(keys.map((key, index) => [key, index === 0 ? 0.72 : 0.28 / Math.max(1, keys.length - 1)])) },
          clear_best: { type: 'noul', noul: 0.65 },
          alliance_quality: { type: 'score', score: 3.2, confidence: 0.8 }
        },
        usage: { input_tokens: 123, output_tokens: 45 }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error('Unexpected URL: ' + url);
  };
  return { previousFetch, calls };
}

test('requires a configured TypeSafe key', async () => {
  const previous = process.env.TYPESAFE_API_KEY;
  const previousTba = process.env.TBA_AUTH_KEY;
  delete process.env.TYPESAFE_API_KEY;
  process.env.TBA_AUTH_KEY = 'tba-test';
  try {
    const res = await runHandler({ ip: '203.0.113.82' });
    assert.equal(res.code, 503);
    assert.match(res.body.error, /TYPESAFE_API_KEY/);
  } finally {
    if (previous === undefined) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previous;
    if (previousTba === undefined) delete process.env.TBA_AUTH_KEY;
    else process.env.TBA_AUTH_KEY = previousTba;
    if (previousFirstUsername === undefined) delete process.env.FIRST_API_USERNAME;
    else process.env.FIRST_API_USERNAME = previousFirstUsername;
    if (previousFirstToken === undefined) delete process.env.FIRST_API_TOKEN;
    else process.env.FIRST_API_TOKEN = previousFirstToken;
  }
});

test('rejects invalid methods and event keys', async () => {
  const previousKey = process.env.TYPESAFE_API_KEY;
  const previousTba = process.env.TBA_AUTH_KEY;
  process.env.TYPESAFE_API_KEY = 'test-key';
  process.env.TBA_AUTH_KEY = 'tba-test';
  try {
    const method = await runHandler({ method: 'GET', ip: '203.0.113.83' });
    assert.equal(method.code, 405);
    assert.equal(method.headers.Allow, 'POST');
    const event = await runHandler({ body: { event: 'not-an-event', anchorTeam: 2471 }, ip: '203.0.113.84' });
    assert.equal(event.code, 400);
  } finally {
    if (previousKey === undefined) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previousKey;
    if (previousTba === undefined) delete process.env.TBA_AUTH_KEY;
    else process.env.TBA_AUTH_KEY = previousTba;
  }
});

test('fetches authoritative event data and returns a Pareto-safe Jev recommendation', async () => {
  const previousKey = process.env.TYPESAFE_API_KEY;
  const previousTba = process.env.TBA_AUTH_KEY;
  const previousFirstUsername = process.env.FIRST_API_USERNAME;
  const previousFirstToken = process.env.FIRST_API_TOKEN;
  const { previousFetch, calls } = installFetchMock();
  process.env.TYPESAFE_API_KEY = 'test-key';
  process.env.TBA_AUTH_KEY = 'tba-test';
  process.env.FIRST_API_USERNAME = 'first-test';
  process.env.FIRST_API_TOKEN = 'first-token';
  try {
    const res = await runHandler({
      ip: '203.0.113.85',
      body: {
        event: '2026orore',
        anchorTeam: 2471,
        scoutingProfiles: [{
          team: 1114,
          objectiveMetricRecords: [
            { matchKey: 'qm1', numericValues: { autoHigh: 2 }, booleanValues: { autoTaxi: true }, textValues: { climb: 'L2' } },
            { matchKey: 'qm2', numericValues: { autoHigh: 4 }, booleanValues: { autoTaxi: false }, textValues: { climb: 'L3' } }
          ]
        }]
      }
    });
    assert.equal(res.code, 200);
    assert.equal(res.body.model, 'jev-test');
    assert.deepEqual(res.body.usage, { input_tokens: 123, output_tokens: 45, request_count: 1 });
    assert.equal(res.body.totalPairCount, 3);
    assert.equal(res.body.candidateCount, 2);
    assert.equal(res.body.dominatedPairCount, 1);
    assert.equal(res.body.selectionRounds, 1);
    assert.equal(res.body.selectedPair.first.team, 1114);
    assert.equal(res.body.selectedPair.second.team, 2974);
    assert.equal(res.body.clearBestProbability, 0.65);
    assert.equal(res.body.allianceQuality, 3.2);
    assert.equal(res.body.rankedPairs.length, 2);
    assert.equal(res.body.matchCalibration.sampleCount, 2);
    assert.ok(calls.some((call) => call.url.includes('/team_events?event=2026orore')));
    const jevCall = calls.find((call) => call.url === 'https://api.typesafe.ai/v1/systemone');
    const request = JSON.parse(jevCall.options.body);
    assert.equal(request.state.event, '2026orore');
    assert.equal(request.state.season, 2026);
    assert.ok(request.state.dataMethodology.dominanceDimensions.includes('auto_points'));
    assert.equal(request.state.teamProfiles.find((team) => team.team === 2471).epaBreakdown.auto_fuel, 20);
    assert.equal(request.state.teamProfiles.find((team) => team.team === 2471).matchStats.dqCount, 1);
    assert.equal(request.state.teamProfiles.find((team) => team.team === 2471).firstEvent.rank, 2);
    assert.equal(request.state.teamProfiles.find((team) => team.team === 2471).firstEvent.wins, 8);
    const scoutEvidence = request.state.scoutingEvidence.find((profile) => profile.team === 1114);
    assert.equal(scoutEvidence.objectiveMetrics.matchCount, 2);
    assert.equal(scoutEvidence.objectiveMetrics.numeric.autoHigh.mean, 3);
    const allianceScout = res.body.allianceAnalysis.scouting.find((profile) => profile.team === 1114);
    assert.equal(allianceScout.reliability.objectiveMetrics.boolean.autoTaxi.trueRate, 0.5);
    assert.ok(request.questions.best_pair.criteria.insufficient_evidence);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previousKey;
    if (previousTba === undefined) delete process.env.TBA_AUTH_KEY;
    else process.env.TBA_AUTH_KEY = previousTba;
  }
});
