const TBA_BASE = "https://www.thebluealliance.com/api/v3";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const year = String(req.query.year ?? "");
  if (!/^\d{4}$/.test(year) || Number(year) < 1992 || Number(year) > new Date().getFullYear() + 1) {
    return res.status(400).json({ error: "Provide a valid FRC season year." });
  }

  const tbaKey = String(req.headers['x-bionics-tba-key'] || process.env.TBA_AUTH_KEY || '').trim();
  if (!tbaKey) {
    return res.status(500).json({ error: "Add a TBA API key in API settings or configure TBA_AUTH_KEY on the server." });
  }

  try {
    const response = await fetch(`${TBA_BASE}/events/${year}/simple`, {
      headers: { "X-TBA-Auth-Key": tbaKey }
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`The Blue Alliance returned ${response.status}: ${detail.slice(0, 200)}`);
    }

    const events = await response.json();
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ year: Number(year), events });
  } catch (error) {
    return res.status(502).json({ error: error.message });
  }
}
