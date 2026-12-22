import { fetchFirstEventData } from '../src/first-api.js';
import { fetchAgameEventData, fetchAgameSeasonData, fetchAgameTeamContext } from '../src/agame-api.js';
import { analyzeAlliance, summarizeObjectiveMetrics } from '../src/analysis.js';
import {
  buildChoiceQuestion,
  buildFinalJevQuestions,
  buildJevRequest,
  normalizeEventTeams,
  summarizeMatchCalibration
} from '../src/jev.js';

const TYPESAFE_ENDPOINT = 'https://api.typesafe.ai/v1/systemone';
const STATBOTICS_BASE = 'https://api-statbotics.popcornpenguins.com/v3';
const TBA_BASE = 'https://www.thebluealliance.com/api/v3';
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 12;
const CHOICE_LIMIT = 254;
const GROUP_SIZE = 200;
const rateLimitBuckets = new Map();

function isRateLimited(req) {
  const forwardedFor = req.headers && req.headers['x-forwarded-for'];
  const clientIp = (typeof forwardedFor === 'string' ? forwardedFor.split(',')[0].trim() : '')
    || (req.socket && req.socket.remoteAddress) || 'unknown';
  const now = Date.now();
  const current = rateLimitBuckets.get(clientIp);
  if (!current || now - current.startedAt >= RATE_LIMIT_WINDOW_MS) {
    rateLimitBuckets.set(clientIp, { startedAt: now, count: 1 });
    return false;
  }
  if (current.count >= RATE_LIMIT_MAX) return true;
  current.count += 1;
  return false;
}

async function getJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const detail = await response.text();
    throw new Error('Upstream request failed (' + response.status + '): ' + detail.slice(0, 250));
  }
  return response.json();
}

async function loadAuthoritativeEventData(event, tbaKey, firstCredentials, agameKey) {
  const headers = { 'X-TBA-Auth-Key': tbaKey };
  const encodedEvent = encodeURIComponent(event);
  const [teamEvents, statboticsMatches, tbaTeams, tbaMatches] = await Promise.all([
    getJson(STATBOTICS_BASE + '/team_events?event=' + encodedEvent + '&limit=1000'),
    getJson(STATBOTICS_BASE + '/matches?event=' + encodedEvent + '&limit=1000'),
    getJson(TBA_BASE + '/event/' + encodedEvent + '/teams/simple', { headers }),
    getJson(TBA_BASE + '/event/' + encodedEvent + '/matches/simple', { headers })
  ]);
  const [first, agame, agameSeason] = await Promise.all([
    fetchFirstEventData(event, firstCredentials),
    fetchAgameEventData(event, agameKey),
    fetchAgameSeasonData(Number(event.slice(0, 4)), agameKey)
  ]);
  const teams = normalizeEventTeams(teamEvents, tbaTeams, tbaMatches, first.rankings);
  return {
    teams,
    first,
    agame,
    agameSeason,
    tbaMatches,
    matchCalibration: summarizeMatchCalibration(statboticsMatches),
    qualificationMatchCount: tbaMatches.filter((match) => match.comp_level === 'qm').length
  };
}

async function callJev(apiKey, model, state, questions) {
  const response = await fetch(TYPESAFE_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, state, questions }),
    signal: AbortSignal.timeout(25_000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload.error || payload.detail || payload.message || payload;
    const message = typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1200);
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  if (!payload.answers || typeof payload.answers !== 'object') {
    throw new Error('Jev returned a response without typed answers.');
  }
  return payload;
}

function topPairsFromAnswer(answer, pairs, limit = 3) {
  const probabilities = answer && answer.probabilities || {};
  const ranked = pairs.map((pair) => ({
    pair,
    probability: probabilities[pair.key]
  })).filter((item) => typeof item.probability === 'number' && Number.isFinite(item.probability))
    .sort((a, b) => b.probability - a.probability);
  if (ranked.length) return ranked.slice(0, limit).map((item) => item.pair);
  const selected = pairs.find((pair) => pair.key === (answer && answer.choice));
  return selected ? [selected] : [];
}

function combineUsage(...usages) {
  const available = usages.filter((usage) => usage && typeof usage === 'object');
  if (!available.length) return null;
  const totals = {};
  for (const usage of available) {
    for (const [key, value] of Object.entries(usage)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        totals[key] = (totals[key] || 0) + value;
      }
    }
  }
  totals.request_count = available.length;
  return totals;
}

async function evaluateCandidates(apiKey, model, request) {
  if (request.candidatePairs.length <= CHOICE_LIMIT) {
    const payload = await callJev(
      apiKey, model, request.state, buildFinalJevQuestions(request.candidatePairs)
    );
    return { payload, usage: combineUsage(payload.usage), finalists: request.candidatePairs, selectionRounds: 1 };
  }

  const groups = [];
  for (let index = 0; index < request.candidatePairs.length; index += GROUP_SIZE) {
    groups.push(request.candidatePairs.slice(index, index + GROUP_SIZE));
  }
  const groupQuestions = Object.fromEntries(groups.map((group, index) => [
    'group_' + index, buildChoiceQuestion(group, false)
  ]));
  const groupState = Object.assign({}, request.state, {
    candidatePairs: groups.map((group, index) => ({
      group: 'group_' + index,
      candidates: group.map((pair) => ({
        id: pair.key, teams: [pair.first.team, pair.second.team], projectedAlliance: pair.profile
      }))
    }))
  });
  const firstRound = await callJev(apiKey, model, groupState, groupQuestions);
  const finalists = [];
  for (let index = 0; index < groups.length; index += 1) {
    finalists.push(...topPairsFromAnswer(firstRound.answers['group_' + index], groups[index], 3));
  }
  const uniqueFinalists = [...new Map(finalists.map((pair) => [pair.key, pair])).values()];
  if (!uniqueFinalists.length) throw new Error('Jev did not return any valid finalist candidates.');

  const finalState = Object.assign({}, request.state, {
    candidatePairs: uniqueFinalists.map((pair) => ({
      id: pair.key, teams: [pair.first.team, pair.second.team], projectedAlliance: pair.profile
    })),
    selectionNote: 'These finalists were selected from separate non-dominated candidate groups. Compare them globally now.'
  });
  const payload = await callJev(
    apiKey, model, finalState, buildFinalJevQuestions(uniqueFinalists)
  );
  return {
    payload,
    usage: combineUsage(firstRound.usage, payload.usage),
    finalists: uniqueFinalists,
    selectionRounds: 2
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = String(req.headers['x-bionics-typesafe-key'] || process.env.TYPESAFE_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({ error: 'Add a TypeSafe API key in API settings or configure TYPESAFE_API_KEY on the server.' });
  }
  const tbaKey = String(req.headers['x-bionics-tba-key'] || process.env.TBA_AUTH_KEY || '').trim();
  const agameKey = String(req.headers['x-bionics-agame-key'] || process.env.AGAME_API_KEY || '').trim();
  if (!tbaKey) {
    return res.status(503).json({ error: 'Add a TBA API key in API settings or configure TBA_AUTH_KEY on the server.' });
  }

  const event = String(req.body && req.body.event || '').trim();
  const anchorTeam = Number(req.body && req.body.anchorTeam);
  if (!/^[0-9]{4}[a-z0-9]+$/i.test(event)) {
    return res.status(400).json({ error: 'Provide a valid event key, e.g. 2026orore.' });
  }
  if (!Number.isInteger(anchorTeam) || anchorTeam < 1) {
    return res.status(400).json({ error: 'Provide a valid anchor team number.' });
  }

  if (isRateLimited(req)) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Jev request limit reached. Try again in one minute.' });
  }

  try {
    const eventData = await loadAuthoritativeEventData(event, tbaKey, {
      FIRST_API_USERNAME: String(req.headers['x-bionics-first-username'] || process.env.FIRST_API_USERNAME || '').trim(),
      FIRST_API_TOKEN: String(req.headers['x-bionics-first-token'] || process.env.FIRST_API_TOKEN || '').trim()
    }, agameKey);
    const eventTeamNumbers = new Set(eventData.teams.map((team) => Number(team.team)));
    const scoutingProfiles = Array.isArray(req.body && req.body.scoutingProfiles)
      ? req.body.scoutingProfiles
        .filter((profile) => Number.isInteger(Number(profile.team))
          && eventTeamNumbers.has(Number(profile.team)))
        .slice(0, 80)
        .map((profile) => ({
          team: Number(profile.team),
          subjectiveObservationCount: Math.min(500, Math.max(0, Number(profile.subjectiveObservationCount) || 0)),
          objectiveMetricRecordCount: Math.min(1000, Math.max(0, Number(profile.objectiveMetricRecordCount) || 0)),
          objectiveMetricMatchCount: Math.min(500, Math.max(0, Number(profile.objectiveMetricMatchCount) || 0)),
          objectiveMetricMatchKeys: (Array.isArray(profile.objectiveMetricMatchKeys) ? profile.objectiveMetricMatchKeys : []).slice(0, 200).map((key) => String(key).slice(0, 60)),
          observedMatches: (Array.isArray(profile.observedMatches) ? profile.observedMatches : []).slice(0, 200).map((key) => String(key).slice(0, 60)),
          objectiveMetricRecords: (Array.isArray(profile.objectiveMetricRecords) ? profile.objectiveMetricRecords : []).slice(0, 40).map((record) => ({
            matchKey: String(record.matchKey || "").slice(0, 60),
            numericValues: Object.fromEntries(Object.entries(record.numericValues || {}).filter(([key, value]) => key.length <= 60 && typeof value === "number" && Number.isFinite(value)).slice(0, 30)),
            booleanValues: Object.fromEntries(Object.entries(record.booleanValues || {}).filter(([key, value]) => key.length <= 60 && typeof value === "boolean").slice(0, 30)),
            textValues: Object.fromEntries(Object.entries(record.textValues || {}).filter(([key, value]) => key.length <= 60 && typeof value === "string").slice(0, 20).map(([key, value]) => [key, value.slice(0, 100)]))
          })),
          observedMatchCount: Math.min(500, Math.max(0, Number(profile.observedMatchCount) || 0)),
          observations: (Array.isArray(profile.observations) ? profile.observations : []).slice(0, 20).map((item) => ({
            matchKey: String(item.matchKey || "").slice(0, 40),
            matchForKey: String(item.matchForKey || "").slice(0, 40),
            notes: String(item.notes || "").slice(0, 1800),
            facts: (Array.isArray(item.facts) ? item.facts : []).slice(0, 20).map((fact) => ({
              name: String(fact.name || "").slice(0, 80),
              notes: String(fact.notes || "").slice(0, 300)
            }))
          })),
          pitReportCount: Math.min(100, Math.max(0, Number(profile.pitReportCount) || 0)),
          pitNotes: (Array.isArray(profile.pitNotes) ? profile.pitNotes : []).slice(0, 5).map((note) => String(note).slice(0, 1800)),
          pitFacts: (Array.isArray(profile.pitFacts) ? profile.pitFacts : []).slice(0, 20).map((fact) => ({
            name: String(fact.name || "").slice(0, 80),
            notes: String(fact.notes || "").slice(0, 300)
          })),
          robot: profile.robot && typeof profile.robot === "object" ? {
            nickname: String(profile.robot.nickname || "").slice(0, 100),
            name: String(profile.robot.name || "").slice(0, 100),
            schoolName: String(profile.robot.schoolName || "").slice(0, 120)
          } : null
        }))
      : [];
    const jevScoutingProfiles = scoutingProfiles.map((profile) => {
      const { objectiveMetricRecords, ...qualitativeProfile } = profile;
      return { ...qualitativeProfile, objectiveMetrics: summarizeObjectiveMetrics({ objectiveMetricRecords, objectiveMetricRecordCount: profile.objectiveMetricRecordCount, objectiveMetricMatchCount: profile.objectiveMetricMatchCount }) };
    });
    const request = buildJevRequest(eventData.teams, anchorTeam, {
      eventKey: event,
      matchCalibration: eventData.matchCalibration,
      scoutingProfiles: jevScoutingProfiles,
      firstEventsApi: {
        configured: eventData.first.configured,
        available: eventData.first.available,
        errors: eventData.first.errors || [],
        rankingsAvailable: Boolean(eventData.first.rankings),
        rankingRows: Array.isArray(eventData.first.rankings?.Rankings) ? eventData.first.rankings.Rankings.length
          : Array.isArray(eventData.first.rankings?.rankings) ? eventData.first.rankings.rankings.length : 0
      },
      agameEvidence: {
        rankings: eventData.agame.endpoints.rankings?.data || null,
        scheduleStrength: eventData.agame.endpoints.scheduleStrength?.data || null,
        insights: eventData.agame.endpoints.insights?.data || null,
        chaos: eventData.agame.endpoints.chaos?.data || null,
        upsets: eventData.agame.endpoints.upsets?.data || null
      },
      agameAnalytics: {
        configured: eventData.agame.configured,
        transport: eventData.agame.transport,
        gatewayAuthenticated: eventData.agame.gatewayAuthenticated,
        available: eventData.agame.available,
        availableCount: eventData.agame.availableCount,
        endpointCount: eventData.agame.endpointCount,
        endpoints: Object.fromEntries(Object.entries(eventData.agame.endpoints).map(([name, result]) => [name, { available: result.available }]))
      },
      agameSeason: {
        transport: eventData.agameSeason.transport,
        gatewayAuthenticated: eventData.agameSeason.gatewayAuthenticated,
        available: eventData.agameSeason.available,
        availableCount: eventData.agameSeason.availableCount,
        endpointCount: eventData.agameSeason.endpointCount,
        endpoints: Object.fromEntries(Object.entries(eventData.agameSeason.endpoints).map(([name, result]) => [name, { available: result.available }]))
      }
    });
    request.state.dataMethodology.agameAnalytics = {
      configured: eventData.agame.configured,
      transport: eventData.agame.transport,
      gatewayAuthenticated: eventData.agame.gatewayAuthenticated,
      available: eventData.agame.available,
      availableCount: eventData.agame.availableCount,
      endpointCount: eventData.agame.endpointCount,
      endpoints: Object.fromEntries(Object.entries(eventData.agame.endpoints).map(([name, result]) => [name, { available: result.available, error: result.error || null }]))
    };
    request.state.dataMethodology.agameSeason = {
      year: eventData.agameSeason.year,
      availableCount: eventData.agameSeason.availableCount,
      endpointCount: eventData.agameSeason.endpointCount,
      endpoints: Object.fromEntries(Object.entries(eventData.agameSeason.endpoints).map(([name, result]) => [name, { available: result.available, error: result.error || null }]))
    };
    request.state.dataMethodology.source += ' FRC Analytics (AGame) contributes event metadata, team lists, match results, qualification rankings, alliance selections, game-specific insights, schedule strength, chaos, upsets, predictions, webcast status, Nexus live status where configured, and season-wide insights. Selected-team context includes profile, summary, match statistics, OPR/DPR/CCWM, event and match history, media, honors, and regional pool points. These sources are derived or overlapping context, not independent robot-level measurements. They are excluded from historical cutoff-safe Simulation inputs unless a verified as-of-cutoff archive is available.';
    request.state.dataMethodology.firstEventsApi = {
      configured: eventData.first.configured,
      available: eventData.first.available,
      rankingsAvailable: Boolean(eventData.first.rankings),
      recordCounts: Object.fromEntries(Object.entries(eventData.first).filter(([key, value]) => Array.isArray(value)).map(([key, value]) => [key, value.length]))
    };
    request.state.dataMethodology.source += ' FIRST Events API availability and returned record counts are included as supplemental provenance; its raw payload is deliberately excluded to avoid duplicating large match records already represented by TBA and Statbotics.';
    const requestedModel = String(req.body && req.body.jevModel || '').trim();
    const model = /^[a-zA-Z0-9._:-]{1,80}$/.test(requestedModel) ? requestedModel : (process.env.JEV_MODEL || 'jev-latest');
    const evaluation = await evaluateCandidates(apiKey, model, request);
    const answers = evaluation.payload.answers;
    const answer = answers.best_pair;
    const selected = request.candidatePairs.find((pair) => pair.key === (answer && answer.choice));
    const probabilities = answer && answer.probabilities && typeof answer.probabilities === 'object'
      ? answer.probabilities : {};
    const rankedPairs = evaluation.finalists.map((pair) => ({
      first: pair.first,
      second: pair.second,
      profile: pair.profile,
      probability: probabilities[pair.key]
    })).filter((pair) => typeof pair.probability === 'number' && Number.isFinite(pair.probability))
      .sort((a, b) => b.probability - a.probability).slice(0, 10);
    const agameTeamContext = selected ? await fetchAgameTeamContext(
      [anchorTeam, selected.first.team, selected.second.team], Number(event.slice(0, 4)), agameKey
    ) : null;
    const allianceAnalysis = selected ? analyzeAlliance({
      teams: eventData.teams,
      anchorTeam,
      partnerTeams: [selected.first.team, selected.second.team],
      scoutingProfiles,
      matches: eventData.tbaMatches
    }) : null;

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      selectedPair: selected ? {
        first: selected.first, second: selected.second, profile: selected.profile
      } : null,
      insufficientEvidence: !selected,
      rankedPairs,
      confidence: answer && typeof answer.confidence === 'number' ? answer.confidence : null,
      clearBestProbability: answers.clear_best && typeof answers.clear_best.noul === 'number'
        ? answers.clear_best.noul : null,
      allianceQuality: answers.alliance_quality && typeof answers.alliance_quality.score === 'number'
        ? answers.alliance_quality.score : null,
      model: evaluation.payload.model || model,
      usage: evaluation.usage,
      candidateCount: request.candidatePairs.length,
      totalPairCount: request.allPairCount,
      dominatedPairCount: request.dominatedPairCount,
      dominanceDimensions: request.dominanceDimensions,
      evaluatedCount: evaluation.finalists.length,
      selectionRounds: evaluation.selectionRounds,
      qualificationMatchCount: eventData.qualificationMatchCount,
      matchCalibration: eventData.matchCalibration,
      agameAnalytics: {
        configured: eventData.agame.configured,
        transport: eventData.agame.transport,
        gatewayAuthenticated: eventData.agame.gatewayAuthenticated,
        available: eventData.agame.available,
        availableCount: eventData.agame.availableCount,
        endpointCount: eventData.agame.endpointCount,
        endpoints: Object.fromEntries(Object.entries(eventData.agame.endpoints).map(([name, result]) => [name, {
          available: result.available, error: result.error || null,
          status: result.status || null, errorCode: result.errorCode || null,
          blockedByCloudflare: Boolean(result.blockedByCloudflare),
          data: result.available ? result.data : null
        }]))
      },
      agameTeamContext,
      agameSeason: {
        configured: eventData.agameSeason.configured,
        transport: eventData.agameSeason.transport,
        gatewayAuthenticated: eventData.agameSeason.gatewayAuthenticated,
        available: eventData.agameSeason.available,
        availableCount: eventData.agameSeason.availableCount,
        endpointCount: eventData.agameSeason.endpointCount,
        endpoints: Object.fromEntries(Object.entries(eventData.agameSeason.endpoints).map(([name, result]) => [name, {
          available: result.available, error: result.error || null,
          data: result.available ? result.data : null
        }]))
      },
      allianceAnalysis
    });
  } catch (error) {
    if (error.status === 429) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({ error: 'TypeSafe rate limit reached. Retry shortly.' });
    }
    if (error.status === 529 || error.name === 'TimeoutError') {
      return res.status(503).json({ error: 'Jev is temporarily unavailable. Try again shortly.' });
    }
    return res.status(502).json({ error: 'Jev evaluation failed: ' + error.message });
  }
}
