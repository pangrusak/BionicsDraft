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
const rankingTable = document.querySelector("#ranking-validation-table");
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

function isCompleted(match) {
  const red = match.alliances?.red?.score;
  const blue = match.alliances?.blue?.score;
  return red !== null && blue !== null && Number.isFinite(Number(red))
    && Number.isFinite(Number(blue)) && Number(red) >= 0 && Number(blue) >= 0;
}

function timestampFrom(match, field) {
  const value = Number(match[field]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function chooseTimestampField(matches) {
  // Use one timestamp field consistently across the whole replay. Mixing
  // result-posted and match-start timestamps would create a false timeline.
  for (const field of ["post_result_time", "actual_time", "time"]) {
    if (matches.every((match) => timestampFrom(match, field) != null)) return field;
  }
  return null;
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
  return [...stats.entries()].map(([team, item]) => ({
    team, ...item,
    winRate: item.matches ? item.wins / item.matches : null,
    averageDiff: item.matches ? (item.pointsFor - item.pointsAgainst) / item.matches : null
  }));
}

// Fit a regularized additive team-rating model to alliance score margins.
// Each match contributes +1 for each red team and -1 for each blue team.
function scheduleAdjustedRatings(matches, teamKeys) {
  const teams = [...teamKeys].sort((a, b) => a - b);
  const indexes = new Map(teams.map((team, index) => [team, index]));
  const size = teams.length;
  const matrix = Array.from({ length: size }, () => Array(size).fill(0));
  const vector = Array(size).fill(0);
  const ridge = 8;

  for (const match of matches) {
    const features = Array(size).fill(0);
    for (const key of match.alliances.red.team_keys || []) {
      const index = indexes.get(Number(String(key).replace(/^frc/, "")));
      if (index !== undefined) features[index] += 1;
    }
    for (const key of match.alliances.blue.team_keys || []) {
      const index = indexes.get(Number(String(key).replace(/^frc/, "")));
      if (index !== undefined) features[index] -= 1;
    }
    const margin = Number(match.alliances.red.score) - Number(match.alliances.blue.score);
    for (let row = 0; row < size; row++) {
      if (!features[row]) continue;
      vector[row] += features[row] * margin;
      for (let column = 0; column < size; column++) {
        if (features[column]) matrix[row][column] += features[row] * features[column];
      }
    }
  }

  for (let index = 0; index < size; index++) matrix[index][index] += ridge;

  // Gaussian elimination with partial pivoting.
  for (let pivot = 0; pivot < size; pivot++) {
    let best = pivot;
    for (let row = pivot + 1; row < size; row++) {
      if (Math.abs(matrix[row][pivot]) > Math.abs(matrix[best][pivot])) best = row;
    }
    if (Math.abs(matrix[best][pivot]) < 1e-10) continue;
    [matrix[pivot], matrix[best]] = [matrix[best], matrix[pivot]];
    [vector[pivot], vector[best]] = [vector[best], vector[pivot]];
    const divisor = matrix[pivot][pivot];
    for (let column = pivot; column < size; column++) matrix[pivot][column] /= divisor;
    vector[pivot] /= divisor;
    for (let row = 0; row < size; row++) {
      if (row === pivot) continue;
      const factor = matrix[row][pivot];
      if (!factor) continue;
      for (let column = pivot; column < size; column++) {
        matrix[row][column] -= factor * matrix[pivot][column];
      }
      vector[row] -= factor * vector[pivot];
    }
  }
  return new Map(teams.map((team, index) => [team, vector[index]]));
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
  if (value == null || !Number.isFinite(value)) return "—";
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

function formatTime(timestamp) {
  return new Date(timestamp * 1000).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit"
  });
}

function rankTeams(snapshotStats, ratings, anchor) {
  return snapshotStats
    .filter((item) => item.team !== anchor && item.matches > 0)
    .map((item) => ({ ...item, adjustedRating: ratings.get(item.team) ?? 0 }))
    .sort((a, b) => b.adjustedRating - a.adjustedRating
      || (b.averageDiff ?? -Infinity) - (a.averageDiff ?? -Infinity)
      || b.matches - a.matches);
}

function renderSnapshot(ranked, snapshotStats, anchor, cutoff, cutoffTimestamp, snapshotCount) {
  const chosen = ranked.slice(0, 2);
  const anchorStats = snapshotStats.find((item) => item.team === anchor);
  snapshotSummary.textContent = "Snapshot taken at " + formatTime(cutoffTimestamp)
    + ", using qualification match " + cutoff + " as the time boundary. " + snapshotCount
    + " completed qualification matches had " + latestReplay.timestampLabel + " at or before that point. Match numbers may run out of order.";
  renderMetricStrip(snapshotMetrics, [
    { label: "Anchor record", value: anchorStats ? formatRecord(anchorStats) : "No data" },
    { label: "Other teams ranked", value: String(ranked.length) },
    { label: "Top two baseline", value: chosen.map((item) => item.team).join(" + ") || "Not enough data" }
  ]);
  snapshotTable.replaceChildren();
  ranked.slice(0, 25).forEach((item, index) => {
    const row = document.createElement("tr");
    appendCells(row, [index + 1, item.team, item.matches, formatRecord(item),
      item.winRate == null ? "—" : (item.winRate * 100).toFixed(1) + "%",
      formatDiff(item.adjustedRating), formatDiff(item.averageDiff)]);
    if (index < 2) row.className = "simulation-candidate";
    snapshotTable.append(row);
  });
  return chosen.map((item) => item.team);
}

function aggregateGroup(rows) {
  const appearances = rows.reduce((sum, item) => sum + item.matches, 0);
  const wins = rows.reduce((sum, item) => sum + item.wins, 0);
  const losses = rows.reduce((sum, item) => sum + item.losses, 0);
  const ties = rows.reduce((sum, item) => sum + item.ties, 0);
  const pointsFor = rows.reduce((sum, item) => sum + item.pointsFor, 0);
  const pointsAgainst = rows.reduce((sum, item) => sum + item.pointsAgainst, 0);
  return {
    teams: rows.length, appearances, wins, losses, ties,
    winRate: appearances ? wins / appearances : null,
    averageDiff: appearances ? (pointsFor - pointsAgainst) / appearances : null
  };
}

function renderValidation(ranked, heldOutStats, cutoffTimestamp, futureCount) {
  const heldOutByTeam = new Map(heldOutStats.map((item) => [item.team, item]));
  const evaluated = ranked.map((item) => ({
    ...item,
    later: heldOutByTeam.get(item.team) || {
      matches: 0, wins: 0, losses: 0, ties: 0, pointsFor: 0, pointsAgainst: 0
    }
  }));
  const groups = [
    ["Top 2", aggregateGroup(evaluated.slice(0, 2).map((item) => item.later))],
    ["Top 5", aggregateGroup(evaluated.slice(0, 5).map((item) => item.later))],
    ["Top 10", aggregateGroup(evaluated.slice(0, 10).map((item) => item.later))],
    ["Ranks 3+", aggregateGroup(evaluated.slice(2).map((item) => item.later))]
  ];
  const laterAppearances = heldOutStats.reduce((sum, item) => sum + item.matches, 0);
  validationSummary.textContent = futureCount
    ? "Held out " + futureCount + " completed qualification matches after " + formatTime(cutoffTimestamp)
      + ". All " + ranked.length + " ranked teams are evaluated below; teams without a later appearance remain visible."
    : "No completed qualification matches have timestamps after this snapshot. Choose an earlier match cutoff.";
  const top2 = groups[0][1];
  const rest = groups[3][1];
  renderMetricStrip(validationMetrics, [
    { label: "Held-out matches", value: String(futureCount) },
    { label: "Later team appearances", value: String(laterAppearances) },
    { label: "Top 2 vs remaining field", value: top2.winRate == null || rest.winRate == null
      ? "Not enough data" : (top2.winRate * 100).toFixed(1) + "% / " + (rest.winRate * 100).toFixed(1) + "%" }
  ]);
  rankingTable.replaceChildren();
  for (const [name, group] of groups) {
    const row = document.createElement("tr");
    appendCells(row, [name, group.teams, group.appearances,
      group.appearances ? formatRecord(group) : "—",
      group.winRate == null ? "—" : (group.winRate * 100).toFixed(1) + "%",
      formatDiff(group.averageDiff)]);
    rankingTable.append(row);
  }
  validationTable.replaceChildren();
  evaluated.forEach((item, index) => {
    const later = item.later;
    const row = document.createElement("tr");
    appendCells(row, [index + 1, item.team, later.matches || "—",
      later.matches ? formatRecord(later) : "—",
      later.matches ? (later.wins / later.matches * 100).toFixed(1) + "%" : "—",
      later.matches ? formatDiff((later.pointsFor - later.pointsAgainst) / later.matches) : "—"]);
    if (index < 2) row.className = "simulation-candidate";
    validationTable.append(row);
  });
  return { groups, evaluated };
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const eventKey = eventInput.value.trim().toLowerCase();
  const anchor = Number(anchorInput.value);
  const cutoff = Number(cutoffInput.value);
  if (!/^[0-9]{4}[a-z0-9]+$/.test(eventKey) || !Number.isInteger(anchor) || anchor < 1
      || !Number.isInteger(cutoff) || cutoff < 1) {
    statusNode.textContent = "Enter a valid event key, anchor team, and completed qualification match number.";
    return;
  }
  resultsNode.hidden = true;
  exportButton.disabled = true;
  statusNode.textContent = "Loading event matches...";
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

    const allMatches = (payload.tba?.matches || [])
      .map((match) => ({ match, number: qualificationNumber(match) }))
      .filter((item) => item.number != null && isCompleted(item.match));
    const reference = allMatches.find((item) => item.number === cutoff);
    if (!reference) throw new Error("Qualification match " + cutoff + " is not completed or was not found.");
    const timestampField = chooseTimestampField(allMatches.map((item) => item.match));
    if (!timestampField) {
      throw new Error("This event does not provide a complete set of usable match timestamps. The replay cannot safely establish a chronological cutoff.");
    }
    for (const item of allMatches) item.timestamp = timestampFrom(item.match, timestampField);
    const before = allMatches.filter((item) => item.timestamp <= reference.match[timestampField]);
    const after = allMatches.filter((item) => item.timestamp > reference.match[timestampField]);
    reference.timestamp = timestampFrom(reference.match, timestampField);
    const timestampLabels = {
      post_result_time: "result publication time",
      actual_time: "actual match start time (result publication times unavailable)",
      time: "scheduled match time (actual times unavailable)"
    };
    const timestampLabel = timestampLabels[timestampField];
    if (!before.length) throw new Error("No timestamped completed qualification matches were found at this cutoff.");
    const beforeMatches = before.map((item) => item.match);
    const afterMatches = after.map((item) => item.match);
    const snapshotStats = metrics(summarize(beforeMatches, teams));
    const heldOutStats = metrics(summarize(afterMatches, teams));
    const ratings = scheduleAdjustedRatings(beforeMatches, teams);
    const ranked = rankTeams(snapshotStats, ratings, anchor);
    const validation = renderValidation(ranked, heldOutStats, reference.timestamp, after.length);
    latestReplay = {
      eventKey, anchor, cutoff, cutoffTimestamp: reference.timestamp, timestampField, timestampLabel,
      snapshotStats, heldOutStats, ranked, validation,
      beforeCount: before.length, afterCount: after.length
    };
    renderSnapshot(ranked, snapshotStats, anchor, cutoff, reference.timestamp, before.length);
    resultsNode.hidden = false;
    exportButton.disabled = false;
    statusNode.textContent = "Replay complete. " + before.length + " completed qualification matches were included using " + timestampLabel + " through " + formatTime(reference.timestamp) + "; " + after.length + " later matches were held out.";
  } catch (error) {
    statusNode.textContent = "Replay failed: " + error.message;
  }
});


const sweepButton = document.querySelector("#run-sweep");
const sweepInput = document.querySelector("#simulation-sweep-cutoffs");
const sweepResults = document.querySelector("#sweep-results");
const sweepTable = document.querySelector("#sweep-table");

function spearmanCorrelation(ranked, heldOutStats) {
  const future = new Map(heldOutStats.filter((item) => item.matches > 0).map((item) => [item.team, item]));
  const rows = ranked.filter((item) => future.has(item.team));
  if (rows.length < 3) return null;
  const averageRanks = (items, valueFor, descending = false) => {
    const sorted = items.slice().sort((a, b) => {
      const difference = valueFor(a) - valueFor(b);
      return descending ? -difference : difference;
    });
    const ranks = new Map();
    for (let start = 0; start < sorted.length;) {
      let end = start + 1;
      while (end < sorted.length && valueFor(sorted[end]) === valueFor(sorted[start])) end++;
      const average = ((start + 1) + end) / 2;
      for (let index = start; index < end; index++) ranks.set(sorted[index].team, average);
      start = end;
    }
    return ranks;
  };
  const predictedRanks = averageRanks(rows, (item) => item.adjustedRating ?? item.averageDiff, true);
  const outcomeRanks = averageRanks(rows, (item) => future.get(item.team).averageDiff, true);
  const n = rows.length;
  const mean = (n + 1) / 2;
  const numerator = rows.reduce((sum, item) =>
    sum + (predictedRanks.get(item.team) - mean) * (outcomeRanks.get(item.team) - mean), 0);
  const predictedVariance = rows.reduce((sum, item) => sum + (predictedRanks.get(item.team) - mean) ** 2, 0);
  const outcomeVariance = rows.reduce((sum, item) => sum + (outcomeRanks.get(item.team) - mean) ** 2, 0);
  return predictedVariance && outcomeVariance ? numerator / Math.sqrt(predictedVariance * outcomeVariance) : null;
}

function summarizeTopFive(ranked, heldOutStats) {
  const future = new Map(heldOutStats.map((item) => [item.team, item]));
  const rows = ranked.slice(0, 5).map((item) => future.get(item.team)).filter((item) => item && item.matches);
  const aggregate = aggregateGroup(rows);
  return { winRate: aggregate.winRate, averageDiff: aggregate.averageDiff };
}

sweepButton.addEventListener("click", async () => {
  const eventKey = eventInput.value.trim().toLowerCase();
  const anchor = Number(anchorInput.value);
  const cutoffs = [...new Set(sweepInput.value.split(",").map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0))].sort((a, b) => a - b);
  if (!/^[0-9]{4}[a-z0-9]+$/.test(eventKey) || !Number.isInteger(anchor) || anchor < 1 || !cutoffs.length) {
    statusNode.textContent = "Enter a valid event, anchor team, and comma-separated positive cutoff match numbers.";
    return;
  }
  sweepButton.disabled = true;
  sweepResults.hidden = true;
  statusNode.textContent = "Running ranking-method backtests...";
  try {
    const response = await fetch("/api/event?event=" + encodeURIComponent(eventKey), { headers: credentialHeaders() });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Event request failed (" + response.status + ").");
    const teams = (payload.tba?.teams || []).map((item) => Number(String(item.key || "").replace(/^frc/, "")))
      .filter((team) => Number.isInteger(team) && team > 0);
    if (!teams.includes(anchor)) throw new Error("Anchor team " + anchor + " was not found in " + eventKey + ".");
    const matches = (payload.tba?.matches || []).filter((match) => qualificationNumber(match) != null && isCompleted(match));
    const timestampField = chooseTimestampField(matches);
    if (!timestampField) throw new Error("A consistent timestamp field is unavailable for this event.");
    const rows = [];
    for (const cutoff of cutoffs) {
      const reference = matches.find((match) => qualificationNumber(match) === cutoff);
      if (!reference) continue;
      const boundary = timestampFrom(reference, timestampField);
      const before = matches.filter((match) => timestampFrom(match, timestampField) <= boundary);
      const after = matches.filter((match) => timestampFrom(match, timestampField) > boundary);
      if (before.length < 6 || after.length < 3) continue;
      const snapshotStats = metrics(summarize(before, teams));
      const heldOutStats = metrics(summarize(after, teams));
      const ratings = scheduleAdjustedRatings(before, teams);
      const adjusted = rankTeams(snapshotStats, ratings, anchor);
      const raw = snapshotStats.filter((item) => item.team !== anchor && item.matches > 0)
        .slice().sort((a, b) => b.averageDiff - a.averageDiff || b.matches - a.matches);
      for (const [method, ranking] of [["Schedule-adjusted", adjusted], ["Raw average margin", raw]]) {
        const top = summarizeTopFive(ranking, heldOutStats);
        rows.push({
          cutoff, method, winRate: top.winRate, averageDiff: top.averageDiff,
          correlation: spearmanCorrelation(ranking, heldOutStats),
          evaluated: ranking.filter((item) => heldOutStats.some((future) => future.team === item.team && future.matches > 0)).length
        });
      }
    }
    if (!rows.length) throw new Error("No cutoff had enough completed matches both before and after it. Try earlier cutoff numbers.");
    sweepTable.replaceChildren();
    for (const item of rows) {
      const row = document.createElement("tr");
      appendCells(row, [item.cutoff, item.method,
        item.winRate == null ? "—" : (item.winRate * 100).toFixed(1) + "%",
        formatDiff(item.averageDiff),
        item.correlation == null ? "—" : item.correlation.toFixed(3),
        item.evaluated]);
      sweepTable.append(row);
    }
    sweepResults.hidden = false;
    statusNode.textContent = "Backtest complete: " + rows.length / 2 + " cutoff snapshots compared using " + timestampField + ".";
  } catch (error) {
    statusNode.textContent = "Backtest failed: " + error.message;
  } finally {
    sweepButton.disabled = false;
  }
});

exportButton.addEventListener("click", () => {
  if (!latestReplay) return;
  const rows = [
    ["section", "rank", "team", "matches", "wins", "losses", "ties", "win_rate", "average_alliance_score_diff", "schedule_adjusted_rating"]
  ];
  for (const item of latestReplay.ranked) {
    rows.push(["snapshot", latestReplay.ranked.indexOf(item) + 1, item.team, item.matches,
      item.wins, item.losses, item.ties, item.winRate ?? "", item.averageDiff ?? "", item.adjustedRating]);
  }
  const later = new Map(latestReplay.heldOutStats.map((item) => [item.team, item]));
  for (const item of latestReplay.ranked) {
    const result = later.get(item.team);
    rows.push(["held_out", latestReplay.ranked.indexOf(item) + 1, item.team,
      result?.matches ?? 0, result?.wins ?? 0, result?.losses ?? 0, result?.ties ?? 0,
      result?.winRate ?? "", result?.averageDiff ?? "", item.adjustedRating]);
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
