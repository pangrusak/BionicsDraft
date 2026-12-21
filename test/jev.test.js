import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChoiceQuestion,
  buildFinalJevQuestions,
  buildJevRequest,
  normalizeEventTeams,
  summarizeMatchCalibration
} from '../src/jev.js';

function makeTeam(team, total, auto, teleop, endgame) {
  return { team, name: 'Team ' + team, total, auto, teleop, endgame };
}

test('enumerates every partner pair and removes only strictly dominated pairs', () => {
  const teams = [
    makeTeam(1, 100, 30, 50, 20),
    makeTeam(2, 10, 2, 5, 3),
    makeTeam(3, 20, 4, 10, 6),
    makeTeam(4, 40, 10, 20, 10)
  ];
  const result = buildJevRequest(teams, 1);
  assert.equal(result.allPairCount, 3);
  assert.equal(result.dominatedPairCount, 2);
  assert.equal(result.candidatePairs.length, 1);
  assert.equal(result.candidatePairs[0].key, 'team_3_4');
});

test('keeps trade-off candidates instead of collapsing to total EPA alone', () => {
  const teams = [
    makeTeam(1, 100, 30, 50, 20),
    makeTeam(2, 100, 50, 20, 30),
    makeTeam(3, 100, 20, 60, 20),
    makeTeam(4, 100, 30, 30, 40)
  ];
  const result = buildJevRequest(teams, 1);
  assert.ok(result.candidatePairs.length > 1);
  assert.ok(result.dominanceDimensions.includes('total'));
  assert.ok(result.dominanceDimensions.includes('auto'));
});

test('normalizes game-specific EPA, qualification records, and TBA DQ observations', () => {
  const teamEvents = [{
    team: 2471, year: 2026, team_name: 'Mean Machine',
    epa: {
      total_points: 131.87,
      breakdown: {
        total_points: 131.87, auto_points: 41.23, teleop_points: 70.87,
        endgame_points: 19.76, auto_fuel: 41.35, auto_tower: -0.12
      },
      stats: { start: 85.21, pre_elim: 129.35, mean: 116.65, max: 135.62 }
    },
    record: {
      qual: { wins: 8, losses: 4, ties: 0, count: 12, winrate: 0.6667, rps: 38, rps_per_match: 3.1667, rank: 8, num_teams: 35 },
      elim: { wins: 3, losses: 2, ties: 0, count: 5, alliance: 'Alliance 2', is_captain: false },
      total: { wins: 11, losses: 6, ties: 0, count: 17, winrate: 0.6471 }
    }
  }];
  const tbaTeams = [{ key: 'frc2471', nickname: 'Team Mean Machine' }];
  const tbaMatches = [{
    comp_level: 'qm',
    alliances: {
      red: { team_keys: ['frc2471', 'frc1114', 'frc2974'], dq_team_keys: ['frc2471'], surrogate_team_keys: [] },
      blue: { team_keys: ['frc4909', 'frc1', 'frc2'], dq_team_keys: [], surrogate_team_keys: [] }
    }
  }];
  const [team] = normalizeEventTeams(teamEvents, tbaTeams, tbaMatches);
  assert.equal(team.name, 'Mean Machine');
  assert.equal(team.year, 2026);
  assert.equal(team.epaBreakdown.auto_fuel, 41.35);
  assert.equal(team.qualRecord.rpsPerMatch, 3.1667);
  assert.equal(team.elimRecord.alliance, 'Alliance 2');
  assert.deepEqual(team.matchStats, { qualMatches: 1, dqCount: 1, surrogateCount: 0 });
});

test('adds official FIRST event rank and record as separate team evidence', () => {
  const teamEvents = [{
    team: 2471, year: 2026, team_name: 'Mean Machine',
    epa: { total_points: 100, breakdown: { total_points: 100, auto_points: 30, teleop_points: 50, endgame_points: 20 } },
    record: { qual: { wins: 8, losses: 4, ties: 0, rank: 3 } }
  }];
  const [team] = normalizeEventTeams(teamEvents, [], [], {
    Rankings: [{ teamNumber: 2471, rank: 2, record: { wins: 9, losses: 3, ties: 0 }, rankingPoints: 37 }]
  });
  assert.deepEqual(team.firstEvent, {
    rank: 2, wins: 9, losses: 3, ties: 0, rankingPoints: 37, matchesPlayed: null
  });
  const request = buildJevRequest([
    { ...team, total: 100, auto: 30, teleop: 50, endgame: 20 },
    makeTeam(2, 90, 20, 50, 20),
    makeTeam(3, 80, 20, 40, 20)
  ], 2471);
  assert.equal(request.state.teamProfiles.find((item) => item.team === 2471).firstEvent.rank, 2);
  assert.match(request.state.dataMethodology.source, /official FIRST event rankings/);
});

test('calibrates Statbotics predictions against completed qualification alliance scores only', () => {
  const result = summarizeMatchCalibration([
    { comp_level: 'qm', pred: { red_score: 100, blue_score: 90 }, result: { red_score: 110, blue_score: 80 } },
    { comp_level: 'sf', pred: { red_score: 100, blue_score: 90 }, result: { red_score: 1000, blue_score: 0 } }
  ]);
  assert.equal(result.sampleCount, 2);
  assert.equal(result.meanError, 0);
  assert.equal(result.meanAbsoluteError, 10);
  assert.equal(result.rootMeanSquareError, 10);
});

test('builds typed Jev choice, clarity, and alliance-quality questions', () => {
  const teams = [
    makeTeam(1, 100, 30, 50, 20),
    makeTeam(2, 100, 50, 20, 30),
    makeTeam(3, 100, 20, 60, 20),
    makeTeam(4, 100, 30, 30, 40)
  ];
  const request = buildJevRequest(teams, 1);
  const questions = buildFinalJevQuestions(request.candidatePairs);
  assert.equal(questions.best_pair.type, 'choice');
  assert.ok(questions.best_pair.criteria.insufficient_evidence);
  assert.equal(questions.clear_best.type, 'noul');
  assert.equal(questions.alliance_quality.type, 'score');
  assert.ok(Object.keys(buildChoiceQuestion(request.candidatePairs).criteria).length > 0);
});

test('rejects missing anchor and insufficient partner teams', () => {
  assert.throws(() => buildJevRequest([makeTeam(1, 10, 2, 3, 5)], 2471), /Anchor team 2471 was not found/);
  assert.throws(() => buildJevRequest([makeTeam(1, 10, 2, 3, 5), makeTeam(2, 9, 1, 3, 5)], 1), /at least two eligible partner teams/);
});

test('rejects the 997 + 1425 pair when another pair beats it in every headline EPA phase', () => {
  const team = (number, total, auto, teleop, endgame, autoTower) => ({
    team: number,
    name: 'Team ' + number,
    total, auto, teleop, endgame,
    epaBreakdown: {
      total_points: total, auto_points: auto, teleop_points: teleop,
      endgame_points: endgame, auto_tower: autoTower
    }
  });
  const teams = [
    team(2471, 131.87, 41.23, 70.87, 19.76, -0.12),
    team(997, 103.54, 11.68, 57.79, 34.07, 0.98),
    team(1425, 157.54, 41.91, 86.79, 28.84, 0.29),
    team(1540, 193.11, 37.33, 109.03, 46.76, -0.17)
  ];
  const result = buildJevRequest(teams, 2471);
  const keys = result.candidatePairs.map(pair => pair.key);
  assert.equal(result.allPairCount, 3);
  assert.ok(!keys.includes('team_997_1425'));
  assert.ok(keys.includes('team_997_1540'));
  assert.ok(keys.includes('team_1425_1540'));
});

test('includes imported Bionic Scouting evidence without changing EPA dominance', () => {
  const teams = [
    makeTeam(1, 100, 30, 50, 20),
    makeTeam(2, 100, 50, 20, 30),
    makeTeam(3, 100, 20, 60, 20),
    makeTeam(4, 100, 30, 30, 40)
  ];
  const scoutingProfiles = [{
    team: 2,
    subjectiveObservationCount: 3,
    observedMatchCount: 3,
    observations: [{ matchKey: 'qm1', matchForKey: 'qm2', notes: 'Quick cycles' }],
    pitReportCount: 1,
    pitNotes: ['Low center of gravity']
  }];
  const result = buildJevRequest(teams, 1, { eventKey: '2026test', scoutingProfiles });
  assert.deepEqual(result.state.scoutingEvidence, scoutingProfiles);
  assert.ok(result.candidatePairs.length > 0);
});
