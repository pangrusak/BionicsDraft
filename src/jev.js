const DIMENSIONS = [
  { key: 'total', label: 'total EPA', descending: true },
  { key: 'auto', label: 'autonomous EPA', descending: true },
  { key: 'teleop', label: 'teleop EPA', descending: true },
  { key: 'endgame', label: 'endgame EPA', descending: true },
  { key: 'rank', label: 'event rank', descending: false }
];

const finite = (value) => Number.isFinite(Number(value)) && value !== null && value !== '';
const metric = (team, key) => finite(team[key]) ? Number(team[key]) : null;
const teamLabel = (team) => `${team.team}${team.name ? ` (${team.name})` : ''}`;

export function buildJevRequest(teams, anchorNumber) {
  if (!Array.isArray(teams)) throw new Error('Team data must be an array.');
  const anchor = teams.find((team) => Number(team.team) === Number(anchorNumber));
  if (!anchor) throw new Error(`Anchor team ${anchorNumber} was not found in this event.`);

  const candidates = new Map();
  for (const dimension of DIMENSIONS) {
    const ranked = teams
      .filter((team) => Number(team.team) !== Number(anchorNumber) && metric(team, dimension.key) !== null)
      .sort((a, b) => {
        const difference = metric(a, dimension.key) - metric(b, dimension.key);
        return (dimension.descending ? -difference : difference) || Number(a.team) - Number(b.team);
      });
    for (const team of ranked.slice(0, 4)) candidates.set(Number(team.team), team);
  }

  const candidateTeams = [...candidates.values()].sort((a, b) => Number(a.team) - Number(b.team));
  if (candidateTeams.length < 2) throw new Error('Jev needs at least two eligible partner teams for this event.');

  const candidatePairs = [];
  const criteria = {};
  for (let i = 0; i < candidateTeams.length; i++) {
    for (let j = i + 1; j < candidateTeams.length; j++) {
      const first = candidateTeams[i];
      const second = candidateTeams[j];
      const key = `team_${first.team}_${second.team}`;
      const describe = (team) => {
        const values = DIMENSIONS
          .map(({ key: metricKey, label }) => {
            const value = metric(team, metricKey);
            return value === null ? null : `${label}: ${value}`;
          })
          .filter(Boolean);
        if (team.record) values.push(`event record: ${team.record}`);
        return values.join(', ');
      };
      candidatePairs.push({ key, first, second });
      criteria[key] = `${teamLabel(first)} [${describe(first)}] + ${teamLabel(second)} [${describe(second)}]`;
    }
  }

  if (candidatePairs.length > 255) throw new Error('Candidate pair count exceeded Jev Choice limit.');

  return {
    state: {
      task: 'Evaluate two-partner FRC alliance combinations for the anchor team.',
      anchor: {
        team: Number(anchor.team), name: anchor.name ?? '',
        total: metric(anchor, 'total'), auto: metric(anchor, 'auto'),
        teleop: metric(anchor, 'teleop'), endgame: metric(anchor, 'endgame'),
        rank: metric(anchor, 'rank'), record: anchor.record ?? null
      },
      evaluationGuidance: [
        'Choose complementary partners, not simply the two highest total EPA teams.',
        'Consider autonomous, teleop, and endgame contribution as separate roles.',
        'Consider event rank and win-loss record as supporting evidence, not guarantees.',
        'Prefer a pair whose combined profile covers the anchor team well without duplicating only one strength.',
        'All values are event-level Statbotics estimates; do not infer unprovided capabilities or reliability.'
      ],
      candidatePairs: candidatePairs.map(({ key, first, second }) => ({
        id: key,
        teams: [Number(first.team), Number(second.team)]
      }))
    },
    questions: {
      best_pair: {
        type: 'choice',
        instructions: 'Which partner pair provides the strongest complementary three-team alliance with the anchor, based only on the supplied event performance evidence?',
        criteria
      }
    },
    candidatePairs
  };
}
