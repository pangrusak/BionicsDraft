# Jev Alliance Evaluation Implementation Plan

> **For agentic workers:** Use test-driven development. Steps use checkbox syntax.

**Goal:** Add a server-side Jev decision that ranks complementary two-partner combinations around the selected anchor using event performance evidence.

**Architecture:** Keep TBA/Statbotics ingestion unchanged. Build a bounded candidate set from the top five teams in each available EPA dimension (total, auto, teleop, endgame, and event rank), submit all unique pairs in one TypeSafe System One Choice request, then display Jev's probability distribution. Keep the API key exclusively in the Vercel function environment.

**Tech Stack:** Existing vanilla JavaScript and Vercel Node functions; Node built-in fetch and node:test; TypeSafe System One REST API.

**Spec:** docs/superpowers/specs/2026-12-20-jev-alliance-evaluation-design.md

## Global Constraints
- Preserve the existing UI structure and EPA baseline table.
- Never expose TYPESAFE_API_KEY to browser code.
- Do not treat Jev's probability as a guarantee or generate explanations it does not return.
- Keep all candidate combinations bounded to 255 Choice options.
- Missing Jev configuration or upstream errors must not prevent the event data and EPA baseline from loading.

## Review Focus
- Missing/invalid API key: report configuration failure without breaking baseline data.
- Anchor missing from event: return a clear validation error.
- Small events: handle fewer than two eligible partner teams.
- Missing or zero EPA breakdowns: omit unavailable values rather than fabricating strengths.
- Jev response missing a candidate probability: do not rank that candidate as zero-confidence evidence.

---

### Task 1: Candidate selection and Jev request construction

**Files:**
- Create: `src/jev.js`
- Create: `test/jev.test.js`

**Interfaces:**
- `buildJevRequest(teams, anchorNumber)` returns `{ state, questions, candidatePairs }` or throws a validation error.
- Candidate pairs are bounded to 255 and selected from top-five lists across total, auto, teleop, endgame, and rank.

- [ ] Write tests for diverse candidate inclusion, anchor exclusion, option bound, and missing anchor.
- [ ] Run tests and confirm the expected failures.
- [ ] Implement the request builder.
- [ ] Run the tests and confirm they pass.

### Task 2: Server-side Jev endpoint

**Files:**
- Create: `api/jev.js`
- Modify: `package.json`
- Modify: `README.md`

**Interfaces:**
- POST `/api/jev` accepts `{ teams, anchorTeam }`.
- Reads `TYPESAFE_API_KEY`, calls `https://api.typesafe.ai/v1/systemone`, and returns the typed answer, candidate pairs, model, and usage.
- Missing key and upstream failures return clear non-2xx responses.

- [ ] Add tests for request validation and error response behavior.
- [ ] Run tests and confirm failures.
- [ ] Implement the server endpoint.
- [ ] Run all tests.

### Task 3: Display Jev recommendations

**Files:**
- Modify: `index.html`
- Modify: `src/main.js`
- Modify: `style.css`

- [ ] Add a compact Jev recommendations section without changing the existing basic layout.
- [ ] Call `/api/jev` after event data loads; keep baseline results if Jev fails.
- [ ] Render top probabilities, selected pair, model, and a clear advisory/uncertainty note.
- [ ] Verify syntax and the full test suite.
- [ ] Commit directly to `main`.
