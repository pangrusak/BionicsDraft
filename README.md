# BionicsDraft

A basic FRC three-team alliance evaluation tool.

## Current MVP

- Browses events from The Blue Alliance by season, including events worldwide.
- Supports manually entering an event key, including keys from past seasons.
- Loads event team EPA data from Statbotics.
- Loads event teams and match data from The Blue Alliance.
- Keeps a transparent combined-EPA partner ranking as a baseline.
- Uses Jev (TypeSafe System One) to compare complementary partner pairs using total, autonomous, teleop, endgame, event rank, and record evidence.
- Shows Jev's selected pair and its returned probability distribution. These are comparative model judgments, not predicted match-win probabilities.

Jev candidates are drawn from the top four teams in each available Statbotics dimension and event rank, then evaluated in one Choice request. This keeps the candidate set diverse and within the API's 255-option limit. It does not invent robot capabilities or reliability scores that are not present in the source data.

## Requirements

- Node.js 20+
- Vercel CLI
- A The Blue Alliance Read API key
- A TypeSafe API key for Jev

## Setup

1. Install the Vercel CLI: `npm install -g vercel`
2. Link the repository: `vercel link`
3. Add `TBA_AUTH_KEY` and `TYPESAFE_API_KEY` as server environment variables in Vercel, or locally in `.env.local`.
4. Run `npm run dev`.
5. Run tests with `npm test`.

`TBA_AUTH_KEY` and `TYPESAFE_API_KEY` are used only by server-side API routes. Never add either key to browser code or commit a `.env` file. Jev uses TypeSafe's first-party `POST https://api.typesafe.ai/v1/systemone` endpoint. `JEV_MODEL` is optional and defaults to `jev-latest`.

## Data sources

- [Statbotics API](https://statbotics.popcornpenguins.com/docs/api)
- [The Blue Alliance API v3](https://www.thebluealliance.com/apidocs)
- [TypeSafe API](https://docs.typesafe.ai/)

This project is powered by The Blue Alliance API and is not an official TBA application.
