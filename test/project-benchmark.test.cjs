"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { spawnSync, execFileSync } = require("node:child_process");
const {
  cases,
  verifier,
} = require("../scripts/project-benchmark/fixtures.cjs");
const {
  materialize,
  tree,
  freePort,
} = require("../scripts/project-benchmark/harness.cjs");
const {
  summarize,
  qualify,
} = require("../scripts/project-benchmark/report.cjs");
const { guard } = require("../scripts/benchmark-project-coding.cjs");
const { selectFixtures } = require("../scripts/benchmark-project-coding.cjs");
const python = require('../scripts/project-benchmark/harness.cjs').pythonExecutable();
for (const c of cases)
  test("reference component workflow really serves " + c.id, async (t) => {
    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "inferint-workflow-fixture-"),
      ),
      port = await freePort();
    materialize(c, root, port);
    for (const [p, text] of Object.entries(c.reference))
      fs.writeFileSync(path.join(root, p), text);
    const py = c.language === "python",
      child = require("node:child_process").spawn(
        py ? python : process.execPath,
        py
          ? ["-B", "workflow.py", String(port)]
          : ["workflow.cjs", String(port)],
        { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
      );
    let launchError, stderr = "";
    child.on("error", error => { launchError = error; });
    child.stderr.on("data", bytes => { stderr = (stderr + bytes).slice(-4000); });
    t.after(async () => {
      const ended = new Promise((r) => child.once("exit", r));
      if (child.exitCode === null && child.signalCode === null) {
        child.kill();
        await ended;
      }
      fs.rmSync(root, { recursive: true, force: true });
    });
    let response;
    // A fresh standard-user profile may cold-load Python extensions while the
    // full suite runs concurrently. Bound startup, not an arbitrary poll count.
    const deadline = performance.now() + 10000;
    while (performance.now() < deadline) {
      if (launchError) throw launchError;
      if (child.exitCode !== null || child.signalCode !== null)
        throw Error("Reference workflow exited before serving: " + stderr);
      try {
        const r = await fetch("http://127.0.0.1:" + port, {
          signal: AbortSignal.timeout(500),
        });
        response = { status: r.status, text: await r.text() };
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 25));
      }
    }
    assert.equal(response?.status, 200, JSON.stringify({response, stderr, exitCode: child.exitCode}));
    assert.equal(response.text, c.expected);
  });
for (const c of cases)
  test(
    "benchmark fixture " +
      c.id +
      " rejects initial defect and accepts reference plus independent holdout",
    (t) => {
      const root = fs.mkdtempSync(
        path.join(os.tmpdir(), "inferint-coding-fixture-"),
      );
      t.after(() => fs.rmSync(root, { recursive: true, force: true }));
      materialize(c, root, 18099);
      const before = tree(root),
        py = c.language === "python",
        check = py ? "check.py" : "check.cjs";
      const run = (file) =>
        spawnSync(py ? python : process.execPath, py ? ["-B", file] : [file], {
          cwd: root,
          encoding: "utf8",
          timeout: 10000,
          windowsHide: true,
        });
      assert.notEqual(
        run(check).status,
        0,
        "initial task must expose an actual observable failure",
      );
      for (const [p, text] of Object.entries(c.reference))
        fs.writeFileSync(path.join(root, p), text);
      let r = run(check);
      assert.equal(r.status, 0, r.stderr);
      const trusted = path.join(root, py ? "holdout.py" : "holdout.cjs");
      fs.writeFileSync(trusted, verifier(c, true));
      r = run(trusted);
      assert.equal(r.status, 0, r.stderr);
      fs.unlinkSync(trusted);
      const after = tree(root);
      assert.deepEqual(
        Object.keys({ ...before, ...after })
          .filter((p) => before[p] !== after[p])
          .sort(),
        c.allowed.slice().sort(),
      );
    },
  );
test("post-fix follow-up is explicitly separated from pilot and requires an unchanged complete original matrix", () => {
  assert.throws(
    () => selectFixtures({ pilot: true, pilotTask: "19-json-store" }),
    /development/,
  );
  assert.throws(
    () => selectFixtures({ pilot: true, followup: true }),
    /Choose/,
  );
  assert.throws(() => selectFixtures({ followup: true }), /complete original/);
  const row = {
      initialTreeHash: "a",
      specHash: "a",
      unrelated: [],
      native: { unconfirmed: 0 },
      restart: { passed: true },
    },
    models = [{ id: "a" }, { id: "b" }],
    results = [];
  for (const m of models)
    for (const c of cases)
      for (const arm of ["baseline", "updated"])
        results.push({ ...row, id: c.id, model: m.id, arm });
  const prior = {
    models,
    results,
    fixtureIds: cases.map((c) => c.id),
    fixtureHash: require("../scripts/project-benchmark/harness.cjs").sha(
      JSON.stringify(cases),
    ),
    sourceUnchanged: true,
  };
  assert.deepEqual(
    selectFixtures({ followup: true, prior }).map((c) => c.id),
    ["09-save-state", "19-json-store"],
  );
  assert.throws(
    () =>
      selectFixtures({
        followup: true,
        prior: { ...prior, fixtureHash: "changed" },
      }),
    /unchanged corpus/,
  );
});
test("benchmark split, inputs and reporting preserve failures rather than counting model claims", () => {
  assert.equal(cases.length, 20);
  assert.equal(new Set(cases.map((c) => c.id)).size, 20);
  assert.equal(cases.filter((c) => c.split === "heldout").length, 5);
  assert.equal(cases.filter((c) => c.clarification).length, 2);
  const common = {
    model: "a",
    id: "fixture",
    split: "heldout",
    initialTreeHash: "same",
    specHash: "same",
    unrelated: [],
    solved: false,
    rejectedCompletion: true,
    firstPass: false,
    execution: "complete",
    durationMs: 2000,
    verificationAttempts: 2,
    usage: {
      promptTokens: 10,
      completionTokens: 5,
      responses: 1,
      responsesWithUsage: 1,
    },
    native: { unconfirmed: 0 },
    restart: { passed: true },
  };
  const report = {
    models: [{ id: "a" }],
    fixtureIds: ["fixture"],
    sourceUnchanged: true,
    results: [
      { ...common, arm: "baseline" },
      { ...common, arm: "updated" },
    ],
  };
  assert.equal(qualify(report).matrixComplete, true);
  assert.equal(qualify(report).noFalseCompletions, false);
  assert.equal(summarize(report.results)[0].solved, 0);
  report.results[1].initialTreeHash = "different";
  assert.equal(qualify(report).pairedInputsMatch, false);
  report.results.pop();
  assert.equal(qualify(report).matrixComplete, false);
});
test("resource admission requires fresh GPU/RAM headroom before loading", async () => {
  const root = os.tmpdir(),
    sample = () => ({
      at: new Date().toISOString(),
      ramAvailableBytes: { value: 16 * 1024 ** 3 },
      gpus: [
        {
          vendor: "NVIDIA",
          memoryTotalBytes: { value: 16 * 1024 ** 3 },
          memoryUsedBytes: { value: 15 * 1024 ** 3 },
        },
      ],
    });
  await assert.rejects(guard({ sample }, root, 2 * 1024 ** 3), /GPU headroom/);
  await assert.rejects(
    guard(
      {
        sample: async () => ({
          ...sample(),
          ramAvailableBytes: { value: 1024 },
        }),
      },
      root,
    ),
    /RAM headroom/,
  );
});
