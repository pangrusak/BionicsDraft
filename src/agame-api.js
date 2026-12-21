const BASE = 'https://frc.agameserver.org/api';

async function getJson(path, apiKey) {
  const headers = { Accept: 'application/json' };
  if (apiKey) headers['X-API-Key'] = apiKey;
  const response = await fetch(BASE + path, {
    headers,
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error('AGame ' + response.status + ': ' + detail.slice(0, 180));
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

export async function fetchAgameEventData(eventKey, apiKey = '') {
  const event = encodeURIComponent(eventKey);
  const paths = {
    insights: '/event/' + event + '/insights',
    scheduleStrength: '/event/' + event + '/schedule_strength',
    chaos: '/event/' + event + '/chaos',
    upsets: '/event/' + event + '/upsets'
  };
  const entries = await Promise.all(Object.entries(paths).map(async ([name, path]) => {
    try {
      return [name, { available: true, data: compact(await getJson(path, apiKey)) }];
    } catch (error) {
      return [name, { available: false, error: String(error.message || error).slice(0, 240) }];
    }
  }));
  const endpoints = Object.fromEntries(entries);
  const availableCount = entries.filter(([, result]) => result.available).length;
  return {
    configured: Boolean(apiKey),
    available: availableCount > 0,
    availableCount,
    endpointCount: entries.length,
    endpoints
  };
}
