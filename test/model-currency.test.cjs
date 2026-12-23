"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { SCOPE_TAGS, discover, estimateSizeBytes, inferFit, shortlist, research } = require("../src/optimization/model-currency.cjs");
const G = 1024 ** 3;

// Mock fetch authority matching web/network.cjs request(value, opts) -> {status, bytes}.
function mock(handler) {
  const calls = [];
  const fn = async (url, opts) => { calls.push({ url, opts }); return handler(url, opts); };
  fn.calls = calls;
  return fn;
}
const json = (v) => ({ status: 200, bytes: Buffer.from(JSON.stringify(v)) });

test("SCOPE_TAGS maps every capability scope to a HF pipeline tag", () => {
  assert.deepEqual(Object.keys(SCOPE_TAGS).sort(), ["chat", "embeddings", "image", "speech", "vision"]);
  for (const tag of Object.values(SCOPE_TAGS)) assert.equal(typeof tag, "string");
});

test("discover: queries HF for the scope and maps candidates with provenance", async () => {
  const request = mock((url) => {
    assert.match(url, /^https:\/\/huggingface\.co\/api\/models\?/);
    assert.match(url, /pipeline_tag=text-generation/);
    assert.match(url, /sort=downloads/);
    return json([
      { id: "org/best-chat", downloads: 1000, likes: 50, pipeline_tag: "text-generation", createdAt: "2026-01-01T00:00:00.000Z", tags: ["transformers", "license:mit"] },
      { id: "org/other", downloads: 2000, likes: 10, pipeline_tag: "text-generation", createdAt: "2025-06-01T00:00:00.000Z", tags: ["license:apache-2.0"] },
      { id: "not-a-repo", downloads: 5 },
    ]);
  });
  const cands = await discover({ scope: "chat", request, limit: 5 });
  assert.equal(cands.length, 2); // "not-a-repo" (no slash) filtered out
  assert.equal(cands[0].repoId, "org/best-chat");
  assert.equal(cands[0].url, "https://huggingface.co/org/best-chat");
  assert.equal(cands[0].license, "mit");
  assert.equal(cands[0].downloads, 1000);
  assert.equal(cands[1].license, "apache-2.0");
});

test("discover: unknown scope and bad shape fail honestly", async () => {
  await assert.rejects(() => discover({ scope: "nope", request: mock(() => json([])) }), /unknown_capability_scope/);
  const badShape = mock(() => ({ status: 200, bytes: Buffer.from("{}") }));
  await assert.rejects(() => discover({ scope: "chat", request: badShape }), /hf_unexpected_shape/);
});

test("estimateSizeBytes: sums weight files, ignores others, unknown stays unknown", async () => {
  const tree = [
    { path: "model-00001-of-00002.gguf", size: 4 * G },
    { path: "model-00002-of-00002.gguf", size: 4 * G },
    { path: "README.md", size: 1000 },
    { path: "config.json", size: 500 },
  ];
  const size = await estimateSizeBytes({ repoId: "org/model", request: mock(() => json(tree)) });
  assert.equal(size, 8 * G);
  const none = await estimateSizeBytes({ repoId: "org/model", request: mock(() => json([{ path: "README.md", size: 10 }])) });
  assert.equal(none, null);
  const fail = await estimateSizeBytes({ repoId: "org/model", request: mock(() => { throw Error("net down"); }) });
  assert.equal(fail, null);
});

test("inferFit: shows arithmetic; unknown size/hardware never guesses", () => {
  assert.deepEqual(inferFit({ candidate: { sizeBytes: 4 * G }, budgetBytes: 8 * G }), {
    fits: true, reason: "fits", arithmetic: { sizeBytes: 4 * G, budgetBytes: 8 * G, headroomBytes: 4 * G },
  });
  assert.equal(inferFit({ candidate: { sizeBytes: 10 * G }, budgetBytes: 8 * G }).reason, "too-large");
  assert.equal(inferFit({ candidate: {}, budgetBytes: 8 * G }).reason, "size-unknown");
  assert.equal(inferFit({ candidate: { sizeBytes: 4 * G }, budgetBytes: null }).reason, "hardware-unknown");
});

test("shortlist: fitting models rank first, then popularity; citations carried", () => {
  const candidates = [
    { repoId: "a/a", url: "u", downloads: 100, likes: 1, sizeBytes: 100 * G }, // too-large
    { repoId: "b/b", url: "u", downloads: 500, likes: 10, sizeBytes: 4 * G },  // fits
    { repoId: "c/c", url: "u", downloads: 900, likes: 5, sizeBytes: null },    // size unknown
  ];
  const list = shortlist({ candidates, hardware: { ram: 8 * G, disk: 16 * G } });
  assert.equal(list[0].repoId, "b/b");
  assert.equal(list[0].fit.fits, true);
  assert.equal(list[1].repoId, "c/c"); // unknown size, more downloads than a/a
  assert.equal(list[2].repoId, "a/a");
  assert.equal(list[0].source, "huggingface");
  assert.equal(list[0].url, "u");
});

test("research: end-to-end discover -> size -> ranked shortlist", async () => {
  const request = mock((url) =>
    url.includes("/tree/main")
      ? json([{ path: "m.gguf", size: 4 * G }])
      : json([{ id: "org/chat", downloads: 100, likes: 5, pipeline_tag: "text-generation", createdAt: "2026-01-01T00:00:00.000Z", tags: ["license:mit"] }]),
  );
  const r = await research({ scope: "chat", hardware: { ram: 8 * G, disk: 16 * G }, request, limit: 3 });
  assert.equal(r.scope, "chat");
  assert.equal(r.pipelineTag, "text-generation");
  assert.equal(r.budgetBytes, 8 * G);
  assert.equal(r.shortlist.length, 1);
  assert.equal(r.shortlist[0].sizeBytes, 4 * G);
  assert.equal(r.shortlist[0].fit.fits, true);
  assert.equal(r.shortlist[0].fit.arithmetic.budgetBytes, 8 * G);
});

test("research: withSizes=false leaves size unknown (fit unknown, not guessed)", async () => {
  const request = mock(() => json([{ id: "org/chat", downloads: 100, likes: 5, pipeline_tag: "text-generation", tags: [] }]));
  const r = await research({ scope: "chat", hardware: { ram: 8 * G, disk: 16 * G }, request, withSizes: false });
  assert.equal(r.shortlist[0].sizeBytes, null);
  assert.equal(r.shortlist[0].fit.reason, "size-unknown");
  assert.equal(r.shortlist[0].fit.fits, null);
});