const form = document.querySelector("#event-form");
const yearSelect = document.querySelector("#event-year");
const eventSelect = document.querySelector("#event-select");
const includeUnofficialInput = document.querySelector("#include-unofficial");
const customEventInput = document.querySelector("#custom-event-key");
const eventListStatus = document.querySelector("#event-list-status");
const statusNode = document.querySelector("#status");
const teamsNode = document.querySelector("#teams");
const alliancesNode = document.querySelector("#alliances");
const summaryNode = document.querySelector("#alliance-summary");

const number = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const fixed = (value) => number(value).toFixed(1);

function initializeYears() {
  const currentYear = new Date().getFullYear();
  for (let year = currentYear + 1; year >= 1992; year--) {
    const option = document.createElement("option");
    option.value = String(year);
    option.textContent = String(year);
    yearSelect.append(option);
  }
  yearSelect.value = String(currentYear);
}

async function loadEvents(year) {
  eventSelect.replaceChildren(new Option("Loading events...", ""));
  eventListStatus.textContent = `Loading ${year} events from The Blue Alliance...`;
  try {
    const response = await fetch(`/api/events?year=${encodeURIComponent(year)}`);
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? `Request failed: ${response.status}`);

    eventSelect.replaceChildren(new Option("Choose an event", ""));
    // TBA event types: 0 Regional, 1 District, 2 District Championship,
    // 3 Championship, 5 Festival of Champions. Exclude Other, Offseason,
    // and Preseason events from the default competition list.
    const officialEventTypes = new Set([0, 1, 2, 3, 5]);
    const allEvents = payload.events ?? [];
    // Use the user's local calendar week (Sunday through Saturday).
    const today = new Date();
    const weekStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    weekStart.setDate(weekStart.getDate() - weekStart.getDay());
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    const toDateKey = (date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const weekStartKey = toDateKey(weekStart);
    const weekEndKey = toDateKey(weekEnd);
    const includeUnofficial = includeUnofficialInput.checked;
    const events = allEvents
      .filter((event) => {
        if (!includeUnofficial && !officialEventTypes.has(event.event_type)) return false;
        const start = event.start_date ?? "";
        const end = event.end_date ?? start;
        return start && end && start <= weekEndKey && end >= weekStartKey;
      })
      .sort((a, b) => (a.start_date ?? "").localeCompare(b.start_date ?? ""));
    for (const event of events) {
      const option = document.createElement("option");
      option.value = event.key;
      const location = [event.city, event.state_prov, event.country].filter(Boolean).join(", ");
      const unofficialLabel = officialEventTypes.has(event.event_type) ? "" : " [Unofficial]";
      option.textContent = `${event.name ?? event.key}${unofficialLabel}${location ? ` — ${location}` : ""} (${event.key})`;
      eventSelect.append(option);
    }
    const eventScope = includeUnofficial ? "events (official and unofficial)" : "official events";
    eventListStatus.textContent = events.length
      ? `Found ${events.length} ${eventScope} this week (${weekStartKey} to ${weekEndKey}).`
      : `No ${eventScope} this week (${weekStartKey} to ${weekEndKey}). You can enter an event ID manually.`;
  } catch (error) {
    eventSelect.replaceChildren(new Option("Event list unavailable", ""));
    eventListStatus.textContent = `Could not load event list: ${error.message}. You can still enter an event ID manually.`;
  }
}

function getRecord(teamEvent) {
  const record = teamEvent.record?.qual ?? teamEvent.record ?? {};
  const wins = record.wins ?? 0;
  const losses = record.losses ?? 0;
  const ties = record.ties ?? 0;
  return `${wins}-${losses}-${ties}`;
}

function normalizeTeam(teamEvent, tbaTeam = null) {
  const breakdown = teamEvent.epa?.breakdown ?? {};
  const qual = teamEvent.record?.qual ?? {};
  return {
    team: number(teamEvent.team),
    name: teamEvent.team_name ?? tbaTeam?.nickname ?? "",
    total: number(teamEvent.epa?.total_points),
    auto: number(breakdown.auto_points),
    teleop: number(breakdown.teleop_points),
    endgame: number(breakdown.endgame_points),
    rank: qual.rank ?? teamEvent.rank ?? null,
    record: getRecord(teamEvent)
  };
}

function renderTeams(teams) {
  teamsNode.replaceChildren();
  for (const team of [...teams].sort((a, b) => a.team - b.team)) {
    const row = document.createElement("tr");
    const values = [team.team, team.name || "—", fixed(team.total), fixed(team.auto),
      fixed(team.teleop), fixed(team.endgame), team.rank ?? "—", team.record];
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    teamsNode.append(row);
  }
}

function rankPartners(teams, anchorNumber) {
  const anchor = teams.find((team) => team.team === anchorNumber);
  if (!anchor) throw new Error(`Anchor team ${anchorNumber} was not found in this event.`);

  const candidates = teams.filter((team) => team.team !== anchorNumber);
  const combinations = [];
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const first = candidates[i], second = candidates[j];
      combinations.push({
        first, second,
        total: anchor.total + first.total + second.total,
        auto: anchor.auto + first.auto + second.auto,
        teleop: anchor.teleop + first.teleop + second.teleop,
        endgame: anchor.endgame + first.endgame + second.endgame
      });
    }
  }
  return combinations.sort((a, b) => b.total - a.total).slice(0, 25);
}

function renderAlliances(combinations, anchorNumber) {
  alliancesNode.replaceChildren();
  for (const combination of combinations) {
    const row = document.createElement("tr");
    const values = [
      `${combination.first.team} ${combination.first.name}`,
      `${combination.second.team} ${combination.second.name}`,
      fixed(combination.total), fixed(combination.auto),
      fixed(combination.teleop), fixed(combination.endgame)
    ];
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    alliancesNode.append(row);
  }
  summaryNode.textContent = `Top 25 pairs for anchor team ${anchorNumber}, ranked by combined Statbotics EPA. This is a baseline, not a final alliance recommendation.`;
}

yearSelect.addEventListener("change", () => loadEvents(yearSelect.value));
includeUnofficialInput.addEventListener("change", () => loadEvents(yearSelect.value));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const eventKey = customEventInput.value.trim() || eventSelect.value;
  const anchorNumber = number(document.querySelector("#anchor-team").value);
  if (!eventKey) {
    statusNode.textContent = "Choose an event or enter an event ID.";
    return;
  }

  statusNode.textContent = "Loading event data...";
  teamsNode.replaceChildren();
  alliancesNode.replaceChildren();
  summaryNode.textContent = "Loading...";

  try {
    const response = await fetch(`/api/event?event=${encodeURIComponent(eventKey)}`);
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? `Request failed: ${response.status}`);

    const tbaTeams = new Map((payload.tba.teams ?? []).map((team) => [
      number(String(team.key ?? "").replace("frc", "")), team
    ]));
    const teams = (payload.statbotics.teamEvents ?? []).map((item) =>
      normalizeTeam(item, tbaTeams.get(number(item.team)))
    );
    if (!teams.length) throw new Error("Statbotics returned no team data for this event.");

    renderTeams(teams);
    renderAlliances(rankPartners(teams, anchorNumber), anchorNumber);
    statusNode.textContent = `Loaded ${teams.length} teams and ${payload.tba.matches.length} TBA matches for ${eventKey}.`;
  } catch (error) {
    statusNode.textContent = `Error: ${error.message}`;
    summaryNode.textContent = "Could not calculate alliances.";
  }
});

initializeYears();
loadEvents(yearSelect.value);
