"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto");
const { Store } = require("../src/core.cjs"),
  { TaskService } = require("../src/tasks/service.cjs"),
  { ProjectSpecs } = require("../src/projects/service.cjs"),
  { ProjectCode } = require("../src/projects/code/service.cjs"),
  { CodingWorkspace } = require("../src/tasks/workspace.cjs"),
  { approvePolicy, assertApproved } = require("../src/execution/policy.cjs"),
  { ProjectMemory } = require("../src/projects/memory/service.cjs"),
  D = require("../src/projects/memory/documents.cjs");
function cipher() {
  const key = crypto.randomBytes(32);
  return {
    seal(v) {
      const iv = crypto.randomBytes(12),
        c = crypto.createCipheriv("aes-256-gcm", key, iv),
        b = Buffer.concat([c.update(JSON.stringify(v)), c.final()]);
      return {
        iv: iv.toString("base64"),
        tag: c.getAuthTag().toString("base64"),
        data: b.toString("base64"),
      };
    },
    open(v) {
      const c = crypto.createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(v.iv, "base64"),
      );
      c.setAuthTag(Buffer.from(v.tag, "base64"));
      return JSON.parse(
        Buffer.concat([c.update(Buffer.from(v.data, "base64")), c.final()]),
      );
    },
  };
}
const profile = {
  id: crypto.randomUUID(),
  profileHash: "a".repeat(64),
  model: "fixture",
  dimension: 3,
};
function encoded(text, p = profile) {
  const v = new Float32Array([1, 0, 0]);
  return {
    dimension: p.dimension,
    profileHash: p.profileHash,
    parts: [
      {
        start: 0,
        end: text.length,
        textHash: D.sha(text),
        data: Buffer.from(v.buffer).toString("base64"),
      },
    ],
  };
}
async function fixture(t, { auto = false } = {}) {
  const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "inferint-project-memory-"),
    ),
    folder = path.join(root, "source");
  fs.mkdirSync(folder);
  const store = new Store(path.join(root, "data")),
    chat = store.newChat("fixture", "fixture"),
    tasks = new TaskService({ store }),
    projects = new ProjectSpecs({ store });
  let p = projects.create({
    chatId: chat.id,
    name: "Private project",
    idea: "Preserve the retry policy",
  });
  p = projects.save({
    projectId: p.id,
    expectedRevision: p.revision,
    spec: {
      objective: "Preserve the retry policy",
      audience: "Engineer",
      workflow: "Restart work",
      scope: "Approved source",
      environment: "Node",
      requirements: [
        {
          when: "resuming",
          expected: "retain the retry decision",
          method: "manual",
          check: "Inspect saved policy",
          reviewer: "Tester",
        },
      ],
    },
  });
  p = projects.accept({
    projectId: p.id,
    expectedRevision: p.revision,
    expectedHash: p.specHash,
  });
  projects.makeTask({ chatId: chat.id, expectedRevision: p.revision }, tasks);
  const config = {
    chatId: chat.id,
    root: folder,
    projectMap: true,
    commands: [],
    verifications: [],
    verificationPins: { schema: "harbor.verification-pins/1", files: [] },
  };
  config.approval = approvePolicy(config);
  let allowed = true,
    busy = false,
    free = 2 * 1024 ** 3,
    activeProject = p.id;
  const options = {
    root: store.root,
    projects,
    watch: false,
    resolve: async () => {
      assertApproved(config);
      projects.assertExecution(chat.id);
      return {
        projectId: activeProject,
        taskId: chat.taskRecord.id,
        specRevision: projects.get(activeProject).specRevision,
        workspace: new CodingWorkspace({
          config,
          taskId: chat.taskRecord.id,
          dataRoot: store.root,
        }),
      };
    },
  };
  let code = new ProjectCode(options),
    memory;
  const calls = [],
    provider = {
      profiles: async () => [profile],
      embed: async (p, kind, text, signal) => {
        signal?.throwIfAborted();
        calls.push({ kind, text });
        return encoded(text, p);
      },
    },
    crypt = cipher();
  const make = () => {
    memory = new ProjectMemory({
      root: store.root,
      code,
      projects,
      provider,
      ...crypt,
      allowed: () => allowed,
      isBusy: () => busy,
      freeMemory: () => free,
      auto,
    });
    code.memory = memory;
  };
  make();
  const write = (f, text) => {
    fs.mkdirSync(path.dirname(path.join(folder, f)), { recursive: true });
    fs.writeFileSync(path.join(folder, f), text);
  };
  write(
    "policy.md",
    "CACHE_PRIVATE_MARKER: retry waits thirty seconds before another attempt.",
  );
  write("other.cjs", "module.exports = 42;\n");
  t.after(() => {
    memory.close();
    code.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    folder,
    store,
    chat,
    tasks,
    projects,
    config,
    provider,
    calls,
    write,
    get memory() {
      return memory;
    },
    get code() {
      return code;
    },
    p,
    setAllowed(v) {
      allowed = v;
    },
    setBusy(v) {
      busy = v;
    },
    setFree(v) {
      free = v;
    },
    setProject(v) {
      activeProject = v;
    },
    async grant(input = { profileId: profile.id }) {
      const r = await memory.review(chat.id, input);
      return memory.configure(chat.id, r);
    },
    async restart() {
      memory.close();
      code.close();
      code = new ProjectCode(options);
      make();
    },
  };
}
test("project memory requires an explicit worktree grant and cannot change task authority", async (t) => {
  const f = await fixture(t),
    before = structuredClone(f.chat.taskRecord),
    accepted = f.projects.get(f.p.id).acceptance;
  await assert.rejects(
    f.memory.search(f.chat.id, { query: "retry" }),
    /Approve project memory/,
  );
  await f.grant({});
  const r = await f.memory.search(f.chat.id, { query: "retry" });
  assert.equal(r.method, "lexical");
  assert.ok(r.evidence.some((h) => h.path === "policy.md"));
  assert.deepEqual(f.chat.taskRecord, before);
  assert.deepEqual(f.projects.get(f.p.id).acceptance, accepted);
  assert.ok(
    r.evidence.every(
      (h) =>
        h.scope === r.scope &&
        h.projectId === f.p.id &&
        h.recipe === D.RECIPE &&
        h.sha256,
    ),
  );
});
test("approved exclusions, protected files and other worktrees never enter current retrieval", async (t) => {
  const f = await fixture(t);
  f.write(".env", "SECRET_UNIQUE");
  f.write("credentials.json", '{"SECRET_UNIQUE":true}');
  f.write("node_modules/a.js", "SECRET_UNIQUE");
  f.write("private/notes.md", "SECRET_UNIQUE");
  await f.grant({ excludes: ["private"] });
  assert.equal(
    (
      await f.memory.search(f.chat.id, {
        query: "SECRET_UNIQUE",
        mode: "lexical",
      })
    ).evidence.length,
    0,
  );
  const newRoot = path.join(f.root, "other-worktree");
  fs.mkdirSync(newRoot);
  f.config.root = newRoot;
  f.config.approval = approvePolicy(f.config);
  await assert.rejects(
    f.memory.search(f.chat.id, { query: "retry" }),
    /Approve project memory/,
  );
  await f.grant({});
  assert.equal(
    (
      await f.memory.search(f.chat.id, {
        query: "CACHE_PRIVATE_MARKER",
        mode: "lexical",
      })
    ).evidence.length,
    0,
  );
});
test("a different project cannot reuse the original collection even at the same path", async (t) => {
  const f = await fixture(t);
  await f.grant({});
  const c = f.store.newChat("fixture", "fixture");
  let p = f.projects.create({
    chatId: c.id,
    name: "Other",
    idea: "Different project",
  });
  f.setProject(p.id);
  await assert.rejects(
    f.memory.search(f.chat.id, { query: "retry" }),
    /Approve project memory/,
  );
});
test("only dirty source chunks are embedded; renamed/deleted files lose their old evidence", async (t) => {
  const f = await fixture(t);
  await f.grant();
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  const n = f.calls.filter((c) => c.kind === "document").length;
  assert.ok(n >= 4);
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  assert.equal(f.calls.length, n);
  f.write("policy.md", "CACHE_PRIVATE_MARKER: retry waits sixty seconds.");
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  assert.equal(f.calls.length, n + 1);
  fs.renameSync(
    path.join(f.folder, "policy.md"),
    path.join(f.folder, "renamed.md"),
  );
  const r = await f.memory.search(f.chat.id, {
    query: "CACHE_PRIVATE_MARKER",
    mode: "lexical",
  });
  assert.ok(r.evidence.some((h) => h.path === "renamed.md"));
  assert.ok(!r.evidence.some((h) => h.path === "policy.md"));
  fs.unlinkSync(path.join(f.folder, "renamed.md"));
  assert.equal(
    (
      await f.memory.search(f.chat.id, {
        query: "CACHE_PRIVATE_MARKER",
        mode: "lexical",
      })
    ).evidence.length,
    0,
  );
});
test("encrypted derived vectors survive restart without re-embedding or storing source plaintext", async (t) => {
  const f = await fixture(t);
  await f.grant();
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  const n = f.calls.length;
  for (const name of fs.readdirSync(f.memory.root))
    assert.ok(
      !fs
        .readFileSync(path.join(f.memory.root, name), "utf8")
        .includes("CACHE_PRIVATE_MARKER"),
    );
  await f.restart();
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  assert.equal(f.calls.length, n);
  const r = await f.memory.search(f.chat.id, { query: "retry policy" });
  assert.equal(r.method, "hybrid");
  assert.ok(r.evidence.some((h) => h.methods.includes("vector")));
});
test("paused indexing retains completed units across restart and resumes only missing work", async (t) => {
  const f = await fixture(t);
  await f.grant();
  const original = f.provider.embed;
  let count = 0;
  f.provider.embed = async (...args) => {
    if (++count === 2) {
      await f.memory.pause(f.chat.id);
      args[3].throwIfAborted();
    }
    return original(...args);
  };
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  assert.equal((await f.memory.status(f.chat.id)).paused, true);
  const done = f.calls.length;
  assert.equal(done, 1);
  f.provider.embed = original;
  await f.restart();
  assert.equal((await f.memory.status(f.chat.id)).paused, true);
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  const status = await f.memory.status(f.chat.id);
  assert.equal(status.pending, 0);
  assert.equal(f.calls.length, status.coverage.units);
});
test("active inference and low RAM defer background embedding without blocking fresh keyword search", async (t) => {
  const f = await fixture(t);
  await f.grant();
  await f.memory.build(f.chat.id);
  f.setBusy(true);
  await f.memory.drain();
  assert.equal(f.calls.length, 0);
  assert.equal((await f.memory.status(f.chat.id)).status, "deferred");
  assert.ok(
    (await f.memory.search(f.chat.id, { query: "retry", mode: "lexical" }))
      .evidence.length,
  );
  f.setBusy(false);
  f.setFree(100);
  await f.memory.drain();
  assert.equal(f.calls.length, 0);
  f.setFree(2 * 1024 ** 3);
  await f.memory.drain();
  assert.ok(f.calls.length);
  f.setBusy(true);
  const r = await f.memory.search(f.chat.id, { query: "retry" });
  assert.equal(r.method, "lexical");
  assert.match(r.fallbackReason, /Inference is active/);
});
test("external changes during vector retrieval cannot return stale source text", async (t) => {
  const f = await fixture(t);
  await f.grant();
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  const original = f.provider.embed;
  f.provider.embed = async (...a) => {
    const r = await original(...a);
    if (a[1] === "query") f.write("policy.md", "The old policy was removed.");
    return r;
  };
  await assert.rejects(
    f.memory.search(f.chat.id, { query: "retry" }),
    /sources changed during retrieval/,
  );
});
test("memory revocation cancels in-flight work and denies cached evidence", async (t) => {
  const f = await fixture(t);
  await f.grant();
  await f.memory.build(f.chat.id);
  const original = f.provider.embed;
  f.provider.embed = async (...a) => {
    const r = await original(...a);
    f.setAllowed(false);
    f.memory.revoke();
    return r;
  };
  await f.memory.drain();
  assert.equal(Object.keys([...f.memory.sessions.values()][0].rows).length, 0);
  await assert.rejects(
    f.memory.search(f.chat.id, { query: "retry" }),
    /Enable local memory/,
  );
});
test("cache clearing preserves authoritative specs, grants and task/check records", async (t) => {
  const f = await fixture(t);
  await f.grant();
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  const before = f.projects.get(f.p.id),
    task = structuredClone(f.chat.taskRecord);
  const r = await f.memory.clear(f.chat.id);
  assert.equal(r.authoritativeRecordsPreserved, true);
  assert.deepEqual(f.projects.get(f.p.id), before);
  assert.deepEqual(f.chat.taskRecord, task);
  assert.equal(Object.keys([...f.memory.sessions.values()][0].rows).length, 0);
  assert.ok(
    (await f.memory.search(f.chat.id, { query: "retry", mode: "lexical" }))
      .evidence.length,
  );
});
test("scope changes while approval is pending invalidate the reviewed grant", async (t) => {
  const f = await fixture(t),
    review = await f.memory.review(f.chat.id, {});
  f.projects.edit(f.p.id, f.projects.get(f.p.id).revision, (p) => {
    p.name = "Changed";
  });
  await assert.rejects(f.memory.configure(f.chat.id, review), /review changed/);
  assert.equal((await f.memory.status(f.chat.id)).enabled, false);
});
test("large sources are visibly omitted and model requests cannot expand memory scope", async (t) => {
  const f = await fixture(t);
  f.write("large.md", "x".repeat(70000));
  await f.grant({});
  const r = await f.memory.search(f.chat.id, {
    query: "retry",
    mode: "lexical",
  });
  assert.equal(r.coverage.coverage.limited, true);
  assert.ok(r.coverage.coverage.omitted.some((v) => v.id === "file:large.md"));
  await assert.rejects(
    f.code.act(f.chat.id, "memory-search", {
      query: "retry",
      projectId: "other",
    }),
    /Invalid specification fields/,
  );
});
test("a profile change creates separate project vectors and leaves notebook state untouched", async (t) => {
  const f = await fixture(t);
  f.store.state.notebookMarker = { recipe: "unchanged", limits: 5000 };
  await f.grant();
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  const second = {
    ...profile,
    id: crypto.randomUUID(),
    profileHash: "b".repeat(64),
  };
  f.provider.profiles = async () => [profile, second];
  await f.grant({ profileId: second.id });
  await f.memory.build(f.chat.id);
  assert.ok((await f.memory.status(f.chat.id)).pending > 0);
  assert.deepEqual(f.store.state.notebookMarker, {
    recipe: "unchanged",
    limits: 5000,
  });
});
test("host edit invalidation queues only dirty chunks for automatic background refresh", async (t) => {
  const f = await fixture(t, { auto: true });
  await f.grant();
  await f.memory.build(f.chat.id);
  const wait = async (fn) => {
    for (let i = 0; i < 300; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw Error("Automatic project indexing timed out");
  };
  await wait(async () => {
    const s = await f.memory.status(f.chat.id);
    return s.status === "ready" && s.pending === 0;
  });
  const n = f.calls.length;
  f.write("other.cjs", "module.exports = 43;\n");
  await f.code.act(f.chat.id, "invalidate", { path: "other.cjs" });
  await f.code.act(f.chat.id, "map");
  await wait(async () => {
    const s = await f.memory.status(f.chat.id);
    return s.status === "ready" && s.pending === 0;
  });
  assert.equal(f.calls.length, n + 1);
  await f.memory.pause(f.chat.id);
  await wait(() => !f.memory.running);
});
test("changed project decisions and check records become stale before retrieval", async (t) => {
  const f = await fixture(t);
  await f.grant({});
  await f.memory.search(f.chat.id, { query: "retry", mode: "lexical" });
  f.projects.edit(f.p.id, f.projects.get(f.p.id).revision, (p) => {
    p.relatedReviews = [
      {
        source: "local-user",
        decision: "not_needed",
        note: "Use a forty second retry window",
        specRevision: p.specRevision,
      },
    ];
  });
  f.memory.recordsChanged();
  assert.equal((await f.memory.status(f.chat.id)).stale, true);
  const current = await f.memory.search(f.chat.id, {
    query: "forty second",
    mode: "lexical",
  });
  assert.ok(
    current.evidence.some(
      (h) => h.record === "relatedReview" && h.recordStatus === "user-recorded",
    ),
  );
  f.tasks.change(f.chat.id, (task) => {
    task.criteria[0].evidence = {
      source: "manual",
      note: "CHECK_RECEIPT_UPDATED",
    };
  });
  f.memory.recordsChanged();
  assert.equal((await f.memory.status(f.chat.id)).stale, true);
  const checked = await f.memory.search(f.chat.id, {
    query: "CHECK_RECEIPT_UPDATED",
    mode: "lexical",
  });
  assert.ok(checked.evidence.some((h) => h.record === "task"));
  f.projects.edit(f.p.id, f.projects.get(f.p.id).revision, (p) => {
    p.run = {
      status: "paused",
      policy: "milestone",
      reason: "STOP_BOUNDARY_SAVED",
    };
  });
  f.memory.recordsChanged();
  assert.equal((await f.memory.status(f.chat.id)).stale, true);
  const run = await f.memory.search(f.chat.id, {
    query: "STOP_BOUNDARY_SAVED",
    mode: "lexical",
  });
  assert.ok(run.evidence.some((h) => h.record === "run"));
});
test("a corrupt derived cache falls back to fresh evidence and can be rebuilt without changing the spec", async (t) => {
  const f = await fixture(t);
  await f.grant();
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  const before = f.projects.get(f.p.id);
  const file = path.join(f.memory.root, fs.readdirSync(f.memory.root)[0]);
  fs.writeFileSync(file, '{"damaged":true}');
  await f.restart();
  const r = await f.memory.search(f.chat.id, { query: "CACHE_PRIVATE_MARKER" });
  assert.equal(r.method, "lexical");
  assert.ok(r.evidence.some((h) => h.path === "policy.md"));
  assert.match(r.coverage.error, /cache needs rebuilding/);
  await f.memory.build(f.chat.id);
  await f.memory.drain();
  assert.equal((await f.memory.status(f.chat.id)).pending, 0);
  assert.deepEqual(f.projects.get(f.p.id), before);
});
