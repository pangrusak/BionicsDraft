# BionicsDraft

A three-team FRC alliance evaluation tool.

## Current evaluation pipeline

1. Loads event team EPA and match-level predictions/results from Statbotics.
2. Loads team names and qualification-match participation/DQ observations from The Blue Alliance.
3. Builds every possible two-partner combination around the selected anchor.
4. Removes only Pareto-dominated combinations across the four headline EPA dimensions: total, autonomous, teleop, and endgame. A pair is removed only if another pair is at least as strong in all four and strictly stronger in at least one.
5. Sends the remaining candidates to Jev (TypeSafe System One) for a typed Choice decision, a clear-winner check, and an overall alliance-quality score.
6. Shows Jev's selected pair, the probability distribution, candidate coverage, and the number of dominated pairs removed.

The EPA breakdown passed to Jev includes all numeric components available for the event, including game-specific scoring components and ranking-point EPA estimates. These detailed components inform Jev but do not override the headline-dimension dominance guard. Qualification rank, win-loss record, RP rate, elimination record, match sample size, and DQ observations are contextual evidence; they are not added together as if they were interchangeable scoring points.

Statbotics match predictions are compared with completed qualification match scores to provide an event-level calibration summary. Alliance scores are not attributed to individual robots. The app does not infer robot-specific reliability, mechanism capability, defense, cycle time, or driver skill from shared alliance scores.

If the non-dominated set exceeds Jev's 255-option Choice limit, the endpoint uses grouped first-round choices and a final global choice among the leading candidates from each group.

Jev probabilities are model decision signals, not match-win probabilities or measured accuracy. The evaluator should be validated against real scouting observations and match outcomes before being used as an actual pick-list authority.

## Requirements

- Node.js 20+
- Vercel CLI
- The Blue Alliance Read API key
- TypeSafe API key for Jev

## Setup

1. Install the Vercel CLI: `npm install -g vercel`
2. Link the repository: `vercel link`
3. Add `TBA_AUTH_KEY` and `TYPESAFE_API_KEY` as server environment variables in Vercel, or locally in `.env.local`.
4. Run `npm run dev`.
5. Run tests with `npm test`.

Both API keys are used only by server-side API routes. Never add either key to browser code or commit a `.env` file. Jev uses TypeSafe's first-party `POST https://api.typesafe.ai/v1/systemone` endpoint. `JEV_MODEL` is optional and defaults to `jev-latest`.

## Data sources

- [Statbotics API](https://statbotics.popcornpenguins.com/docs/api)
- [The Blue Alliance API v3](https://www.thebluealliance.com/apidocs)
- [TypeSafe API](https://docs.typesafe.ai/)

This project is powered by The Blue Alliance API and is not an official TBA application.
