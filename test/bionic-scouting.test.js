import test from "node:test";
import assert from "node:assert/strict";
import { normalizeBionicScoutingExports, parseExport } from "../src/bionic-scouting.js";

test("parses Bionic Scouting subjective CSV and quoted notes", () => {
  const parsed = parseExport('eventKey,matchKey,matchForKey,teamNumber,notes,facts\n2026mawne,qm1,qm2,2471,"Fast cycles, but missed two shots","[{""name"":""auto"",""notes"":""taxied""}]"', "match_subjective-2026mawne.csv");
  const result = normalizeBionicScoutingExports([parsed], "2026mawne");
  assert.equal(result.stats.subjectiveRecords, 1);
  assert.equal(result.profiles[0].team, 2471);
  assert.equal(result.profiles[0].observations[0].notes, "Fast cycles, but missed two shots");
  assert.equal(result.profiles[0].observations[0].facts[0].name, "auto");
});

test("imports pit JSON and excludes records from other events", () => {
  const parsed = parseExport(JSON.stringify([
    { eventKey: "2026mawne", teamNumber: 1540, nickname: "Flaming Chickens", notes: "Consistent intake" },
    { eventKey: "2026other", teamNumber: 9999, notes: "Different event" }
  ]), "pit_scouting-2026mawne.json");
  const result = normalizeBionicScoutingExports([parsed], "2026mawne");
  assert.equal(result.profiles.length, 1);
  assert.equal(result.profiles[0].team, 1540);
  assert.equal(result.profiles[0].pitNotes[0], "Consistent intake");
  assert.equal(result.stats.skippedOtherEvent, 1);
});

test("does not invent observations or count missing reports as failures", () => {
  const result = normalizeBionicScoutingExports([
    { collection: "match_subjective", records: [{ eventKey: "2026mawne", teamNumber: 1, matchKey: "qm1", matchForKey: "qm2", notes: "" }] }
  ], "2026mawne");
  assert.equal(result.profiles[0].subjectiveObservationCount, 1);
  assert.equal(result.profiles[0].observedMatchCount, 1);
  assert.deepEqual(result.profiles[0].observations, []);
});

test("imports submitted objective match metrics and skips draft records", () => {
  const parsed = parseExport(
    "eventKey,matchKey,teamNumber,scoutName,submitted,autoHigh,autoLow,autoTaxi,teleopHighGoal,teleopClimb\n" +
    "2026mawne,qm1,2471,Scout A,true,3,1,true,8,L3\n" +
    "2026mawne,qm2,2471,Scout B,true,5,0,false,10,L2\n" +
    "2026mawne,qm3,2471,Scout C,false,99,99,true,99,L4\n" +
    "2026other,qm4,2471,Scout D,true,100,100,true,100,L4",
    "match_metrics-2026mawne.csv"
  );
  assert.equal(parsed.collection, "match_metrics");
  const result = normalizeBionicScoutingExports([parsed], "2026mawne");
  assert.equal(result.stats.objectiveMetricRecords, 2);
  assert.equal(result.stats.skippedDraftMetrics, 1);
  assert.equal(result.stats.skippedOtherEvent, 1);
  assert.equal(result.profiles[0].objectiveMetricMatchCount, 2);
  assert.equal(result.profiles[0].objectiveMetricRecords[0].numericValues.autoHigh, 3);
  assert.equal(result.profiles[0].objectiveMetricRecords[0].booleanValues.autoTaxi, true);
  assert.equal(result.profiles[0].objectiveMetricRecords[0].textValues.teleopClimb, "L3");
});
