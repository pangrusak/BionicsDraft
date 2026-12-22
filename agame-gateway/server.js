import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';

const UPSTREAM = 'https://frc.agameserver.org/api';
const CACHE_TTL_MS = 60_000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 120;
const cache = new Map();
const rateBuckets = new Map();

function authorized(header, expected) {
  if (!expected || !header?.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(header.slice(7));
  const secret = Buffer.from(expected);
  return supplied.length === secret.length && timingSafeEqual(supplied, secret);
}

function allowedApiPath(pathname) {
  return pathname === '/years' ||
    /^\/(event|events|team|teams|predict|insights|nexus)(\/|$)/.test(pathname);
}

function rateLimited(ip, now = Date.now()) {
  const current = rateBuckets.get(ip);
  if (!current || now - current.startedAt >= RATE_WINDOW_MS) {
    rateBuckets.set(ip, { startedAt: now, count: 1 });
    return false;
  }
  current.count += 1;
  return current.count > RATE_LIMIT;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

export function createGatewayServer({
  token = process.env.AGAME_GATEWAY_TOKEN || '',
  apiKey = process.env.AGAME_API_KEY || '',
  fetchImpl = globalThis.fetch
} = {}) {
  return http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      return send(res, 200, { ok: true, service: 'bionicsdraft-agame-gateway' });
    }
    if (!authorized(req.headers.authorization, token)) {
      return send(res, 401, { error: 'Unauthorized' });
    }
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return send(res, 405, { error: 'Method not allowed' });
    }

    const requestUrl = new URL(req.url, 'http://gateway.local');
    if (!requestUrl.pathname.startsWith('/api/') || !allowedApiPath(requestUrl.pathname.slice(4))) {
      return send(res, 404, { error: 'AGame API route not allowed' });
    }

    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
    if (rateLimited(ip)) {
      return send(res, 429, { error: 'Gateway rate limit reached' }, { 'retry-after': '60' });
    }

    const upstreamPath = requestUrl.pathname.slice(4) + requestUrl.search;
    const cacheKey = createHash('sha256').update(upstreamPath + '\\0' + (incomingKey || apiKey)).digest('hex');
    const cached = cache.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      return send(res, cached.status, cached.body, { 'x-agame-gateway-cache': 'HIT' });
    }

    const headers = { Accept: 'application/json' };
    const incomingKey = String(req.headers['x-api-key'] || '').trim();
    if (incomingKey || apiKey) headers['X-API-Key'] = incomingKey || apiKey;

    try {
      const upstream = await fetchImpl(UPSTREAM + upstreamPath, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(12_000)
      });
      const contentType = upstream.headers.get('content-type') || '';
      if (upstream.status === 403 && (
        upstream.headers.get('cf-mitigated') === 'challenge' ||
        /text\/html/i.test(contentType)
      )) {
        return send(res, 403, {
          error: 'AGame Cloudflare challenge still blocks the gateway. The gateway egress must be authorized by the AGame administrator.',
          code: 'CLOUDFLARE_CHALLENGE'
        }, { 'cf-mitigated': 'challenge', 'x-agame-gateway': '1' });
      }
      const raw = await upstream.text();
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return send(res, upstream.status, { error: 'AGame returned a non-JSON response', status: upstream.status }, { 'x-agame-gateway': '1' });
      }
      if (upstream.ok) cache.set(cacheKey, { at: Date.now(), status: upstream.status, body });
      return send(res, upstream.status, body, { 'x-agame-gateway': '1', 'x-agame-gateway-cache': 'MISS' });
    } catch (error) {
      return send(res, 502, { error: 'AGame upstream request failed', detail: String(error.message || error).slice(0, 180) }, { 'x-agame-gateway': '1' });
    }
  });
}

const isMain = process.argv[1] && new URL(import.meta.url).pathname === process.argv[1].replaceAll('\\\\', '/');
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  createGatewayServer().listen(port, '0.0.0.0', () => {
    process.stdout.write('AGame gateway listening on ' + port + '\\n');
  });
}
