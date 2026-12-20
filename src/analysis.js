const finite = (value) => typeof value === "number" && Number.isFinite(value);
const mean = (values) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const label = (team) => team.team + (team.name ? " " + team.name : "");

const POSITIVE = /\b(reliable|consistent|worked|working|successful|successfully|repeatable|steady|fast|quick|accurate|clean|effective|strong|excellent|good|solid|no issues|no failures)\b/i;
const NEGATIVE = /\b(fail(?:ed|s|ure)?|broke|broken|unreliable|inconsistent|missed|stuck|jam(?:med)?|disconnect(?:ed)?|overheat(?:ed)?|damage(?:d)?|dead|issue|problem|slow|struggle[ds]?|unusable|did not work)\b/i;

function scoutingSignals(profile) {
  const records = [];
  for (const item of profile?.observations || []) {
    const text = [item.notes, ...(item.facts || []).flatMap((fact) => [fact.name, fact.notes])].filter(Boolean).join(" ");
    if (text) records.push({ source: "match", matchKey: item.matchKey || null, text });
  }
  for (const note of profile?.pitNotes || []) if (note) records.push({ source: "pit", matchKey: null, text: note });
  for (const fact of profile?.pitFacts || []) {
    const text = [fact.name, fact.notes].filter(Boolean).join(": ");
    if (text) records.push({ source: "pit", matchKey: null, text });
  }
  return records.map((record) => {
    // Negated issue phrases are positive evidence, not simultaneous positive and negative signals.
    const negativeText = record.text
      .replace(/\\b(?:no|without|zero)\\s+(?:any\\s+)?(?:issues?|failures?|problems?)\\b/gi, " ")
      .replace(/\\b(?:did|does|has|have) not (?:fail|break|disconnect|overheat)\\b/gi, " ")
      .replace(/\\bnever (?:failed|broke|broken)\\b/gi, " ");
    return {
      ...record,
      positive: POSITIVE.test(record.text),
      negative: NEGATIVE.test(negativeText)
    };
  });
}

function phaseStrength(team, medians) {
  const phases = ["auto", "teleop", "endgame"];
  return Object.fromEntries(phases.map((phase) => {
    const value = team[phase];
    const baseline = medians[phase];
    return [phase, {
      value: finite(value) ? Number(value.toFixed(1)) : null,
      eventMedian: finite(baseline) ? Number(baseline.toFixed(1)) : null,
      relative: finite(value) && finite(baseline) ? Number((value - baseline).toFixed(1)) : null,
      status: !finite(value) || !finite(baseline) ? "unknown"
        : value >= baseline * 1.1 ? "above"
        : value <= baseline * 0.9 ? "below" : "near"
    }];
  }));
}

export function summarizeObjectiveMetrics(profile) {
  const records = Array.isArray(profile?.objectiveMetricRecords) ? profile.objectiveMetricRecords : [];
  const numeric = new Map();
  const boolean = new Map();
  const categorical = new Map();
  const matches = new Set();
  for (const record of records) {
    if (record.matchKey) matches.add(record.matchKey);
    for (const [key, value] of Object.entries(record.numericValues || {})) {
      if (!finite(value)) continue;
      if (!numeric.has(key)) numeric.set(key, []);
      numeric.get(key).push(value);
    }
    for (const [key, value] of Object.entries(record.booleanValues || {})) {
      if (typeof value !== "boolean") continue;
      if (!boolean.has(key)) boolean.set(key, []);
      boolean.get(key).push(value);
    }
    for (const [key, value] of Object.entries(record.textValues || {})) {
      if (!value) continue;
      if (!categorical.has(key)) categorical.set(key, new Map());
      const counts = categorical.get(key);
      counts.set(value, (counts.get(value) || 0) + 1);
    }
  }
  const numericEntries = [...numeric.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 16);
  const booleanEntries = [...boolean.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 8);
  const categoricalEntries = [...categorical.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 8);
  const numericSummary = Object.fromEntries(numericEntries.map(([key, values]) => {
    const average = mean(values);
    const variance = values.length > 1
      ? values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1) : null;
    return [key, {
      count: values.length,
      mean: Number(average.toFixed(2)),
      standardDeviation: variance == null ? null : Number(Math.sqrt(variance).toFixed(2)),
      min: Math.min(...values),
      max: Math.max(...values)
    }];
  }));
  const booleanSummary = Object.fromEntries(booleanEntries.map(([key, values]) => [
    key, { count: values.length, trueCount: values.filter(Boolean).length, trueRate: Number((values.filter(Boolean).length / values.length).toFixed(3)) }
  ]));
  const categoricalSummary = Object.fromEntries(categoricalEntries.map(([key, counts]) => [
    key, Object.fromEntries(counts)
  ]));
  return {
    recordCount: Number(profile?.objectiveMetricRecordCount ?? records.length),
    analyzedRecordCount: records.length,
    matchCount: Math.max(Number(profile?.objectiveMetricMatchCount || 0), matches.size),
    numeric: numericSummary,
    boolean: booleanSummary,
    categorical: categoricalSummary,
    availableNumericMetricCount: numeric.size,
    availableBooleanMetricCount: boolean.size,
    availableCategoricalMetricCount: categorical.size,
    caveat: "Per-team objective scout records. Metrics and definitions vary by season; rates use only records containing that field. Up to 16 numeric, 8 boolean, and 8 categorical fields with the most samples are retained. This is observed performance, not guaranteed future capability."
  };
}

function reliabilityEvidence(profile, team) {
  const signals = scoutingSignals(profile);
  const positive = signals.filter((item) => item.positive && !item.negative).length;
  const negative = signals.filter((item) => item.negative && !item.positive).length;
  const ambiguous = signals.filter((item) => item.positive && item.negative).length;
  const matches = new Set(signals.filter((item) => item.source === "match" && item.matchKey).map((item) => item.matchKey));
  const dqCount = team?.matchStats?.dqCount;
  const observed = Number(profile?.observedMatchCount || matches.size);
  const objectiveMetrics = profile?.objectiveMetrics || summarizeObjectiveMetrics(profile);
  const allObservedMatchKeys = new Set([
    ...(Array.isArray(profile?.observedMatches) ? profile.observedMatches : []),
    ...(Array.isArray(profile?.objectiveMetricMatchKeys) ? profile.objectiveMetricMatchKeys : []),
    ...matches
  ]);
  const observedMatchCount = Math.max(observed, allObservedMatchKeys.size, Number(objectiveMetrics.matchCount || 0), Number(profile?.objectiveMetricMatchCount || 0));
  const sampleCount = observedMatchCount + Number(profile?.pitReportCount || 0);
  const epaMean = team?.epaStats?.mean;
  const epaSd = team?.epaStats?.sd;
  const epaCoefficientOfVariation = finite(epaMean) && epaMean > 0 && finite(epaSd)
    ? Number((epaSd / epaMean).toFixed(3)) : null;
  return {
    objectiveMetrics,
    subjectiveSignals: signals.length,
    positiveSignals: positive,
    negativeSignals: negative,
    ambiguousSignals: ambiguous,
    distinctObservedMatches: observedMatchCount,
    pitReports: Number(profile?.pitReportCount || 0),
    dqFlags: finite(dqCount) ? dqCount : null,
    epaStandardDeviation: finite(epaSd) ? epaSd : null,
    epaCoefficientOfVariation,
    epaVariationNote: epaCoefficientOfVariation == null ? "EPA variability data unavailable." : "Event-level EPA spread proxy; not a robot reliability or failure rate.",
    sampleSize: sampleCount,
    assessment: !signals.length ? "insufficient scouting evidence"
      : negative > positive ? "scouting notes contain more explicit issue signals"
      : positive > negative ? "scouting notes contain more explicit positive signals"
      : "scouting notes are mixed or neutral",
    caveat: "Subjective text signals only. This is not a measured failure rate; missing reports are not failures."
  };
}

function detectDisagreements(profile) {
  const signals = scoutingSignals(profile);
  const byMatch = new Map();
  for (const item of signals) {
    const key = item.matchKey || "pit";
    if (!byMatch.has(key)) byMatch.set(key, []);
    byMatch.get(key).push(item);
  }
  const conflicts = [];
  for (const [matchKey, items] of byMatch) {
    const positive = items.filter((item) => item.positive && !item.negative);
    const negative = items.filter((item) => item.negative && !item.positive);
    if (positive.length && negative.length) {
      conflicts.push({
        matchKey: matchKey === "pit" ? null : matchKey,
        positiveEvidence: positive.map((item) => item.text.slice(0, 220)).slice(0, 3),
        negativeEvidence: negative.map((item) => item.text.slice(0, 220)).slice(0, 3),
        reason: "Both positive and negative performance language appears in records for the same match/source group."
      });
    }
  }
  const allPositive = signals.some((item) => item.positive && !item.negative);
  const allNegative = signals.some((item) => item.negative && !item.positive);
  if (allPositive && allNegative && !conflicts.length) {
    conflicts.push({
      matchKey: null,
      positiveEvidence: signals.filter((item) => item.positive && !item.negative).map((item) => item.text.slice(0, 180)).slice(0, 3),
      negativeEvidence: signals.filter((item) => item.negative && !item.positive).map((item) => item.text.slice(0, 180)).slice(0, 3),
      reason: "Positive and negative reports disagree across the imported sample; inspect the original match context."
    });
  }
  return conflicts;
}

export function analyzeAlliance({ teams = [], anchorTeam, partnerTeams = [], scoutingProfiles = [], matches = [] }) {
  const selectedNumbers = [Number(anchorTeam), ...partnerTeams.map(Number)];
  const selected = selectedNumbers.map((number) => teams.find((team) => Number(team.team) === number)).filter(Boolean);
  const phaseMedians = Object.fromEntries(["auto", "teleop", "endgame"].map((phase) => [
    phase, median(teams.map((team) => team[phase]).filter(finite))
  ]));
  const profiles = new Map(scoutingProfiles.map((profile) => [Number(profile.team), profile]));
  const roles = selected.map((team) => {
    const strengths = phaseStrength(team, phaseMedians);
    const strongest = Object.entries(strengths).filter(([, item]) => item.status === "above").map(([phase]) => phase);
    const weakest = Object.entries(strengths).filter(([, item]) => item.status === "below").map(([phase]) => phase);
    return {
      team: team.team,
      name: team.name || "",
      strengths,
      suggestedEmphasis: strongest.length ? strongest.join(" + ") + " scoring emphasis" : "balanced / evidence insufficient",
      gaps: weakest,
      roleNote: "Relative EPA phase profile, not a verified robot capability or assigned on-field role."
    };
  });
  const overlap = ["auto", "teleop", "endgame"].map((phase) => ({
    phase,
    aboveMedianTeams: roles.filter((role) => role.strengths[phase].status === "above").map((role) => role.team),
    belowMedianTeams: roles.filter((role) => role.strengths[phase].status === "below").map((role) => role.team)
  }));
  const scouting = selected.map((team) => {
    const profile = profiles.get(Number(team.team));
    return {
      team: team.team,
      name: team.name || "",
      reliability: reliabilityEvidence(profile, team),
      disagreements: detectDisagreements(profile)
    };
  });
  const conflicts = scouting.flatMap((item) => item.disagreements.map((conflict) => ({ team: item.team, ...conflict })));
  const selectedSet = new Set(selectedNumbers);
  const upcoming = (matches || []).filter((match) => {
    if (match.comp_level !== "qm") return false;
    const alliances = match.alliances || {};
    const teamsInMatch = ["red", "blue"].flatMap((side) => (alliances[side]?.team_keys || []).map((key) => Number(String(key).replace(/^frc/i, ""))));
    const hasAnchor = teamsInMatch.includes(Number(anchorTeam));
    const redScore = match.alliances?.red?.score;
    const blueScore = match.alliances?.blue?.score;
    const scoreMissing = !finite(redScore) || !finite(blueScore) || redScore < 0 || blueScore < 0;
    return hasAnchor && scoreMissing;
  }).sort((a, b) => (a.match_number || 0) - (b.match_number || 0));
  const nextMatch = upcoming[0] || null;
  let strategy = {
    available: Boolean(nextMatch),
    matchKey: nextMatch?.key || null,
    matchNumber: nextMatch?.match_number || null,
    alliance: null,
    opponents: [],
    priorities: [],
    caveat: "Strategy suggestions use event EPA and match schedule only; verify against current scouting and field conditions."
  };
  if (nextMatch) {
    const alliances = nextMatch.alliances || {};
    const side = ["red", "blue"].find((color) =>
      (alliances[color]?.team_keys || []).some((key) => Number(String(key).replace(/^frc/i, "")) === Number(anchorTeam)));
    const opponentSide = side === "red" ? "blue" : "red";
    const allianceNumbers = (alliances[side]?.team_keys || []).map((key) => Number(String(key).replace(/^frc/i, "")));
    const opponentNumbers = (alliances[opponentSide]?.team_keys || []).map((key) => Number(String(key).replace(/^frc/i, "")));
    const byNumber = new Map(teams.map((team) => [Number(team.team), team]));
    const opponents = opponentNumbers.map((number) => byNumber.get(number)).filter(Boolean);
    const ownProfiles = allianceNumbers.map((number) => byNumber.get(number)).filter(Boolean);
    const ownTotal = mean(ownProfiles.map((team) => team.total).filter(finite));
    const opponentTotal = mean(opponents.map((team) => team.total).filter(finite));
    const ownRps = mean(ownProfiles.map((team) => team.qualRecord?.rpsPerMatch).filter(finite));
    const opponentRps = mean(opponents.map((team) => team.qualRecord?.rpsPerMatch).filter(finite));
    const phaseComparisons = ["auto", "teleop", "endgame"].map((phase) => {
      const own = mean(ownProfiles.map((team) => team[phase]).filter(finite));
      const opponent = mean(opponents.map((team) => team[phase]).filter(finite));
      return {
        phase, own: finite(own) ? Number(own.toFixed(1)) : null,
        opponent: finite(opponent) ? Number(opponent.toFixed(1)) : null,
        edge: !finite(own) || !finite(opponent) ? "unknown" : own > opponent ? "own alliance" : own < opponent ? "opponents" : "even"
      };
    });
    const strongestOpponent = [...opponents].sort((a, b) => (b.total || 0) - (a.total || 0))[0] || null;
    const bestPhase = ["auto", "teleop", "endgame"].sort((a, b) =>
      mean(ownProfiles.map((team) => team[b]).filter(finite)) - mean(ownProfiles.map((team) => team[a]).filter(finite)))[0];
    const weakestPhase = ["auto", "teleop", "endgame"].sort((a, b) =>
      mean(ownProfiles.map((team) => team[a]).filter(finite)) - mean(ownProfiles.map((team) => team[b]).filter(finite)))[0];
    strategy = {
      available: true,
      matchKey: nextMatch.key || null,
      matchNumber: nextMatch.match_number || null,
      alliance: side,
      opponents: opponents.map((team) => ({
        team: team.team, name: team.name || "", total: finite(team.total) ? team.total : null,
        auto: finite(team.auto) ? team.auto : null, teleop: finite(team.teleop) ? team.teleop : null,
        endgame: finite(team.endgame) ? team.endgame : null
      })),
      phaseComparisons,
      rankingPointContext: {
        ownAllianceAverageRpPerMatch: finite(ownRps) ? Number(ownRps.toFixed(2)) : null,
        opponentAverageRpPerMatch: finite(opponentRps) ? Number(opponentRps.toFixed(2)) : null,
        note: "Historical team RP averages are context only, not a prediction for this specific match."
      },
      strongestOpponent: strongestOpponent ? {
        team: strongestOpponent.team, name: strongestOpponent.name || "",
        total: finite(strongestOpponent.total) ? strongestOpponent.total : null
      } : null,
      priorities: [
        "Confirm actual robot readiness and autonomous routines with the drive teams before match start.",
        "Protect the alliance's strongest relative scoring phase (" + bestPhase + ") while assigning clear, non-overlapping tasks.",
        "Coordinate a deliberate plan for the weakest projected phase (" + weakestPhase + ") rather than assuming EPA gaps can be fixed during the match.",
        ownTotal != null && opponentTotal != null
          ? (ownTotal >= opponentTotal ? "Projected team EPA is higher on your side; prioritize clean execution and avoid unnecessary penalties."
            : "Projected team EPA is lower on your side; identify a specific scoring or ranking-point upside instead of trying to outscore every cycle.")
          : "Opponent EPA comparison is incomplete; use direct scouting before choosing a risk level.",
        strongestOpponent
          ? "Review team " + strongestOpponent.team + " (" + (strongestOpponent.name || "opponent") + ") first; it has the highest total EPA among the listed opponents."
          : "Opponent team profiles are incomplete; gather direct scouting before assigning matchup-specific tasks.",
        finite(ownRps) && finite(opponentRps)
          ? "Historical average RP/match: your alliance teams " + ownRps.toFixed(2) + " vs opponents " + opponentRps.toFixed(2) + ". Treat this as background, not a match prediction."
          : "Historical RP/match comparison is unavailable for one or both sides."
      ],
      caveat: "This is a pre-match planning prompt, not an autonomous routine recommendation or win-probability model."
    };
  }
  return {
    roles,
    phaseOverlap: overlap,
    scouting,
    disagreementCount: conflicts.length,
    disagreements: conflicts,
    strategy
  };
}
