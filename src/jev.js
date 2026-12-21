const PHASE_KEYS = ['auto_points', 'teleop_points', 'endgame_points'];
const PHASE_LABELS = { auto_points: 'auto', teleop_points: 'teleop', endgame_points: 'endgame' };
const EPSILON = 1e-7;
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const numeric = (value) => finite(value) ? value : null;
const teamLabel = (team) => String(team.team) + (team.name ? ' ' + team.name : '');

function numericBreakdown(value) {
  return Object.fromEntries(Object.entries(value || {}).filter(([, item]) => finite(item)));
}

function countFor(map, team) {
  const current = map.get(team) || { qualMatches: 0, dqCount: 0, surrogateCount: 0 };
  map.set(team, current);
  return current;
}

export function normalizeEventTeams(teamEvents, tbaTeams = [], tbaMatches = [], firstRankings = null) {
  const rankingPayload = firstRankings && (firstRankings.Rankings || firstRankings.rankings || firstRankings.data);
  const rankingRows = Array.isArray(firstRankings) ? firstRankings
    : Array.isArray(rankingPayload) ? rankingPayload : [];
  const officialRankings = new Map(rankingRows.map((item) => [
    Number(item.teamNumber ?? item.TeamNumber ?? item.team ?? item.team_number), item
  ]).filter(([team]) => Number.isInteger(team) && team > 0));
  const names = new Map((tbaTeams || []).map((team) => [
    Number(String(team.key || '').replace(/^frc/i, '')), team.nickname || ''
  ]));
  const observations = new Map();
  const qualMatches = (tbaMatches || []).filter((match) => match.comp_level === 'qm');

  for (const match of qualMatches) {
    for (const side of ['red', 'blue']) {
      const alliance = match.alliances && match.alliances[side] || {};
      for (const key of alliance.team_keys || []) {
        const team = Number(String(key).replace(/^frc/i, ''));
        if (Number.isInteger(team)) countFor(observations, team).qualMatches += 1;
      }
      for (const key of alliance.dq_team_keys || []) {
        const team = Number(String(key).replace(/^frc/i, ''));
        if (Number.isInteger(team)) countFor(observations, team).dqCount += 1;
      }
      for (const key of alliance.surrogate_team_keys || []) {
        const team = Number(String(key).replace(/^frc/i, ''));
        if (Number.isInteger(team)) countFor(observations, team).surrogateCount += 1;
      }
    }
  }

  return (teamEvents || []).map((item) => {
    const breakdown = numericBreakdown(item.epa && item.epa.breakdown);
    const qual = item.record && item.record.qual || {};
    const elim = item.record && item.record.elim || {};
    const totalRecord = item.record && item.record.total || {};
    const observation = observations.get(Number(item.team));
    const official = officialRankings.get(Number(item.team));
    const officialRecord = official && (official.record || official.Record) || {};
    const wins = qual.wins, losses = qual.losses, ties = qual.ties;
    const record = wins == null || losses == null || ties == null ? null : [wins, losses, ties].join('-');

    return {
      team: Number(item.team),
      year: numeric(item.year),
      name: item.team_name || names.get(Number(item.team)) || '',
      total: numeric(item.epa && item.epa.total_points),
      auto: numeric(breakdown.auto_points),
      teleop: numeric(breakdown.teleop_points),
      endgame: numeric(breakdown.endgame_points),
      rank: numeric(qual.rank == null ? item.rank : qual.rank),
      record,
      firstEvent: official ? {
        rank: numeric(official.rank ?? official.Rank),
        wins: numeric(officialRecord.wins ?? officialRecord.Wins ?? official.wins ?? official.Wins),
        losses: numeric(officialRecord.losses ?? officialRecord.Losses ?? official.losses ?? official.Losses),
        ties: numeric(officialRecord.ties ?? officialRecord.Ties ?? official.ties ?? official.Ties),
        rankingPoints: numeric(official.rankingPoints ?? official.RankingPoints ?? official.rp),
        matchesPlayed: numeric(official.matchesPlayed ?? official.MatchesPlayed ?? official.matches)
      } : null,
      qualRecord: {
        wins: numeric(qual.wins), losses: numeric(qual.losses), ties: numeric(qual.ties),
        count: numeric(qual.count), winRate: numeric(qual.winrate),
        rps: numeric(qual.rps), rpsPerMatch: numeric(qual.rps_per_match),
        rank: numeric(qual.rank), teamCount: numeric(qual.num_teams)
      },
      elimRecord: {
        wins: numeric(elim.wins), losses: numeric(elim.losses), ties: numeric(elim.ties),
        count: numeric(elim.count), alliance: elim.alliance || null,
        isCaptain: typeof elim.is_captain === 'boolean' ? elim.is_captain : null
      },
      totalRecord: {
        wins: numeric(totalRecord.wins), losses: numeric(totalRecord.losses),
        ties: numeric(totalRecord.ties), count: numeric(totalRecord.count),
        winRate: numeric(totalRecord.winrate)
      },
      epaBreakdown: breakdown,
      epaStats: {
        start: numeric(item.epa && item.epa.stats && item.epa.stats.start),
        preElim: numeric(item.epa && item.epa.stats && item.epa.stats.pre_elim),
        mean: numeric(item.epa && item.epa.stats && item.epa.stats.mean),
        sd: numeric(item.epa && item.epa.stats && item.epa.stats.sd),
        max: numeric(item.epa && item.epa.stats && item.epa.stats.max)
      },
      matchStats: observation ? Object.assign({}, observation) : { qualMatches: null, dqCount: null, surrogateCount: null }
    };
  });
}

export function summarizeMatchCalibration(matches = []) {
  const residuals = [];
  for (const match of matches) {
    if (match.comp_level !== 'qm') continue;
    for (const side of ['red', 'blue']) {
      const predicted = match.pred && match.pred[side + '_score'];
      const actual = match.result && match.result[side + '_score'];
      if (finite(predicted) && finite(actual)) residuals.push(actual - predicted);
    }
  }
  if (!residuals.length) return { sampleCount: 0, meanError: null, meanAbsoluteError: null, rootMeanSquareError: null };
  const mean = residuals.reduce((sum, value) => sum + value, 0) / residuals.length;
  const mae = residuals.reduce((sum, value) => sum + Math.abs(value), 0) / residuals.length;
  const rmse = Math.sqrt(residuals.reduce((sum, value) => sum + value * value, 0) / residuals.length);
  return {
    sampleCount: residuals.length,
    meanError: Number(mean.toFixed(2)),
    meanAbsoluteError: Number(mae.toFixed(2)),
    rootMeanSquareError: Number(rmse.toFixed(2))
  };
}

function median(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function getDominanceKeys(teams, anchor) {
  const headline = ['total_points', 'auto_points', 'teleop_points', 'endgame_points'];
  const sharedHeadline = headline.filter((key) =>
    teams.every((team) => finite(team.epaBreakdown && team.epaBreakdown[key])));
  if (sharedHeadline.length === headline.length) return sharedHeadline;

  const fallback = ['total', 'auto', 'teleop', 'endgame']
    .filter((key) => teams.every((team) => finite(team[key])));
  if (fallback.length) return fallback;

  return Object.keys(anchor.epaBreakdown || {}).filter((key) =>
    !['energized_rp', 'supercharged_rp', 'traversal_rp', 'rp_1', 'rp_2', 'rp_3'].includes(key)
    && teams.every((team) => finite(team.epaBreakdown && team.epaBreakdown[key])));
}

function pairProfile(anchor, first, second, keys, phaseMedians) {
  const valueFor = (team, key) => {
    const value = team.epaBreakdown && team.epaBreakdown[key];
    return finite(value) ? value : team[key];
  };
  const metrics = Object.fromEntries(keys.map((key) => [
    key,
    valueFor(anchor, key) + valueFor(first, key) + valueFor(second, key)
  ]));
  const phaseCoverage = {};
  for (const key of PHASE_KEYS) {
    const shortKey = key.replace('_points', '');
    const anchorBreakdown = anchor.epaBreakdown || {};
    const firstBreakdown = first.epaBreakdown || {};
    const secondBreakdown = second.epaBreakdown || {};
    const anchorValue = anchorBreakdown[key] == null ? anchor[shortKey] : anchorBreakdown[key];
    const firstValue = firstBreakdown[key] == null ? first[shortKey] : firstBreakdown[key];
    const secondValue = secondBreakdown[key] == null ? second[shortKey] : secondBreakdown[key];
    const partnerValue = (finite(firstValue) ? firstValue : 0) + (finite(secondValue) ? secondValue : 0);
    const eventMedian = phaseMedians[key];
    phaseCoverage[PHASE_LABELS[key]] = {
      anchor: numeric(anchorValue),
      partnerContribution: numeric(partnerValue),
      eventMedian: numeric(eventMedian),
      anchorBelowEventMedian: finite(anchorValue) && finite(eventMedian) ? anchorValue < eventMedian : null
    };
  }
  return {
    metrics,
    total: metrics.total_points == null ? anchor.total + first.total + second.total : metrics.total_points,
    auto: metrics.auto_points == null ? anchor.auto + first.auto + second.auto : metrics.auto_points,
    teleop: metrics.teleop_points == null ? anchor.teleop + first.teleop + second.teleop : metrics.teleop_points,
    endgame: metrics.endgame_points == null ? anchor.endgame + first.endgame + second.endgame : metrics.endgame_points,
    phaseCoverage
  };
}

function dominates(left, right, keys) {
  let strictlyBetter = false;
  for (const key of keys) {
    const a = left.profile.metrics[key], b = right.profile.metrics[key];
    if (a < b - EPSILON) return false;
    if (a > b + EPSILON) strictlyBetter = true;
  }
  return strictlyBetter;
}

function summarizeTeam(team) {
  const q = team.qualRecord || {};
  const e = team.elimRecord || {};
  const m = team.matchStats || {};
  const rank = q.rank == null ? team.rank : q.rank;
  const rankText = rank == null ? 'rank unavailable' : 'rank ' + rank + (q.teamCount ? '/' + q.teamCount : '');
  const recordText = team.record ? 'qual ' + team.record : 'qual record unavailable';
  const rpsText = finite(q.rpsPerMatch) ? q.rpsPerMatch.toFixed(2) + ' RP/match' : 'RP rate unavailable';
  const elimText = e.count ? ', elim ' + (e.wins || 0) + '-' + (e.losses || 0) + '-' + (e.ties || 0) : '';
  const dqText = finite(m.dqCount) ? m.dqCount + ' DQ' : 'DQ data unavailable';
  const matchText = finite(m.qualMatches) ? m.qualMatches + ' qual matches' : 'match count unavailable';
  return teamLabel(team) + ': EPA ' + (finite(team.total) ? team.total.toFixed(1) : 'n/a')
    + ' (A ' + (finite(team.auto) ? team.auto.toFixed(1) : 'n/a')
    + ', T ' + (finite(team.teleop) ? team.teleop.toFixed(1) : 'n/a')
    + ', E ' + (finite(team.endgame) ? team.endgame.toFixed(1) : 'n/a')
    + '); ' + rankText + ', ' + recordText + ', ' + rpsText + elimText + '; ' + matchText + ', ' + dqText + '.';
}

function describePair(pair) {
  const p = pair.profile;
  return teamLabel(pair.first) + ' + ' + teamLabel(pair.second)
    + '. Three-team projection including anchor: ' + p.total.toFixed(1) + ' EPA (auto ' + p.auto.toFixed(1)
    + ', teleop ' + p.teleop.toFixed(1) + ', endgame ' + p.endgame.toFixed(1)
    + '). Partner evidence: ' + summarizeTeam(pair.first) + ' ' + summarizeTeam(pair.second);
}

function buildCandidatePair(first, second, anchor, keys, phaseMedians) {
  const ordered = [first, second].sort((a, b) => a.team - b.team);
  return {
    key: 'team_' + ordered[0].team + '_' + ordered[1].team,
    first: ordered[0],
    second: ordered[1],
    profile: pairProfile(anchor, ordered[0], ordered[1], keys, phaseMedians)
  };
}

export function buildJevRequest(teams, anchorNumber, eventContext = {}) {
  if (!Array.isArray(teams)) throw new Error('Team data must be an array.');
  const anchor = teams.find((team) => Number(team.team) === Number(anchorNumber));
  if (!anchor) throw new Error('Anchor team ' + anchorNumber + ' was not found in this event.');
  const candidates = teams.filter((team) => Number(team.team) !== Number(anchorNumber));
  if (candidates.length < 2) throw new Error('Jev needs at least two eligible partner teams for this event.');

  const keys = getDominanceKeys(teams, anchor);
  if (!keys.length) throw new Error('No shared EPA dimensions are available to compare alliance pairs.');
  const phaseMedians = Object.fromEntries(PHASE_KEYS.map((key) => [
    key, median(teams.map((team) => team.epaBreakdown && team.epaBreakdown[key]).filter(finite))
  ]));

  const allPairs = [];
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      allPairs.push(buildCandidatePair(candidates[i], candidates[j], anchor, keys, phaseMedians));
    }
  }

  const candidatePairs = allPairs
    .filter((pair) => !allPairs.some((other) => other !== pair && dominates(other, pair, keys)))
    .map((pair) => Object.assign({}, pair, { description: describePair(pair) }))
    .sort((a, b) => b.profile.total - a.profile.total || a.first.team - b.first.team || a.second.team - b.second.team);

  if (!candidatePairs.length) throw new Error('No non-dominated partner combinations could be calculated.');

  const teamProfiles = teams.map((team) => ({
    team: team.team, year: team.year, name: team.name, total: team.total, auto: team.auto,
    teleop: team.teleop, endgame: team.endgame, rank: team.rank, firstEvent: team.firstEvent,
    qualRecord: team.qualRecord, elimRecord: team.elimRecord, totalRecord: team.totalRecord,
    epaBreakdown: team.epaBreakdown, epaStats: team.epaStats, matchStats: team.matchStats
  }));

  const state = {
    task: 'Select the strongest two partner teams for a three-team FRC alliance.',
    event: eventContext.eventKey || null,
    season: anchor.year || null,
    anchor: {
      team: anchor.team, name: anchor.name,
      profile: {
        total: anchor.total, auto: anchor.auto, teleop: anchor.teleop, endgame: anchor.endgame,
        epaBreakdown: anchor.epaBreakdown, qualRecord: anchor.qualRecord, firstEvent: anchor.firstEvent,
        elimRecord: anchor.elimRecord, matchStats: anchor.matchStats
      }
    },
    dataMethodology: {
      source: 'Statbotics event-level EPA, The Blue Alliance qualification-match participation/DQ flags, and official FIRST event rankings when available.',
      pairCount: allPairs.length,
      paretoCandidateCount: candidatePairs.length,
      dominatedPairCount: allPairs.length - candidatePairs.length,
      dominanceDimensions: keys,
      dominanceRule: 'A pair is removed only when another pair is at least as strong in total, auto, teleop, and endgame EPA and strictly stronger in at least one. Detailed game components and RP estimates remain contextual evidence, not dominance dimensions.',
      importantLimit: 'Alliance-level match scores cannot be attributed to individual robots. Do not infer robot-specific reliability, mechanism capability, defense, cycle time, or role from shared alliance scores.',
      agameEventEvidence: eventContext.agameEvidence || null
    },
    eventMatchCalibration: eventContext.matchCalibration || null,
    scoutingEvidence: Array.isArray(eventContext.scoutingProfiles) ? eventContext.scoutingProfiles : [],
    anchorNeeds: Object.fromEntries(PHASE_KEYS.map((key) => {
      const value = anchor.epaBreakdown && anchor.epaBreakdown[key] != null
        ? anchor.epaBreakdown[key] : anchor[key.replace('_points', '')];
      const eventMedian = phaseMedians[key];
      return [PHASE_LABELS[key], {
        anchorValue: numeric(value), eventMedian: numeric(eventMedian),
        belowEventMedian: finite(value) && finite(eventMedian) ? value < eventMedian : null
      }];
    })),
    teamProfiles,
    candidatePairs: candidatePairs.map((pair) => ({
      id: pair.key, teams: [pair.first.team, pair.second.team], projectedAlliance: pair.profile
    })),
    decisionRules: [
      'Only compare the non-dominated candidates provided. Every possible partner pair was evaluated before this list was created.',
      'Do not choose a pair that is inferior in every headline EPA dimension (total, auto, teleop, and endgame); such pairs have already been removed.',
      'Prioritize projected alliance scoring, then assess whether the partners improve the anchor’s below-median scoring phases.',
      'Use detailed game-specific EPA components and ranking-point EPA estimates where available.',
      'Use event-level Statbotics prediction calibration error to temper confidence in projected scores; do not turn an event-wide bias into a pair-specific advantage.',
      'Use AGame schedule-strength, event ranking, game-insight, chaos, and upset summaries as corroborating event context when present. Do not double-count rankings that duplicate TBA or FIRST data, do not treat event-wide summaries as robot-specific evidence, and lower confidence when providers disagree.',
      'Use Statbotics qualification rank/record and official FIRST event rank/record as corroborating event context when available. Differences between providers should lower confidence and be checked, not silently resolved. These are supporting signals, not proof of robot reliability.',
      'Use imported Bionic Scouting pit reports and strategist notes as direct qualitative evidence. Consider the number of distinct observed matches and reports when weighing confidence.',
      'Use imported objective Bionic Scouting match metrics when available. Compare only fields present in the season-specific export, respect each metric sample count, and do not compare different seasons or reinterpret a field without its schema definition.',
      'Objective scouting counts are per-team observations and can support consistency analysis. Do not treat an unrecorded field as zero, and do not infer a mechanism failure from a low score alone.',
      'Scouting notes are subjective observations, not verified measurements. Do not turn vague notes into numeric scoring estimates or infer a failure from missing observations.',
      'Do not assume that two teams with similar profiles are incompatible. Redundancy can be useful if it raises total output.',
      'Do not invent robot capabilities, role fit, defense, cycle speed, driver skill, or reliability that are not represented in the supplied evidence.',
      'If the available data does not support a defensible selection, choose insufficient_evidence.'
    ]
  };

  return {
    state, candidatePairs, allPairCount: allPairs.length,
    dominatedPairCount: allPairs.length - candidatePairs.length,
    dominanceDimensions: keys
  };
}

export function buildChoiceQuestion(candidatePairs, includeInsufficient = false) {
  const criteria = Object.fromEntries(candidatePairs.map((pair) => [pair.key, pair.description]));
  if (includeInsufficient) {
    criteria.insufficient_evidence = 'No partner pair can be responsibly recommended from the available evidence, or the leading candidates are too close to distinguish.';
  }
  return {
    type: 'choice',
    instructions: 'Which two-team partner combination creates the strongest three-team alliance with the anchor? Compare the complete supplied evidence, including total and phase EPA, season-specific game scoring components, RP estimates, anchor weaknesses, qualification results, elimination results, and match observations. Do not optimize only one metric. Do not invent missing information. Choose insufficient_evidence when no defensible preference is supported.',
    criteria
  };
}

export function buildFinalJevQuestions(candidatePairs) {
  return {
    best_pair: buildChoiceQuestion(candidatePairs, true),
    clear_best: {
      type: 'noul',
      instructions: 'Is there a clearly preferable partner pair in the supplied non-dominated candidate set, with enough evidence to distinguish it from close alternatives?',
      criteria: {
        true: 'One candidate has a meaningful evidence-based advantage over the other candidates.',
        false: 'Several candidates are close, the evidence conflicts, or the available data does not support a clear winner.'
      }
    },
    alliance_quality: {
      type: 'score',
      instructions: 'Rate the overall strength of the best available three-team alliance for this anchor, considering the projected scoring profile, phase coverage, ranking-point estimates, and available event evidence. Rate the alliance itself, not certainty that it will win a match.',
      criteria: [
        'Weak: low projected output with major scoring gaps and little supporting event evidence.',
        'Below average: some useful scoring contribution, but meaningful weaknesses remain.',
        'Competitive: credible scoring across the game phases, with a reasonable event record.',
        'Strong: high projected output, useful phase coverage, and strong supporting event results.',
        'Elite: exceptional projected output and phase coverage, supported by consistently strong event evidence.'
      ]
    }
  };
}
