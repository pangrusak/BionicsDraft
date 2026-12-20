# Jev Alliance Evaluation Design

## Intent
BionicsDraft should recommend two partners for a selected anchor team by evaluating complementary performance profiles, not merely adding three total EPA values. Jev is the decision layer; TBA and Statbotics remain the evidence sources.

## Goals
- Keep the current event loading and EPA table working.
- Use Statbotics total, autonomous, teleop, endgame, and event-rank evidence to form a bounded candidate set.
- Ask Jev to choose the strongest two-partner combination for the anchor, with a probability distribution across candidate pairs.
- Keep the TypeSafe API key server-side and make Jev failure non-fatal to baseline event analysis.

## Non-goals
- No video analysis, free-form AI explanations, autonomous match prediction, or replacement of the existing EPA table.
- No claims that Jev probabilities are empirical win probabilities.
- No invented reliability metrics where the source data does not provide them.

## Constraints
- Existing app is vanilla browser JavaScript plus Vercel serverless functions.
- TypeSafe's first-party endpoint is `POST https://api.typesafe.ai/v1/systemone`, authenticated with `TYPESAFE_API_KEY`.
- Choice supports up to 255 options; candidate pairs must be bounded accordingly.
- UI stays basic and structurally similar to the existing page.

## Approaches
1. Call Jev once per alliance pair: rejected because it multiplies latency and cost.
2. Send every possible pair in one Choice: rejected because events can exceed the Choice option limit.
3. Preselect a diverse, bounded candidate pool from the top five teams in each Statbotics dimension, then ask one Choice question across unique pairs: selected because it uses one request and does not use total EPA as the only filter.

## Design
The browser loads event data as it does today, then posts normalized team profiles and the anchor number to a new Vercel function. The function validates the input, creates a diverse pool from total/auto/teleop/endgame/rank leaders, forms up to 255 unique pairs, and calls TypeSafe System One once. Jev receives the anchor profile, partner profiles, event records/ranks, and candidate-pair criteria. The response returns Jev's selected pair and probability distribution. The UI shows the top probabilities and labels them as Jev's comparative judgment, not a win probability. Existing EPA ranking remains visible as a baseline.

## Security and failure behavior
The browser never receives the TypeSafe key. Missing key, invalid input, rate limits, or upstream errors produce a Jev-specific status while leaving the event data and EPA baseline usable.
