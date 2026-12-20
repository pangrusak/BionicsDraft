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
  assert.equal(result.profiles[0].subjectiveObservationCount, 0);
  assert.equal(result.profiles[0].observedMatchCount, 1);
  assert.deepEqual(result.profiles[0].observations, []);
});
