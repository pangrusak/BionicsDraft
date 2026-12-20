const TEAM_FIELDS = ["teamNumber", "team_number", "team", "teamnumber"];
const EVENT_FIELDS = ["eventKey", "event_key", "eventkey"];

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.some((value) => value.trim())) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows.shift().map((value) => value.trim().replace(/^\uFEFF/, ""));
  return rows.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])));
}

function collectionFromName(name) {
  const lower = String(name || "").toLowerCase();
  if (lower.includes("match_subjective") || lower.includes("match-subjective")) return "match_subjective";
  if (lower.includes("pit_scouting") || lower.includes("pit-scouting")) return "pit_scouting";
  if (lower.includes("match_metrics") || lower.includes("match-metrics")) return "match_metrics";
  if (lower.includes("matches")) return "matches";
  return null;
}

function getValue(record, fields) {
  const key = Object.keys(record || {}).find((name) => fields.includes(name.toLowerCase()));
  return key ? record[key] : undefined;
}

function parseExport(text, filename = "") {
  const trimmed = String(text || "").trim();
  if (!trimmed) throw new Error("The selected file is empty.");
  let records;
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed);
    records = Array.isArray(parsed) ? parsed
      : Array.isArray(parsed.docs) ? parsed.docs
      : Array.isArray(parsed.data) ? parsed.data : [parsed];
  } else {
    records = parseCsv(trimmed);
  }
  if (!Array.isArray(records) || !records.length) throw new Error("No scouting records were found in this export.");
  const collection = collectionFromName(filename)
    || collectionFromName(Object.keys(records[0] || {}).join(" "));
  if (!collection) throw new Error("Could not identify this Bionic Scouting export. Use a match_subjective, pit_scouting, or match_metrics export.");
  records = records.map((record) => {
    if (typeof record.facts === "string" && record.facts.trim()) {
      try { record.facts = JSON.parse(record.facts); } catch { record.facts = []; }
    }
    return record;
  });
  return { collection, records };
}

function cleanText(value, limit = 1200) {
  return String(value ?? "").trim().slice(0, limit);
}

export function normalizeBionicScoutingExports(exports, eventKey) {
  const profiles = new Map();
  const stats = { files: exports.length, subjectiveRecords: 0, pitReports: 0, objectiveMetricRecords: 0, skippedDraftMetrics: 0, skippedOtherEvent: 0, skippedInvalid: 0 };
  const getProfile = (team) => {
    if (!profiles.has(team)) profiles.set(team, {
      team, subjectiveObservationCount: 0, observedMatches: [], observations: [],
      pitReportCount: 0, pitNotes: [], pitFacts: [], objectiveMetricRecords: []
    });
    return profiles.get(team);
  };

  for (const item of exports) {
    for (const record of item.records) {
      const rowEvent = getValue(record, EVENT_FIELDS);
      if (rowEvent && String(rowEvent).toLowerCase() !== String(eventKey).toLowerCase()) {
        stats.skippedOtherEvent++;
        continue;
      }
      const rawTeam = getValue(record, TEAM_FIELDS);
      const team = Number(rawTeam);
      if (!Number.isInteger(team) || team < 1) { stats.skippedInvalid++; continue; }
      const profile = getProfile(team);
      if (item.collection === "match_subjective") {
        stats.subjectiveRecords++;
        profile.subjectiveObservationCount++;
        const matchKey = cleanText(record.matchKey ?? record.match_key);
        const matchForKey = cleanText(record.matchForKey ?? record.match_for_key);
        const notes = cleanText(record.notes, 1800);
        const facts = Array.isArray(record.facts) ? record.facts
          .map((fact) => ({ name: cleanText(fact.name, 80), notes: cleanText(fact.notes, 300) }))
          .filter((fact) => fact.name || fact.notes) : [];
        if (matchKey && !profile.observedMatches.includes(matchKey)) {
          profile.observedMatches.push(matchKey);
        }
        if (notes || facts.length) profile.observations.push({ matchKey, matchForKey, notes, facts });
      } else if (item.collection === "match_metrics") {
        if (record.submitted === false || String(record.submitted).toLowerCase() === "false") {
          stats.skippedDraftMetrics++;
          continue;
        }
        stats.objectiveMetricRecords++;
        const numericValues = {};
        const booleanValues = {};
        const textValues = {};
        for (const [key, raw] of Object.entries(record)) {
          if (/^(createdAt|updatedAt|teamNumber|team_number|eventMatchTeamKey|eventKey|event_key|matchKey|match_key|scoutName|scout_name|submitted|order|_id|_rev)$/i.test(key)) continue;
          if (typeof raw === "number" && Number.isFinite(raw)) numericValues[key] = raw;
          else if (typeof raw === "boolean") booleanValues[key] = raw;
          else if (typeof raw === "string" && /^(true|false)$/i.test(raw.trim())) booleanValues[key] = raw.trim().toLowerCase() === "true";
          else if (typeof raw === "string" && /^-?\d+(?:\.\d+)?$/.test(raw.trim())) numericValues[key] = Number(raw);
          else if (typeof raw === "string" && raw.trim()) textValues[key] = cleanText(raw, 100);
        }
        profile.objectiveMetricRecords.push({
          matchKey: cleanText(record.matchKey ?? record.match_key, 60),
          scoutName: cleanText(record.scoutName ?? record.scout_name, 80),
          numericValues, booleanValues, textValues
        });
      } else if (item.collection === "pit_scouting") {
        stats.pitReports++;
        profile.pitReportCount++;
        const notes = cleanText(record.notes, 1800);
        if (notes) profile.pitNotes.push(notes);
        if (Array.isArray(record.facts)) {
          profile.pitFacts.push(...record.facts.map((fact) => ({
            name: cleanText(fact.name, 80), notes: cleanText(fact.notes, 300)
          })).filter((fact) => fact.name || fact.notes));
        }
        profile.robot = {
          nickname: cleanText(record.nickname, 100),
          name: cleanText(record.name, 100),
          schoolName: cleanText(record.schoolName ?? record.school_name, 120)
        };
      }
    }
  }

  const normalized = [...profiles.values()].map((profile) => ({
    ...profile,
    observations: profile.observations.slice(0, 20),
    pitNotes: profile.pitNotes.slice(0, 5),
    pitFacts: profile.pitFacts.slice(0, 20),
    objectiveMetricRecordCount: profile.objectiveMetricRecords.length,
    objectiveMetricRecords: profile.objectiveMetricRecords.slice(0, 40),
    objectiveMetricMatchKeys: [...new Set(profile.objectiveMetricRecords.map((item) => item.matchKey).filter(Boolean))].slice(0, 200),
    objectiveMetricMatchCount: new Set(profile.objectiveMetricRecords.map((item) => item.matchKey).filter(Boolean)).size,
    observedMatches: profile.observedMatches.slice(0, 200),
    observedMatchCount: profile.observedMatches.length
  })).sort((a, b) => a.team - b.team);
  return { profiles: normalized, stats };
}

export { parseExport };
