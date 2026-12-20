import { buildJevRequest } from '../src/jev.js';

const TYPESAFE_ENDPOINT = 'https://api.typesafe.ai/v1/systemone';
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 12;
const rateLimitBuckets = new Map();

function isRateLimited(req) {
  const forwardedFor = req.headers?.['x-forwarded-for'];
  const clientIp = (typeof forwardedFor === 'string' ? forwardedFor.split(',')[0].trim() : '')
    || req.socket?.remoteAddress || 'unknown';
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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.TYPESAFE_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'Jev is not configured. Add TYPESAFE_API_KEY to the Vercel environment.' });
  }

  let request;
  try {
    request = buildJevRequest(req.body?.teams, req.body?.anchorTeam);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  if (isRateLimited(req)) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Jev request limit reached. Try again in one minute.' });
  }

  try {
    const response = await fetch(TYPESAFE_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: process.env.JEV_MODEL || 'jev-latest',
        state: request.state,
        questions: request.questions
      })
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = payload.error?.message ?? payload.error ?? `TypeSafe returned HTTP ${response.status}`;
      return res.status(response.status === 429 ? 429 : 502).json({ error: String(message) });
    }

    const answer = payload.answers?.best_pair;
    const selected = request.candidatePairs.find((pair) => pair.key === answer?.choice);
    if (!selected || !answer?.probabilities || typeof answer.probabilities !== 'object') {
      return res.status(502).json({ error: 'Jev returned an incomplete or unrecognized alliance decision.' });
    }

    const rankedPairs = request.candidatePairs
      .map((pair) => ({
        first: pair.first,
        second: pair.second,
        probability: answer.probabilities[pair.key]
      }))
      .filter((pair) => typeof pair.probability === 'number' && Number.isFinite(pair.probability))
      .sort((a, b) => b.probability - a.probability)
      .slice(0, 10);

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      selectedPair: { first: selected.first, second: selected.second },
      rankedPairs,
      confidence: answer.confidence ?? null,
      model: payload.model ?? process.env.JEV_MODEL ?? 'jev-latest',
      usage: payload.usage ?? null,
      candidateCount: request.candidatePairs.length
    });
  } catch (error) {
    return res.status(502).json({ error: `Could not reach Jev: ${error.message}` });
  }
}
