"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto");
const { RuntimeStore } = require("../src/runtime/store.cjs"),
  P = require("../src/projects/memory/provider.cjs"),
  D = require("../src/projects/memory/documents.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "inferint-project-provider-"),
    ),
    runtime = new RuntimeStore({ root, assetKey: "5".repeat(64) });
  runtime.configure({
    feature: "memory",
    provider: "memory.local",
    enabled: true,
    expectedRevision: runtime.revision("memory"),
  });
  const memory = runtime.memory,
    semantic = memory.semantic,
    profile = {
      id: crypto.randomUUID(),
      model: "fixture",
      endpoint: "http://127.0.0.1:19000",
      pooling: "last",
      maxTokens: 2048,
      dimension: 3,
      queryPrefix: "query",
      documentPrefix: "",
      modelArtifact: { sha256: "a".repeat(64) },
      runtime: { sha256: "b".repeat(64) },
      tokenizerSha256: "a".repeat(64),
      profileHash: "c".repeat(64),
      key: "NOT_IN_PUBLIC_PROFILE",
    };
  semantic.db
    .prepare("INSERT INTO memory_embedding_profiles VALUES(?,?)")
    .run(profile.id, memory.seal(profile, "embedding-profile:" + profile.id));
  semantic.provider = () => ({
    query: async () => new Float32Array([1, 0, 0]),
    segments: async (chunk) => [
      { ...chunk, vector: new Float32Array([1, 0, 0]) },
    ],
  });
  t.after(() => {
    runtime.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const input = (kind) => ({
    profileId: profile.id,
    profileHash: profile.profileHash,
    kind,
    text: "Current project decision",
    requestId: crypto.randomUUID(),
  });
  return { runtime, memory, semantic, profile, input };
}
test("project embedding reuses the shared provider lease without modifying notebook recipes, sources or generations", async (t) => {
  const f = fixture(t),
    space = f.memory.create({
      name: "Existing notebook",
      description: "Keep it unchanged",
    });
  const before = f.memory.details({ spaceId: space.id }),
    limits = JSON.stringify(require("../src/memory/service.cjs").LIMITS);
  const ps = P.profiles(f.semantic);
  assert.equal(ps[0].id, f.profile.id);
  assert.ok(!JSON.stringify(ps).includes("NOT_IN_PUBLIC_PROFILE"));
  const input = f.input("document"),
    value = await P.embed(f.semantic, input);
  D.decode(value, input.text, f.profile);
  assert.deepEqual(f.memory.details({ spaceId: space.id }), before);
  assert.equal(
    f.semantic.db.prepare("SELECT count(*) AS n FROM memory_generations").get()
      .n,
    0,
  );
  assert.equal(
    JSON.stringify(require("../src/memory/service.cjs").LIMITS),
    limits,
  );
  assert.equal(f.semantic.requests.size, 0);
});
test("project provider rejects stale profiles, oversized input and ungranted memory", async (t) => {
  const f = fixture(t);
  await assert.rejects(
    P.embed(f.semantic, { ...f.input("query"), profileHash: "x" }),
    /profile changed/,
  );
  await assert.rejects(
    P.embed(f.semantic, { ...f.input("query"), text: "a".repeat(1801) }),
    /Invalid or overloaded/,
  );
  f.runtime.configure({
    feature: "memory",
    provider: "memory.local",
    enabled: false,
    expectedRevision: f.runtime.revision("memory"),
  });
  assert.throws(() => P.profiles(f.semantic));
  await assert.rejects(P.embed(f.semantic, f.input("query")));
});
test("project embedding revocation during a provider call rejects its result", async (t) => {
  const f = fixture(t);
  f.semantic.provider = () => ({
    query: async () => {
      f.runtime.configure({
        feature: "memory",
        provider: "memory.local",
        enabled: false,
        expectedRevision: f.runtime.revision("memory"),
      });
      return new Float32Array([1, 0, 0]);
    },
  });
  await assert.rejects(P.embed(f.semantic, f.input("query")));
  assert.equal(f.semantic.requests.size, 0);
});
test("closing a project embedding request cancels its shared provider lease", async (t) => {
  const f = fixture(t),
    input = f.input("query");
  let entered;
  const ready = new Promise((r) => (entered = r));
  f.semantic.provider = () => ({
    query: async (_text, signal) => {
      entered();
      await new Promise((resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        }),
      );
    },
  });
  const work = P.embed(f.semantic, input),
    rejected = assert.rejects(work, /cancelled/);
  await ready;
  f.memory.abortRequest(input.requestId);
  await rejected;
  assert.equal(f.semantic.requests.size, 0);
});
test("active vision and speech defer project embeddings without releasing either model", async (t) => {
  const f = fixture(t);
  let closed = 0;
  f.runtime.vision = {
    job: {},
    close() {
      closed++;
    },
  };
  await assert.rejects(
    P.embed(f.semantic, f.input("document")),
    /speech or vision has priority/,
  );
  assert.equal(closed, 0);
  f.runtime.vision.job = null;
  f.runtime.speech = {
    capture: {},
    close() {
      closed++;
    },
  };
  await assert.rejects(
    P.embed(f.semantic, f.input("query")),
    /speech or vision has priority/,
  );
  assert.equal(closed, 0);
  f.runtime.speech.capture = null;
  const r = await P.embed(f.semantic, f.input("query"));
  assert.equal(r.dimension, 3);
  assert.equal(closed, 0);
});
