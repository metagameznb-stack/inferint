"use strict";
// C1 evidence model: every capability fact carries a server, model or harness
// origin, a source, an observation timestamp and one of six statuses.
// Timeouts, cancellations and transport errors prove nothing — they stay unknown.

const ORIGINS = Object.freeze(["server", "model", "harness"]);
const STATUSES = Object.freeze([
  "verified",
  "reported",
  "inferred",
  "unknown",
  "unsupported",
  "restricted",
]);

// Discovery "meaning" vocabulary → C1 origin/status. Facts the harness itself
// sends or stores are first-hand (verified); anything a server or model
// endpoint declares is "reported" until a probe proves otherwise.
const MEANINGS = Object.freeze({
  // Readback of running-server state through a mapped control.
  active: { origin: "server", status: "reported" },
  // Inferint's own request presets: first-hand harness knowledge.
  "inferint-request": { origin: "harness", status: "verified" },
  reported: { origin: "server", status: "reported" },
  configured: { origin: "server", status: "reported" },
  "model-metadata": { origin: "model", status: "reported" },
  advertised: { origin: "model", status: "reported" },
  "reported-default": { origin: "server", status: "reported" },
  probe: { origin: "harness", status: "verified" },
  denied: { origin: "harness", status: "restricted" },
});

function forMeaning(meaning) {
  const row = MEANINGS[meaning];
  if (!row) throw new Error("Unknown evidence meaning: " + meaning);
  return row;
}

function fact({ origin, source, status, value = null, at, ...extra } = {}) {
  if (!ORIGINS.includes(origin)) throw new Error("Unknown evidence origin");
  if (!STATUSES.includes(status)) throw new Error("Unknown evidence status");
  if (typeof source !== "string" || !source)
    throw new Error("Fact needs a source");
  if (typeof at !== "string" || Number.isNaN(Date.parse(at)))
    throw new Error("Fact needs an observation timestamp");
  return { origin, source, status, value, at, ...extra };
}

// Probe outcomes never upgrade past unknown: a timeout, cancellation, deadline
// or transport error proves nothing about the capability.
function probeStatus(outcome = {}) {
  if (
    outcome.timedOut ||
    outcome.aborted ||
    outcome.cancelled ||
    outcome.deadline
  )
    return "unknown";
  if (outcome.restricted || outcome.denied) return "restricted";
  if (outcome.unsupported) return "unsupported";
  if (outcome.inferred) return "inferred";
  if (outcome.completed) return "verified";
  return "unknown";
}

module.exports = { ORIGINS, STATUSES, MEANINGS, forMeaning, fact, probeStatus };
