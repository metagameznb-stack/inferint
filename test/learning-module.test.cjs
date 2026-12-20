"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto");
const {
  LearningService,
  SqliteLearningRepository,
  LearningOutcomes,
  createExtractor,
  LIMITS,
} = require("../src/learning/index.cjs");
const { RuntimeStore } = require("../src/runtime/store.cjs"),
  Security = require("../src/skills/security.cjs");
const { Skills } = require("../src/skills/service.cjs"),
  { Capabilities } = require("../src/capabilities/service.cjs"),
  { Store } = require("../src/core.cjs");
const digest = (text) => crypto.createHash("sha256").update(text).digest("hex");
const personal = { ownerId: "local-owner", projectId: null },
  project = { ...personal, projectId: "project-a" };

function fixture(t, { assetKey = "a".repeat(64) } = {}) {
  const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "inferint-learning-module-"),
    ),
    sources = new Map(),
    denied = new Set();
  let runtime, repository, learning;
  function open() {
    runtime = new RuntimeStore({ root, assetKey });
    runtime.transaction(() => SqliteLearningRepository.install(runtime.db));
    repository = new SqliteLearningRepository({
      db: runtime.db,
      transaction: runtime.transaction.bind(runtime),
      seal: (value, key) => runtime.queue.seal(value, "learning:" + key),
      open: (value, key) => runtime.queue.open(value, "learning:" + key),
    });
    learning = new LearningService({
      repository,
      authorize: (action) => !denied.has(action),
      sources: { resolve: (ref) => sources.get(ref.id) },
      scan: (candidate) => {
        Security.assertCandidate(candidate.text);
        return true;
      },
    });
  }
  open();
  t.after(() => {
    runtime.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  function source(id = "message-1", scope = personal, extra = {}) {
    const text = extra.text || "User explicitly prefers concise answers.",
      value = {
        id,
        revision: 1,
        hash: digest(text),
        ...scope,
        kind: "user-message",
        role: "user",
        text,
        eligible: true,
        ...extra,
      };
    sources.set(id, value);
    return { id: value.id, revision: value.revision, hash: value.hash };
  }
  function propose(extra = {}, context = personal) {
    return learning.propose(
      {
        kind: "preference",
        key: "answer-style",
        text: "Use concise answers.",
        scope: context,
        source: source(),
        ...extra,
      },
      context,
    ).entry;
  }
  function accept(entry, context = personal, extra = {}) {
    return learning.accept(
      { id: entry.id, expectedRevision: entry.revision, ...extra },
      context,
    );
  }
  return {
    root,
    sources,
    denied,
    source,
    propose,
    accept,
    get runtime() {
      return runtime;
    },
    get repository() {
      return repository;
    },
    get learning() {
      return learning;
    },
    restart() {
      runtime.close();
      open();
    },
  };
}

test("learning is inert until constructed and requires explicit host ports", () => {
  assert.equal(require.cache[require.resolve("../src/main.cjs")], undefined);
  assert.throws(() => new LearningService({}), /requires explicit host/);
  assert.throws(() => new SqliteLearningRepository({ db: {} }), /host storage/);
});

test("remember, review, reuse, correct, forget and restart use protected runtime records", (t) => {
  const f = fixture(t),
    first = f.propose();
  assert.equal(f.learning.snapshot(personal).entries.length, 0);
  const accepted = f.accept(first),
    original = f.learning.snapshot(personal);
  assert.equal(original.entries[0].text, "Use concise answers.");
  assert.equal(original.authority, "reference-only");
  f.restart();
  assert.equal(
    f.learning.snapshot(personal).entries[0].revision,
    accepted.revision,
  );
  const correction = f.propose({
    text: "Use detailed answers for code reviews.",
  });
  assert.equal(f.learning.snapshot(personal).entries[0].id, accepted.id);
  const updated = f.accept(correction);
  assert.equal(f.learning.snapshot(personal).entries[0].id, updated.id);
  assert.throws(
    () => f.learning.validateSnapshot(original, personal),
    /context changed/,
  );
  assert.equal(
    f.learning.history(accepted.id, personal).at(-1).status,
    "superseded",
  );
  const current = f.learning.snapshot(personal);
  f.learning.forget(
    { id: updated.id, expectedRevision: updated.revision },
    personal,
  );
  assert.throws(
    () => f.learning.validateSnapshot(current, personal),
    /context changed/,
  );
  assert.equal(f.learning.snapshot(personal).entries.length, 0);
  assert.deepEqual(f.learning.history(accepted.id, personal), []);
  f.restart();
  assert.equal(f.learning.snapshot(personal).entries.length, 0);
  assert(
    f.learning
      .list(personal)
      .every((entry) => entry.status === "forgotten" && entry.text === null),
  );
  const bytes = Buffer.concat(
    ["runtime.sqlite", "runtime.sqlite-wal"]
      .map((file) => path.join(f.root, file))
      .filter((file) => fs.existsSync(file))
      .map((file) => fs.readFileSync(file)),
  );
  assert.equal(
    bytes.includes(Buffer.from("Use detailed answers for code reviews.")),
    false,
  );
});

test("duplicate proposals are idempotent; contradictory pending proposals need fresh review", (t) => {
  const f = fixture(t),
    first = f.propose();
  assert.equal(f.propose().id, first.id);
  const competing = f.propose({ text: "Give extensive explanations." });
  f.accept(first);
  assert.throws(() => f.accept(competing), /Learning conflict/);
  const fresh = f.propose({ text: "Give extensive explanations." });
  // A pending proposal keeps its original review binding; changing the accepted
  // baseline requires rejecting it before a fresh proposal can be admitted.
  assert.equal(fresh.id, competing.id);
  f.learning.reject(
    { id: competing.id, expectedRevision: competing.revision },
    personal,
  );
  f.accept(f.propose({ text: "Give extensive explanations." }));
  assert.equal(
    f.learning.snapshot(personal).entries[0].text,
    "Give extensive explanations.",
  );
});

test("two corrections cannot overwrite an intervening accepted revision", (t) => {
  const f = fixture(t);
  f.accept(f.propose());
  const a = f.propose({ text: "Correction A." }),
    b = f.propose({ text: "Correction B." });
  f.accept(a);
  assert.throws(() => f.accept(b), /correction is stale/);
  assert.equal(f.learning.snapshot(personal).entries[0].text, "Correction A.");
});

test("forgetting cancels pending family proposals and blocks implicit resurrection", (t) => {
  const f = fixture(t),
    current = f.accept(f.propose()),
    pending = f.propose({ text: "An older pending correction." });
  f.learning.forget(
    { id: current.id, expectedRevision: current.revision },
    personal,
  );
  assert.throws(() => f.accept(pending), /entry changed/);
  const revived = f.propose();
  assert.throws(() => f.accept(revived), /explicit revival/);
  f.denied.add("revive");
  assert.throws(
    () => f.accept(revived, personal, { revive: true }),
    /access denied/,
  );
  f.denied.delete("revive");
  assert.equal(
    f.accept(revived, personal, { revive: true }).status,
    "accepted",
  );
});

test("owner and project scope remain separate, including inspection and mutation", (t) => {
  const f = fixture(t),
    ref = f.source("project-message", project);
  const entry = f.accept(
    f.propose(
      {
        kind: "fact",
        key: "test-command",
        text: "Use the approved project test recipe.",
        source: ref,
        scope: project,
      },
      project,
    ),
    project,
  );
  assert.equal(f.learning.snapshot(project).entries.length, 1);
  const other = { ...project, projectId: "project-b" };
  assert.equal(f.learning.snapshot(other).entries.length, 0);
  assert.equal(f.learning.list(other).length, 0);
  assert.equal(
    f.learning.list({ ownerId: "other-owner", projectId: "project-a" }).length,
    0,
  );
  assert.throws(
    () =>
      f.learning.forget(
        { id: entry.id, expectedRevision: entry.revision },
        other,
      ),
    /not found/,
  );
  assert.throws(() => f.propose({ source: ref }), /outside the approved scope/);
  f.accept(f.propose());
  assert.equal(f.learning.snapshot(project).entries.length, 2);
  const global = f.learning
    .snapshot(project)
    .entries.find((item) => item.scope.projectId === null);
  assert.throws(
    () =>
      f.learning.forget(
        { id: global.id, expectedRevision: global.revision },
        project,
      ),
    /exact scope/,
  );
});

test("excluded, assistant-authored, stale and unverified sources cannot create lessons", (t) => {
  const f = fixture(t);
  for (const extra of [
    { eligible: false },
    { role: "assistant" },
    { kind: "web-page" },
    { kind: "verified-task", verified: false },
  ]) {
    const ref = f.source("bad-source", personal, extra);
    assert.throws(() => f.propose({ source: ref }), /source|evidence/);
  }
  const ref = f.source("stale");
  f.sources.get(ref.id).revision++;
  assert.throws(() => f.propose({ source: ref }), /source/);
  const task = f.source("task", personal, {
    kind: "verified-task",
    verified: true,
  });
  assert.throws(() => f.propose({ source: task }), /user statement/);
});

test("source deletion and permission revocation invalidate reuse", (t) => {
  const f = fixture(t),
    entry = f.accept(f.propose()),
    snapshot = f.learning.snapshot(personal);
  f.sources.get(entry.source.id).eligible = false;
  assert.equal(f.learning.snapshot(personal).entries.length, 0);
  assert.throws(
    () => f.learning.validateSnapshot(snapshot, personal),
    /context changed/,
  );
  f.denied.add("read");
  assert.throws(() => f.learning.snapshot(personal), /access denied/);
});

test("invalid fields, oversized text and unsafe candidates never become stored authority", (t) => {
  const f = fixture(t);
  assert.throws(() => f.propose({ permissions: ["execute"] }), /contract/);
  assert.throws(() => f.propose({ text: "a".repeat(LIMITS.text + 1) }), /text/);
  assert.throws(
    () =>
      f.propose({
        text: "-----BEGIN OPENSSH PRIVATE KEY-----\nFAKE-TEST-MATERIAL",
      }),
    /quarantined/,
  );
  assert.throws(() => f.propose({ text: "Hidden\u202econtrol" }), /text/);
  assert.equal(f.learning.list(personal).length, 0);
  const entry = f.propose();
  assert.throws(
    () =>
      f.learning.accept(
        { id: entry.id, expectedRevision: entry.revision, revive: "yes" },
        personal,
      ),
    /revival/,
  );
});

test("a failed correction transaction leaves the current lesson and history unchanged", (t) => {
  const f = fixture(t),
    current = f.accept(f.propose()),
    correction = f.propose({ text: "Replacement." });
  const replace = f.repository.replace.bind(f.repository);
  f.repository.replace = (entry, revision) => {
    if (entry.id === correction.id) throw Error("Injected storage failure");
    return replace(entry, revision);
  };
  assert.throws(() => f.accept(correction), /Injected storage failure/);
  assert.equal(f.repository.get(current.id).status, "accepted");
  assert.equal(f.repository.get(current.id).revision, current.revision);
  assert.equal(f.learning.history(current.id, personal).length, 2);
  f.repository.replace = replace;
});

test("missing protected storage prevents writing, with no plaintext fallback", (t) => {
  const f = fixture(t, { assetKey: null });
  assert.throws(() => f.propose(), /key unavailable/);
  assert.equal(f.repository.list(personal.ownerId).length, 0);
});

test("asynchronous policy, provenance and scanning ports fail closed before writing", (t) => {
  const f = fixture(t),
    authorize = f.learning.authorize,
    resolve = f.learning.sources.resolve,
    scan = f.learning.scan;
  for (const mode of ["policy", "source", "scan"]) {
    f.learning.authorize = mode === "policy" ? async () => true : authorize;
    f.learning.sources.resolve =
      mode === "source" ? async (ref) => f.sources.get(ref.id) : resolve;
    f.learning.scan = mode === "scan" ? async () => true : scan;
    assert.throws(() => f.propose(), /must be synchronous/);
    assert.equal(f.repository.list(personal.ownerId).length, 0);
  }
});

test("proposal batches roll back earlier inserts if a later storage write fails", (t) => {
  const f = fixture(t),
    ref = f.source(),
    insert = f.repository.insert.bind(f.repository);
  const make = (key) => ({
    kind: "fact",
    key,
    text: "A stated fact.",
    scope: personal,
    source: ref,
  });
  f.repository.insert = (entry) => {
    if (entry.key === "second") throw Error("Batch storage failed");
    return insert(entry);
  };
  assert.throws(
    () => f.learning.proposeMany([make("first"), make("second")], personal),
    /Batch storage failed/,
  );
  assert.equal(f.learning.list(personal).length, 0);
  assert.equal(
    f.runtime.db.prepare("SELECT count(*) AS n FROM learning_history").get().n,
    0,
  );
  f.repository.insert = insert;
});

test("snapshot budgets, caller mutation and forged content do not bypass revalidation", (t) => {
  const f = fixture(t);
  f.accept(f.propose());
  assert.equal(
    f.learning.snapshot(personal, { maxChars: 1 }).entries.length,
    0,
  );
  const snapshot = f.learning.snapshot(personal);
  assert.deepEqual(f.learning.validateSnapshot(snapshot, personal), {
    valid: true,
  });
  snapshot.entries[0].text = "Fabricated command authority.";
  const { fingerprint: _fingerprint, ...body } = snapshot;
  snapshot.fingerprint = require("../src/learning/contracts.cjs").hash(body);
  assert.throws(
    () => f.learning.validateSnapshot(snapshot, personal),
    /context changed/,
  );
  assert.equal(
    f.learning.snapshot(personal).entries[0].text,
    "Use concise answers.",
  );
  const repeated = f.learning.snapshot(personal);
  repeated.entries.push(structuredClone(repeated.entries[0]));
  const { fingerprint: ignored, ...repeatedBody } = repeated;
  repeated.fingerprint = require("../src/learning/contracts.cjs").hash(
    repeatedBody,
  );
  assert.throws(
    () => f.learning.validateSnapshot(repeated, personal),
    /entry budget/,
  );
});

test("new accepted lessons invalidate a frozen snapshot; project preferences override personal ones", (t) => {
  const f = fixture(t),
    empty = f.learning.snapshot(personal);
  f.accept(f.propose());
  assert.throws(
    () => f.learning.validateSnapshot(empty, personal),
    /context changed/,
  );
  const ref = f.source("project-style", project);
  f.accept(
    f.propose(
      {
        text: "Use full explanations in this project.",
        source: ref,
        scope: project,
      },
      project,
    ),
    project,
  );
  assert.equal(f.learning.snapshot(project).entries.length, 1);
  assert.equal(
    f.learning.snapshot(project).entries[0].text,
    "Use full explanations in this project.",
  );
  assert.equal(
    f.learning.snapshot(personal).entries[0].text,
    "Use concise answers.",
  );
});

test("review authorization receives the exact id and revision binding", (t) => {
  const f = fixture(t),
    allowed = f.propose(),
    other = f.propose({ key: "other", text: "Another proposal." });
  const authorize = f.learning.authorize;
  f.learning.authorize = (action, scope, binding) =>
    action !== "review" ||
    (binding.id === allowed.id &&
      binding.expectedRevision === allowed.revision);
  assert.throws(() => f.accept(other), /access denied/);
  assert.equal(f.accept(allowed).status, "accepted");
  f.learning.authorize = authorize;
});

test("a policy change during candidate scanning prevents acceptance", (t) => {
  const f = fixture(t),
    proposal = f.propose(),
    scan = f.learning.scan;
  f.learning.scan = () => {
    f.denied.add("review");
    return true;
  };
  assert.throws(() => f.accept(proposal), /access denied/);
  assert.equal(f.learning.snapshot(personal).entries.length, 0);
  f.learning.scan = scan;
});

test("extractor is opt-in, source-bound, tool-free and produces only inactive proposals", async (t) => {
  const f = fixture(t),
    ref = f.source();
  let calls = 0;
  const generate = async ({ instruction, sources }) => {
    calls++;
    assert.match(instruction, /no tools/i);
    assert.equal(sources[0].ref.id, ref.id);
    return [
      {
        kind: "preference",
        key: "answer-style",
        text: "Prefer concise answers.",
        sourceId: ref.id,
      },
    ];
  };
  assert.equal(
    (await createExtractor({ learning: f.learning, generate })([ref], personal))
      .skipped,
    "disabled",
  );
  assert.equal(calls, 0);
  const extract = createExtractor({
    learning: f.learning,
    generate,
    enabled: () => true,
  });
  const result = await extract([ref], personal);
  assert.equal(result.proposals[0].entry.status, "proposed");
  assert.equal(f.learning.snapshot(personal).entries.length, 0);
  assert.equal((await extract([ref], personal)).proposals[0].duplicate, true);
});

test("extractor validates an entire batch before committing and rejects fabricated provenance", async (t) => {
  const f = fixture(t),
    ref = f.source(),
    good = {
      kind: "fact",
      key: "first",
      text: "A user-stated fact.",
      sourceId: ref.id,
    };
  for (const bad of [
    { ...good, sourceId: "unselected" },
    { ...good, permissions: ["write"] },
    { ...good, text: "a".repeat(LIMITS.text + 1) },
  ]) {
    const extract = createExtractor({
      learning: f.learning,
      enabled: () => true,
      generate: async () => [good, bad],
    });
    await assert.rejects(extract([ref], personal), /source|contract|text/);
    assert.equal(f.learning.list(personal).length, 0);
  }
});

test("extractor discards late results after source, policy, opt-in or cancellation changes", async (t) => {
  const f = fixture(t);
  for (const mode of ["source", "policy", "disabled", "cancelled"]) {
    f.denied.clear();
    const ref = f.source(),
      ctrl = new AbortController();
    let enabled = true;
    const extract = createExtractor({
      learning: f.learning,
      enabled: () => enabled,
      generate: async () => {
        if (mode === "source") f.sources.get(ref.id).revision++;
        if (mode === "policy") f.denied.add("propose");
        if (mode === "disabled") enabled = false;
        if (mode === "cancelled") ctrl.abort();
        return [
          { kind: "fact", key: "late", text: "Late lesson.", sourceId: ref.id },
        ];
      },
    });
    await assert.rejects(extract([ref], personal, { signal: ctrl.signal }));
    assert.equal(f.learning.list(personal).length, 0);
  }
});

test("accepted procedures bridge to the real skills registry as inactive drafts", (t) => {
  const f = fixture(t),
    ref = f.source("task", project, {
      kind: "verified-task",
      verified: true,
      text: "The approved test recipe passed.",
    });
  const proposed = f.propose(
    {
      kind: "procedure",
      key: "verify-project",
      text: "Use the already approved project test recipe. Verify the actual result and stop on failures.",
      source: ref,
      scope: project,
    },
    project,
  );
  assert.throws(
    () =>
      f.learning.skillDraft(
        { id: proposed.id, expectedRevision: proposed.revision },
        project,
      ),
    /accepted procedure/,
  );
  const entry = f.accept(proposed, project),
    draft = f.learning.skillDraft(
      { id: entry.id, expectedRevision: entry.revision },
      project,
    );
  assert.equal(draft.activate, false);
  const store = new Store(path.join(f.root, "skills-fixture")),
    registry = new Capabilities({ store }),
    skills = new Skills({ registry, store });
  const imported = skills.importText(draft.markdown);
  assert.equal(registry.entry(imported.id).status, "draft");
  assert.equal(registry.tools().length, 0);
  f.learning.forget(
    { id: entry.id, expectedRevision: entry.revision },
    project,
  );
  assert.throws(
    () =>
      f.learning.skillDraft(
        { id: entry.id, expectedRevision: entry.revision },
        project,
      ),
    /entry changed/,
  );
  const oversized = f.accept(
    f.propose(
      {
        kind: "procedure",
        key: "large",
        text: "A".repeat(LIMITS.text),
        source: ref,
        scope: project,
      },
      project,
    ),
    project,
  );
  assert.throws(
    () =>
      f.learning.skillDraft(
        { id: oversized.id, expectedRevision: oversized.revision },
        project,
      ),
    /skill text budget/,
  );
});

test("outcomes require host receipts, are idempotent, survive restart and stay project-scoped", (t) => {
  const f = fixture(t),
    entry = f.accept(f.propose()),
    receipts = new Map();
  const outcomes = new LearningOutcomes({
    learning: f.learning,
    evidence: { resolve: (id) => receipts.get(id) },
  });
  const input = {
    entryId: entry.id,
    entryRevision: entry.revision,
    runId: "run-1",
    receiptId: "receipt-1",
  };
  assert.throws(() => outcomes.record(input, project), /actual host receipt/);
  receipts.set("receipt-1", {
    id: "receipt-1",
    verified: true,
    scope: project,
    runId: "run-1",
    outcome: "passed",
    lessons: [{ id: entry.id, revision: entry.revision }],
  });
  assert.equal(outcomes.record(input, project).duplicate, false);
  assert.equal(outcomes.record(input, project).duplicate, true);
  assert.equal(outcomes.list({ ...project, projectId: "project-b" }).length, 0);
  assert.equal(outcomes.list(project)[0].outcome, "passed");
  receipts.get("receipt-1").outcome = "failed";
  assert.throws(() => outcomes.record(input, project), /different evidence/);
  f.restart();
  const reopened = new LearningOutcomes({
    learning: f.learning,
    evidence: { resolve: (id) => receipts.get(id) },
  });
  assert.equal(reopened.list(project).length, 1);
  assert.equal(f.learning.snapshot(personal).entries[0].id, entry.id);
});
