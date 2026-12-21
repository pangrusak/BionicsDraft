import { fetchNexusEventData } from "../src/nexus-api.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const event = String(req.query.event || "").trim();
  if (!/^[0-9]{4}[a-z0-9]+$/i.test(event)) {
    return res.status(400).json({ error: "Provide a valid event key, e.g. 2026orore." });
  }
  const apiKey = String(req.headers["x-bionics-nexus-key"] || process.env.NEXUS_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(503).json({ error: "Configure NEXUS_API_KEY on the server or enter a Nexus Pull API key in Settings." });
  }
  try {
    const result = await fetchNexusEventData(event, apiKey);
    res.setHeader("Cache-Control", "no-store");
    if (result.authFailure) {
      return res.status(502).json({ error: "Nexus rejected the API key. Check that this is a Pull key and that it is valid.", ...result });
    }
    if (!result.endpoints.events.available) {
      return res.status(502).json({ error: "Could not verify the Nexus key against the active events endpoint.", ...result });
    }
    return res.status(200).json(result);
  } catch (error) {
    return res.status(502).json({ error: "Nexus request failed: " + error.message });
  }
}
