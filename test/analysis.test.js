import test from "node:test";
import assert from "node:assert/strict";
import { analyzeAlliance } from "../src/analysis.js";

const teams = [
  { team: 1, name: "Anchor", auto: 20, teleop: 50, endgame: 10, total: 80, epaStats: { mean: 80, sd: 8 }, matchStats: { dqCount: 0 } },
  { team: 2, name: "Auto", auto: 40, teleop: 20, endgame: 10, total: 70, epaStats: { mean: 70, sd: 14 }, matchStats: { dqCount: 1 } },
  { team: 3, name: "Endgame", auto: 10, teleop: 20, endgame: 40, total: 70, epaStats: { mean: 70, sd: 7 }, matchStats: { dqCount: 0 } },
  { team: 4, name: "Opponent", auto: 30, teleop: 40, endgame: 20, total: 90 }
];

test("builds phase role profiles and reliability evidence without treating missing reports as failures", () => {
  const result = analyzeAlliance({
    teams, anchorTeam: 1, partnerTeams: [2, 3],
    scoutingProfiles: [{ team: 2, observedMatchCount: 2, pitReportCount: 1, observations: [], pitNotes: [] }]
  });
  assert.equal(result.roles.length, 3);
  const reliability = result.scouting.find((item) => item.team === 2).reliability;
  assert.equal(reliability.positiveSignals, 0);
  assert.equal(reliability.negativeSignals, 0);
  assert.match(reliability.assessment, /insufficient/);
  assert.equal(reliability.epaCoefficientOfVariation, 0.2);
});

test("flags positive and negative scout reports for the same match", () => {
  const result = analyzeAlliance({
    teams, anchorTeam: 1, partnerTeams: [2, 3],
    scoutingProfiles: [{
      team: 2, observedMatchCount: 2, pitReportCount: 0,
      observations: [
        { matchKey: "qm1", notes: "Reliable intake and quick cycles" },
        { matchKey: "qm1", notes: "Intake broke and missed cycles" }
      ]
    }]
  });
  assert.equal(result.disagreementCount, 1);
  assert.equal(result.disagreements[0].team, 2);
  assert.equal(result.disagreements[0].matchKey, "qm1");
});


test("does not classify explicitly negated issue phrases as negative evidence", () => {
  const result = analyzeAlliance({
    teams, anchorTeam: 1, partnerTeams: [2, 3],
    scoutingProfiles: [{
      team: 2, observedMatchCount: 2, pitReportCount: 0,
      observations: [
        { matchKey: "qm1", notes: "No issues and no failures." },
        { matchKey: "qm2", notes: "The intake did not fail and was never broken." }
      ]
    }]
  });
  const evidence = result.scouting.find((item) => item.team === 2).reliability;
  assert.equal(evidence.positiveSignals, 1);
  assert.equal(evidence.negativeSignals, 0);
  assert.equal(evidence.ambiguousSignals, 0);
});

test("generates a strategy brief for the next unplayed anchor qualification match", () => {
  const result = analyzeAlliance({
    teams, anchorTeam: 1, partnerTeams: [2, 3],
    matches: [{
      key: "2026test_qm4", comp_level: "qm", match_number: 4,
      alliances: {
        red: { team_keys: ["frc1", "frc2", "frc3"], score: -1 },
        blue: { team_keys: ["frc4", "frc5", "frc6"], score: -1 }
      }
    }]
  });
  assert.equal(result.strategy.available, true);
  assert.equal(result.strategy.matchKey, "2026test_qm4");
  assert.equal(result.strategy.alliance, "red");
  assert.ok(result.strategy.priorities.length >= 3);
  assert.equal(result.strategy.phaseComparisons.length, 3);
  assert.ok(result.strategy.rankingPointContext);
  assert.equal(result.strategy.strongestOpponent.team, 4);
});

test("summarizes per-team objective metric averages, spread, and boolean rates", () => {
  const result = analyzeAlliance({
    teams, anchorTeam: 1, partnerTeams: [2, 3],
    scoutingProfiles: [{
      team: 2, observedMatchCount: 0, pitReportCount: 0,
      observations: [], pitNotes: [],
      objectiveMetricRecords: [
        { matchKey: "qm1", numericValues: { autoHigh: 2 }, booleanValues: { autoTaxi: true }, textValues: { teleopClimb: "L2" } },
        { matchKey: "qm2", numericValues: { autoHigh: 4 }, booleanValues: { autoTaxi: false }, textValues: { teleopClimb: "L3" } }
      ]
    }]
  });
  const evidence = result.scouting.find((item) => item.team === 2).reliability;
  assert.equal(evidence.distinctObservedMatches, 2);
  assert.equal(evidence.objectiveMetrics.numeric.autoHigh.mean, 3);
  assert.equal(evidence.objectiveMetrics.numeric.autoHigh.standardDeviation, 1.41);
  assert.equal(evidence.objectiveMetrics.boolean.autoTaxi.trueRate, 0.5);
  assert.deepEqual(evidence.objectiveMetrics.categorical.teleopClimb, { L2: 1, L3: 1 });
});
