import { fetchFirstEventData } from '../src/first-api.js';

function collection(payload, keys) {
  if (Array.isArray(payload)) return payload;
  for (const key of keys) {
    if (Array.isArray(payload && payload[key])) return payload[key];
  }
  return [];
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const event = String(req.query.event || '').trim();
  if (!/^[0-9]{4}[a-z0-9]+$/i.test(event)) {
    return res.status(400).json({ error: 'Provide a valid event key, e.g. 2026orore.' });
  }
  const first = await fetchFirstEventData(event, {
    FIRST_API_USERNAME: String(req.headers['x-bionics-first-username'] || process.env.FIRST_API_USERNAME || '').trim(),
    FIRST_API_TOKEN: String(req.headers['x-bionics-first-token'] || process.env.FIRST_API_TOKEN || '').trim()
  });
  if (!first.configured) {
    return res.status(400).json({ error: 'FIRST_API_USERNAME and FIRST_API_TOKEN are not configured.' });
  }
  const teams = collection(first.teams, ['Teams', 'teams']);
  const matches = collection(first.matches, ['Matches', 'matches']);
  const scores = collection(first.scores, ['MatchScores', 'matchScores', 'Scores', 'scores']);
  const rankings = collection(first.rankings, ['Rankings', 'rankings']);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(first.available ? 200 : 502).json({
    event,
    available: first.available,
    teamCount: teams.length,
    matchCount: matches.length,
    scoreCount: scores.length,
    rankingCount: rankings.length,
    errors: first.errors || []
  });
}
