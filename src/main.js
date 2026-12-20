const form = document.querySelector("#event-form");
const statusNode = document.querySelector("#status");
const teamsNode = document.querySelector("#teams");
const alliancesNode = document.querySelector("#alliances");
const summaryNode = document.querySelector("#alliance-summary");

const number = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const fixed = (value) => number(value).toFixed(1);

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
    const values = [
      team.team,
      team.name || "—",
      fixed(team.total),
      fixed(team.auto),
      fixed(team.teleop),
      fixed(team.endgame),
      team.rank ?? "—",
      team.record
    ];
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
      const first = candidates[i];
      const second = candidates[j];
      combinations.push({
        first,
        second,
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
      fixed(combination.total),
      fixed(combination.auto),
      fixed(combination.teleop),
      fixed(combination.endgame)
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

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const eventKey = document.querySelector("#event-key").value.trim();
  const anchorNumber = number(document.querySelector("#anchor-team").value);

  statusNode.textContent = "Loading event data...";
  teamsNode.replaceChildren();
  alliancesNode.replaceChildren();
  summaryNode.textContent = "Loading...";

  try {
    const response = await fetch(`/api/event?event=${encodeURIComponent(eventKey)}`);
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? `Request failed: ${response.status}`);

    const tbaTeams = new Map((payload.tba.teams ?? []).map((team) => [
      number(String(team.key ?? "").replace("frc", "")),
      team
    ]));
    const teams = (payload.statbotics.teamEvents ?? []).map((item) =>
      normalizeTeam(item, tbaTeams.get(number(item.team)))
    );

    if (!teams.length) throw new Error("Statbotics returned no team data for this event.");

    renderTeams(teams);
    const combinations = rankPartners(teams, anchorNumber);
    renderAlliances(combinations, anchorNumber);
    statusNode.textContent = `Loaded ${teams.length} teams and ${payload.tba.matches.length} TBA matches for ${eventKey}.`;
  } catch (error) {
    statusNode.textContent = `Error: ${error.message}`;
    summaryNode.textContent = "Could not calculate alliances.";
  }
});
