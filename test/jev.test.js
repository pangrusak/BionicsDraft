import test from 'node:test';
import assert from 'node:assert/strict';
import { buildJevRequest } from '../src/jev.js';

const makeTeam = (team, total, auto, teleop, endgame, rank) => ({
  team, name: `Team ${team}`, total, auto, teleop, endgame, rank, record: '3-1-0'
});

test('builds pair choices from leaders across every performance dimension', () => {
  const teams = [
    makeTeam(1, 100, 10, 80, 10, 8), makeTeam(2, 90, 90, 0, 0, 7),
    makeTeam(3, 80, 0, 80, 0, 6), makeTeam(4, 70, 0, 0, 70, 5),
    makeTeam(5, 60, 20, 20, 20, 1), makeTeam(6, 50, 30, 30, 30, 2),
    makeTeam(7, 40, 40, 40, 40, 3), makeTeam(8, 30, 50, 50, 50, 4),
    makeTeam(9, 20, 60, 60, 60, 9)
  ];
  const result = buildJevRequest(teams, 1);
  const candidateTeams = new Set(result.candidatePairs.flatMap(pair => [pair.first.team, pair.second.team]));
  assert.ok(candidateTeams.has(2));
  assert.ok(candidateTeams.has(3));
  assert.ok(candidateTeams.has(4));
  assert.ok(candidateTeams.has(5));
  assert.equal(candidateTeams.has(1), false);
  assert.equal(result.questions.best_pair.type, 'choice');
  assert.ok(Object.keys(result.questions.best_pair.criteria).length > 0);
});

test('keeps the Choice option count at or below 255', () => {
  const teams = Array.from({ length: 60 }, (_, i) => makeTeam(i + 1, 100 - i, i, 60 - i, i / 2, i + 1));
  const result = buildJevRequest(teams, 60);
  assert.ok(Object.keys(result.questions.best_pair.criteria).length <= 255);
  assert.equal(result.candidatePairs.length, Object.keys(result.questions.best_pair.criteria).length);
});

test('rejects an anchor that is not in the event', () => {
  assert.throws(() => buildJevRequest([makeTeam(1, 10, 2, 3, 5, 1)], 2471), /Anchor team 2471 was not found/);
});

test('rejects events with fewer than two eligible partners', () => {
  assert.throws(() => buildJevRequest([makeTeam(1, 10, 2, 3, 5, 1), makeTeam(2, 9, 1, 3, 5, 2)], 1), /at least two eligible partner teams/);
});

test('includes event record alongside the EPA dimensions in candidate evidence', () => {
  const teams = [
    { team: 1, total: 10, auto: 2, teleop: 5, endgame: 3, rank: 2, record: '2-1-0' },
    { team: 2, total: 9, auto: 3, teleop: 4, endgame: 2, rank: 1, record: '3-0-0' },
    { team: 3, total: 8, auto: 2, teleop: 4, endgame: 2, rank: 3, record: '1-2-0' }
  ];
  const result = buildJevRequest(teams, 1);
  const criteria = Object.values(result.questions.best_pair.criteria).join(' ');
  assert.match(criteria, /3-0-0/);
  assert.match(criteria, /1-2-0/);
});
