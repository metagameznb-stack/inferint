"use strict";
// UA-F03: related-change reviews must settle by the exact source revision
// (path + sha256), never by the generation-bound report id. Generation churn
// must not orphan a still-valid review, and a review must never clear a newer
// dirty revision. A barrier-controlled parser gate delays map publication
// deterministically instead of using arbitrary sleeps.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { Store } = require("../src/core.cjs"),
  { TaskService } = require("../src/tasks/service.cjs"),
  { ProjectSpecs } = require("../src/projects/service.cjs"),
  { CodingWorkspace } = require("../src/tasks/workspace.cjs"),
  { approvePolicy, assertApproved } = require("../src/execution/policy.cjs"),
  { ProjectCode } = require("../src/projects/code/service.cjs"),
  { Parser } = require("../src/projects/code/parser.cjs");

function fixture(t, { parser } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-review-race-")),
    project = path.join(root, "project");
  fs.mkdirSync(project);
  const store = new Store(path.join(root, "data")),
    chat = store.newChat("connection", "model"),
    tasks = new TaskService({ store }),
    projects = new ProjectSpecs({ store });
  let p = projects.create({
    chatId: chat.id,
    name: "Review race",
    idea: "Settle reviews by source revision",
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
  const context = {
    projectId: p.id,
    taskId: chat.taskRecord.id,
    specRevision: p.specRevision,
  };
  const index = new ProjectCode({
    root: store.root,
    projects,
    parser,
    watch: false,
    resolve: async (id, signal) => {
      assert.equal(id, chat.id);
      assertApproved(config);
      const workspace = new CodingWorkspace({
        config,
        taskId: context.taskId,
        dataRoot: store.root,
        signal,
      });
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
}
// Barrier-controlled parser: while armed, every parse is held until released.
// Publication stays serialized behind the session job; the gate only delays it.
function barrierParser() {
  const real = new Parser(),
    state = { armed: false, gated: 0, release: null };
  return {
    state,
    arm: () => {
      state.armed = true;
    },
    disarm: () => {
      state.armed = false;
    },
    release: () => {
      state.armed = false;
      state.release?.();
      state.release = null;
    },
    parse: (files, signal) => {
      if (!state.armed) return real.parse(files, signal);
      state.gated++;
      const gate = new Promise((resolve) => {
        state.release = resolve;
      });
      return gate.then(() => real.parse(files, signal));
    },
    close: () => real.close(),
  };
}
async function waitFor(predicate, label) {
  for (let i = 0; i < 600; i++) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail("Timed out waiting for " + label);
}

test("a recorded review settles its exact source revision across generation churn", async (t) => {
  const f = fixture(t);
  sources(f);
  await f.act("map");
  f.write(
    "src/util.ts",
    "export function score(value: number) { return value + 2; }\n",
  );
  const first = await f.act("impact", { path: "src/util.ts" });
  const report = first.reports.find((r) => r.path === "src/util.ts");
  assert.ok(report, "edited source must produce a related-change report");
  assert.ok(report.locations.length, "report must carry follow-up locations");
  const recorded = await f.act("review", {
    reportId: report.id,
    decision: "not_needed",
    note: "Caller semantics unchanged; render still passes the value through",
  });
  assert.equal(recorded.recorded, true);
  // Unrelated churn advances the generation; the reviewed revision is unchanged.
  f.write(
    "src/view.ts",
    "import {score as rate} from './util';\n// churn\nexport function render(value: number) { return rate(value); }\n",
  );
  await f.act("map");
  const churned = await f.act("impact", { path: "src/util.ts" });
  const regenerated = churned.reports.find((r) => r.path === "src/util.ts");
  assert.notEqual(regenerated.id, report.id, "generation churn rebinds the id");
  assert.equal(regenerated.sha256, report.sha256, "source revision is unchanged");
  const pending = await f.act("impact");
  assert.equal(
    pending.pendingReviews.some((r) => r.path === "src/util.ts"),
    false,
    "a valid review must survive generation churn instead of forcing another model round",
  );
  assert.equal(pending.scopeReviewRequired.length, 0);
  // A newer revision of the same path is never cleared by the older review.
  f.write(
    "src/util.ts",
    "export function score(value: number) { return value + 3; }\n",
  );
  const newer = await f.act("impact", { path: "src/util.ts" });
  const fresh = newer.reports.find((r) => r.path === "src/util.ts");
  assert.notEqual(fresh.sha256, report.sha256);
  const still = await f.act("impact");
  assert.ok(
    still.pendingReviews.some((r) => r.path === "src/util.ts"),
    "changed source must stay pending until its own revision is reviewed",
  );
  const settled = await f.act("review", {
    reportId: fresh.id,
    decision: "addressed",
    note: "Updated the score and re-ran the focused demonstration",
  });
  assert.equal(settled.recorded, true);
  const done = await f.act("impact");
  assert.equal(
    done.pendingReviews.some((r) => r.path === "src/util.ts"),
    false,
    "the newer revision settles once its own review is recorded",
  );
  // The stale-manifest guard still refuses decisions against old report ids.
  await assert.rejects(
    f.act("review", {
      reportId: report.id,
      decision: "not_needed",
      note: "Stale manifest decision must be refused",
    }),
    /stale/i,
  );
});

test("delayed map publication serializes behind the session job and keeps review settlement revision-bound", async (t) => {
  const parser = barrierParser(),
    f = fixture(t, { parser });
  sources(f);
  await f.act("map");
  f.write(
    "src/util.ts",
    "export function score(value: number) { return value + 2; }\n",
  );
  const first = await f.act("impact", { path: "src/util.ts" });
  const report = first.reports.find((r) => r.path === "src/util.ts");
  await f.act("review", {
    reportId: report.id,
    decision: "not_needed",
    note: "Reviewed the unchanged caller behavior before publication resumed",
  });
  // Arm the barrier, then churn a second file: publication is delayed in-parser.
  parser.arm();
  f.write(
    "src/view.ts",
    "import {score as rate} from './util';\n// late churn\nexport function render(value: number) { return rate(value); }\n",
  );
  const held = f.act("impact", { path: "src/view.ts" });
  await waitFor(() => parser.state.gated === 1, "the barrier to engage");
  assert.equal(f.index.statuses()[f.chat.id].status, "indexing");
  // A queued call rides the same in-flight job: publication is serialized.
  const queued = f.act("impact");
  parser.release();
  const [heldResult, queuedResult] = await Promise.all([held, queued]);
  assert.equal(parser.state.gated, 1, "queued calls must not trigger a second publication");
  assert.equal(heldResult.generation, queuedResult.generation);
  // The unchanged reviewed revision stays settled across the delayed publication.
  const churned = await f.act("impact", { path: "src/util.ts" });
  const regenerated = churned.reports.find((r) => r.path === "src/util.ts");
  assert.notEqual(regenerated.id, report.id);
  assert.equal(regenerated.sha256, report.sha256);
  const pending = await f.act("impact");
  assert.equal(
    pending.pendingReviews.some((r) => r.path === "src/util.ts"),
    false,
    "delayed publication must not orphan a settled revision",
  );
  assert.ok(
    pending.pendingReviews.some((r) => r.path === "src/view.ts"),
    "the newly churned file needs its own review",
  );
  // A newer revision of the reviewed path is never cleared by the old review.
  f.write(
    "src/util.ts",
    "export function score(value: number) { return value + 3; }\n",
  );
  const newer = await f.act("impact", { path: "src/util.ts" });
  const fresh = newer.reports.find((r) => r.path === "src/util.ts");
  const still = await f.act("impact");
  assert.ok(
    still.pendingReviews.some((r) => r.path === "src/util.ts"),
    "a review of an older revision cannot clear a newer dirty state",
  );
  await f.act("review", {
    reportId: fresh.id,
    decision: "not_needed",
    note: "New revision reviewed after publication resumed",
  });
  const done = await f.act("impact");
  assert.equal(
    done.pendingReviews.some((r) => r.path === "src/util.ts"),
    false,
  );
});

test("stress: repeated edit-review-churn cycles never orphan a settled revision", async (t) => {
  const f = fixture(t);
  sources(f);
  await f.act("map");
  for (let i = 0; i < 6; i++) {
    f.write(
      "src/util.ts",
      "export function score(value: number) { return value + " + (i + 2) + "; }\n",
    );
    const round = await f.act("impact", { path: "src/util.ts" });
    const report = round.reports.find((r) => r.path === "src/util.ts");
    assert.ok(report.locations.length, "cycle " + i + " must carry locations");
    const before = await f.act("impact");
    assert.ok(
      before.pendingReviews.some((r) => r.path === "src/util.ts"),
      "cycle " + i + ": the new revision must start pending",
    );
    await f.act("review", {
      reportId: report.id,
      decision: "not_needed",
      note: "Cycle " + i + ": caller semantics unchanged",
    });
    // Churn another file so the generation advances without touching util.
    f.write(
      "src/view.ts",
      "import {score as rate} from './util';\n// churn " +
        i +
        "\nexport function render(value: number) { return rate(value); }\n",
    );
    const after = await f.act("impact", {});
    assert.equal(
      after.pendingReviews.some((r) => r.path === "src/util.ts"),
      false,
      "cycle " + i + ": generation churn orphaned a valid review",
    );
  }
});