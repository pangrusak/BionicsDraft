# BionicsDraft

A basic FRC three-team alliance evaluation tool for Team 4909.

## Current MVP

- Browses events from The Blue Alliance by season, including events worldwide.
- Selecting an event automatically uses its TBA event key.
- Supports manually entering an event key, including keys from past seasons.
- Loads event team EPA data from Statbotics.
- Loads event teams and match data from The Blue Alliance.
- Ranks two-partner combinations around a selected anchor team using combined total EPA.
- Shows the underlying team EPA breakdown and event ranking.

The current ranking is intentionally a transparent baseline. It does not yet model role complementarity, reliability, match-specific strategy, or Jev decisions.

## Requirements

- Node.js 20+
- Vercel CLI
- A The Blue Alliance Read API key

## Setup

1. Install the Vercel CLI: `npm install -g vercel`
2. Link the repository: `vercel link`
3. Add the TBA key as an environment variable named `TBA_AUTH_KEY` in Vercel, or locally in `.env.local`.
4. Run `npm run dev`.

Statbotics currently does not require an API key. The TBA key is used only by the server-side API routes and must not be added to browser code.

## Data sources

- [Statbotics API](https://statbotics.popcornpenguins.com/docs/api)
- [The Blue Alliance API v3](https://www.thebluealliance.com/apidocs)

This project is powered by The Blue Alliance API and is not an official TBA application.
