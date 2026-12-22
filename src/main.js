import { normalizeBionicScoutingExports, parseExport } from "./bionic-scouting.js";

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
const jevStatusNode = document.querySelector("#jev-status");
const jevSummaryNode = document.querySelector("#jev-summary");
const jevAlliancesNode = document.querySelector("#jev-alliances");
const scoutingFilesInput = document.querySelector("#scouting-files");
const scoutingStatusNode = document.querySelector("#scouting-status");
const roleAnalysisNode = document.querySelector("#role-analysis");
const roleSummaryNode = document.querySelector("#role-summary");
const roleOverlapNode = document.querySelector("#role-overlap");
const reliabilityNode = document.querySelector("#reliability-analysis");
const objectiveMetricsNode = document.querySelector("#objective-metrics-analysis");
const objectiveBooleanNode = document.querySelector("#objective-boolean-analysis");
const disagreementNode = document.querySelector("#disagreement-analysis");
const disagreementSummaryNode = document.querySelector("#disagreement-summary");
const strategySummaryNode = document.querySelector("#strategy-summary");
const strategyPrioritiesNode = document.querySelector("#strategy-priorities");
const strategyCaveatNode = document.querySelector("#strategy-caveat");
let scoutingProfiles = [];
let lastEvaluation = null;
const exportButton = document.querySelector("#export-report");
const exportCsvButton = document.querySelector("#export-shortlist-csv");
const draftBoardNode = document.querySelector("#draft-board");
const DRAFT_BOARD_KEY = "bionicsdraft.draftBoard";

// Register the primary form handler before optional UI initialization can fail.
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const eventKey = customEventInput.value.trim() || eventSelect.value;
  const anchorInput = document.querySelector("#anchor-team");
  const anchorNumber = number(anchorInput.value);

  // Keep the current values as the form reset defaults too. This prevents
  // any reset triggered during the load flow from restoring the hard-coded
  // team 4909 and clearing a manually entered event ID.
  customEventInput.defaultValue = eventKey;
  anchorInput.defaultValue = String(anchorNumber);

  // Keep shareable event state in the URL without triggering a navigation.
  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.delete("event");
  nextUrl.searchParams.set("custom-event", eventKey);
  nextUrl.searchParams.set("team", String(anchorNumber));
  window.history.replaceState({}, "", nextUrl);

  if (!eventKey) {
    statusNode.textContent = "Choose an event or enter an event ID.";
    return;
  }

  lastEvaluation = null;
  exportButton.disabled = true;
  exportCsvButton.disabled = true;
  statusNode.textContent = "Loading event data...";
  teamsNode.replaceChildren();
  alliancesNode.replaceChildren();
  summaryNode.textContent = "Loading...";
  jevStatusNode.textContent = "Waiting for event data.";
  jevSummaryNode.textContent = "No Jev evaluation yet.";
  jevAlliancesNode.replaceChildren();
  renderAllianceAnalysis(null);

  try {
    const response = await fetch(`/api/event?event=${encodeURIComponent(eventKey)}`, { headers: credentialHeaders() });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? `Request failed: ${response.status}`);

    const tbaTeams = new Map((payload.tba.teams ?? []).map((team) => [
      number(String(team.key ?? "").replace("frc", "")), team
    ]));
    const firstRankingRows = payload.first?.rankings?.Rankings
      ?? payload.first?.rankings?.rankings ?? payload.first?.rankings?.data ?? [];
    const firstRankings = new Map((Array.isArray(firstRankingRows) ? firstRankingRows : []).map((item) => [
      number(item.teamNumber ?? item.TeamNumber ?? item.team ?? item.team_number), item
    ]));
    const teams = (payload.statbotics.teamEvents ?? []).map((item) =>
      normalizeTeam(item, tbaTeams.get(number(item.team)), firstRankings.get(number(item.team)))
    );
    if (!teams.length) throw new Error("Statbotics returned no team data for this event.");

    renderTeams(teams);
    renderAlliances(rankPartners(teams, anchorNumber), anchorNumber);
    const firstRankingCount = firstRankingRows.length;
    const firstStatus = payload.first?.available
      ? ` FIRST Events API loaded${firstRankingCount ? `, including ${firstRankingCount} official team rankings` : ', but no official rankings were returned'}.`
      : payload.first?.configured ? " FIRST Events API unavailable for this event." : " FIRST API credentials not configured.";
    statusNode.textContent = `Loaded ${teams.length} teams and ${payload.tba.matches.length} TBA matches for ${eventKey}.` + firstStatus;
    loadNexusContext(eventKey);
    await evaluateWithJev(eventKey, anchorNumber);
  } catch (error) {
    statusNode.textContent = `Error: ${error.message}`;
    summaryNode.textContent = "Could not calculate alliances.";
  }
});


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

function credentialHeaders() {
  const headers = {};
  const values = {
    "x-bionics-tba-key": "tbaKey",
    "x-bionics-typesafe-key": "typesafeKey",
    "x-bionics-first-username": "firstUsername",
    "x-bionics-first-token": "firstToken",
    "x-bionics-agame-key": "agameKey",
    "x-bionics-nexus-key": "nexusKey"
  };
  for (const [header, key] of Object.entries(values)) {
    const value = sessionStorage.getItem("bionicsdraft." + key);
    if (value) headers[header] = value;
  }
  return headers;
}

async function loadEvents(year) {
  eventSelect.replaceChildren(new Option("Loading events...", ""));
  eventListStatus.textContent = `Loading ${year} events from The Blue Alliance...`;
  try {
    const response = await fetch(`/api/events?year=${encodeURIComponent(year)}`, { headers: credentialHeaders() });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? `Request failed: ${response.status}`);

    eventSelect.replaceChildren(new Option("Choose an event", ""));
    const officialEventTypes = new Set([0, 1, 2, 3, 5]);
    const allEvents = payload.events ?? [];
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
  const { wins, losses, ties } = record;
  if (wins == null || losses == null || ties == null) return null;
  return `${wins}-${losses}-${ties}`;
}

function normalizeTeam(teamEvent, tbaTeam = null, firstRanking = null) {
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
    record: getRecord(teamEvent),
    firstRank: firstRanking?.rank ?? firstRanking?.Rank ?? null,
    firstRecord: (() => {
      const record = firstRanking?.record ?? firstRanking?.Record ?? firstRanking ?? {};
      const wins = record.wins ?? record.Wins;
      const losses = record.losses ?? record.Losses;
      const ties = record.ties ?? record.Ties;
      return wins == null || losses == null || ties == null ? null : `${wins}-${losses}-${ties}`;
    })()
  };
}

function renderTeams(teams) {
  teamsNode.replaceChildren();
  for (const team of [...teams].sort((a, b) => a.team - b.team)) {
    const row = document.createElement("tr");
    const values = [team.team, team.name || "—", fixed(team.total), fixed(team.auto),
      fixed(team.teleop), fixed(team.endgame), team.rank ?? "—", team.record ?? "—",
      team.firstRank ?? "—", team.firstRecord ?? "—"];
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

function readDraftBoard() {
  try {
    const value = JSON.parse(localStorage.getItem(DRAFT_BOARD_KEY) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function writeDraftBoard(items) {
  localStorage.setItem(DRAFT_BOARD_KEY, JSON.stringify(items));
  renderDraftBoard();
}

function renderDraftBoard() {
  if (!draftBoardNode) return;
  draftBoardNode.replaceChildren();
  const items = readDraftBoard();
  const summary = document.querySelector("#draft-board-summary");
  const counts = Object.fromEntries(["Target", "Contacted", "Picked", "Pass"].map((status) =>
    [status, items.filter((item) => (item.status || "Target") === status).length]));
  if (summary) {
    summary.textContent = items.length
      ? items.length + " saved pair(s): " + Object.entries(counts).map(([status, count]) => status + " " + count).join(" · ") + "."
      : "No saved partner pairs yet.";
  }
  const picked = items.filter((item) => item.status === "Picked");
  const teamUses = new Map();
  for (const item of picked) {
    for (const team of [item.first?.team, item.second?.team]) {
      const key = [item.event, item.anchorTeam, team].join(":");
      if (!teamUses.has(key)) teamUses.set(key, []);
      teamUses.get(key).push(item);
    }
  }
  const conflicts = [...teamUses.entries()].filter(([, entries]) => entries.length > 1);
  const conflictNode = document.querySelector("#draft-board-conflicts");
  if (conflictNode) {
    conflictNode.textContent = conflicts.length
      ? "Conflict: picked teams appear in multiple pairs: " + conflicts.map(([key]) => key.split(":").at(-1)).join(", ") + ". Review these selections."
      : "No duplicate-team conflicts among pairs marked Picked.";
    conflictNode.classList.toggle("warning", conflicts.length > 0);
  }
  if (!items.length) {
    const empty = document.createElement("p");
    empty.textContent = "Add pairs from a Jev shortlist to build your working draft board.";
    draftBoardNode.append(empty);
    return;
  }
  for (const item of items) {
    const row = document.createElement("tr");
    const teamCell = document.createElement("td");
    teamCell.textContent = item.first.team + " " + item.first.name + " + " + item.second.team + " " + item.second.name;
    row.append(teamCell);
    const eventCell = document.createElement("td");
    eventCell.textContent = item.event + " · anchor " + item.anchorTeam;
    row.append(eventCell);
    const probabilityCell = document.createElement("td");
    probabilityCell.textContent = Number.isFinite(item.probability) ? (item.probability * 100).toFixed(2) + "%" : "—";
    row.append(probabilityCell);
    const statusCell = document.createElement("td");
    const select = document.createElement("select");
    for (const status of ["Target", "Contacted", "Picked", "Pass"]) {
      const option = new Option(status, status);
      select.append(option);
    }
    select.value = item.status || "Target";
    select.addEventListener("change", () => {
      const next = readDraftBoard().map((entry) => entry.id === item.id ? { ...entry, status: select.value } : entry);
      writeDraftBoard(next);
    });
    statusCell.append(select);
    row.append(statusCell);
    const noteCell = document.createElement("td");
    const note = document.createElement("input");
    note.type = "text";
    note.maxLength = 240;
    note.placeholder = "Scout / strategy note";
    note.value = item.note || "";
    note.addEventListener("change", () => {
      const next = readDraftBoard().map((entry) => entry.id === item.id ? { ...entry, note: note.value } : entry);
      writeDraftBoard(next);
    });
    noteCell.append(note);
    row.append(noteCell);
    const actionCell = document.createElement("td");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => writeDraftBoard(readDraftBoard().filter((entry) => entry.id !== item.id)));
    actionCell.append(remove);
    row.append(actionCell);
    draftBoardNode.append(row);
  }
}

function savePairToDraftBoard(pair, eventKey, anchorTeam) {
  const items = readDraftBoard();
  const id = eventKey + ":" + anchorTeam + ":" + pair.first.team + ":" + pair.second.team;
  if (items.some((item) => item.id === id)) {
    jevStatusNode.textContent = "That pair is already on your draft board.";
    return;
  }
  items.push({
    id, event: eventKey, anchorTeam,
    first: { team: pair.first.team, name: pair.first.name || "" },
    second: { team: pair.second.team, name: pair.second.name || "" },
    probability: pair.probability, status: "Target", note: ""
  });
  writeDraftBoard(items);
  jevStatusNode.textContent = "Saved pair " + pair.first.team + " + " + pair.second.team + " to the local draft board.";
}


function renderNexusPitMap(mapData) {
  const container = document.querySelector("#nexus-pit-map");
  if (!container) return;
  container.replaceChildren();
  if (!mapData?.size?.x || !mapData?.size?.y || !mapData.pits) {
    container.textContent = "No pit map is published for this event.";
    return;
  }
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 " + mapData.size.x + " " + mapData.size.y);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Nexus event pit map");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "auto");
  svg.style.maxWidth = "900px";
  svg.style.background = "#f5f7f3";
  svg.style.border = "1px solid #d9e2da";
  svg.style.borderRadius = "6px";
  const addRect = (item, fill, stroke) => {
    if (!item?.position || !item?.size) return;
    const rect = document.createElementNS(ns, "rect");
    rect.setAttribute("x", item.position.x);
    rect.setAttribute("y", item.position.y);
    rect.setAttribute("width", item.size.x);
    rect.setAttribute("height", item.size.y);
    rect.setAttribute("fill", fill);
    rect.setAttribute("stroke", stroke);
    rect.setAttribute("stroke-width", "3");
    svg.append(rect);
  };
  for (const wall of Object.values(mapData.walls || {})) addRect(wall, "#d5d9d5", "#89948c");
  for (const area of Object.values(mapData.areas || {})) {
    addRect(area, "#e8f0e9", "#8ca895");
    if (area.position && area.size && area.label) {
      const label = document.createElementNS(ns, "text");
      label.setAttribute("x", area.position.x + area.size.x / 2);
      label.setAttribute("y", area.position.y + area.size.y / 2);
      label.setAttribute("text-anchor", "middle");
      label.setAttribute("font-size", "18");
      label.setAttribute("fill", "#173c30");
      label.textContent = area.label;
      svg.append(label);
    }
  }
  for (const [pitName, pit] of Object.entries(mapData.pits)) {
    addRect(pit, "#ffffff", "#286348");
    if (pit.position && pit.size) {
      const label = document.createElementNS(ns, "text");
      label.setAttribute("x", pit.position.x + pit.size.x / 2);
      label.setAttribute("y", pit.position.y + pit.size.y / 2 - 4);
      label.setAttribute("text-anchor", "middle");
      label.setAttribute("font-size", "18");
      label.setAttribute("font-weight", "700");
      label.setAttribute("fill", "#173c30");
      label.textContent = pitName;
      svg.append(label);
      if (pit.team) {
        const team = document.createElementNS(ns, "text");
        team.setAttribute("x", pit.position.x + pit.size.x / 2);
        team.setAttribute("y", pit.position.y + pit.size.y / 2 + 19);
        team.setAttribute("text-anchor", "middle");
        team.setAttribute("font-size", "14");
        team.setAttribute("fill", "#35483c");
        team.textContent = String(pit.team);
        svg.append(team);
      }
    }
  }
  for (const labelData of Object.values(mapData.labels || {})) {
    if (!labelData.position || !labelData.label) continue;
    const label = document.createElementNS(ns, "text");
    label.setAttribute("x", labelData.position.x);
    label.setAttribute("y", labelData.position.y);
    label.setAttribute("font-size", "22");
    label.setAttribute("font-weight", "700");
    label.setAttribute("fill", "#173c30");
    label.textContent = labelData.label;
    svg.append(label);
  }
  container.append(svg);
}

async function loadNexusContext(eventKey) {
  const section = document.querySelector("#nexus-context");
  const status = document.querySelector("#nexus-status");
  const liveNode = document.querySelector("#nexus-live");
  const matchesNode = document.querySelector("#nexus-live-matches");
  const teamsNode = document.querySelector("#nexus-teams");
  const alliancesNode = document.querySelector("#nexus-alliances");
  const payloadNode = document.querySelector("#nexus-payloads");
  const noticesNode = document.querySelector("#nexus-notices");
  if (!section || !status || !liveNode || !matchesNode || !teamsNode || !alliancesNode || !payloadNode || !noticesNode) return;
  section.hidden = false;
  status.textContent = "Loading Nexus live event, pit, inspection, and alliance data...";
  liveNode.replaceChildren();
  matchesNode.replaceChildren();
  teamsNode.replaceChildren();
  alliancesNode.replaceChildren();
  payloadNode.replaceChildren();
  noticesNode.replaceChildren();
  try {
    const response = await fetch("/api/nexus?event=" + encodeURIComponent(eventKey), {
      headers: credentialHeaders()
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "HTTP " + response.status);
    const endpoints = payload.endpoints || {};
    const live = endpoints.live?.data || {};
    const matches = Array.isArray(live.matches) ? live.matches : [];
    const current = live.nowQueuing || "No current queuing status reported";
    const summary = document.createElement("p");
    summary.textContent = current + " · " + matches.length + " scheduled match(es)"
      + (live.dataAsOfTime ? " · Updated " + new Date(live.dataAsOfTime).toLocaleString() : "");
    liveNode.append(summary);
    for (const match of matches.filter((item) => item.status || item.times).slice(0, 12)) {
      const row = document.createElement("tr");
      const label = document.createElement("td");
      label.textContent = match.label || match.description || "Scheduled match";
      const state = document.createElement("td");
      state.textContent = match.status || "Scheduled";
      const teams = document.createElement("td");
      teams.textContent = "Red: " + (match.redTeams || []).join(", ") + " · Blue: " + (match.blueTeams || []).join(", ");
      const timing = document.createElement("td");
      const times = match.times || {};
      timing.textContent = ["estimatedQueueTime", "estimatedOnDeckTime", "estimatedOnFieldTime", "estimatedStartTime"]
        .filter((key) => times[key]).map((key) => key.replace("estimated", "").replace("Time", "") + ": " + new Date(times[key]).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})).join(" · ") || "No estimates";
      row.append(label,state,teams,timing);
      matchesNode.append(row);
    }
    renderNexusPitMap(endpoints.map?.data);
    for (const [kind, items] of [["Announcement", live.announcements || []], ["Parts request", live.partsRequests || []]]) {
      for (const item of items) {
        const notice = document.createElement("p");
        notice.textContent = kind + ": " + (item.title || item.message || item.description || JSON.stringify(item));
        noticesNode.append(notice);
      }
    }
    if (!noticesNode.childElementCount) noticesNode.textContent = "No current announcements or parts requests.";
    const pits = endpoints.pits?.data || {};
    const inspection = endpoints.inspection?.data || {};
    const teams = Array.isArray(endpoints.teams?.data) ? endpoints.teams.data : [];
    for (const team of [...new Set([...teams.map(String), ...Object.keys(pits), ...Object.keys(inspection)])]
      .sort((a,b) => Number(a)-Number(b))) {
      const row = document.createElement("tr");
      for (const value of [team, pits[team] || "—", inspection[team]?.status || (inspection[team]?.inspected ? "complete" : "—"),
        inspection[team]?.queuePosition ?? "—"]) {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        row.append(cell);
      }
      teamsNode.append(row);
    }
    const alliances = endpoints.alliances?.data;
    if (Array.isArray(alliances)) {
      alliances.forEach((alliance,index) => {
        const row = document.createElement("tr");
        [index + 1, ...(Array.isArray(alliance) ? alliance : [])].forEach((value) => {
          const cell = document.createElement("td");
          cell.textContent = value == null ? "—" : String(value);
          row.append(cell);
        });
        alliancesNode.append(row);
      });
    }
    for (const [name, endpoint] of Object.entries(endpoints)) {
      const details = document.createElement("details");
      const summaryNode = document.createElement("summary");
      summaryNode.textContent = name + " · " + (endpoint.available ? "available" : "unavailable");
      const pre = document.createElement("pre");
      pre.textContent = endpoint.available ? JSON.stringify(endpoint.data, null, 2) : (endpoint.error || "No data");
      details.append(summaryNode,pre);
      payloadNode.append(details);
    }
    status.textContent = "Nexus: " + payload.availableCount + "/" + payload.endpointCount
      + " endpoints returned data. The events endpoint verifies the key; live event features depend on the event using Nexus.";
    const events = endpoints.events?.data;
    if (events && !events[eventKey]) {
      status.textContent += " This event is not currently listed among Nexus-tracked events.";
    }
  } catch (error) {
    status.textContent = "Nexus unavailable: " + error.message
      + ". Configure NEXUS_API_KEY in Vercel or enter a pull key in Settings.";
  }
}

function renderAgameContext(payload) {
  const section = document.querySelector("#agame-context");
  const eventNode = document.querySelector("#agame-event-context");
  const teamNode = document.querySelector("#agame-team-context");
  const comparisonNode = document.querySelector("#agame-comparisons");
  const eventPayloads = document.querySelector("#agame-event-payloads");
  const teamPayloads = document.querySelector("#agame-team-payloads");
  const seasonNode = document.querySelector("#agame-season-context");
  const seasonPayloads = document.querySelector("#agame-season-payloads");
  const serviceNotice = document.querySelector("#agame-service-notice");
  if (!section || !eventNode || !teamNode || !comparisonNode || !eventPayloads || !teamPayloads || !seasonNode || !seasonPayloads || !serviceNotice) return;
  eventNode.replaceChildren();
  teamNode.replaceChildren();
  comparisonNode.replaceChildren();
  eventPayloads.replaceChildren();
  teamPayloads.replaceChildren();
  seasonNode.replaceChildren();
  seasonPayloads.replaceChildren();
  const analytics = payload.agameAnalytics;
  if (!analytics) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  const endpointResults = [
    ...Object.values(analytics.endpoints || {}),
    ...Object.values(payload.agameSeason?.endpoints || {}),
    ...Object.values(payload.agameTeamContext?.teams || {}).flatMap((team) => Object.values(team.endpoints || {})),
    ...Object.values(payload.agameTeamContext?.comparisons || {}).flatMap((pair) => [pair.comparison, pair.headToHead])
  ].filter(Boolean);
  const challengeCount = endpointResults.filter((endpoint) => endpoint.blockedByCloudflare).length;
  if (challengeCount) {
    serviceNotice.hidden = false;
    serviceNotice.textContent = "AGame route: " + (analytics.transport === "approved-gateway" ? "approved gateway" : "direct API") + ". " +
      "AGame is blocking server requests with a Cloudflare browser challenge (HTTP 403). " +
      challengeCount + " endpoint requests were challenged. This is an AGame-side security setting, not an invalid BionicsDraft key. " +
      "The AGame administrator needs to exempt /api/* from browser challenges or provide an approved server-to-server access method. " +
      "Other data providers continue to work normally.";
  } else {
    serviceNotice.hidden = true;
    serviceNotice.textContent = "AGame route: " + (analytics.transport === "approved-gateway" ? "approved gateway" : "direct API") +
      (analytics.gatewayAuthenticated ? " (gateway authentication configured)." : ".");
  }
  for (const [name, endpoint] of Object.entries(analytics.endpoints || {})) {
    const row = document.createElement("tr");
    const label = document.createElement("td");
    label.textContent = name;
    const state = document.createElement("td");
    state.textContent = endpoint.available ? "Available" : "Unavailable";
    const detail = document.createElement("td");
    detail.textContent = endpoint.error || (endpoint.data == null ? "No response payload" : "Data loaded");
    row.append(label, state, detail);
    eventNode.append(row);
    if (endpoint.data != null) {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "View " + name + " data";
      const pre = document.createElement("pre");
      pre.textContent = JSON.stringify(endpoint.data, null, 2);
      details.append(summary, pre);
      eventPayloads.append(details);
    }
  }
  const season = payload.agameSeason;
  if (season) {
    for (const [name, endpoint] of Object.entries(season.endpoints || {})) {
      const row = document.createElement("tr");
      const label = document.createElement("td");
      label.textContent = name;
      const state = document.createElement("td");
      state.textContent = endpoint.available ? "Available" : "Unavailable";
      const detail = document.createElement("td");
      detail.textContent = endpoint.error || (endpoint.data == null ? "No response payload" : "Data loaded");
      row.append(label, state, detail);
      seasonNode.append(row);
      if (endpoint.data != null) {
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = "View " + name + " data";
        const pre = document.createElement("pre");
        pre.textContent = JSON.stringify(endpoint.data, null, 2);
        details.append(summary, pre);
        seasonPayloads.append(details);
      }
    }
  }
  const context = payload.agameTeamContext;
  if (!context) return;
  for (const [team, result] of Object.entries(context.teams || {})) {
    const row = document.createElement("tr");
    const teamCell = document.createElement("td");
    teamCell.textContent = team;
    const availableCell = document.createElement("td");
    availableCell.textContent = result.availableCount + "/" + result.endpointCount;
    const dataCell = document.createElement("td");
    dataCell.textContent = Object.entries(result.endpoints || {})
      .map(([name, endpoint]) => name + ": " + (endpoint.available ? "available" : "unavailable"))
      .join("; ");
    row.append(teamCell, availableCell, dataCell);
    teamNode.append(row);
    for (const [name, endpoint] of Object.entries(result.endpoints || {})) {
      if (!endpoint.available) continue;
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "Team " + team + " · " + name;
      const pre = document.createElement("pre");
      pre.textContent = JSON.stringify(endpoint.data, null, 2);
      details.append(summary, pre);
      teamPayloads.append(details);
    }
  }
  for (const [pair, result] of Object.entries(context.comparisons || {})) {
    const row = document.createElement("tr");
    const pairCell = document.createElement("td");
    pairCell.textContent = pair.replace("_", " vs ");
    const compareCell = document.createElement("td");
    compareCell.textContent = result.comparison?.available ? "Available" : "Unavailable";
    const historyCell = document.createElement("td");
    historyCell.textContent = result.headToHead?.available ? "Available" : "Unavailable";
    row.append(pairCell, compareCell, historyCell);
    comparisonNode.append(row);
  }
}

function renderJev(payload) {
  jevAlliancesNode.replaceChildren();
  const selected = payload.selectedPair;
  const choiceConfidence = Number.isFinite(payload.confidence)
    ? " Choice confidence: " + (payload.confidence * 100).toFixed(1) + "% (not accuracy)."
    : "";
  const clearBest = Number.isFinite(payload.clearBestProbability)
    ? " Probability Jev sees a clear best: " + (payload.clearBestProbability * 100).toFixed(1) + "%."
    : "";
  const quality = Number.isFinite(payload.allianceQuality)
    ? " Alliance quality score: " + payload.allianceQuality.toFixed(2) + "/4."
    : "";

  if (selected) {
    const selectedName = selected.first.team + " " + (selected.first.name || "")
      + " + " + selected.second.team + " " + (selected.second.name || "");
    jevSummaryNode.textContent = "Jev selected " + selectedName + "." + choiceConfidence + clearBest + quality;
  } else {
    jevSummaryNode.textContent = "Jev did not find a defensible single recommendation. Treat the ranked pairs as a shortlist, not a final pick."
      + choiceConfidence + clearBest + quality;
  }

  for (const pair of payload.rankedPairs || []) {
    const row = document.createElement("tr");
    row.dataset.teams = [pair.first?.team, pair.second?.team].filter(Boolean).join(",");
    row.dataset.probability = Number.isFinite(pair.probability) ? String(pair.probability * 100) : "";
    const profile = pair.profile || {};
    const values = [
      pair.first.team + " " + (pair.first.name || ""),
      pair.second.team + " " + (pair.second.name || ""),
      fixed(profile.total), fixed(profile.auto), fixed(profile.teleop), fixed(profile.endgame),
      Number.isFinite(pair.probability) ? (pair.probability * 100).toFixed(2) + "%" : "—"
    ];
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    const saveCell = document.createElement("td");
    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.textContent = "Add to draft board";
    saveButton.addEventListener("click", () => savePairToDraftBoard(pair, lastEvaluation?.eventKey || "", lastEvaluation?.anchorTeam || 0));
    saveCell.append(saveButton);
    row.append(saveCell);
    if (selected && pair.first.team === selected.first.team && pair.second.team === selected.second.team) {
      row.classList.add("jev-selected");
    }
    jevAlliancesNode.append(row);
  }
  const calibration = payload.matchCalibration && Number.isFinite(payload.matchCalibration.meanAbsoluteError)
    ? " Statbotics qualification prediction MAE: " + payload.matchCalibration.meanAbsoluteError.toFixed(1)
      + " points; mean bias: " + (payload.matchCalibration.meanError >= 0 ? "+" : "")
      + payload.matchCalibration.meanError.toFixed(1) + " points across "
      + payload.matchCalibration.sampleCount + " alliance results."
    : "";
  const usage = payload.usage;
  const inputTokens = usage && (usage.input_tokens ?? usage.prompt_tokens);
  const outputTokens = usage && (usage.output_tokens ?? usage.completion_tokens);
  const totalTokens = usage && (usage.total_tokens
    ?? (Number.isFinite(inputTokens) && Number.isFinite(outputTokens)
      ? inputTokens + outputTokens : null));
  const usageSummary = Number.isFinite(totalTokens)
    ? " Token usage: " + Number(inputTokens || 0).toLocaleString() + " input + "
      + Number(outputTokens || 0).toLocaleString() + " output = "
      + Number(totalTokens).toLocaleString() + " total across "
      + (usage.request_count || payload.selectionRounds) + " TypeSafe request(s)."
    : " Token usage was not included in the TypeSafe response.";
  console.info("[BionicsDraft] Jev token usage:", usage || "not provided");
  renderAgameContext(payload);
  const agame = payload.agameAnalytics;
  const agameSummary = agame
    ? " AGame analytics: " + (agame.availableCount || 0) + "/" + (agame.endpointCount || 0)
      + " sources available (event, teams, matches, rankings, details, alliances, insights, schedule strength, chaos, upsets, predictions, webcast)."
    : " AGame analytics unavailable.";
  jevStatusNode.textContent = "Evaluated " + payload.candidateCount + " non-dominated pairs from "
    + payload.totalPairCount + " possible combinations; removed " + payload.dominatedPairCount
    + " dominated pairs. Jev evaluated " + payload.evaluatedCount + " finalists with "
    + payload.model + " (" + payload.selectionRounds + " round(s))." + usageSummary + calibration + agameSummary;
}

function renderAllianceAnalysis(analysis) {
  roleAnalysisNode.replaceChildren();
  reliabilityNode.replaceChildren();
  objectiveMetricsNode.replaceChildren();
  objectiveBooleanNode.replaceChildren();
  disagreementNode.replaceChildren();
  strategyPrioritiesNode.replaceChildren();
  if (!analysis) {
    roleSummaryNode.textContent = "Jev did not select a pair, so no three-team compatibility analysis is available.";
    roleOverlapNode.textContent = "";
    reliabilityNode.replaceChildren();
    disagreementSummaryNode.textContent = "No selected alliance to analyze.";
    strategySummaryNode.textContent = "No strategy generated.";
    strategyCaveatNode.textContent = "";
    return;
  }

  const phaseLabel = (item) => item.status === "unknown" ? "Unavailable"
    : fixed(item.value) + " vs " + fixed(item.eventMedian) + " (" + item.status + ")";
  for (const role of analysis.roles || []) {
    const row = document.createElement("tr");
    const values = [
      role.team + " " + role.name,
      phaseLabel(role.strengths.auto),
      phaseLabel(role.strengths.teleop),
      phaseLabel(role.strengths.endgame),
      role.suggestedEmphasis
    ];
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    roleAnalysisNode.append(row);
  }
  roleSummaryNode.textContent = "Relative EPA phase profiles for the selected three-team alliance. Above/below labels compare each team's phase EPA with the event median; they do not prove specific mechanisms or robot roles.";
  roleOverlapNode.textContent = (analysis.phaseOverlap || []).map((item) =>
    item.phase + ": above-median teams " + (item.aboveMedianTeams.join(", ") || "none") +
    "; below-median teams " + (item.belowMedianTeams.join(", ") || "none")
  ).join(" | ");

  for (const item of analysis.scouting || []) {
    const row = document.createElement("tr");
    const evidence = item.reliability;
    const variation = evidence.epaCoefficientOfVariation == null ? "Unavailable"
      : evidence.epaCoefficientOfVariation.toFixed(3) + " CV";
    const values = [
      item.team + " " + item.name,
      evidence.distinctObservedMatches,
      evidence.objectiveMetrics.recordCount,
      evidence.objectiveMetrics.matchCount,
      evidence.pitReports,
      evidence.positiveSignals,
      evidence.negativeSignals,
      evidence.dqFlags == null ? "Unavailable" : evidence.dqFlags,
      variation,
      evidence.assessment
    ];
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = String(value);
      row.append(cell);
    }
    reliabilityNode.append(row);
  }

  for (const item of analysis.scouting || []) {
    const metrics = item.reliability.objectiveMetrics || {};
    for (const [key, metric] of Object.entries(metrics.numeric || {})) {
      const row = document.createElement("tr");
      const values = [item.team, key, metric.count, metric.mean,
        metric.standardDeviation == null ? "n/a" : metric.standardDeviation,
        metric.min + " to " + metric.max];
      for (const value of values) {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        row.append(cell);
      }
      objectiveMetricsNode.append(row);
    }
    for (const [key, metric] of Object.entries(metrics.boolean || {})) {
      const paragraph = document.createElement("p");
      paragraph.textContent = "Team " + item.team + " · " + key + ": "
        + metric.trueCount + "/" + metric.count + " true (" + (metric.trueRate * 100).toFixed(1) + "%).";
      objectiveBooleanNode.append(paragraph);
    }
    for (const [key, counts] of Object.entries(metrics.categorical || {})) {
      const paragraph = document.createElement("p");
      paragraph.textContent = "Team " + item.team + " · " + key + ": "
        + Object.entries(counts).map(([value, count]) => value + " (" + count + ")").join(", ");
      objectiveBooleanNode.append(paragraph);
    }
  }

  const conflicts = analysis.disagreements || [];
  disagreementSummaryNode.textContent = conflicts.length
    ? "Detected " + conflicts.length + " potential disagreement(s). These are flags for human review, not proof that a scout is wrong."
    : "No direct positive/negative contradictions detected in the imported notes. This does not mean the observations are complete or independently verified.";
  for (const conflict of conflicts) {
    const article = document.createElement("article");
    const heading = document.createElement("h3");
    heading.textContent = "Team " + conflict.team + (conflict.matchKey ? " · " + conflict.matchKey : " · cross-report");
    article.append(heading);
    const reason = document.createElement("p");
    reason.textContent = conflict.reason;
    article.append(reason);
    for (const [title, entries] of [["Positive evidence", conflict.positiveEvidence], ["Issue evidence", conflict.negativeEvidence]]) {
      const label = document.createElement("strong");
      label.textContent = title;
      article.append(label);
      const list = document.createElement("ul");
      for (const entry of entries || []) {
        const li = document.createElement("li");
        li.textContent = entry;
        list.append(li);
      }
      article.append(list);
    }
    disagreementNode.append(article);
  }

  const strategy = analysis.strategy || {};
  strategyPrioritiesNode.replaceChildren();
  if (!strategy.available) {
    strategySummaryNode.textContent = "No upcoming unplayed qualification match for the anchor was found in the TBA schedule.";
  } else {
    strategySummaryNode.textContent = "Strategy brief for " + (strategy.matchKey || ("qualification match " + strategy.matchNumber))
      + " (" + (strategy.alliance || "alliance") + "). Opponents: "
      + (strategy.opponents || []).map((team) => team.team + " " + team.name).join(", ")
      + ". Phase matchup: " + (strategy.phaseComparisons || []).map((item) =>
        item.phase + " " + item.edge + " (ours " + (item.own ?? "n/a") + ", theirs " + (item.opponent ?? "n/a") + ")"
      ).join("; ")
      + (strategy.rankingPointContext
        ? ". Historical RP/match averages: ours " + (strategy.rankingPointContext.ownAllianceAverageRpPerMatch ?? "n/a")
          + ", opponents " + (strategy.rankingPointContext.opponentAverageRpPerMatch ?? "n/a") + "."
        : "");
    for (const priority of strategy.priorities || []) {
      const item = document.createElement("li");
      item.textContent = priority;
      strategyPrioritiesNode.append(item);
    }
  }
  strategyCaveatNode.textContent = strategy.caveat || "";
}

async function evaluateWithJev(eventKey, anchorNumber) {
  jevStatusNode.textContent = "Evaluating all partner combinations and removing dominated pairs...";
  jevSummaryNode.textContent = "Evaluation in progress.";
  jevAlliancesNode.replaceChildren();
  try {
    const response = await fetch('/api/jev', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...credentialHeaders() },
      body: JSON.stringify({ event: eventKey, anchorTeam: anchorNumber, scoutingProfiles,
        jevModel: sessionStorage.getItem('bionicsdraft.jevModel') || '' })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Jev request failed: " + response.status);
    renderJev(payload);
    renderAllianceAnalysis(payload.allianceAnalysis);
    lastEvaluation = { eventKey, anchorTeam: anchorNumber, payload };
    exportButton.disabled = false;
    exportCsvButton.disabled = false;
  } catch (error) {
    jevStatusNode.textContent = "Jev evaluation unavailable: " + error.message;
    jevSummaryNode.textContent = "The EPA baseline above is still available.";
  }
}


scoutingFilesInput.addEventListener("change", async () => {
  const files = [...(scoutingFilesInput.files || [])];
  if (!files.length) return;
  try {
    const exports = await Promise.all(files.map(async (file) => parseExport(await file.text(), file.name)));
    const eventKey = customEventInput.value.trim() || eventSelect.value;
    if (!eventKey) throw new Error("Choose or enter the event before importing scouting data.");
    const result = normalizeBionicScoutingExports(exports, eventKey);
    scoutingProfiles = result.profiles;
    const { subjectiveRecords, pitReports, objectiveMetricRecords, skippedDraftMetrics, skippedOtherEvent, skippedInvalid } = result.stats;
    scoutingStatusNode.textContent = "Imported " + subjectiveRecords + " strategist observations, " + pitReports + " pit reports, and " + objectiveMetricRecords + " objective match records for " + scoutingProfiles.length + " teams. Skipped " + skippedDraftMetrics + " unsubmitted metric drafts, " + skippedOtherEvent + " records from other events, and " + skippedInvalid + " invalid team records. Click Load event to run Jev with this evidence.";
  } catch (error) {
    scoutingProfiles = [];
    scoutingStatusNode.textContent = "Scouting import failed: " + error.message;
  }
});

yearSelect.addEventListener("change", () => loadEvents(yearSelect.value));
includeUnofficialInput.addEventListener("change", () => loadEvents(yearSelect.value));





function applyShortlistFilters() {
  const minimum = Number(document.querySelector("#minimum-probability").value || 0);
  const excluded = new Set(
    document.querySelector("#unavailable-teams").value
      .split(/[\s,;]+/)
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0)
  );
  let visible = 0;
  let total = 0;
  for (const row of jevAlliancesNode.rows) {
    total++;
    const teams = row.dataset.teams.split(",").map(Number);
    const probability = row.dataset.probability === "" ? null : Number(row.dataset.probability);
    const matchesProbability = minimum === 0 || (probability != null && probability >= minimum);
    const hasUnavailableTeam = teams.some((team) => excluded.has(team));
    const show = matchesProbability && !hasUnavailableTeam;
    row.hidden = !show;
    if (show) visible++;
  }
  document.querySelector("#shortlist-filter-status").textContent =
    "Showing " + visible + " of " + total + " evaluated pairs"
    + (excluded.size ? "; excluding teams " + [...excluded].join(", ") : "")
    + (minimum ? "; minimum Jev selection probability " + minimum + "%" : "") + ".";
}

document.querySelector("#apply-shortlist-filters").addEventListener("click", applyShortlistFilters);
document.querySelector("#reset-shortlist-filters").addEventListener("click", () => {
  document.querySelector("#minimum-probability").value = "0";
  document.querySelector("#unavailable-teams").value = "";
  applyShortlistFilters();
});

exportCsvButton.addEventListener("click", () => {
  if (!lastEvaluation) return;
  const columns = ["rank", "partner_1_team", "partner_1_name", "partner_2_team", "partner_2_name",
    "combined_total_epa", "auto_epa", "teleop_epa", "endgame_epa", "jev_selection_probability"];
  const cell = (value) => {
    const text = value == null ? "" : String(value);
    return text.includes(",") || text.includes('"') || text.includes("\n") || text.includes("\r")
      ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  const rows = (lastEvaluation.payload.rankedPairs || []).map((pair, index) => {
    const profile = pair.profile || {};
    return [
      index + 1, pair.first?.team, pair.first?.name, pair.second?.team, pair.second?.name,
      profile.total, profile.auto, profile.teleop, profile.endgame, pair.probability
    ].map(cell).join(",");
  });
  const csv = [columns.join(","), ...rows].join(String.fromCharCode(13, 10));
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `bionicsdraft-${lastEvaluation.eventKey}-team-${lastEvaluation.anchorTeam}-shortlist.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
});

exportButton.addEventListener("click", () => {
  if (!lastEvaluation) return;
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    event: lastEvaluation.eventKey,
    anchorTeam: lastEvaluation.anchorTeam,
    model: lastEvaluation.payload.model || null,
    selectedPair: lastEvaluation.payload.selectedPair || null,
    rankedPairs: lastEvaluation.payload.rankedPairs || [],
    confidence: lastEvaluation.payload.confidence ?? null,
    clearBestProbability: lastEvaluation.payload.clearBestProbability ?? null,
    allianceQuality: lastEvaluation.payload.allianceQuality ?? null,
    candidateCount: lastEvaluation.payload.candidateCount ?? null,
    totalPairCount: lastEvaluation.payload.totalPairCount ?? null,
    dominatedPairCount: lastEvaluation.payload.dominatedPairCount ?? null,
    matchCalibration: lastEvaluation.payload.matchCalibration || null,
    agame: {
      event: lastEvaluation.payload.agameAnalytics || null,
      season: lastEvaluation.payload.agameSeason || null,
      selectedTeamContext: lastEvaluation.payload.agameTeamContext || null
    },
    allianceAnalysis: lastEvaluation.payload.allianceAnalysis || null,
    scoutingProfiles,
    usage: lastEvaluation.payload.usage || null,
    limitations: [
      "Jev selection probabilities are not match-win probabilities or calibrated accuracy.",
      "Subjective scouting signals are not measured failure rates.",
      "Historical EPA and RP are context, not guarantees of match performance."
    ]
  };
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `bionicsdraft-${lastEvaluation.eventKey}-team-${lastEvaluation.anchorTeam}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
});

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.querySelector("#export-draft-board").addEventListener("click", () => {
  const payload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    source: "BionicsDraft",
    items: readDraftBoard()
  };
  downloadFile("bionicsdraft-board.json", JSON.stringify(payload, null, 2), "application/json");
});

document.querySelector("#import-draft-board").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const status = document.querySelector("#draft-board-transfer-status");
  try {
    const parsed = JSON.parse(await file.text());
    const incoming = Array.isArray(parsed) ? parsed : parsed.items;
    if (!Array.isArray(incoming)) throw new Error("The file must contain an items array.");
    const valid = incoming.filter((item) =>
      item && typeof item === "object" && typeof item.event === "string"
      && Number.isInteger(Number(item.anchorTeam)) && Number(item.anchorTeam) > 0
      && Number.isInteger(Number(item.first?.team)) && Number(item.first.team) > 0
      && Number.isInteger(Number(item.second?.team)) && Number(item.second.team) > 0
      && Number(item.first.team) !== Number(item.second.team)
    ).map((item) => {
      const firstTeam = Number(item.first.team), secondTeam = Number(item.second.team);
      const first = firstTeam < secondTeam ? item.first : item.second;
      const second = firstTeam < secondTeam ? item.second : item.first;
      const id = item.event + ":" + Number(item.anchorTeam) + ":" + Number(first.team) + ":" + Number(second.team);
      return {
        id, event: item.event, anchorTeam: Number(item.anchorTeam),
        first: { team: Number(first.team), name: String(first.name || "").slice(0, 120) },
        second: { team: Number(second.team), name: String(second.name || "").slice(0, 120) },
        probability: Number.isFinite(item.probability) ? item.probability : null,
        status: ["Target", "Contacted", "Picked", "Pass"].includes(item.status) ? item.status : "Target",
        note: String(item.note || "").slice(0, 240)
      };
    });
    if (!valid.length && incoming.length) throw new Error("No valid partner pairs were found.");
    const merged = new Map(readDraftBoard().map((item) => [item.id, item]));
    let added = 0;
    for (const item of valid) {
      if (!merged.has(item.id)) added++;
      merged.set(item.id, { ...merged.get(item.id), ...item });
    }
    writeDraftBoard([...merged.values()]);
    status.textContent = "Imported " + added + " new pair(s); " + (valid.length - added) + " existing pair(s) updated.";
  } catch (error) {
    status.textContent = "Import failed: " + error.message;
  } finally {
    event.target.value = "";
  }
});

document.querySelector("#clear-draft-board").addEventListener("click", () => {
  if (!readDraftBoard().length) return;
  if (!window.confirm("Clear every saved pair from this browser? Export the board first if you need a backup.")) return;
  writeDraftBoard([]);
  document.querySelector("#draft-board-transfer-status").textContent = "Draft board cleared.";
});

renderDraftBoard();
initializeYears();

// Restore shared event links. Custom event IDs take precedence over the
// dropdown value, and loading starts only after the form handler is attached.
const initialParams = new URLSearchParams(window.location.search);
const initialEvent = (initialParams.get("custom-event") || initialParams.get("event") || "").trim();
const initialTeam = (initialParams.get("team") || "").trim();
if (initialEvent) {
  customEventInput.value = initialEvent;
  customEventInput.defaultValue = initialEvent;
}
if (/^[1-9][0-9]*$/.test(initialTeam)) {
  const anchorInput = document.querySelector("#anchor-team");
  anchorInput.value = initialTeam;
  anchorInput.defaultValue = initialTeam;
}
loadEvents(yearSelect.value);
if (initialEvent) {
  // Let the browser finish the current module initialization before submitting.
  queueMicrotask(() => form.requestSubmit());
}
