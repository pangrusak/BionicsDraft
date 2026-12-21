import { fetchFirstEventData } from '../src/first-api.js';
import { fetchAgameEventData } from '../src/agame-api.js';

const STATBOTICS_BASE = "https://api-statbotics.popcornpenguins.com/v3";
const TBA_BASE = "https://www.thebluealliance.com/api/v3";

async function getJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Upstream request failed (${response.status}): ${detail.slice(0, 250)}`);
  }
  return response.json();
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const event = String(req.query.event ?? "").trim();
  if (!/^[0-9]{4}[a-z0-9]+$/i.test(event)) {
    return res.status(400).json({ error: "Provide a valid event key, e.g. 2026mawne." });
  }

  const tbaKey = String(req.headers['x-bionics-tba-key'] || process.env.TBA_AUTH_KEY || '').trim();
  if (!tbaKey) {
    return res.status(500).json({ error: "TBA_AUTH_KEY is not configured on the server." });
  }

  try {
    const headers = { "X-TBA-Auth-Key": tbaKey };
    const agameKey = String(req.headers['x-bionics-agame-key'] || process.env.AGAME_API_KEY || '').trim();
    const [teamEvents, statboticsMatches, tbaTeams, tbaMatches, first, agame] = await Promise.all([
      getJson(`${STATBOTICS_BASE}/team_events?event=${encodeURIComponent(event)}&limit=1000`),
      getJson(`${STATBOTICS_BASE}/matches?event=${encodeURIComponent(event)}&limit=1000`),
      getJson(`${TBA_BASE}/event/${encodeURIComponent(event)}/teams/simple`, { headers }),
      getJson(`${TBA_BASE}/event/${encodeURIComponent(event)}/matches/simple`, { headers }),
      fetchFirstEventData(event, {
        FIRST_API_USERNAME: String(req.headers['x-bionics-first-username'] || process.env.FIRST_API_USERNAME || '').trim(),
        FIRST_API_TOKEN: String(req.headers['x-bionics-first-token'] || process.env.FIRST_API_TOKEN || '').trim()
      }),
      fetchAgameEventData(event, agameKey)
    ]);

    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      event,
      statbotics: {
        teamEvents,
        matches: statboticsMatches
      },
      tba: {
        teams: tbaTeams,
        matches: tbaMatches
      },
      first,
      agame
    });
  } catch (error) {
    return res.status(502).json({ error: error.message });
  }
}
