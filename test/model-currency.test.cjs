"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { SCOPE_TAGS, discover, estimateSizeBytes, listQuantizations, describeModel, inferFit, shortlist, research, evidenceFromResearch, researchWithCapabilities, adoptionPlans } = require("../src/optimization/model-currency.cjs");
const { fromFit, BASELINES } = require("../src/optimization/capability-fit.cjs");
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

test("discover: non-chat scopes additively search the catalog minimum family (GGUF), deduped", async () => {
  const request = mock((url) => {
    if (String(url).includes("pipeline_tag=image-text-to-text")) {
      return json([{ id: "big/moe-35b-vl", downloads: 999999, likes: 10, pipeline_tag: "image-text-to-text", tags: ["license:mit"] }]);
    }
    if (String(url).includes("search=Qwen2-VL%20GGUF")) {
      return json([
        { id: "big/moe-35b-vl", downloads: 999999, likes: 10, pipeline_tag: "image-text-to-text", tags: [] }, // dup: tag feed wins
        { id: "bartowski/Qwen2-VL-2B-Instruct-GGUF", downloads: 25773, likes: 39, pipeline_tag: "image-text-to-text", tags: ["license:apache-2.0"] },
      ]);
    }
    throw Error("unexpected url: " + url);
  });
  const cands = await discover({ scope: "vision", request, limit: 5 });
  assert.equal(cands.length, 2);
  assert.equal(cands[0].repoId, "big/moe-35b-vl"); // tag feed first
  assert.equal(cands[1].repoId, "bartowski/Qwen2-VL-2B-Instruct-GGUF"); // minimal family added
});

test("discover: minimal-family search failure degrades to the tag feed alone", async () => {
  const request = mock((url) => {
    if (String(url).includes("pipeline_tag=automatic-speech-recognition")) {
      return json([{ id: "openai/whisper-small", downloads: 5000, likes: 5, pipeline_tag: "automatic-speech-recognition", tags: ["license:mit"] }]);
    }
    throw Error("hf down"); // family search fails
  });
  const cands = await discover({ scope: "speech", request, limit: 5 });
  assert.equal(cands.length, 1);
  assert.equal(cands[0].repoId, "openai/whisper-small");
});

test("estimateSizeBytes: sums SHARD files (one model split up), ignores others, unknown stays unknown", async () => {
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

test("estimateSizeBytes: ALTERNATIVE quantizations are not summed (auditor repro)", async () => {
  // A repo offering Q4 (3 GiB) and Q8 (6 GiB) as alternatives: the old code
  // summed them to 9 GiB and wrongly rejected the model on an 8 GiB budget.
  const tree = [
    { path: "model-Q4_K_M.gguf", size: 3 * G },
    { path: "model-Q8_0.gguf", size: 6 * G },
    { path: "README.md", size: 1000 },
  ];
  const size = await estimateSizeBytes({ repoId: "org/model", request: mock(() => json(tree)) });
  assert.equal(size, 3 * G); // smallest quantization, NOT 9 GiB
});

test("research: a model whose quantizations individually fit is not rejected", async () => {
  // End-to-end auditor repro: Q4 3 GiB + Q8 6 GiB alternatives, 8 GiB budget.
  const request = mock((url) =>
    url.includes("/tree/main")
      ? json([
          { path: "model-Q4_K_M.gguf", size: 3 * G },
          { path: "model-Q8_0.gguf", size: 6 * G },
        ])
      : json([{ id: "org/chat", downloads: 100, likes: 5, pipeline_tag: "text-generation", createdAt: "2026-01-01T00:00:00.000Z", tags: ["license:mit"] }]),
  );
  const r = await research({ scope: "chat", hardware: { ram: 8 * G, disk: 8 * G }, request, limit: 3 });
  assert.equal(r.budgetBytes, 8 * G);
  assert.equal(r.shortlist[0].sizeBytes, 3 * G);
  assert.equal(r.shortlist[0].fit.fits, true); // was wrongly "too-large" at 9 GiB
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

test("describeModel: extracts parameter scale, weight-file total, and arxiv provenance from the detail endpoint", async () => {
  const request = mock((url) => {
    assert.match(url, /api\/models\/org\/chat$/); // detail endpoint, not /tree/main
    return json({
      id: "org/chat",
      safetensors: { parameters: { BF16: 4_000_000_000 }, total: 4_000_000_000, totalFileSize: 8_000_000_000 },
      tags: ["license:mit", "arxiv:2505.09388", "arxiv:2401.00001"],
    });
  });
  const ev = await describeModel({ repoId: "org/chat", request });
  assert.equal(ev.parameters, 4_000_000_000);
  assert.equal(ev.totalFileSizeBytes, 8_000_000_000);
  assert.deepEqual(ev.arxiv, ["2505.09388", "2401.00001"]);
  assert.equal(ev.source, "huggingface");
});

test("describeModel: sums per-dtype parameter counts when total is absent", async () => {
  const request = mock(() => json({ safetensors: { parameters: { BF16: 2_000_000_000, F32: 1_000_000_000 } } }));
  const ev = await describeModel({ repoId: "org/chat", request });
  assert.equal(ev.parameters, 3_000_000_000);
  assert.equal(ev.totalFileSizeBytes, null); // not exposed -> unknown
});

test("describeModel: unknown stays unknown and failure degrades to null (never throws into research)", async () => {
  const noSafetensors = await describeModel({ repoId: "org/chat", request: mock(() => json({ id: "org/chat", tags: ["license:mit"] })) });
  assert.equal(noSafetensors.parameters, null);
  assert.equal(noSafetensors.totalFileSizeBytes, null);
  assert.equal(noSafetensors.arxiv, null);
  const fail = await describeModel({ repoId: "org/chat", request: mock(() => { throw Error("net down"); }) });
  assert.equal(fail, null);
  const badId = await describeModel({ repoId: "noslash", request: mock(() => json({})) });
  assert.equal(badId, null);
});

test("research: each shortlist entry carries its sourced evidence (parameters, weight total, arxiv)", async () => {
  const request = mock((url) => {
    if (url.includes("/tree/main")) return json([{ path: "m.gguf", size: 4 * G }]);
    if (url.includes("?")) return json([{ id: "org/chat", downloads: 100, likes: 5, pipeline_tag: "text-generation", createdAt: "2026-01-01T00:00:00.000Z", tags: ["license:mit"] }]);
    return json({ id: "org/chat", safetensors: { total: 4_000_000_000, totalFileSize: 8_000_000_000 }, tags: ["arxiv:2505.09388"] });
  });
  const r = await research({ scope: "chat", hardware: { ram: 8 * G, disk: 16 * G }, request, limit: 3 });
  const entry = r.shortlist[0];
  assert.equal(entry.sizeBytes, 4 * G); // realistic download figure (tree walk)
  assert.equal(entry.evidence.parameters, 4_000_000_000);
  assert.equal(entry.evidence.totalFileSizeBytes, 8_000_000_000);
  assert.deepEqual(entry.evidence.arxiv, ["2505.09388"]);
  assert.equal(entry.evidence.source, "huggingface");
});

test("research: withEvidence=false leaves evidence null (opt-out, honest unknown)", async () => {
  const request = mock((url) => {
    if (url.includes("/tree/main")) return json([{ path: "m.gguf", size: 4 * G }]);
    return json([{ id: "org/chat", downloads: 100, likes: 5, pipeline_tag: "text-generation", tags: [] }]);
  });
  const r = await research({ scope: "chat", hardware: { ram: 8 * G, disk: 16 * G }, request, withEvidence: false });
  assert.equal(r.shortlist[0].evidence, null);
});

test("evidenceFromResearch: top measured candidate becomes a sourced, dated size observation per scope", () => {
  const researchResults = [
    { scope: "chat", generatedAt: "2026-12-23T00:00:00.000Z", shortlist: [
      { repoId: "org/best", sizeBytes: 3 * G },
      { repoId: "org/second", sizeBytes: 5 * G },
    ] },
    { scope: "vision", generatedAt: "2026-12-23T00:00:00.000Z", shortlist: [
      { repoId: "org/nosize", sizeBytes: null },
    ] },
    { scope: "not-a-scope", shortlist: [{ repoId: "x/y", sizeBytes: 1 }] },
  ];
  const ev = evidenceFromResearch(researchResults);
  assert.deepEqual(ev.chat, [{ source: "huggingface-currency", sizeBytes: 3 * G, confidence: "high", at: "2026-12-23T00:00:00.000Z" }]);
  assert.equal(ev.vision, undefined); // all-unknown size -> scope contributes nothing
  assert.equal(ev["not-a-scope"], undefined); // unknown scope ignored
});

test("evidenceFromResearch: feeding currency evidence refines the capability map (integration with item-1 consumer)", () => {
  const fit = { ram: 8 * G, disk: 16 * G };
  const researchResults = [
    { scope: "chat", generatedAt: "2026-12-23T00:00:00.000Z", shortlist: [{ repoId: "org/best", sizeBytes: 3 * G }] },
  ];
  const before = fromFit(fit);
  const after = fromFit(fit, evidenceFromResearch(researchResults));
  const chatBefore = before.find((c) => c.scope === "chat");
  const chatAfter = after.find((c) => c.scope === "chat");
  // Baseline is the general-knowledge estimate; currency evidence supersedes it.
  assert.equal(chatBefore.sizeBytes, BASELINES.chat.sizeBytes);
  assert.equal(chatBefore.sizeConfidence, "low");
  assert.equal(chatAfter.sizeBytes, 3 * G);
  assert.equal(chatAfter.sizeConfidence, "high");
  assert.equal(chatAfter.sizeSource, "huggingface-currency");
  // Fit verdict still reflects the refined size against the budget.
  assert.equal(chatAfter.fits, 3 * G <= Math.min(8 * G, 16 * G));
});

test("researchWithCapabilities: researches one scope and returns a capability map refined by its measured size", async () => {
  const request = mock((url) => {
    if (url.includes("/tree/main")) return json([{ path: "m.gguf", size: 3 * G }]);
    if (url.includes("?")) return json([{ id: "org/chat", downloads: 100, likes: 5, pipeline_tag: "text-generation", createdAt: "2026-01-01T00:00:00.000Z", tags: ["license:mit"] }]);
    return json({ id: "org/chat", safetensors: { total: 3_000_000_000 }, tags: [] });
  });
  const r = await researchWithCapabilities({ scope: "chat", hardware: { ram: 8 * G, disk: 16 * G }, request, limit: 3 });
  // Research ran: scope + shortlist present.
  assert.equal(r.scope, "chat");
  assert.ok(Array.isArray(r.shortlist) && r.shortlist.length > 0);
  // Researched scope refined by the measured size; other scopes stay baseline.
  const chat = r.capabilities.find((c) => c.scope === "chat");
  assert.equal(chat.sizeBytes, 3 * G);
  assert.equal(chat.sizeConfidence, "high");
  assert.equal(chat.sizeSource, "huggingface-currency");
  const vision = r.capabilities.find((c) => c.scope === "vision");
  assert.equal(vision.sizeConfidence, "low");
  assert.equal(vision.sizeBytes, BASELINES.vision.sizeBytes);
});

test("researchWithCapabilities: attaches revision-pinned adoption descriptors to shortlist entries", async () => {
  const SHA = "c".repeat(64);
  const request = mock((url) => {
    if (url.includes("/tree/main")) return json([{ path: "m-Q4_K_M.gguf", size: 3 * G, lfs: { oid: SHA } }]);
    if (url.includes("?")) return json([{ id: "org/chat", downloads: 100, likes: 5, pipeline_tag: "text-generation", createdAt: "2026-01-01T00:00:00.000Z", tags: ["license:mit"] }]);
    return json({ id: "org/chat", sha: "rev999", gguf: { total: 3_000_000_000, architecture: "qwen3" }, tags: [] });
  });
  const r = await researchWithCapabilities({ scope: "chat", hardware: { ram: 8 * G, disk: 16 * G }, request, limit: 3 });
  const entry = r.shortlist[0];
  assert.ok(Array.isArray(entry.adoption) && entry.adoption.length === 1);
  assert.deepEqual(entry.adoption[0], {
    repoId: "org/chat",
    revision: "rev999",
    file: "m-Q4_K_M.gguf",
    quantization: "Q4_K_M",
    sizeBytes: 3 * G,
    sha256: SHA,
    architecture: "qwen3",
    url: "https://huggingface.co/org/chat/resolve/rev999/m-Q4_K_M.gguf",
  });
});

test("listQuantizations: per-quantization inventory — GGUF labels parsed, shards summed, sorted by file", async () => {
  const request = mock((url) => {
    assert.match(url, /tree\/main$/);
    return json([
      { path: "README.md", size: 10 },
      { path: "model-Q8_0.gguf", size: 800, lfs: { oid: "b".repeat(64) } },
      { path: "model-Q4_K_M.gguf", size: 500, lfs: { oid: "a".repeat(64) } },
      { path: "model-00001-of-00002.safetensors", size: 300 },
      { path: "model-00002-of-00002.safetensors", size: 150 },
      { path: "plain.gguf", size: 123 },
    ]);
  });
  const q = await listQuantizations({ repoId: "org/m", request });
  assert.deepEqual(q, [
    { file: "model-Q4_K_M.gguf", quantization: "Q4_K_M", sizeBytes: 500, sha256: "a".repeat(64) },
    { file: "model-Q8_0.gguf", quantization: "Q8_0", sizeBytes: 800, sha256: "b".repeat(64) },
    { file: "model.safetensors (sharded)", quantization: "sharded", sizeBytes: 450, parts: 2, sha256: null },
    { file: "plain.gguf", quantization: null, sizeBytes: 123, sha256: null },
  ]);
});

test("describeModel: GGUF repos yield parameters/architecture/context from the gguf block and revision from sha", async () => {
  const request = mock((url) => {
    assert.match(url, /api\/models\/org\/gguf-model$/);
    return json({
      id: "org/gguf-model",
      sha: "a06e946bb6b655725eafa393f4a9745d460374c9",
      gguf: { total: 4_022_468_096, architecture: "qwen3", context_length: 262144, totalFileSize: 8_051_285_344 },
      tags: ["gguf"],
    });
  });
  const ev = await describeModel({ repoId: "org/gguf-model", request });
  assert.equal(ev.parameters, 4_022_468_096);
  assert.equal(ev.totalFileSizeBytes, 8_051_285_344);
  assert.equal(ev.architecture, "qwen3");
  assert.equal(ev.contextLength, 262144);
  assert.equal(ev.revision, "a06e946bb6b655725eafa393f4a9745d460374c9");
  assert.equal(ev.arxiv, null);
});

test("research: shortlist entries carry the quantization inventory with per-quantization fit arithmetic", async () => {
  const request = mock((url) => {
    if (url.includes("/tree/main")) return json([
      { path: "m-Q4_K_M.gguf", size: 3 * G },
      { path: "m-Q8_0.gguf", size: 6 * G },
    ]);
    if (url.includes("?")) return json([{ id: "org/chat", downloads: 10, likes: 1, pipeline_tag: "text-generation", createdAt: "2026-01-01T00:00:00.000Z", tags: [] }]);
    return json({ id: "org/chat", gguf: { total: 4_000_000_000 }, tags: [] });
  });
  const r = await research({ scope: "chat", hardware: { ram: 4 * G, disk: 8 * G }, request, limit: 3 });
  const q = r.shortlist[0].quantizations;
  assert.equal(q.length, 2);
  assert.equal(q[0].quantization, "Q4_K_M");
  assert.equal(q[0].fits, true); // 3 GiB <= min(4,8) GiB budget
  assert.equal(q[1].quantization, "Q8_0");
  assert.equal(q[1].fits, false); // 6 GiB > 4 GiB budget
  // Overall fit still uses the smallest quantization (3 GiB) -> fits.
  assert.equal(r.shortlist[0].fit.fits, true);
});

test("research: deterministic — identical inputs yield identical shortlists with a total order", async () => {
  const makeRequest = () => mock((url) => {
    if (url.includes("/tree/main")) return json([{ path: "m.gguf", size: 2 * G }]);
    if (url.includes("?")) return json([
      { id: "org/zzz", downloads: 100, likes: 5, pipeline_tag: "text-generation", createdAt: "2026-01-01T00:00:00.000Z", tags: [] },
      { id: "org/aaa", downloads: 100, likes: 5, pipeline_tag: "text-generation", createdAt: "2026-01-01T00:00:00.000Z", tags: [] },
    ]);
    return json({ id: "x", tags: [] });
  });
  const opts = { scope: "chat", hardware: { ram: 8 * G, disk: 16 * G }, limit: 5 };
  const a = await research({ ...opts, request: makeRequest() });
  const b = await research({ ...opts, request: makeRequest() });
  assert.deepEqual(a.shortlist, b.shortlist);
  // Identical popularity + age -> stable total order by repoId (aaa before zzz).
  assert.equal(a.shortlist[0].repoId, "org/aaa");
  assert.equal(a.shortlist[1].repoId, "org/zzz");
});

test("adoptionPlans: resolves a shortlist entry into revision-pinned, hash-verified descriptors", () => {
  const entry = {
    repoId: "org/model",
    evidence: { revision: "rev123", architecture: "qwen3" },
    quantizations: [
      { file: "m-Q4_K_M.gguf", quantization: "Q4_K_M", sizeBytes: 500, sha256: "a".repeat(64) },
      { file: "m-nohash.gguf", quantization: null, sizeBytes: 300, sha256: null },
    ],
  };
  const plans = adoptionPlans({ entry });
  assert.equal(plans.length, 1); // only the hash-verifiable quantization
  assert.deepEqual(plans[0], {
    repoId: "org/model",
    revision: "rev123",
    file: "m-Q4_K_M.gguf",
    quantization: "Q4_K_M",
    sizeBytes: 500,
    sha256: "a".repeat(64),
    architecture: "qwen3",
    url: "https://huggingface.co/org/model/resolve/rev123/m-Q4_K_M.gguf",
  });
});

test("adoptionPlans: no revision or no file digest -> no descriptor (never adopt unverifiable)", () => {
  const noRev = { repoId: "org/m", evidence: { revision: null }, quantizations: [{ file: "m.gguf", sizeBytes: 1, sha256: "a".repeat(64) }] };
  assert.deepEqual(adoptionPlans({ entry: noRev }), []);
  const noHash = { repoId: "org/m", evidence: { revision: "r" }, quantizations: [{ file: "m.gguf", sizeBytes: 1, sha256: null }] };
  assert.deepEqual(adoptionPlans({ entry: noHash }), []);
  assert.deepEqual(adoptionPlans({}), []);
});

test("adoptionPlans: non-GGUF files never become descriptors (installer is GGUF-only)", () => {
  const entry = {
    repoId: "org/speech",
    evidence: { revision: "rev1", architecture: null },
    quantizations: [
      { file: "model.safetensors", quantization: null, sizeBytes: 500, sha256: "b".repeat(64) },
      { file: "model-GGUF.bin", quantization: null, sizeBytes: 400, sha256: "c".repeat(64) },
      { file: "m-Q4_K_M.gguf", quantization: "Q4_K_M", sizeBytes: 300, sha256: "a".repeat(64) },
    ],
  };
  const plans = adoptionPlans({ entry });
  assert.equal(plans.length, 1);
  assert.equal(plans[0].file, "m-Q4_K_M.gguf"); // safetensors/.bin rejected: the setup-model path would download then fail the GGUF check
});

test("adoptionPlans: component shards (mmproj/mtp/LoRA) never become descriptors", () => {
  const entry = {
    repoId: "org/vl",
    evidence: { revision: "rev1", architecture: "qwen2vl" },
    quantizations: [
      { file: "mmproj-BF16.gguf", quantization: null, sizeBytes: 900, sha256: "a".repeat(64) },
      { file: "mtp-Q8_0.gguf", quantization: "Q8_0", sizeBytes: 800, sha256: "b".repeat(64) },
      { file: "model-LoRA.gguf", quantization: null, sizeBytes: 700, sha256: "c".repeat(64) },
      { file: "dspark-Inkling-2-Mini-Q8_0.gguf", quantization: "Q8_0", sizeBytes: 650, sha256: "e".repeat(64) },
      { file: "model-Q4_K_M.gguf", quantization: "Q4_K_M", sizeBytes: 600, sha256: "d".repeat(64) },
    ],
  };
  const plans = adoptionPlans({ entry });
  assert.equal(plans.length, 1);
  assert.equal(plans[0].file, "model-Q4_K_M.gguf"); // projectors/heads/adapters are not standalone models
});