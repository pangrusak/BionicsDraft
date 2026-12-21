const form = document.querySelector("#simulation-form");
const eventInput = document.querySelector("#simulation-event");
const anchorInput = document.querySelector("#simulation-anchor");
const cutoffInput = document.querySelector("#simulation-cutoff");
const statusNode = document.querySelector("#simulation-status");
const resultsNode = document.querySelector("#simulation-results");
const snapshotSummary = document.querySelector("#snapshot-summary");
const snapshotMetrics = document.querySelector("#snapshot-metrics");
const snapshotTable = document.querySelector("#snapshot-table");
const validationSummary = document.querySelector("#validation-summary");
const validationMetrics = document.querySelector("#validation-metrics");
const validationTable = document.querySelector("#validation-table");
const exportButton = document.querySelector("#export-simulation");

let latestReplay = null;

function credentialHeaders() {
  const value = sessionStorage.getItem("bionicsdraft.tbaKey");
  return value ? { "x-bionics-tba-key": value } : {};
}

function qualificationNumber(match) {
  if (match.comp_level !== "qm") return null;
  const value = Number(match.match_number);
  return Number.isInteger(value) && value > 0 ? value : null;
}

function completed(match) {
  return Number(match.alliances?.red?.score) >= 0
    && Number(match.alliances?.blue?.score) >= 0
    && (match.alliances.red.score != null && match.alliances.blue.score != null);
}

function makeStats() {
  return { matches: 0, wins: 0, losses: 0, ties: 0, pointsFor: 0, pointsAgainst: 0 };
}

function addAppearance(stats, score, opponent) {
  stats.matches++;
  stats.pointsFor += score;
  stats.pointsAgainst += opponent;
  if (score > opponent) stats.wins++;
  else if (score < opponent) stats.losses++;
  else stats.ties++;
}

function summarize(matches, teamKeys) {
  const stats = new Map(teamKeys.map((team) => [team, makeStats()]));
  for (const match of matches) {
    if (!completed(match)) continue;
    const red = match.alliances.red;
    const blue = match.alliances.blue;
    const redScore = Number(red.score);
    const blueScore = Number(blue.score);
    for (const key of red.team_keys || []) {
      const team = Number(String(key).replace(/^frc/, ""));
      if (stats.has(team)) addAppearance(stats.get(team), redScore, blueScore);
    }
    for (const key of blue.team_keys || []) {
      const team = Number(String(key).replace(/^frc/, ""));
      if (stats.has(team)) addAppearance(stats.get(team), blueScore, redScore);
    }
  }
  return stats;
}

function metrics(stats) {
  const rows = [...stats.entries()].map(([team, item]) => ({
    team,
    ...item,
    winRate: item.matches ? item.wins / item.matches : null,
    averageDiff: item.matches ? (item.pointsFor - item.pointsAgainst) / item.matches : null
  }));
  return rows;
}

function renderMetricStrip(node, items) {
  node.replaceChildren();
  for (const item of items) {
    const article = document.createElement("div");
    article.className = "simulation-metric";
    const value = document.createElement("strong");
    value.textContent = item.value;
    const label = document.createElement("span");
    label.textContent = item.label;
    article.append(value, label);
    node.append(article);
  }
}

function formatDiff(value) {
  if (value == null) return "—";
  return (value > 0 ? "+" : "") + value.toFixed(1);
}

function formatRecord(item) {
  return item.wins + "-" + item.losses + "-" + item.ties;
}

function appendCells(row, values) {
  for (const value of values) {
    const cell = document.createElement("td");
    cell.textContent = String(value);
    row.append(cell);
  }
}

function renderSnapshot(rows, anchor, cutoff, completedCount) {
  const ranked = rows
    .filter((item) => item.team !== anchor && item.matches > 0)
    .sort((a, b) => (b.averageDiff ?? -Infinity) - (a.averageDiff ?? -Infinity)
      || (b.winRate ?? -Infinity) - (a.winRate ?? -Infinity)
      || b.matches - a.matches);
  const chosen = ranked.slice(0, 2);
  snapshotSummary.textContent = "Using " + completedCount + " completed qualification matches through match " + cutoff
    + ". Team " + anchor + " is the anchor; " + ranked.length + " other teams have at least one recorded appearance.";
  const anchorRow = rows.find((item) => item.team === anchor);
  renderMetricStrip(snapshotMetrics, [
    { label: "Anchor record", value: anchorRow ? formatRecord(anchorRow) : "No data" },
    { label: "Teams ranked", value: String(ranked.length) },
    { label: "Top two candidates", value: chosen.map((item) => item.team).join(" + ") || "Not enough data" }
  ]);
  snapshotTable.replaceChildren();
  ranked.slice(0, 20).forEach((item, index) => {
    const row = document.createElement("tr");
    appendCells(row, [index + 1, item.team, item.matches, formatRecord(item),
      item.winRate == null ? "—" : (item.winRate * 100).toFixed(1) + "%",
      formatDiff(item.averageDiff)]);
    if (index < 2) row.className = "simulation-candidate";
    snapshotTable.append(row);
  });
  return chosen.map((item) => item.team);
}

function renderValidation(rows, chosen, cutoff, futureCount) {
  const selected = rows.filter((item) => chosen.includes(item.team));
  const selectedAppearances = selected.reduce((sum, item) => sum + item.matches, 0);
  const selectedWins = selected.reduce((sum, item) => sum + item.wins, 0);
  const selectedLosses = selected.reduce((sum, item) => sum + item.losses, 0);
  const selectedTies = selected.reduce((sum, item) => sum + item.ties, 0);
  const selectedDiff = selected.reduce((sum, item) => sum + item.pointsFor - item.pointsAgainst, 0);
  const selectedWinRate = selectedAppearances ? selectedWins / selectedAppearances : null;
  const selectedAverageDiff = selectedAppearances ? selectedDiff / selectedAppearances : null;
  validationSummary.textContent = futureCount
    ? "Held out " + futureCount + " completed qualification matches after match " + cutoff
      + ". The candidate teams made " + selectedAppearances + " later match appearances combined."
    : "No completed qualification matches were available after the selected cutoff. Lower the cutoff to create a held-out set.";
  renderMetricStrip(validationMetrics, [
    { label: "Candidate later record", value: selectedAppearances ? selectedWins + "-" + selectedLosses + "-" + selectedTies : "No later data" },
    { label: "Candidate win rate", value: selectedWinRate == null ? "—" : (selectedWinRate * 100).toFixed(1) + "%" },
    { label: "Avg. alliance score diff.", value: formatDiff(selectedAverageDiff) }
  ]);
  validationTable.replaceChildren();
  selected.sort((a, b) => a.team - b.team).forEach((item) => {
    const row = document.createElement("tr");
    appendCells(row, [item.team, item.matches, formatRecord(item),
      item.winRate == null ? "—" : (item.winRate * 100).toFixed(1) + "%",
      formatDiff(item.averageDiff)]);
    validationTable.append(row);
  });
  return { selectedAppearances, selectedWins, selectedLosses, selectedTies, selectedAverageDiff };
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const eventKey = eventInput.value.trim().toLowerCase();
  const anchor = Number(anchorInput.value);
  const cutoff = Number(cutoffInput.value);
  if (!/^[0-9]{4}[a-z0-9]+$/.test(eventKey) || !Number.isInteger(anchor) || anchor < 1
      || !Number.isInteger(cutoff) || cutoff < 1) {
    statusNode.textContent = "Enter a valid event key, anchor team, and qualification match cutoff.";
    return;
  }
  resultsNode.hidden = true;
  exportButton.disabled = true;
  statusNode.textContent = "Loading event matches from The Blue Alliance...";
  try {
    const response = await fetch("/api/event?event=" + encodeURIComponent(eventKey), {
      headers: credentialHeaders()
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Event request failed (" + response.status + ").");
    const teams = (payload.tba?.teams || [])
      .map((item) => Number(String(item.key || "").replace(/^frc/, "")))
      .filter((team) => Number.isInteger(team) && team > 0);
    if (!teams.includes(anchor)) throw new Error("Anchor team " + anchor + " was not found in " + eventKey + ".");
    const matches = (payload.tba?.matches || [])
      .map((match) => ({ match, number: qualificationNumber(match) }))
      .filter((item) => item.number != null && completed(item.match));
    const before = matches.filter((item) => item.number <= cutoff);
    const after = matches.filter((item) => item.number > cutoff);
    if (!before.length) throw new Error("No completed qualification matches were found at or before match " + cutoff + ".");
    const beforeStats = metrics(summarize(before.map((item) => item.match), teams));
    const afterStats = metrics(summarize(after.map((item) => item.match), teams));
    const chosen = renderSnapshot(beforeStats, anchor, cutoff, before.length);
    const validation = renderValidation(afterStats, chosen, cutoff, after.length);
    latestReplay = { eventKey, anchor, cutoff, beforeStats, afterStats, chosen, validation, beforeCount: before.length, afterCount: after.length };
    resultsNode.hidden = false;
    exportButton.disabled = false;
    statusNode.textContent = "Replay complete. Ranking used only matches through " + cutoff + "; later matches were kept separate.";
  } catch (error) {
    statusNode.textContent = "Replay failed: " + error.message;
  }
});

exportButton.addEventListener("click", () => {
  if (!latestReplay) return;
  const rows = [
    ["section", "team", "matches", "wins", "losses", "ties", "win_rate", "average_alliance_score_diff"]
  ];
  for (const [section, items] of [["snapshot", latestReplay.beforeStats], ["held_out", latestReplay.afterStats]]) {
    for (const item of items) {
      rows.push([section, item.team, item.matches, item.wins, item.losses, item.ties,
        item.winRate ?? "", item.averageDiff ?? ""]);
    }
  }
  const csv = rows.map((row) => row.map((value) => {
    const text = String(value);
    return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "bionicsdraft-replay-" + latestReplay.eventKey + "-through-qm" + latestReplay.cutoff + ".csv";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
});
