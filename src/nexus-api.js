const NEXUS_BASE = "https://frc.nexus/api/v1";

async function getJson(url, apiKey) {
  const response = await fetch(url, {
    headers: { "Nexus-Api-Key": apiKey, Accept: "application/json" },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error("Nexus request failed (" + response.status + "): " + detail.slice(0, 220));
  }
  return response.json();
}

export async function fetchNexusEventData(eventKey, apiKey) {
  const event = encodeURIComponent(String(eventKey));
  const definitions = {
    events: NEXUS_BASE + "/events",
    live: NEXUS_BASE + "/event/" + event,
    pits: NEXUS_BASE + "/event/" + event + "/pits",
    map: NEXUS_BASE + "/event/" + event + "/map",
    inspection: NEXUS_BASE + "/event/" + event + "/inspection",
    teams: NEXUS_BASE + "/event/" + event + "/teams",
    alliances: NEXUS_BASE + "/event/" + event + "/alliances"
  };
  const entries = await Promise.all(Object.entries(definitions).map(async ([name, url]) => {
    try {
      return [name, { available: true, data: await getJson(url, apiKey), error: null }];
    } catch (error) {
      return [name, { available: false, data: null, error: error.message }];
    }
  }));
  const endpoints = Object.fromEntries(entries);
  const availableCount = entries.filter(([, result]) => result.available).length;
  const authFailure = entries.some(([, result]) => /Nexus request failed \((401|403)\)/.test(result.error || ""));
  return {
    eventKey: String(eventKey),
    configured: Boolean(apiKey),
    available: endpoints.events.available,
    availableCount,
    endpointCount: entries.length,
    authFailure,
    endpoints
  };
}
