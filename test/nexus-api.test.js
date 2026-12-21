import test from "node:test";
import assert from "node:assert/strict";
import { fetchNexusEventData } from "../src/nexus-api.js";

test("requests Nexus event, live, pit, inspection, team, map, and alliance endpoints with Pull API auth", async () => {
  const previous = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  try {
    const result = await fetchNexusEventData("2026orore", "nexus-test-key");
    assert.equal(result.available, true);
    assert.equal(result.availableCount, 7);
    assert.equal(result.endpointCount, 7);
    assert.equal(calls.length, 7);
    assert.ok(calls.every((call) => call.options.headers["Nexus-Api-Key"] === "nexus-test-key"));
    assert.ok(calls.some((call) => call.url.endsWith("/event/2026orore")));
    assert.ok(calls.some((call) => call.url.endsWith("/event/2026orore/pits")));
    assert.ok(calls.some((call) => call.url.endsWith("/event/2026orore/map")));
    assert.ok(calls.some((call) => call.url.endsWith("/event/2026orore/inspection")));
    assert.ok(calls.some((call) => call.url.endsWith("/event/2026orore/teams")));
    assert.ok(calls.some((call) => call.url.endsWith("/event/2026orore/alliances")));
    assert.ok(calls.some((call) => call.url.endsWith("/events")));
  } finally {
    globalThis.fetch = previous;
  }
});

test("isolates event-specific Nexus feature failures while validating the key", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).endsWith("/events")
    ? new Response(JSON.stringify({ "2026other": { name: "Other event" } }), { status: 200 })
    : new Response("feature not enabled", { status: 404 });
  try {
    const result = await fetchNexusEventData("2026orore", "nexus-test-key");
    assert.equal(result.available, true);
    assert.equal(result.availableCount, 1);
    assert.equal(result.endpoints.live.available, false);
    assert.equal(result.authFailure, false);
  } finally {
    globalThis.fetch = previous;
  }
});

test("flags rejected Nexus credentials", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => new Response("forbidden", { status: 403 });
  try {
    const result = await fetchNexusEventData("2026orore", "bad-key");
    assert.equal(result.available, false);
    assert.equal(result.authFailure, true);
  } finally {
    globalThis.fetch = previous;
  }
});
