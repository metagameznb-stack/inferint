"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto");
const { Store } = require("../src/core.cjs"),
  { TaskService } = require("../src/tasks/service.cjs"),
  { PromptRouter } = require("../src/tasks/prompt-router.cjs"),
  { ProjectSpecs } = require("../src/projects/service.cjs"),
  S = require("../src/projects/spec.cjs"),
  P = require("../src/projects/planner.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-project-spec-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root),
    chat = store.newChat("connection", "model"),
    tasks = new TaskService({ store });
  let busy = false;
  const projects = new ProjectSpecs({ store, busy: () => busy }),
    p = projects.create({
      chatId: chat.id,
      name: "Demo",
      idea: "Add a welcome message",
    });
  return { root, store, chat, tasks, projects, p, setBusy: (v) => (busy = v) };
}
function spec() {
  return {
    title: "Welcome",
    objective: "Add a welcome message",
    audience: "Desktop users",
    workflow: "Open the app",
    scope: "Only the welcome component",
    exclusions: "No server changes",
    constraints: "Preserve existing chats",
    environment: "Windows x64",
    requirements: [
      {
        when: "the app opens",
        expected: "the welcome message is visible",
        method: "automated",
        check: "welcome component test",
        reviewer: "",
      },
    ],
    questions: [],
    assumptions: [],
  };
}
function save(f, s = spec()) {
  const p = f.projects.view(f.p.id);
  return f.projects.save({
    projectId: p.id,
    expectedRevision: p.revision,
    spec: s,
  });
}
function accept(f) {
  const p = f.projects.view(f.p.id);
  return f.projects.accept({
    projectId: p.id,
    expectedRevision: p.revision,
    expectedHash: p.specHash,
  });
}
test("project inputs and readiness questions survive restart without executing code", (t) => {
  const f = fixture(t);
  assert.equal(f.p.readiness.ready, false);
  assert.equal(f.p.readiness.questions.length, 3);
  assert.throws(() => accept(f), /Define done/);
  const store = new Store(f.root),
    fresh = new ProjectSpecs({ store });
  assert.equal(store.state.chats[0].projectId, f.p.id);
  assert.equal(fresh.view(f.p.id).inputs[0].text, "Add a welcome message");
  assert.equal(f.chat.taskRecord, undefined);
});
test("criteria require observable inputs, results, checks and a manual reviewer", (t) => {
  const f = fixture(t),
    s = spec();
  s.requirements[0] = {
    when: "",
    expected: "works",
    method: "manual",
    check: "test it",
    reviewer: "",
  };
  const p = save(f, s);
  assert.equal(p.readiness.ready, false);
  assert.ok(p.readiness.gaps.length >= 4);
  assert.throws(() => accept(f), /Define done/);
});
test("spec acceptance is revision/hash bound and every edit creates a new draft", (t) => {
  const f = fixture(t);
  let p = save(f);
  assert.equal(p.readiness.ready, true);
  assert.throws(
    () =>
      f.projects.accept({
        projectId: p.id,
        expectedRevision: p.revision,
        expectedHash: "stale",
      }),
    /changed/,
  );
  p = accept(f);
  assert.equal(p.status, "accepted");
  const old = p;
  p = save(f, { ...p.spec, constraints: "Keep the original title" });
  assert.equal(p.status, "draft");
  assert.ok(p.history.some((h) => h.acceptance?.hash === old.specHash));
  assert.throws(
    () =>
      f.projects.save({
        projectId: p.id,
        expectedRevision: old.revision,
        spec: p.spec,
      }),
    /changed/,
  );
});
test("blocking questions and unaccepted assumptions stay unresolved until user answers", (t) => {
  const f = fixture(t),
    s = spec();
  s.questions = [
    { text: "Which title?", blocking: true, suggested: "Welcome", answer: "" },
  ];
  s.assumptions = [{ text: "Offline use", accepted: false }];
  let p = save(f, s);
  assert.equal(p.readiness.gaps.length, 2);
  const answered = {
    ...p.spec,
    questions: p.spec.questions.map((q) => ({ ...q, answer: "Welcome" })),
    assumptions: p.spec.assumptions.map((a) => ({ ...a, accepted: true })),
  };
  p = save(f, answered);
  assert.equal(p.readiness.ready, true);
  assert.equal(accept(f).status, "accepted");
});
test("model proposals cannot accept assumptions, answer questions or accept the spec", async (t) => {
  const f = fixture(t),
    s = spec();
  s.questions = [
    { text: "Which title?", blocking: true, suggested: "Welcome", answer: "" },
  ];
  s.assumptions = [{ text: "Offline use", accepted: false }];
  let p = save(f, s);
  await f.projects.brainstorm(
    { projectId: p.id, expectedRevision: p.revision, text: "Suggest a draft" },
    async () => ({
      summary: "Proposed",
      spec: {
        ...p.spec,
        questions: p.spec.questions.map((q) => ({ ...q, answer: "invented" })),
        assumptions: p.spec.assumptions.map((a) => ({ ...a, accepted: true })),
      },
    }),
  );
  p = f.projects.view(p.id);
  assert.equal(p.status, "draft");
  assert.equal(p.spec.questions[0].answer, "");
  assert.equal(p.proposal.spec.questions[0].answer, "");
  assert.equal(p.proposal.spec.assumptions[0].accepted, false);
  p = f.projects.apply({ projectId: p.id, expectedRevision: p.revision });
  assert.equal(p.status, "draft");
  assert.equal(p.readiness.ready, false);
});
test("new requirements in a proposal apply successfully and removed IDs are never recycled", async (t) => {
  const f = fixture(t);
  let p = save(f);
  await f.projects.brainstorm(
    {
      projectId: p.id,
      expectedRevision: p.revision,
      text: "Add restart coverage",
    },
    async () => ({
      summary: "Proposed restart check",
      spec: {
        ...p.spec,
        requirements: [
          ...p.spec.requirements,
          {
            when: "reopening",
            expected: "the message remains",
            method: "automated",
            check: "restart test",
            reviewer: "",
          },
        ],
      },
    }),
  );
  p = f.projects.view(p.id);
  p = f.projects.apply({ projectId: p.id, expectedRevision: p.revision });
  assert.deepEqual(
    p.spec.requirements.map((r) => r.id),
    ["R001", "R002"],
  );
  p = save(f, { ...p.spec, requirements: [p.spec.requirements[0]] });
  p = save(f, {
    ...p.spec,
    requirements: [
      ...p.spec.requirements,
      {
        when: "closing",
        expected: "no error",
        method: "automated",
        check: "close test",
        reviewer: "",
      },
    ],
  });
  assert.equal(p.spec.requirements[1].id, "R003");
});
test("confirmed answers survive unchanged model questions and changed questions require review", async (t) => {
  const f = fixture(t),
    s = spec();
  s.questions = [
    {
      text: "Which title?",
      blocking: true,
      suggested: "Welcome",
      answer: "Welcome",
    },
  ];
  let p = save(f, s);
  await f.projects.brainstorm(
    { projectId: p.id, expectedRevision: p.revision, text: "Review" },
    async () => ({
      summary: "Review",
      spec: {
        ...p.spec,
        questions: p.spec.questions.map((q) => ({
          ...q,
          answer: "model answer",
        })),
      },
    }),
  );
  p = f.projects.view(p.id);
  assert.equal(p.proposal.spec.questions[0].answer, "Welcome");
  p = f.projects.apply({ projectId: p.id, expectedRevision: p.revision });
  await f.projects.brainstorm(
    { projectId: p.id, expectedRevision: p.revision, text: "Review changes" },
    async () => ({
      summary: "Review",
      spec: {
        ...p.spec,
        questions: p.spec.questions.map((q) => ({
          ...q,
          text: "Which color?",
          answer: "blue",
        })),
      },
    }),
  );
  assert.equal(f.projects.view(p.id).proposal.spec.questions[0].answer, "");
});
test("cancellation retains the user note and rejects late model proposals", async (t) => {
  const f = fixture(t);
  let finish;
  const done = f.projects.brainstorm(
    { projectId: f.p.id, expectedRevision: f.p.revision, text: "Think first" },
    () => new Promise((r) => (finish = r)),
  );
  assert.equal(f.projects.view(f.p.id).busy, true);
  assert.throws(() => save(f), /Stop/);
  f.projects.cancel(f.p.id);
  finish({ summary: "late", spec: spec() });
  await assert.rejects(done, /cancelled/);
  const p = f.projects.view(f.p.id);
  assert.equal(p.proposal, null);
  assert.equal(p.discussion[0].text, "Think first");
  assert.equal(p.busy, false);
});
test("project task authority uses accepted scope and cannot survive an unaccepted edit", (t) => {
  const f = fixture(t);
  save(f);
  let p = accept(f);
  f.projects.makeTask(
    { chatId: f.chat.id, expectedRevision: p.revision },
    f.tasks,
  );
  assert.doesNotThrow(() => f.projects.assertExecution(f.chat.id));
  assert.match(f.chat.taskRecord.criteria[0].label, /R001/);
  const old = f.chat.taskRecord.id;
  p = save(f, { ...p.spec, objective: "Add a revised welcome message" });
  assert.throws(() => f.projects.assertExecution(f.chat.id), /specification/);
  p = accept(f);
  f.projects.makeTask(
    { chatId: f.chat.id, expectedRevision: p.revision },
    f.tasks,
  );
  assert.notEqual(f.chat.taskRecord.id, old);
  assert.equal(f.chat.taskHistory[0].id, old);
  assert.equal(f.store.state.taskWorkspaces?.[f.chat.taskRecord.id], undefined);
});
test("active runs block changes and modified task criteria or imported bindings cannot bypass the gate", (t) => {
  const f = fixture(t);
  save(f);
  let p = accept(f);
  f.projects.makeTask(
    { chatId: f.chat.id, expectedRevision: p.revision },
    f.tasks,
  );
  f.setBusy(true);
  assert.throws(() => save(f), /Stop/);
  f.setBusy(false);
  f.chat.taskRecord.criteria[0].label = "Changed objective";
  assert.throws(() => f.projects.assertExecution(f.chat.id), /specification/);
  const imported = { ...structuredClone(f.chat), id: crypto.randomUUID() };
  f.store.state.chats.push(imported);
  assert.throws(() => f.projects.assertExecution(imported.id), /specification/);
});
test("history restores as a new unaccepted revision rather than reviving prior approval", (t) => {
  const f = fixture(t);
  let p = save(f);
  p = accept(f);
  const old = p.specRevision;
  p = save(f, { ...p.spec, objective: "Different objective" });
  p = f.projects.restore({
    projectId: p.id,
    expectedRevision: p.revision,
    specRevision: old,
  });
  assert.equal(p.spec.objective, "Add a welcome message");
  assert.equal(p.status, "draft");
  assert.ok(p.specRevision > old);
});
test("new project planning gates prompt consumption and legacy tasks keep their workflow", (t) => {
  const f = fixture(t),
    router = new PromptRouter({
      store: f.store,
      tasks: f.tasks,
      projects: f.projects,
    });
  const r = router.stage({
    chatId: f.chat.id,
    text: "Implement app.js",
    mode: "coding",
  });
  assert.equal(r.step, "spec");
  assert.throws(
    () => router.consume({ chatId: f.chat.id, requestId: r.requestId }),
    /project questions/,
  );
  const c = f.store.newChat("connection", "model");
  f.tasks.create({
    chatId: c.id,
    objective: "Legacy coding",
    criteria: ["Check passes"],
    plan: ["Inspect"],
  });
  assert.equal(f.projects.readiness(c.id), null);
});
test("malformed records and linked storage are unavailable rather than granting coding", (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.projects.file(f.p.id), "{}");
  assert.equal(f.projects.summary()[0].status, "unavailable");
  assert.throws(() => f.projects.assertExecution(f.chat.id), /recovery/);
  assert.throws(() => f.projects.get("../outside"), /Invalid/);
});
test("planning response parser rejects tool calls, incomplete and invalid proposals", () => {
  for (const result of [
    { content: "not JSON" },
    { content: '{"spec":{}}', tool_calls: [{}] },
    { content: '{"spec":{}}', finish_reason: "length" },
    { content: '{"spec":{},"accepted":true}' },
  ])
    assert.throws(() => P.parse(result));
  assert.equal(
    P.parse({ content: '```json\n{"summary":"Question","spec":{}}\n```' })
      .summary,
    "Question",
  );
  assert.equal(
    P.messages({
      inputs: [],
      spec: {},
      discussion: [],
      readiness: { questions: [] },
    }).length,
    2,
  );
});

test("confirmed decisions reach the task and placeholders do not define done", (t) => {
  const f = fixture(t),
    s = spec();
  s.questions = [
    {
      text: "Which greeting?",
      blocking: true,
      suggested: "Welcome",
      answer: "TBD",
    },
  ];
  s.assumptions = [{ text: "", accepted: true }];
  let p = save(f, s);
  assert.equal(p.readiness.ready, false);
  p = save(f, {
    ...p.spec,
    questions: p.spec.questions.map((q) => ({ ...q, answer: "Welcome" })),
    assumptions: [],
  });
  p = accept(f);
  f.projects.makeTask(
    { chatId: f.chat.id, expectedRevision: p.revision },
    f.tasks,
  );
  assert.ok(
    f.chat.taskRecord.constraints.some(
      (c) => c.includes("Q001") && c.includes("Welcome"),
    ),
  );
});

test("failed conversation saves roll back a project link without leaving an orphan record", (t) => {
  const f = fixture(t),
    c = f.store.newChat("connection", "model");
  f.store.save = () => {
    throw Error("fixture disk failure");
  };
  assert.throws(
    () =>
      f.projects.create({ chatId: c.id, name: "Other", idea: "Add a label" }),
    /disk failure/,
  );
  assert.equal(c.projectId, undefined);
  assert.equal(f.projects.summary().length, 1);
});

test("desktop planning pins the staged source selection before and after preparation", async (t) => {
  const f = fixture(t),
    c = f.store.newChat("connection", "model");
  const files = new (require("../src/chat/attachments.cjs").ChatAttachments)({
    store: f.store,
  });
  files.add(c.id, "spec.md", Buffer.from("Show a greeting"));
  const router = new PromptRouter({
    store: f.store,
    tasks: f.tasks,
    projects: f.projects,
  });
  const staged = router.stage({
    chatId: c.id,
    text: "Implement the greeting",
    mode: "coding",
    attachmentIds: c.composeAttachments,
  });
  let calls = 0,
    mode = "mismatch";
  const routes = {};
  require("../src/projects/desktop.cjs").register({
    service: f.projects,
    tasks: f.tasks,
    handle: (n, h) => (routes[n] = h),
    changed: () => {},
    prepare: async (id, request) => {
      calls++;
      if (mode === "changed") c.composeAttachments = [];
      return {
        text: "Prepared greeting",
        input:
          mode === "mismatch"
            ? { text: "wrong", attachments: [] }
            : request.input,
      };
    },
  });
  const args = {
    chatId: c.id,
    name: "Greeting project",
    requestId: staged.requestId,
  };
  await assert.rejects(
    routes["project-start"](args),
    /original planning sources/,
  );
  assert.equal(c.projectId, undefined);
  mode = "changed";
  await assert.rejects(routes["project-start"](args), /sources changed/);
  await assert.rejects(routes["project-start"](args), /sources changed/);
  assert.equal(calls, 2);
  c.composeAttachments = c.pendingCodingRequest.input.attachments.map(
    (a) => a.id,
  );
  mode = "valid";
  const p = await routes["project-start"](args);
  assert.equal(p.inputs[0].prepared, "Prepared greeting");
  assert.equal(p.inputs[0].attachments.length, 1);
});

test("natural replies supply quoted interpretations only after the user uses the draft", async (t) => {
  const f = fixture(t),
    s = spec();
  s.questions = [
    {
      text: "Which greeting?",
      blocking: true,
      suggested: "Welcome",
      answer: "",
    },
  ];
  s.assumptions = [{ text: "Offline use", accepted: false }];
  let p = save(f, s);
  const text = "Welcome. I accept offline use.";
  const decisions = [
    { kind: "answer", id: p.spec.questions[0].id, quote: "Welcome" },
    {
      kind: "assumption",
      id: p.spec.assumptions[0].id,
      quote: "I accept offline use",
    },
  ];
  await f.projects.brainstorm(
    { projectId: p.id, expectedRevision: p.revision, text },
    async () => ({ summary: "Review your answers", spec: p.spec, decisions }),
  );
  p = f.projects.view(p.id);
  assert.equal(p.spec.questions[0].answer, "");
  assert.equal(p.status, "draft");
  assert.equal(p.proposal.interpretations.length, 2);
  p = f.projects.apply({ projectId: p.id, expectedRevision: p.revision });
  assert.equal(p.spec.questions[0].answer, "Welcome");
  assert.equal(p.spec.assumptions[0].accepted, true);
  assert.equal(p.status, "draft");
  assert.equal(p.readiness.ready, true);
});

test("planning cannot invent quotations or confirm a newly rewritten question", () => {
  const before = S.normalize({
    ...spec(),
    questions: [{ text: "Which greeting?", blocking: true, answer: "" }],
  });
  const id = before.questions[0].id;
  assert.throws(
    () =>
      S.interpretations(
        structuredClone(before),
        before,
        [{ kind: "answer", id, quote: "invented" }],
        "Welcome",
      ),
    /quote/,
  );
  const changed = structuredClone(before);
  changed.questions[0].text = "Which secret?";
  assert.throws(
    () =>
      S.interpretations(
        changed,
        before,
        [{ kind: "answer", id, quote: "Welcome" }],
        "Welcome",
      ),
    /changed decision/,
  );
});
