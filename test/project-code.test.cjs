"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto");
test('context memory retries only a stale read once and preserves denial and cancellation',async()=>{
 const {currentMemory}=require('../src/projects/code/tools.cjs');let calls=0;
 const changed=()=>Error('Project memory sources changed during retrieval; search again');
 assert.deepEqual(await currentMemory(async()=>{if(++calls===1)throw changed();return {generation:'fresh'};}),{generation:'fresh'});assert.equal(calls,2);
 calls=0;await assert.rejects(currentMemory(async()=>{calls++;throw changed();}),/sources changed/);assert.equal(calls,2);
 calls=0;await assert.rejects(currentMemory(async()=>{calls++;throw Error('grant revoked');}),/grant revoked/);assert.equal(calls,1);
 const cancel=new AbortController();calls=0;await assert.rejects(currentMemory(async()=>{calls++;cancel.abort(Error('stop'));throw changed();},cancel.signal),/stop/);assert.equal(calls,1);
});
const { Store } = require("../src/core.cjs"),
  { TaskService } = require("../src/tasks/service.cjs"),
  { ProjectSpecs } = require("../src/projects/service.cjs"),
  { CodingWorkspace } = require("../src/tasks/workspace.cjs"),
  { approvePolicy, assertApproved } = require("../src/execution/policy.cjs"),
  { ProjectCode, normal } = require("../src/projects/code/service.cjs"),
  { analyze } = require("../src/projects/code/analyze.cjs");
function fixture(
  t,
  { watch = false, native = false, parser, memoryAvailable } = {},
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-code-map-")),
    project = path.join(root, "project");
  fs.mkdirSync(project);
  const store = new Store(path.join(root, "data")),
    chat = store.newChat("connection", "model"),
    tasks = new TaskService({ store }),
    projects = new ProjectSpecs({ store });
  let p = projects.create({
    chatId: chat.id,
    name: "Source map",
    idea: "Review related source",
  });
  p = projects.save({
    projectId: p.id,
    expectedRevision: p.revision,
    spec: {
      objective: "Review related source",
      audience: "Developer",
      workflow: "Inspect and edit a feature",
      scope: "Approved project",
      environment: "Windows",
      requirements: [
        {
          when: "editing a function",
          expected: "related files are reviewed",
          method: "manual",
          check: "source demonstration",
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
    projectMap: true,
    chatId: chat.id,
    root: project,
    commands: [],
    verifications: [],
    verificationPins: { schema: "harbor.verification-pins/1", files: [] },
  };
  config.approval = approvePolicy(config);
  let context = {
    projectId: p.id,
    taskId: chat.taskRecord.id,
    specRevision: p.specRevision,
  };
  const index = new ProjectCode({
    root: store.root,
    projects,
    parser,
    memoryAvailable,
    watch,
    resolve: async (id, signal) => {
      assert.equal(id, chat.id);
      assertApproved(config);
      const workspace = new CodingWorkspace({
        config,
        taskId: context.taskId,
        dataRoot: store.root,
        signal,
      });
      workspace.nativeFiles = native;
      return { ...context, workspace };
    },
  });
  t.after(() => {
    index.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const write = (name, content) => {
    const file = path.join(project, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  return {
    root,
    project,
    store,
    chat,
    tasks,
    projects,
    config,
    index,
    write,
    context,
    act: (a, args) => index.act(chat.id, a, args),
  };
}
function sources(f) {
  f.write(
    "src/util.ts",
    "export function score(value: number) { return value + 1; }\n",
  );
  f.write(
    "src/view.ts",
    "import {score as rate} from './util';\nexport function render(value: number) { return rate(value); }\n",
  );
  f.write(
    "src/legacy.cjs",
    "const {score: rate}=require('./util');\nrate(1);\n",
  );
  f.write("pkg/util.py", "def score(value):\n    return value + 1\n");
  f.write(
    "pkg/view.py",
    "from .util import score as rate\ndef render(value):\n    return rate(value)\n",
  );
  f.write(
    "test/view.test.ts",
    "import {score} from '../src/util';\nscore(1);\n",
  );
  f.write("README.md", "Update score and its acceptance checks together.\n");
  f.write("settings.json", '{"score":true}\n');
  f.write("engine.rs", "fn score(v: i32) -> i32 { v + 1 }\n");
}
test("syntax adapters describe JS/TS and Python; malformed and other source stays visibly lexical", () => {
  for (const [name, text] of [
    ["a.ts", "export interface Item { x: number }; export const load=()=>1"],
    ["a.py", "class Item:\n    def load(self):\n        return 1\n"],
  ]) {
    const r = analyze({ path: name, content: text, sha256: "test" });
    assert.equal(r.mode, "syntax");
    assert.ok(r.definitions.some((d) => d.name === "Item"));
    assert.ok(r.definitions.some((d) => d.name === "load"));
  }
  assert.equal(
    analyze({
      path: "a.ts",
      content: "export function broken(",
      sha256: "test",
    }).mode,
    "lexical-fallback",
  );
  assert.equal(
    analyze({ path: "a.rs", content: "fn load() {}", sha256: "test" }).mode,
    "lexical",
  );
});
test("cross-file import aliases, callers, tests and documentation carry current path/hash provenance", async (t) => {
  const f = fixture(t);
  sources(f);
  const map = await f.act("map");
  assert.equal(map.coverage.syntax, 6);
  assert.equal(map.coverage.lexical, 3);
  const refs = await f.act("references", { query: "score" });
  for (const p of [
    "src/view.ts",
    "src/legacy.cjs",
    "pkg/view.py",
    "test/view.test.ts",
  ])
    assert.ok(
      refs.matches.some((r) => r.path === p && r.kind === "resolved-import"),
      p,
    );
  assert.ok(refs.matches.some((r) => r.path === "src/view.ts" && r.line === 2));
  assert.ok(
    refs.matches.some(
      (r) => r.path === "README.md" && r.kind === "possible-text",
    ),
  );
  assert.ok(refs.matches.every((r) => /^[a-f0-9]{64}$/.test(r.sha256)));
  const hit = refs.matches.find(
      (r) => r.path === "src/view.ts" && r.line === 2,
    ),
    excerpt = await f.act("excerpt", {
      path: hit.path,
      line: hit.line,
      sha256: hit.sha256,
    });
  assert.match(excerpt.text, /rate\(value\)/);
  assert.ok(excerpt.endLine <= 3);
});
test("unchanged files reuse analyses, a changed file reparses alone and stale excerpts are rejected", async (t) => {
  const f = fixture(t);
  sources(f);
  const first = await f.act("map"),
    again = await f.act("map");
  assert.equal(again.parsedFiles, first.parsedFiles);
  const hit = first.files.find((r) => r.path === "src/util.ts"),
    file = path.join(f.project, "src/util.ts"),
    stamp = fs.statSync(file);
  f.write(
    "src/util.ts",
    "export function rank(value: number) { return value + 2; }\n",
  );
  fs.utimesSync(file, stamp.atime, stamp.mtime);
  await assert.rejects(
    f.act("excerpt", { path: hit.path, line: 1, sha256: hit.sha256 }),
    /Source changed/,
  );
  const next = await f.act("map");
  assert.equal(next.parsedFiles, first.parsedFiles + 1);
  assert.ok(
    !next.files
      .find((r) => r.path === hit.path)
      .definitions.some((d) => d.name === "score"),
  );
});
test("renames and deletions remove current evidence and flag imports to the removed module", async (t) => {
  const f = fixture(t);
  sources(f);
  await f.act("map");
  fs.renameSync(
    path.join(f.project, "src/util.ts"),
    path.join(f.project, "src/rank.ts"),
  );
  const refs = await f.act("references", { query: "score" });
  assert.ok(!refs.definitions.some((r) => r.path === "src/util.ts"));
  assert.ok(refs.definitions.some((r) => r.path === "src/rank.ts"));
  await assert.rejects(
    f.act("excerpt", { path: "src/util.ts", line: 1 }),
    /indexed file/,
  );
  const impact = await f.act("impact");
  assert.ok(
    impact.reports.some(
      (r) =>
        r.path === "src/util.ts" &&
        r.change === "deleted" &&
        r.locations.some(
          (l) => l.path === "src/view.ts" && l.kind === "broken-import",
        ),
    ),
  );
  fs.unlinkSync(path.join(f.project, "pkg/util.py"));
  const next = await f.act("references", { query: "score" });
  assert.ok(!next.definitions.some((r) => r.path === "pkg/util.py"));
});
test("related decisions persist with scope, while stale reports cannot become completion evidence", async (t) => {
  const f = fixture(t);
  sources(f);
  await f.act("map");
  f.write(
    "src/util.ts",
    "export function score(value: number) { return value + 2; }\n",
  );
  const impact = await f.act("impact", { path: "src/util.ts" }),
    report = impact.reports.find((r) => r.path === "src/util.ts");
  assert.ok(report.locations.some((r) => r.path === "src/view.ts"));
  await f.act("review", {
    reportId: report.id,
    decision: "needs_scope_review",
    note: "Review the callers and ask before expanding the task",
  });
  const p = f.projects.get(f.chat.projectId);
  assert.equal(p.relatedReviews[0].source, "model");
  assert.equal(f.chat.taskRecord.criteria[0].verified, false);
  f.write("README.md", "Changed score documentation\n");
  await assert.rejects(
    f.act("review", {
      reportId: report.id,
      decision: "addressed",
      note: "old proof",
    }),
    /stale/,
  );
});
test("credentials, linked files, oversized text and invalid paths never appear as indexed source", async (t) => {
  const f = fixture(t);
  sources(f);
  f.write("credentials.json", '{"private":"NEVER_INDEX"}');
  f.write(".env", "NEVER_INDEX");
  f.write("big.ts", "x".repeat(512 * 1024 + 1));
  f.write("binary.js", Buffer.from([0, 1, 2]));
  const other = path.join(f.root, "private.ts");
  fs.writeFileSync(other, "const NEVER_INDEX = 1");
  fs.linkSync(other, path.join(f.project, "linked.ts"));
  const map = await f.act("map");
  assert.ok(map.coverage.skipped.length >= 3);
  assert.ok(
    !map.files.some((r) =>
      ["credentials.json", ".env", "linked.ts", "binary.js", "big.ts"].includes(
        r.path,
      ),
    ),
  );
  assert.deepEqual(
    (await f.act("references", { query: "NEVER_INDEX" })).matches,
    [],
  );
  for (const p of ["../outside", "C:/private", "/etc/file", "a/../file"])
    assert.throws(() => normal(p));
  await assert.rejects(f.act("map", { root: f.root }), /Invalid/);
});
test(
  "the real Windows batch reader enforces the same source exclusions and bounds",
  { skip: process.platform !== "win32" },
  async (t) => {
    const f = fixture(t, { native: true });
    sources(f);
    f.write("binary.js", Buffer.from([0, 1, 2]));
    const map = await f.act("map");
    assert.equal(map.coverage.syntax, 6);
    assert.ok(map.coverage.skipped.some((r) => r.path === "binary.js"));
    assert.ok(
      (await f.act("references", { query: "score" })).definitions.length >= 2,
    );
  },
);
test("source is parsed without executing it and index scope follows the exact approved project", async (t) => {
  const f = fixture(t);
  const sentinel = path.join(f.root, "executed.txt");
  f.write(
    "danger.cjs",
    "require('fs').writeFileSync(" + JSON.stringify(sentinel) + ",'bad')",
  );
  const first = await f.act("map");
  assert.equal(fs.existsSync(sentinel), false);
  f.config.projectMap = false;
  await assert.rejects(f.act("map"), /policy changed|Enable project/);
  f.config.projectMap = true;
  f.context.projectId = crypto.randomUUID();
  const second = await f.act("map");
  assert.notEqual(first.scope, second.scope);
  assert.equal(fs.existsSync(sentinel), false);
});
test("file watches are hints: an external edit is refreshed and dirty files alone are parsed", async (t) => {
  const f = fixture(t, { watch: true });
  sources(f);
  const first = await f.act("map");
  f.write(
    "src/util.ts",
    "export function score(value: number) { return value + 4; }\n",
  );
  for (
    let i = 0;
    i < 100 && ![...f.index.sessions.values()][0]?.reports.length;
    i++
  )
    await new Promise((r) => setTimeout(r, 30));
  const next = await f.act("map");
  assert.equal(next.parsedFiles, first.parsedFiles + 1);
  assert.ok(
    (await f.act("impact")).reports.some((r) => r.path === "src/util.ts"),
  );
});
test("mapping cancellation stops its parser job without changing task or spec state", async (t) => {
  let entered = false;
  const parser = {
    parse: (_files, signal) =>
      new Promise((resolve, reject) => {
        signal.throwIfAborted();
        entered = true;
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
    close: () => {},
  };
  const f = fixture(t, { parser });
  sources(f);
  const before = f.projects.view(f.chat.projectId),
    job = f.act("map");
  for (let i = 0; i < 100 && !entered; i++)
    await new Promise((r) => setTimeout(r, 10));
  assert.equal(entered, true);
  assert.equal(f.index.cancel(f.chat.id).cancelled, true);
  await assert.rejects(job, /cancelled/);
  assert.equal(f.projects.view(before.id).revision, before.revision);
  assert.equal(f.chat.taskRecord.status, "planned");
});

test("cache restart reuses hash-matched analyses and clearing derived files cannot erase the spec", async (t) => {
  const f = fixture(t);
  sources(f);
  await f.act("map");
  f.write(
    "src/util.ts",
    "export function score(value: number) { return value + 8; }\n",
  );
  const report = (await f.act("impact")).reports.find(
    (r) => r.path === "src/util.ts",
  );
  f.index.close();
  const fresh = new ProjectCode({
    root: f.store.root,
    resolve: f.index.resolve,
    projects: f.projects,
    watch: false,
  });
  t.after(() => fresh.close());
  const map = await fresh.act(f.chat.id, "map");
  assert.equal(map.parsedFiles, 0);
  assert.ok(
    (await fresh.act(f.chat.id, "impact")).reports.some(
      (r) => r.id === report.id,
    ),
  );
  const before = f.projects.view(f.chat.projectId);
  for (const file of fs.readdirSync(fresh.root))
    if (/^[a-f0-9]{64}\.json$/.test(file))
      fs.unlinkSync(path.join(fresh.root, file));
  assert.equal(f.projects.view(before.id).specHash, before.specHash);
  assert.equal(f.chat.taskRecord.status, "planned");
});

test("file-count admission exposes limited coverage without lifting the read budget", async (t) => {
  const f = fixture(t);
  for (let i = 0; i < 520; i++)
    f.write(
      "part" + String(i).padStart(3, "0") + ".ts",
      "export const value=1;",
    );
  const map = await f.act("map");
  assert.equal(map.coverage.eligible, 520);
  assert.equal(map.coverage.indexed, 512);
  assert.equal(map.coverage.limited, true);
  assert.ok(map.coverage.scannedBytes <= 16 * 1024 ** 2);
  assert.equal(map.filesTruncated, true);
});

test("invalid UTF-8 and damaged cache entries are skipped or rebuilt rather than served as source", async (t) => {
  const f = fixture(t);
  sources(f);
  f.write("invalid.js", Buffer.from([255, 254]));
  const first = await f.act("map");
  assert.ok(first.coverage.skipped.some((r) => r.path === "invalid.js"));
  const file = path.join(f.index.root, first.scope + ".json"),
    saved = JSON.parse(fs.readFileSync(file));
  saved.rows[0].definitions = null;
  fs.writeFileSync(file, JSON.stringify(saved));
  f.index.close();
  const fresh = new ProjectCode({
    root: f.store.root,
    resolve: f.index.resolve,
    watch: false,
  });
  t.after(() => fresh.close());
  const map = await fresh.act(f.chat.id, "map");
  assert.ok(map.parsedFiles > 0);
  assert.ok(map.files.every((r) => Array.isArray(r.definitions)));
});

test("metadata-limited files keep their hashes and never trigger repeated unchanged parsing", async (t) => {
  const f = fixture(t),
    callee = "source" + "x".repeat(64);
  for (let i = 0; i < 400; i++)
    f.write(
      "part" + String(i).padStart(3, "0") + ".ts",
      "export function marker" +
        i +
        "(){\n" +
        (callee + "(value);\n").repeat(200) +
        "}\n",
    );
  const first = await f.act("map"),
    warm = await f.act("map");
  assert.equal(first.coverage.indexed, 400);
  assert.equal(warm.parsedFiles, first.parsedFiles);
  const cache = JSON.parse(
    fs.readFileSync(path.join(f.index.root, first.scope + ".json")),
  );
  assert.ok(
    cache.rows.some((r) => r.mode === "lexical-limited"),
    JSON.stringify({
      bytes: fs.statSync(path.join(f.index.root, first.scope + ".json")).size,
      modes: [...new Set(cache.rows.map((r) => r.mode))],
      refs: cache.rows[0].references.length,
      sample: cache.rows[0].references.slice(0, 2),
    }),
  );
  assert.ok(
    fs.statSync(path.join(f.index.root, first.scope + ".json")).size <
      8 * 1024 ** 2,
  );
});

test("low free memory defers mapping without starting analysis or changing the accepted task", async (t) => {
  const f = fixture(t, { memoryAvailable: () => 0 });
  sources(f);
  await assert.rejects(f.act("map"), /deferred/);
  assert.equal([...f.index.sessions.values()][0].status, "deferred");
  assert.equal(f.projects.view(f.chat.projectId).status, "accepted");
  assert.equal(f.chat.taskRecord.status, "planned");
});

test("derived cache eviction stays inside its namespace and preserves project records", async (t) => {
  const f = fixture(t);
  sources(f);
  for (let i = 0; i < 18; i++)
    fs.writeFileSync(
      path.join(
        f.index.root,
        crypto.createHash("sha256").update(String(i)).digest("hex") + ".json",
      ),
      "{}",
    );
  const keep = path.join(f.index.root, "unrelated.txt");
  fs.writeFileSync(keep, "preserve");
  const before = f.projects.view(f.chat.projectId);
  await f.act("map");
  assert.equal(
    fs.readdirSync(f.index.root).filter((n) => n.endsWith(".json")).length,
    16,
  );
  assert.equal(fs.readFileSync(keep, "utf8"), "preserve");
  assert.equal(f.projects.view(before.id).specHash, before.specHash);
});
