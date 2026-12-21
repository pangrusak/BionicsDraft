const FIRST_BASE = 'https://frc-api.firstinspires.org/v3.0';

export function hasFirstCredentials(env = process.env) {
  return Boolean(env.FIRST_API_USERNAME && env.FIRST_API_TOKEN);
}

export async function fetchFirstEventData(eventKey, env = process.env) {
  if (!hasFirstCredentials(env)) {
    return { configured: false, available: false, reason: 'FIRST API credentials are not configured.' };
  }

  const match = String(eventKey).match(/^(\d{4})([a-z0-9]+)$/i);
  if (!match) return { configured: true, available: false, reason: 'Invalid FRC event key.' };

  const [, season, eventCode] = match;
  const authorization = 'Basic ' + Buffer.from(
    env.FIRST_API_USERNAME + ':' + env.FIRST_API_TOKEN
  ).toString('base64');
  const headers = { Authorization: authorization, Accept: 'application/json' };
  const base = FIRST_BASE + '/' + season;
  const urls = {
    teams: base + '/teams?eventCode=' + encodeURIComponent(eventCode.toUpperCase()),
    matches: base + '/matches/' + encodeURIComponent(eventCode.toUpperCase()) + '?tournamentLevel=Qualification',
    scores: base + '/scores/' + encodeURIComponent(eventCode.toUpperCase()) + '/Qualification',
    rankings: base + '/rankings/' + encodeURIComponent(eventCode.toUpperCase())
  };

  const fetchOne = async (url) => {
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(12_000)
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error('FIRST API returned HTTP ' + response.status + ': ' + detail.slice(0, 180));
    }
    return response.json();
  };

  const results = await Promise.allSettled([
    fetchOne(urls.teams),
    fetchOne(urls.matches),
    fetchOne(urls.scores),
    fetchOne(urls.rankings)
  ]);
  const teams = results[0].status === 'fulfilled' ? results[0].value : null;
  const matches = results[1].status === 'fulfilled' ? results[1].value : null;
  const scores = results[2].status === 'fulfilled' ? results[2].value : null;
  const rankings = results[3].status === 'fulfilled' ? results[3].value : null;
  const errors = results.filter((result) => result.status === 'rejected')
    .map((result) => result.reason && result.reason.message || 'Unknown FIRST API error');

  return {
    configured: true,
    available: Boolean(teams || matches || scores),
    teams,
    matches,
    scores,
    rankings,
    errors
  };
}
