"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const S = require("../src/inference/settings-discovery.cjs"),
  M = require("../src/inference/modalities.cjs"),
  E = require("../src/inference/evidence.cjs");

const model = "fixture",
  at = "2026-12-19T00:00:00.000Z";
const connection = (extra) => ({
  id: "c",
  base: "http://127.0.0.1:1234",
  kind: "openai-compatible",
  protocol: "openai",
  version: "fixture-1",
  checked: at,
  models: [{ id: model, metadata: null, loaded: null, context: null }],
  context: null,
  native: {},
  props: {},
  ...extra,
});
const factOk = (f) => {
  assert.ok(E.ORIGINS.includes(f.origin));
  assert.ok(E.STATUSES.includes(f.status));
  assert.equal(f.at, at);
  assert.ok(typeof f.source === "string" && f.source.length > 0);
};

test("C3 native input modalities come from the server report, separate from helpers", () => {
  const c = connection({
    props: { modalities: { vision: true, audio: false, video: false } },
  });
  const m = S.discover(c, model).modalities;
  factOk(m.input.vision);
  assert.equal(m.input.vision.value, true);
  assert.equal(m.input.vision.origin, "server");
  assert.equal(m.input.vision.status, "reported");
  assert.equal(m.input.vision.source, "/props.modalities.vision");
  assert.equal(m.input.audio.value, false);
  assert.equal(m.input.video.value, false);
  factOk(m.output.text);
  assert.equal(m.output.text.value, true);
  assert.equal(m.output.text.origin, "harness");
  assert.equal(m.output.text.status, "verified");
  assert.deepEqual(m.helpers, {});
});

test("C3 a missing projector is a distinct qualified explanation, not a merge", () => {
  const c = connection({
    models: [
      {
        id: model,
        metadata: { capabilities: ["vision"] },
        loaded: null,
        context: null,
      },
    ],
    props: { modalities: { vision: false } },
  });
  const m = S.discover(c, model).modalities;
  factOk(m.input.vision);
  assert.equal(m.input.vision.value, false);
  assert.ok(m.input.vision.qualification, "missing projector needs its own explanation");
  assert.match(m.input.vision.qualification, /missing projector/i);
  assert.match(m.input.vision.qualification, /not a statement about client devices/i);
});

test("C3 unadvertised input modalities are never invented", () => {
  const m = S.discover(connection(), model).modalities;
  assert.deepEqual(m.input, {});
  assert.ok(m.output.text);
});

test("C3 helper routes are harness facts supplied by the caller", () => {
  const c = connection({ props: { modalities: { vision: false } } });
  const m = S.discover(c, model, {
    helpers: { vision: true, transcription: false, documents: true },
  }).modalities;
  factOk(m.helpers.vision);
  assert.equal(m.helpers.vision.origin, "harness");
  assert.equal(m.helpers.vision.status, "verified");
  assert.equal(m.helpers.vision.source, M.HELPER_ROUTES.vision);
  factOk(m.helpers.transcription);
  assert.equal(m.helpers.transcription.status, "restricted");
  assert.match(m.helpers.transcription.qualification, /not enabled/i);
  assert.equal(m.helpers.documents.value, true);
  // Separation: helper facts never appear as native input facts.
  assert.equal(m.input.audio, undefined);
  assert.equal(m.input.vision.source, "/props.modalities.vision");
});

test("C3 helper availability is never guessed when the caller supplies nothing", () => {
  const m = S.discover(connection(), model, {
    helpers: { vision: undefined },
  }).modalities;
  assert.deepEqual(m.helpers, {});
});
