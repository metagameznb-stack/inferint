"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { SCOPES, BASELINES, refine, capabilities, fromFit } = require("../src/optimization/capability-fit.cjs");
const G = 1024 ** 3;

test("one representative model per capability scope", () => {
  assert.deepEqual([...SCOPES], ["chat", "vision", "speech", "embeddings", "image"]);
  for (const scope of SCOPES) {
    const b = BASELINES[scope];
    assert.ok(b, `${scope} has a baseline`);
    assert.equal(typeof b.sizeBytes, "number");
    assert.ok(b.sizeBytes > 0);
    assert.equal(typeof b.speedClass, "string");
    assert.equal(typeof b.source, "string");
    assert.ok(["general-knowledge", "hf-verified"].includes(b.source), `${scope} source`);
    assert.ok(["low", "high"].includes(b.confidence), `${scope} confidence`);
  }
  // Grounded 2026-12-28: embeddings + image minimums are HF-tree-verified
  // (Qwen3-Embedding-0.6B Q8_0; FLUX.2 Klein 4B Q4_0 — the repo's pinned
  // image pipeline model); chat/vision/speech remain general-knowledge
  // estimates until measured on target hardware.
  assert.equal(BASELINES.embeddings.source, "hf-verified");
  assert.equal(BASELINES.embeddings.confidence, "high");
  assert.equal(BASELINES.image.source, "hf-verified");
  assert.equal(BASELINES.image.confidence, "high");
  assert.equal(BASELINES.chat.source, "general-knowledge");
  assert.equal(BASELINES.chat.confidence, "low");
});

test("no evidence yields the general-knowledge baseline at low confidence", () => {
  const r = refine(BASELINES.chat, []);
  assert.equal(r.sizeBytes, BASELINES.chat.sizeBytes);
  assert.equal(r.sizeConfidence, "low");
  assert.equal(r.speedClass, BASELINES.chat.speedClass);
  assert.equal(r.speedConfidence, "low");
  assert.deepEqual(r.contradictions, []);
});

test("adaptive: measured evidence supersedes the baseline and raises confidence", () => {
  const measured = { source: "local-benchmark", sizeBytes: 3.2 * G, speedClass: "medium", confidence: "measured", at: "2026-12-23" };
  const r = refine(BASELINES.chat, [measured]);
  assert.equal(r.sizeBytes, 3.2 * G);
  assert.equal(r.sizeConfidence, "measured");
  assert.equal(r.sizeSource, "local-benchmark");
  assert.equal(r.speedClass, "medium");
  assert.equal(r.speedConfidence, "measured");
});

test("adaptive: higher-confidence evidence outranks lower-confidence", () => {
  const low = { source: "guess", sizeBytes: 1 * G, confidence: "low", at: "2026-01-01" };
  const high = { source: "calibration", sizeBytes: 4 * G, confidence: "high", at: "2026-06-01" };
  const r = refine(BASELINES.chat, [low, high]);
  assert.equal(r.sizeBytes, 4 * G);
  assert.equal(r.sizeConfidence, "high");
});

test("adaptive: more recent evidence wins at equal confidence", () => {
  const older = { source: "a", sizeBytes: 2 * G, confidence: "medium", at: "2026-01-01" };
  const newer = { source: "b", sizeBytes: 5 * G, confidence: "medium", at: "2026-12-01" };
  const r = refine(BASELINES.chat, [older, newer]);
  assert.equal(r.sizeBytes, 5 * G);
  assert.equal(r.sizeSource, "b");
});

test("conflicting equal-confidence observations are surfaced, not hidden", () => {
  const a = { source: "a", speedClass: "fast", confidence: "high", at: "2026-01-01" };
  const b = { source: "b", speedClass: "slow", confidence: "high", at: "2026-01-02" };
  const r = refine(BASELINES.chat, [a, b]);
  assert.ok(r.contradictions.some((c) => c.field === "speed" && c.values.includes("fast") && c.values.includes("slow")));
});

test("tokensPerSec evidence is carried through", () => {
  const r = refine(BASELINES.chat, [{ source: "bench", tokensPerSec: 42, confidence: "measured", at: "2026-12-23" }]);
  assert.equal(r.tokensPerSec, 42);
});

test("capabilities: one entry per scope; fits/too-large against min(ram,disk)", () => {
  const hw = { ramTotalBytes: 8 * G, diskBytes: 20 * G };
  const caps = capabilities(hw, {});
  assert.equal(caps.length, SCOPES.length);
  for (const c of caps) {
    assert.ok(SCOPES.includes(c.scope));
    assert.ok(["fits", "too-large", "unknown"].includes(c.status));
  }
  // embeddings (0.25G) fits in 8G; image (2.5G) fits; a 40G disk keeps min at 8G.
  const emb = caps.find((c) => c.scope === "embeddings");
  assert.equal(emb.status, "fits");
});

test("capabilities: too-large when the model exceeds the budget", () => {
  const hw = { ramTotalBytes: 1 * G, diskBytes: 20 * G };
  const caps = capabilities(hw, {});
  const chat = caps.find((c) => c.scope === "chat"); // 2.5G > 1G
  assert.equal(chat.status, "too-large");
  assert.equal(chat.fits, false);
});

test("capabilities: unknown hardware yields unknown, not a guess", () => {
  const caps = capabilities({}, {});
  assert.ok(caps.every((c) => c.status === "unknown" && c.reason === "hardware-unknown"));
});

test("capabilities: evidence refines the per-scope estimate end to end", () => {
  const hw = { ramTotalBytes: 8 * G, diskBytes: 20 * G };
  const before = capabilities(hw, {}).find((c) => c.scope === "chat");
  const after = capabilities(hw, { chat: [{ source: "calibration", sizeBytes: 6 * G, confidence: "high", at: "2026-12-23" }] }).find((c) => c.scope === "chat");
  assert.equal(before.sizeBytes, BASELINES.chat.sizeBytes);
  assert.equal(after.sizeBytes, 6 * G);
  assert.equal(after.sizeConfidence, "high");
});

test("fromFit: maps a computed fit summary onto the capability map", () => {
  const fit = { ram: 8 * G, disk: 20 * G, topology: "cpu" };
  const caps = fromFit(fit);
  assert.equal(caps.length, SCOPES.length);
  const emb = caps.find((c) => c.scope === "embeddings");
  assert.equal(emb.status, "fits");
});

test("fromFit: unknown budgets yield unknown, not a guess", () => {
  const caps = fromFit({ ram: null, disk: null });
  assert.ok(caps.every((c) => c.status === "unknown" && c.reason === "hardware-unknown"));
  assert.deepEqual(fromFit(undefined).map((c) => c.status), caps.map((c) => c.status));
});

test("fromFit: evidence refines through the fit seam", () => {
  const fit = { ram: 8 * G, disk: 20 * G };
  const caps = fromFit(fit, { chat: [{ source: "calibration", sizeBytes: 6 * G, confidence: "high", at: "2026-12-23" }] });
  const chat = caps.find((c) => c.scope === "chat");
  assert.equal(chat.sizeBytes, 6 * G);
  assert.equal(chat.sizeConfidence, "high");
});