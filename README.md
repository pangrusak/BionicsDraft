# BionicsDraft

A three-team FRC alliance evaluation tool.

## Current evaluation pipeline

1. Loads event team EPA and match-level predictions/results from Statbotics.
2. Loads team names and qualification-match participation/DQ observations from The Blue Alliance.
3. Optionally loads FIRST Events API team registration details and official qualification match records when `FIRST_API_USERNAME` and `FIRST_API_TOKEN` are configured. FIRST data is passed to Jev as supplemental context; it is not treated as verified robot capability data.
4. Builds every possible two-partner combination around the selected anchor.
5. Removes only Pareto-dominated combinations across the four headline EPA dimensions: total, autonomous, teleop, and endgame. A pair is removed only if another pair is at least as strong in all four and strictly stronger in at least one.
6. Sends the remaining candidates to Jev (TypeSafe System One) for a typed Choice decision, a clear-winner check, and an overall alliance-quality score.
7. Shows Jev's selected pair, the probability distribution, candidate coverage, and the number of dominated pairs removed.

The EPA breakdown passed to Jev includes all numeric components available for the event, including game-specific scoring components and ranking-point EPA estimates. These detailed components inform Jev but do not override the headline-dimension dominance guard. Qualification rank, win-loss record, RP rate, elimination record, match sample size, and DQ observations are contextual evidence; they are not added together as if they were interchangeable scoring points.

Statbotics match predictions are compared with completed qualification match scores to provide an event-level calibration summary. Alliance scores are not attributed to individual robots. The app does not infer robot-specific reliability, mechanism capability, defense, cycle time, or driver skill from shared alliance scores.

If the non-dominated set exceeds Jev's 255-option Choice limit, the endpoint uses grouped first-round choices and a final global choice among the leading candidates from each group.

Jev probabilities are model decision signals, not match-win probabilities or measured accuracy. The evaluator should be validated against real scouting observations and match outcomes before being used as an actual pick-list authority.

## Bionic Scouting imports

The event page accepts the `match_subjective`, `pit_scouting`, and `match_metrics` CSV or JSON collection exports produced by [Bionic Scouting](https://github.com/TechplexEngineer/bionic-scouting). Select the event first, upload the relevant exports together, then load the event to include the imported evidence in Jev's evaluation. For an Export All ZIP, extract the archive and select the relevant files.

Imports are matched to the selected event using `eventKey`; records for another event and records without a valid team number are skipped. Strategist notes and pit reports are passed as qualitative evidence with report and match sample counts. Objective `match_metrics` records are summarized dynamically by numeric, boolean, and categorical fields. Unsubmitted metric drafts are ignored, and missing field values are not treated as zero or failure. The importer does not currently ingest the ZIP directly, robot photos, or the `matches` schedule export.

## Direct FRC Nexus integration

The workbench calls the Nexus Pull API directly instead of depending on AGame's server-side Nexus configuration. It loads the active Nexus event list and, when available for the selected event, live event status and match timing, pit assignments, pit-map geometry, inspection status, event teams, and playoff alliances. Event-specific endpoint failures are isolated so a missing pit map or inspection feed does not suppress the other data. Nexus is operational context and is intentionally kept separate from the EPA/Scouting-based Jev partner ranking. Live timing estimates are not treated as authoritative for events that do not use Nexus queuing.

## Alliance analysis features

After Jev selects a partner pair, the app generates four additional views:

- **Role compatibility:** compares each alliance member's autonomous, teleop, and endgame EPA with event medians. It highlights phase strengths, gaps, and overlap. These are relative scoring profiles, not verified robot mechanisms or assigned match roles.
- **Reliability and consistency evidence:** counts explicit positive and issue-related language in imported scout notes, reports the number of observed matches and pit reports, displays TBA DQ flags, and shows an EPA standard-deviation/coefficient-of-variation proxy when Statbotics supplies it. EPA spread is event-level statistical variation, not a robot failure rate. Subjective note counts are not objective reliability measurements; no report is never treated as a failure.
- **Scout disagreement detection:** flags imported positive and negative descriptions attached to the same match, or conflicting language across the imported sample. These are review prompts, not automatic judgments about which scout is correct.
- **Qualification match strategy:** finds the next unplayed qualification match containing the anchor team, identifies its opponents, and produces a short planning brief based on the alliance's relative EPA phase profile and the opponent's available EPA. It does not invent autonomous routines, field tactics, or win probabilities.

The BionicDraft importer supports subjective notes, pit reports, and objective `match_metrics` records when those collection exports are provided. The upstream Bionic Scouting export page currently excludes `match_metrics`, so obtaining those records requires the small upstream export change described below. Until objective observations are collected and imported, measured cycle-time consistency, autonomous success rates, mechanism uptime, and per-match robot-specific failure rates remain unavailable. TBA DQ flags are shown as official match observations but are not treated as proof of a mechanical failure.

### Objective metric export note

The current upstream Bionic Scouting `src/routes/export.svelte` excludes `match_metrics` from its exportable collection list. The importer now supports that collection, but it will not appear in the upstream Export page until the source app is adjusted:

1. In the `collections` filter, change the excluded list from `["match_metrics", "scouts"]` to `["scouts"]`.
2. Add `match_metrics: { desc: "Per-team objective match observations" }` to `dbDescriptions`.
3. Rebuild/redeploy Bionic Scouting, then export the `match_metrics` collection as CSV or JSON and upload it with the other event exports.

The importer ignores records explicitly marked `submitted: false`, filters by `eventKey`, and dynamically summarizes numeric, boolean, and categorical fields. It does not assume one season's metric schema. Each metric's mean and standard deviation use only records that contain that field; missing values are not treated as zero. CSV exports are supported.

## Requirements

- Node.js 20+
- Vercel CLI
- The Blue Alliance Read API key
- TypeSafe API key for Jev
- Optional FIRST Events API username and authorization token
- Optional FRC Nexus Pull API key for live event status, queue estimates, pit maps, inspection status, team lists, and playoff alliances

## Setup

1. Install the Vercel CLI: `npm install -g vercel`
2. Link the repository: `vercel link`
3. Add `TBA_AUTH_KEY` and `TYPESAFE_API_KEY` as server environment variables in Vercel, or locally in `.env.local`.
4. Run `npm run dev`.
5. Run tests with `npm test`.

All credentials are used only by server-side API routes. Add `FIRST_API_USERNAME` and `FIRST_API_TOKEN` to enable the optional FIRST integration. Add `NEXUS_API_KEY` to enable direct FRC Nexus data, or enter a Pull key in the Settings page for the current browser session. Nexus credentials are sent only from server-side API routes using the `Nexus-Api-Key` header. Live queue/timing data is only reliable at events that use Nexus for queuing. The workbench links to FRC Nexus for attribution. The token is the Authorization Token emailed by FIRST, not the short activation-link `vToken`. FIRST requests use HTTP Basic authentication built from `username:token`. Never add either key to browser code or commit a `.env` file. Jev uses TypeSafe's first-party `POST https://api.typesafe.ai/v1/systemone` endpoint. `JEV_MODEL` is optional and defaults to `jev-latest`.


## AGame server-to-server gateway

AGame requests run only from server-side API routes. By default, BionicsDraft calls `https://frc.agameserver.org/api` directly. If the AGame administrator provides an approved gateway or proxy endpoint, configure these server-side environment variables in Vercel:

- `AGAME_API_BASE_URL`: full HTTPS API base URL supplied by the AGame administrator (for example, `https://approved-gateway.example/api`). Leave unset to use the direct AGame API.
- `AGAME_GATEWAY_TOKEN`: optional bearer token issued specifically for the approved gateway. Sent only as `Authorization: Bearer ...`.
- `AGAME_API_KEY`: optional AGame API key. Sent only as `X-API-Key`. The existing Settings/API-key flow remains supported.

The gateway base must use HTTPS and cannot contain embedded credentials, query parameters, or fragments. Gateway authentication is server-only; do not put these values in browser settings or public `NEXT_PUBLIC_*` variables. The app reports whether it is using the direct API or configured gateway and keeps per-endpoint errors isolated. Successful responses are cached for five minutes.

### Deploy the included proxy

The repository includes a small Node.js proxy in `agame-gateway/` for a controlled server-to-server path:

1. Create a Railway service connected to this repository and set its **Root Directory** to `/agame-gateway`. Its start command is `npm start`.
2. Set `AGAME_GATEWAY_TOKEN` on the Railway service to a long random secret. Set `AGAME_API_KEY` there only if the gateway should use a server-owned AGame key.
3. Deploy the service and generate a public HTTPS domain. Confirm `/health` returns `{\"ok\":true,...}`.
4. Set the same `AGAME_GATEWAY_TOKEN` in Vercel and set `AGAME_API_BASE_URL` to `https://YOUR-RAILWAY-DOMAIN/api`.
5. The AGame administrator must allow the proxy's outbound IP address(es) through Cloudflare. Railway Static Outbound IPs are available on its Pro plan; without static egress, an IP allowlist may break when Railway changes the service's outbound IP. See [Railway Static Outbound IPs](https://docs.railway.com/networking/static-outbound-ips).

The proxy accepts only authenticated GET requests to the AGame API route families used by BionicsDraft. It has a health endpoint, request rate limit, 60-second response cache, upstream timeout, and explicit Cloudflare challenge reporting. It does not solve or evade challenges.

**Important:** configuring or deploying the proxy does not itself bypass Cloudflare. The AGame operator must explicitly authorize the proxy's server egress and provide any required server-to-server access approval. Do not use browser impersonation, challenge-solving, or rotating headers to evade Cloudflare.

## Data sources

- [Statbotics API](https://statbotics.popcornpenguins.com/docs/api)
- [The Blue Alliance API v3](https://www.thebluealliance.com/apidocs)
- [TypeSafe API](https://docs.typesafe.ai/)
- [FIRST FRC Events API](https://frc-api-docs.firstinspires.org/)
- [FRC Nexus API](https://frc.nexus/api/v1/docs)

This project is powered by The Blue Alliance API and is not an official TBA application.
