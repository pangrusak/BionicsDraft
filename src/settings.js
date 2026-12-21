const fields = {
  "tba-key": "tbaKey",
  "typesafe-key": "typesafeKey",
  "first-username": "firstUsername",
  "first-token": "firstToken",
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
