const fields = {
  "tba-key": "tbaKey",
  "typesafe-key": "typesafeKey",
  "first-username": "firstUsername",
  "first-token": "firstToken",
  "agame-key": "agameKey",
  "nexus-key": "nexusKey",
  "jev-model": "jevModel"
};
const status = document.querySelector("#settings-status");
const form = document.querySelector("#settings-form");

for (const [id, key] of Object.entries(fields)) {
  const saved = sessionStorage.getItem("bionicsdraft." + key);
  if (saved) document.querySelector("#" + id).value = saved;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  for (const [id, key] of Object.entries(fields)) {
    const value = document.querySelector("#" + id).value.trim();
    if (value) sessionStorage.setItem("bionicsdraft." + key, value);
    else sessionStorage.removeItem("bionicsdraft." + key);
  }
  status.textContent = "Settings saved for this browser session. Reload the main page to use the new credentials.";
});

document.querySelector("#test-tba").addEventListener("click", async () => {
  const key = document.querySelector("#tba-key").value.trim()
    || sessionStorage.getItem("bionicsdraft.tbaKey") || "";
  if (!key) {
    status.textContent = "Enter a TBA API key first.";
    return;
  }
  status.textContent = "Testing The Blue Alliance connection...";
  try {
    const response = await fetch("/api/events?year=" + new Date().getFullYear(), {
      headers: { "x-bionics-tba-key": key }
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "HTTP " + response.status);
    status.textContent = "TBA connection successful. Retrieved " + (payload.events || []).length + " events.";
  } catch (error) {
    status.textContent = "TBA connection failed: " + error.message;
  }
});

document.querySelector("#clear-settings").addEventListener("click", () => {
  for (const key of Object.values(fields)) sessionStorage.removeItem("bionicsdraft." + key);
  for (const id of Object.keys(fields)) document.querySelector("#" + id).value = id === "jev-model" ? "jev-latest" : "";
  status.textContent = "Session credentials cleared.";
});


document.querySelector("#test-first").addEventListener("click", async () => {
  const event = document.querySelector("#test-event-key").value.trim().toLowerCase();
  const username = document.querySelector("#first-username").value.trim()
    || sessionStorage.getItem("bionicsdraft.firstUsername") || "";
  const token = document.querySelector("#first-token").value.trim()
    || sessionStorage.getItem("bionicsdraft.firstToken") || "";
  if (!/^[0-9]{4}[a-z0-9]+$/.test(event)) {
    status.textContent = "Enter a valid event key, such as 2026orore.";
    return;
  }
  if (!username || !token) {
    status.textContent = "Enter both FIRST API credentials first.";
    return;
  }
  status.textContent = "Testing FIRST Events API...";
  try {
    const response = await fetch("/api/first-status?event=" + encodeURIComponent(event), {
      headers: {
        "x-bionics-first-username": username,
        "x-bionics-first-token": token
      }
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "HTTP " + response.status);
    status.textContent = "FIRST connection successful. " + payload.teamCount + " teams, "
      + payload.matchCount + " match results, " + payload.scoreCount + " score breakdowns, and "
      + payload.rankingCount + " official rankings returned for " + event + ".";
  } catch (error) {
    status.textContent = "FIRST connection failed: " + error.message;
  }
});


document.querySelector("#test-agame").addEventListener("click", async () => {
  const event = document.querySelector("#test-event-key").value.trim().toLowerCase();
  const key = document.querySelector("#agame-key").value.trim()
    || sessionStorage.getItem("bionicsdraft.agameKey") || "";
  if (!/^[0-9]{4}[a-z0-9]+$/.test(event)) {
    status.textContent = "Enter a valid event key, such as 2026orore.";
    return;
  }
  status.textContent = key
    ? "Testing FRC Analytics (AGame) endpoints with the entered key..."
    : "Testing FRC Analytics (AGame) using the Vercel server configuration...";
  try {
    const response = await fetch("/api/agame-status?event=" + encodeURIComponent(event), {
      headers: key ? { "x-bionics-agame-key": key } : {}
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "HTTP " + response.status);
    const details = Object.entries(payload.endpoints || {})
      .map(([name, result]) => name + ": " + (result.available ? "OK" : "unavailable")).join("; ");
    const seasonDetails = Object.entries(payload.season?.endpoints || {})
      .map(([name, result]) => name + ": " + (result.available ? "OK" : "unavailable")).join("; ");
    status.textContent = "AGame connection " + (payload.available ? "successful" : "failed")
      + " (" + payload.availableCount + "/" + payload.endpointCount + " event endpoints; "
      + (payload.season?.availableCount || 0) + "/" + (payload.season?.endpointCount || 0)
      + " season endpoints). Event: " + details + " Season: " + seasonDetails;
  } catch (error) {
    status.textContent = "AGame connection failed: " + error.message;
  }
});

document.querySelector("#test-nexus").addEventListener("click", async () => {
  const event = document.querySelector("#test-event-key").value.trim().toLowerCase();
  const key = document.querySelector("#nexus-key").value.trim()
    || sessionStorage.getItem("bionicsdraft.nexusKey") || "";
  if (!/^[0-9]{4}[a-z0-9]+$/.test(event)) {
    status.textContent = "Enter a valid event key, such as 2026orore.";
    return;
  }
  status.textContent = "Testing FRC Nexus Pull API key...";
  try {
    const response = await fetch("/api/nexus?event=" + encodeURIComponent(event), {
      headers: key ? { "x-bionics-nexus-key": key } : {}
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "HTTP " + response.status);
    const events = payload.endpoints?.events;
    const tracked = events?.available && events.data?.[event];
    status.textContent = "Nexus key accepted. " + payload.availableCount + "/" + payload.endpointCount
      + " endpoints returned data. " + (tracked ? "This event is listed by Nexus." : "This event is not currently listed by Nexus; event-specific features may be unavailable.");
  } catch (error) {
    status.textContent = "Nexus connection failed: " + error.message;
  }
});
