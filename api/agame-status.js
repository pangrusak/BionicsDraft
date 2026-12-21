import { fetchAgameEventData, fetchAgameSeasonData } from '../src/agame-api.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const event = String(req.query.event || '').trim();
  if (!/^[0-9]{4}[a-z0-9]+$/i.test(event)) {
    return res.status(400).json({ error: 'Provide a valid event key, e.g. 2026orore.' });
  }
  const key = String(req.headers['x-bionics-agame-key'] || process.env.AGAME_API_KEY || '').trim();
  if (!key) return res.status(400).json({ error: 'Configure AGAME_API_KEY in Vercel or enter an AGame API key in Settings.' });
  const [result, season] = await Promise.all([
    fetchAgameEventData(event, key),
    fetchAgameSeasonData(Number(event.slice(0, 4)), key)
  ]);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(result.available ? 200 : 502).json({
    event,
    available: result.available,
    availableCount: result.availableCount,
    endpointCount: result.endpointCount,
    endpoints: Object.fromEntries(Object.entries(result.endpoints).map(([name, value]) => [name, {
      available: value.available, error: value.error || null
    }])),
    season: {
      available: season.available,
      availableCount: season.availableCount,
      endpointCount: season.endpointCount,
      endpoints: Object.fromEntries(Object.entries(season.endpoints).map(([name, value]) => [name, {
        available: value.available, error: value.error || null
      }]))
    }
  });
}
