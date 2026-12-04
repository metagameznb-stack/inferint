"use strict";
const { test } = require("node:test"), assert = require("node:assert/strict"),
  fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { Store } = require("../src/core.cjs"),
  { ProjectSpecs } = require("../src/projects/service.cjs"),
  { TaskService } = require("../src/tasks/service.cjs"),
  { ProjectCoordinator } = require("../src/projects/coordinator.cjs"),
  { register } = require("../src/projects/desktop.cjs");
function fixture(t, complete) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-proposal-repair-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root), chat = store.newChat("server", "model"),
    tasks = new TaskService({ store }), projects = new ProjectSpecs({ store });
  let p = projects.create({ chatId: chat.id, name: "Greeting", idea: "Save a greeting" });
  p = projects.save({ projectId: p.id, expectedRevision: p.revision, spec: {
    objective: "Save a greeting", audience: "Desktop users", workflow: "Save and reopen",
    scope: "Greeting only", environment: "Windows",
    requirements: [{ when: "reopening the app", expected: "the saved greeting appears", method: "automated", check: "restart test" }],
    questions: [{ text: "Which greeting?", answer: "Welcome", blocking: true }],
    assumptions: [{ text: "Offline use", accepted: true }],
  } });
  const coordinator = new ProjectCoordinator({ projects, tasks, inspect: async () => ({}), start: async () => {}, stop: () => {} }), routes = {};
  register({ service: projects, tasks, coordinator, handle: (name, fn) => routes[name] = fn, complete, changed: () => {} });
  const args = () => ({ chatId: chat.id, projectId: p.id, expectedRevision: projects.view(p.id).revision, text: "Keep the greeting" });
  return { store, chat, projects, p, routes, args };
}
const reply = (value) => ({ content: JSON.stringify(value), finish_reason: "stop" });
const plan = () => ({ milestones: [{ id: "M001", title: "Greeting", outcome: "Greeting persists", tasks: [{ id: "T001", title: "Persist greeting", requirementIds: ["R001"], dependsOn: [], steps: ["Inspect", "Implement", "Verify restart"] }] }] });

test("desktop planning repairs malformed JSON and unknown IDs without altering confirmed decisions", async (t) => {
  let f, calls = 0;
  f = fixture(t, async (_chat, messages) => {
    calls++;
    assert.deepEqual(JSON.parse(messages[1].content).existingIds.questions, ["Q001"]);
    if (calls === 1) return { content: "{broken JSON" };
    assert.match(messages.at(-1).content, /Host validation rejected/);
    if (calls === 2) return reply({ summary: "Review", spec: { ...f.p.spec, questions: [{ ...f.p.spec.questions[0], id: "Q999" }] } });
    assert.match(messages.at(-1).content, /Unknown questions ID/);
    assert.match(messages.at(-1).content, /Existing questions IDs/);
    return reply({ summary: "Corrected proposal", spec: { ...f.p.spec, questions: [{ ...f.p.spec.questions[0], answer: "invented" }], assumptions: [{ ...f.p.spec.assumptions[0], accepted: false }] } });
  });
  const p = await f.routes["project-brainstorm"](f.args());
  assert.equal(calls, 3);
  assert.equal(p.specHash, f.p.specHash);
  assert.equal(p.acceptance, null);
  assert.equal(p.proposal.recovery.attempts, 3);
  assert.equal(p.proposal.recovery.failures.length, 2);
  assert.equal(p.proposal.spec.questions[0].answer, "Welcome");
  assert.equal(p.proposal.spec.assumptions[0].accepted, true);
  assert.equal(p.discussion.filter((v) => v.role === "user").length, 1);
  assert.equal(p.discussion.filter((v) => v.role === "assistant").length, 1);
  assert.equal(p.busy, false);
});
test("exhausted repair preserves the draft and user note with a bounded diagnostic", async (t) => {
  let calls = 0;
  const f = fixture(t, async () => (++calls, { content: "not JSON" }));
  await assert.rejects(f.routes["project-brainstorm"](f.args()), /after 3 attempts/);
  const p = f.projects.view(f.p.id);
  assert.equal(calls, 3);
  assert.equal(p.specHash, f.p.specHash);
  assert.equal(p.proposal, null);
  assert.equal(p.discussion.length, 1);
  assert.equal(p.lastPlanningRecovery.failures.length, 3);
  assert.equal(p.busy, false);
});
test("a rejected invented interpretation is repaired against the literal latest user reply", async (t) => {
  let f, calls = 0;
  f = fixture(t, async () => reply({ summary: "Review", spec: f.p.spec, decisions: ++calls === 1 ? [{ kind: "answer", id: "Q001", quote: "Never submitted" }] : [] }));
  const p = await f.routes["project-brainstorm"](f.args());
  assert.equal(calls, 2);
  assert.equal(p.proposal.spec.questions[0].answer, "Welcome");
  assert.equal(p.proposal.interpretations.length, 0);
});
test("cancellation during repair refuses a late valid proposal and makes no further attempt", async (t) => {
  let finish, calls = 0, started;
  const waiting = new Promise((resolve) => started = resolve);
  const f = fixture(t, async () => {
    if (++calls === 1) return { content: "broken" };
    started();
    return new Promise((resolve) => finish = resolve);
  });
  const job = f.routes["project-brainstorm"](f.args());
  await waiting;
  f.projects.cancel(f.p.id);
  finish(reply({ summary: "Too late", spec: f.p.spec }));
  await assert.rejects(job, /cancelled/);
  assert.equal(calls, 2);
  assert.equal(f.projects.view(f.p.id).proposal, null);
});
for (const [name, response] of [
  ["truncation", { content: '{"spec":{}}', finish_reason: "length" }],
  ["tool calls", { content: '{"spec":{}}', tool_calls: [{}] }],
  ["transport failure", Error("connection lost")],
]) test(name + " does not consume a schema repair retry", async (t) => {
  let calls = 0;
  const f = fixture(t, async () => { calls++; if (response instanceof Error) throw response; return response; });
  await assert.rejects(f.routes["project-brainstorm"](f.args()));
  assert.equal(calls, 1);
  assert.equal(f.projects.view(f.p.id).proposal, null);
});
test("external project changes stop repairs before stale proposals can be saved", async (t) => {
  let f, calls = 0;
  f = fixture(t, async () => {
    calls++;
    const p = f.projects.get(f.p.id);
    p.spec.objective = "Owner's newer objective";
    p.revision++;
    f.projects.write(p);
    return { content: "broken" };
  });
  await assert.rejects(f.routes["project-brainstorm"](f.args()), /Project changed/);
  assert.equal(calls, 1);
  assert.equal(f.projects.view(f.p.id).spec.objective, "Owner's newer objective");
  assert.equal(f.projects.view(f.p.id).proposal, null);
});
test("valid first proposals make only one inference call", async (t) => {
  let f, calls = 0;
  f = fixture(t, async (_chat, messages) => { calls++; assert.equal(messages.length, 2); return reply({ summary: "Review", spec: f.p.spec }); });
  const p = await f.routes["project-brainstorm"](f.args());
  assert.equal(calls, 1);
  assert.equal(p.proposal.recovery.attempts, 1);
});
test("milestone proposals use the same bounded syntax and requirement-link repairs", async (t) => {
  let calls = 0;
  const f = fixture(t, async (_chat, messages) => {
    calls++;
    if (calls === 1) return { content: "broken" };
    const d = plan();
    if (calls === 2) d.milestones[0].tasks[0].requirementIds = ["R999"];
    else assert.match(messages.at(-1).content, /Host validation rejected/);
    return reply(d);
  });
  f.projects.accept({ projectId: f.p.id, expectedRevision: f.p.revision, expectedHash: f.p.specHash });
  const p = await f.routes["project-plan-propose"](f.args());
  assert.equal(calls, 3);
  assert.equal(p.plan.acceptance, null);
  assert.deepEqual(p.plan.definition, plan());
  assert.equal(p.specHash, f.p.specHash);
});
test("an incomplete milestone response cannot be saved as an executable plan", async (t) => {
  let calls = 0;
  const f = fixture(t, async () => (++calls, { ...reply(plan()), finish_reason: "length" }));
  f.projects.accept({ projectId: f.p.id, expectedRevision: f.p.revision, expectedHash: f.p.specHash });
  await assert.rejects(f.routes["project-plan-propose"](f.args()), /incomplete/);
  assert.equal(calls, 1);
  assert.equal(f.projects.view(f.p.id).plan, undefined);
  assert.equal(f.projects.view(f.p.id).busy, false);
});
test("milestone cancellation during correction cannot save a late graph", async (t) => {
  let finish, calls = 0, started;
  const waiting = new Promise(resolve => started = resolve);
  const f = fixture(t, async () => {
    if (++calls === 1) return { content: "broken" };
    started();
    return new Promise(resolve => finish = resolve);
  });
  f.projects.accept({ projectId: f.p.id, expectedRevision: f.p.revision, expectedHash: f.p.specHash });
  const job = f.routes["project-plan-propose"](f.args());
  await waiting;
  f.projects.cancel(f.p.id);
  finish(reply(plan()));
  await assert.rejects(job, /cancelled/);
  assert.equal(calls, 2);
  assert.equal(f.projects.view(f.p.id).plan, undefined);
  assert.equal(f.projects.view(f.p.id).busy, false);
});
test("unknown-ID diagnostics enumerate real IDs without allocating or repairing them silently", () => {
  const S = require("../src/projects/spec.cjs"), previous = S.normalize({ questions: [{ text: "Existing question?", blocking: true }] });
  assert.throws(() => S.normalize({ questions: [{ text: "New question?", id: "Q999", blocking: true }] }, previous), /Existing questions IDs: \["Q001"\].*omit id entirely/);
  assert.equal(previous.questions[0].id, "Q001");
  const parsed = require("../src/projects/planner.cjs");
  assert.throws(() => parsed.parse(reply({ spec: {}, questions: [] })), /Unexpected top-level fields: questions/);
});
