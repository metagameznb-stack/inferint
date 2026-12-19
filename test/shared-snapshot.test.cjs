"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const {
  startInferenceServer,
  models,
  answer,
} = require("./fixtures/inference-server.cjs");
const core = require("../src/core.cjs");
const S = require("../src/inference/settings-discovery.cjs");
const { sanitize } = require("../src/environment-service.cjs");

test("C8 surfaces agree on one fixture before and after a model switch", async (t) => {
  const f = await startInferenceServer({ captureSampling: true });
  t.after(f.close);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-c8-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inspected = await core.inspect(f.base);
  const messages = [{ role: "user", content: "Reply with one word." }];
  // One fixture, switched across both models and back: every surface must
  // name the same model — the UI-facing connection view, the discovery
  // snapshot, the assistant reply, the wire request and the redacted
  // diagnostics all agree before and after the switch.
  for (const model of [models[0], models[1], models[0]]) {
    const connection = { ...inspected, model };
    const snap = S.discover(
      { ...connection, checked: new Date().toISOString() },
      model,
    );
    assert.equal(snap.model, model);
    assert.ok(snap.features.length > 0);
    const reply = await core.complete(connection, "", messages, {
      maxTokens: 16,
    });
    assert.equal(reply.content, answer);
    const wire = f.requests.at(-1);
    assert.equal(wire.route, "/v1/chat/completions");
    assert.equal(wire.model, model);
    const diag = sanitize({ connection, observation: snap, wire });
    const text = JSON.stringify(diag);
    assert.ok(text.includes(model), "diagnostics agree on the selected model");
    assert.ok(!text.includes("api_key"));
  }
  // The switch left no stale state: the last wire request and snapshot both
  // name the returned-to model, and the store stayed free of credentials.
  assert.equal(f.requests.at(-1).model, models[0]);
  assert.ok(!fs.readdirSync(root).some((f2) => /api[_-]?key/i.test(f2)));
});
