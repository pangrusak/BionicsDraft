const DEFAULT_BASE = 'https://frc.agameserver.org/api';
const CACHE_TTL = 5 * 60 * 1000;

function getTransportConfig() {
  const configuredBase = String(process.env.AGAME_API_BASE_URL || '').trim();
  let base = configuredBase || DEFAULT_BASE;
  while (base.endsWith('/')) base = base.slice(0, -1);
  let parsed;
  try {
    parsed = new URL(base);
  } catch {
    throw new Error('AGAME_API_BASE_URL must be a valid HTTPS URL.');
  }
  if (parsed.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))) {
    throw new Error('AGAME_API_BASE_URL must use HTTPS.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('AGAME_API_BASE_URL cannot contain credentials, query parameters, or a fragment.');
  }
  return {
    base,
    mode: configuredBase ? 'approved-gateway' : 'direct',
    gatewayAuthenticated: Boolean(process.env.AGAME_GATEWAY_TOKEN)
  };
}
const cache = new Map();

async function getJson(path, apiKey) {
  const transport = getTransportConfig();
  const headers = { Accept: 'application/json' };
  const effectiveApiKey = apiKey || String(process.env.AGAME_API_KEY || '').trim();
  const gatewayToken = String(process.env.AGAME_GATEWAY_TOKEN || '').trim();
  if (effectiveApiKey) headers['X-API-Key'] = effectiveApiKey;
  if (gatewayToken) headers.Authorization = 'Bearer ' + gatewayToken;
  const response = await fetch(transport.base + path, {
    headers,
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) {
    const detail = await response.text();
    const cloudflareChallenge = response.status === 403 && (
      response.headers.get('cf-mitigated') === 'challenge' ||
      /Just a moment|cf-chl-|challenge-platform|Attention Required! \| Cloudflare/i.test(detail)
    );
    const error = new Error(cloudflareChallenge
      ? 'Cloudflare browser challenge (HTTP 403). AGame returned a verification page instead of API data; its administrator must allow server-to-server requests to /api/*.'
      : 'AGame HTTP ' + response.status + (response.headers.get('content-type')?.includes('text/html') ? ': HTML response instead of JSON.' : ': request failed.'));
    error.status = response.status;
    error.code = cloudflareChallenge ? 'CLOUDFLARE_CHALLENGE' : 'AGAME_HTTP_ERROR';
    error.blockedByCloudflare = cloudflareChallenge;
    throw error;
  }
  return response.json();
}

function compact(value, depth = 0) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean') {
    return typeof value === 'string' ? value.slice(0, 240) : value;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (depth >= 5) return '[depth limit]';
  if (Array.isArray(value)) return value.slice(0, 80).map((item) => compact(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).slice(0, 100).map(([key, item]) => [
      String(key).slice(0, 80), compact(item, depth + 1)
    ]));
  }
  return null;
}

async function cachedJson(path, apiKey) {
  const key = getTransportConfig().base + path;
  const current = cache.get(key);
  if (current && Date.now() - current.at < CACHE_TTL) return current.data;
  const data = compact(await getJson(path, apiKey));
  cache.set(key, { at: Date.now(), data });
  return data;
}

async function fetchEndpoints(paths, apiKey) {
  const entries = await Promise.all(Object.entries(paths).map(async ([name, path]) => {
    try {
      return [name, { available: true, data: await cachedJson(path, apiKey) }];
    } catch (error) {
      return [name, {
        available: false,
        error: String(error.message || error).slice(0, 240),
        status: Number.isInteger(error.status) ? error.status : null,
        errorCode: error.code || 'AGAME_REQUEST_FAILED',
        blockedByCloudflare: Boolean(error.blockedByCloudflare)
      }];
    }
  }));
  const endpoints = Object.fromEntries(entries);
  const availableCount = entries.filter(([, result]) => result.available).length;
  return {
    available: availableCount > 0,
    availableCount,
    endpointCount: entries.length,
    endpoints
  };
}

export async function fetchAgameEventData(eventKey, apiKey = '') {
  const event = encodeURIComponent(eventKey);
  const paths = {
    event: '/event/' + event,
    teams: '/event/' + event + '/teams',
    matches: '/event/' + event + '/matches',
    rankings: '/event/' + event + '/rankings',
    details: '/event/' + event + '/details',
    alliances: '/event/' + event + '/alliances',
    insights: '/event/' + event + '/insights',
    scheduleStrength: '/event/' + event + '/schedule_strength',
    chaos: '/event/' + event + '/chaos',
    upsets: '/event/' + event + '/upsets',
    predictions: '/predict/event/' + event,
    liveWebcast: '/event/' + event + '/webcasts/live',
    nexusEvents: '/nexus/events',
    nexusLive: '/nexus/event/' + event + '/live',
    nexusSchedule: '/nexus/event/' + event + '/schedule',
    nexusDetails: '/nexus/event/' + event + '/details'
  };
  const result = await fetchEndpoints(paths, apiKey);
  return { configured: Boolean(apiKey || process.env.AGAME_API_KEY), transport: process.env.AGAME_API_BASE_URL ? 'approved-gateway' : 'direct', gatewayAuthenticated: Boolean(process.env.AGAME_GATEWAY_TOKEN), ...result };
}

export async function fetchAgameTeamContext(teamNumbers, year, apiKey = '') {
  const teams = [...new Set((teamNumbers || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 3);
  const teamResults = await Promise.all(teams.map(async (team) => {
    const id = encodeURIComponent(team);
    const season = encodeURIComponent(year);
    const paths = {
      profile: '/team/' + id + '?year=' + season,
      summary: '/team/' + id + '/summary/' + season,
      matchStats: '/team/' + id + '/match-stats/' + season,
      oprs: '/team/' + id + '/oprs/' + season,
      events: '/team/' + id + '/events/' + season,
      matches: '/team/' + id + '/matches/' + season,
      media: '/team/' + id + '/media?year=' + season,
      honors: '/team/' + id + '/honors',
      regionalPool: '/insights/team/' + id + '/pool/' + season
    };
    const result = await fetchEndpoints(paths, apiKey);
    return [team, result];
  }));
  const pairs = [];
  for (let i = 0; i < teams.length; i += 1) {
    for (let j = i + 1; j < teams.length; j += 1) pairs.push([teams[i], teams[j]]);
  }
  const comparisonRows = await Promise.all(pairs.map(async ([a, b]) => {
    const [comparison, headToHead] = await Promise.all([
      fetchEndpoints({ comparison: '/teams/compare/' + a + '/' + b + '/' + year }, apiKey),
      fetchEndpoints({ headToHead: '/teams/' + a + '/vs/' + b + '/' + year }, apiKey)
    ]);
    return [a + '_' + b, {
      comparison: comparison.endpoints.comparison,
      headToHead: headToHead.endpoints.headToHead
    }];
  }));
  const comparisons = Object.fromEntries(comparisonRows);
  return {
    configured: Boolean(apiKey || process.env.AGAME_API_KEY),
    transport: process.env.AGAME_API_BASE_URL ? 'approved-gateway' : 'direct',
    gatewayAuthenticated: Boolean(process.env.AGAME_GATEWAY_TOKEN),
    teams: Object.fromEntries(teamResults),
    comparisons
  };
}


export async function fetchAgameSeasonData(year, apiKey = '') {
  const season = encodeURIComponent(year);
  const paths = {
    years: '/years',
    events: '/events/' + season,
    summary: '/insights/season/' + season + '/summary',
    weekly: '/insights/season/' + season + '/weekly',
    alliances: '/insights/season/' + season + '/alliances',
    regionalPool: '/insights/regional_pool/' + season,
    topTeamsCopr: '/insights/top_teams_copr/' + season
  };
  const result = await fetchEndpoints(paths, apiKey);
  return { configured: Boolean(apiKey || process.env.AGAME_API_KEY), year: Number(year), transport: process.env.AGAME_API_BASE_URL ? 'approved-gateway' : 'direct', gatewayAuthenticated: Boolean(process.env.AGAME_GATEWAY_TOKEN), ...result };
}
