"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto"),
  vm = require("node:vm");
const { parseHTML } = require("linkedom"),
  { Store } = require("../src/core.cjs"),
  { Capabilities } = require("../src/capabilities/service.cjs"),
  { Skills } = require("../src/skills/service.cjs"),
  { Recall } = require("../src/memory/recall.cjs"),
  { register } = require("../src/skills/desktop.cjs"),
  S = require("../src/skills/sources.cjs"),
  Template = require("../src/skills/template.cjs");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-skill-draft-")),
    store = new Store(root),
    registry = new Capabilities({ store }),
    chat = store.newChat("fixture", "fixture-model"),
    handlers = new Map(),
    calls = [];
  const cleanup = [];
  let source = S.snapshot(
      "https://example.org/guide",
      [
        {
          path: "article.txt",
          content: "A review procedure using approved project checks.",
        },
      ],
      "article",
      "One accessible page.",
    ),
    identity = "route-1",
    canFetch = true,
    modelCalls = 0,
    emit = () => {},
    inspect = async () => source;
  const skills = new Skills({
      registry,
      store,
      inspect: (...args) => inspect(...args),
    }),
    recall = new Recall({ store });
  const generate = async (messages) => {
    modelCalls++;
    return JSON.stringify({
      name: "review-source",
      description: "Review scoped project changes",
      instructions:
        "Read the approved source, run approved checks and report actual evidence.",
      evidence: [
        {
          path: JSON.parse(messages[1].content).source[0].path,
          reason: "Supplies a procedure.",
        },
      ],
      prerequisites: "An approved project and test recipe.",
      limitations: "Source evidence only; reuse is unverified.",
    });
  };
  const desktop = register({
    store,
    registry,
    skills,
    recall,
    handle: (name, fn) => handlers.set(name, fn),
    dialog: {},
    window: () => null,
    emit: () => emit(),
    generate,
    busy: () => false,
    canFetch: () => canFetch,
    route: () => identity,
  });
  const state = () => ({
    chats: store.state.chats,
    capabilities: registry.summary(),
    workflowSuggestions: store.state.workflowSuggestions || {},
    workflowStatus: desktop.status(),
  });
  handlers.set("recall-profiles", () => []);
  handlers.set("capability-preview", (p) => registry.preview(p));
  handlers.set("capability-activate", (p) => registry.activate(p));
  handlers.set("capability-disable", (p) => registry.disable(p));
  t.after(() => {
    for (const close of cleanup) close();
    desktop.close();
    recall.close();
    registry.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  async function call(name, payload) {
    calls.push({ name, payload });
    const fn = handlers.get(name);
    if (!fn) throw Error("Unhandled test action " + name);
    return fn(payload);
  }
  return {
    root,
    store,
    registry,
    skills,
    chat,
    desktop,
    generate,
    state,
    calls,
    call,
    cleanup: (fn) => cleanup.push(fn),
    get modelCalls() {
      return modelCalls;
    },
    set source(value) {
      source = value;
    },
    set identity(value) {
      identity = value;
    },
    set canFetch(value) {
      canFetch = value;
    },
    set inspect(value) {
      inspect = value;
    },
    set emit(value) {
      emit = value;
    },
  };
}

function renderer(f, { chatId = f.chat.id } = {}) {
  const { document, window } = parseHTML(
    '<html><body><form id="composer"></form></body></html>',
  );
  window.inferint = { remote: false };
  window.HTMLElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new window.Event("close"));
  };
  const select = Object.getPrototypeOf(document.createElement("select"));
  Object.defineProperty(select, "value", {
    configurable: true,
    get() {
      return (
        [...this.querySelectorAll("option")].find((o) => o.selected)?.value ||
        this.querySelector("option")?.value ||
        ""
      );
    },
    set(value) {
      for (const o of this.querySelectorAll("option"))
        o.selected = o.value === value;
    },
  });
  vm.runInNewContext(
    fs.readFileSync(require.resolve("../src/renderer/workflows.js"), "utf8"),
    { document, window },
  );
  const o = {
    chatId,
    state: f.state(),
    call: f.call,
    notice: (text) => {
      throw Error(text);
    },
    refresh: async () => {
      o.state = f.state();
      window.InferintWorkflows.render(o);
      return o.state;
    },
  };
  f.emit = () => {
    o.state = f.state();
    window.InferintWorkflows.render(o);
  };
  window.InferintWorkflows.render(o);
  const button = (label, within = document) => {
    const value = [...within.querySelectorAll("button")].find(
      (b) => b.textContent === label,
    );
    assert(value, "Missing button " + label);
    return value;
  };
  const input = (label, within = document) => {
    const value = [...within.querySelectorAll("[aria-label]")].find(
      (node) => node.getAttribute("aria-label") === label,
    );
    assert(value, "Missing field " + label);
    return value;
  };
  return {
    document,
    window,
    o,
    button,
    input,
    open: () => document.getElementById("workflows-open").onclick(),
    review: () => document.querySelector("[data-workflow-review]"),
  };
}

test("template and URL drafts use one format, registry, source list and inactive review state", async (t) => {
  const f = fixture(t),
    manual = await f.call("skills-template");
  assert.equal(manual.status, "draft");
  for (const heading of [
    "When to use",
    "Prerequisites",
    "Procedure",
    "Verification",
    "Stop conditions",
    "Sources and limitations",
  ])
    assert.match(manual.manifest.instructions, new RegExp("## " + heading));
  const imported = await f.call("skills-draft-url", {
    url: "https://example.org/guide",
    purpose: "Review source",
  });
  assert.equal(imported.status, "draft");
  assert.match(imported.manifest.instructions, /## Procedure/);
  assert.equal(f.modelCalls, 1);
  assert.deepEqual(
    f.skills.list().map((row) => row.sourceKind),
    ["template", "article"],
  );
  assert.equal(f.registry.tools().length, 0);
});

test("partial and multi-skill sources require explicit source review before generation", async (t) => {
  const f = fixture(t);
  f.source = {
    ...S.snapshot(
      "https://github.com/acme/skills/tree/" + "a".repeat(40),
      [{ path: "SKILL.md", content: "Source skill." }],
      "repository",
      "Partial repository coverage.",
    ),
    crawl: {
      partial: true,
      directories: 1,
      files: 1,
      bytes: 12,
      skillPaths: ["a/SKILL.md", "b/SKILL.md"],
      links: [],
    },
  };
  const inspected = await f.call("skills-draft-url", {
    url: "https://github.com/acme/skills",
  });
  assert.equal(inspected.needsSourceReview, true);
  assert.equal(inspected.manifest, null);
  assert.equal(f.modelCalls, 0);
  await assert.rejects(
    f.skills.build({ id: inspected.id, purpose: "Review" }, f.generate),
    /partial/,
  );
  await assert.rejects(
    f.skills.build(
      { id: inspected.id, purpose: "Review", allowPartial: true },
      f.generate,
    ),
    /Several skills/,
  );
  const built = await f.skills.build(
    {
      id: inspected.id,
      purpose: "Review",
      allowPartial: true,
      allowMultiple: true,
    },
    f.generate,
  );
  assert.equal(built.status, "draft");
  assert.equal(f.modelCalls, 1);
});

test("late source results cannot create a skill after network access or model routing changes", async (t) => {
  const f = fixture(t);
  f.inspect = async () => {
    f.canFetch = false;
    return S.snapshot(
      "https://example.org/a",
      [{ path: "article.txt", content: "Source." }],
      "article",
      "One page.",
    );
  };
  await assert.rejects(
    f.call("skills-draft-url", { url: "https://example.org/a" }),
    /revoked/,
  );
  assert.equal(f.skills.list().length, 0);
  f.canFetch = true;
  f.inspect = async () => {
    f.identity = "new-route";
    return S.snapshot(
      "https://example.org/a",
      [{ path: "article.txt", content: "Source." }],
      "article",
      "One page.",
    );
  };
  await assert.rejects(
    f.call("skills-inspect", { url: "https://example.org/a" }),
    /Primary model changed/,
  );
  assert.equal(f.skills.list().length, 0);
});

test("source refocusing and draft edits reject stale version bindings", async (t) => {
  const f = fixture(t),
    draft = f.skills.createTemplate(),
    next = f.skills.save({
      id: draft.id,
      expectedVersion: draft.version,
      manifest: { ...draft.manifest, name: "updated" },
    });
  assert.throws(
    () =>
      f.skills.save({
        id: draft.id,
        expectedVersion: draft.version,
        manifest: draft.manifest,
      }),
    /changed/,
  );
  await assert.rejects(
    f.skills.inspectSource({
      id: draft.id,
      expectedVersion: draft.version,
      url: "https://example.org/a",
    }),
    /changed/,
  );
  const focused = await f.skills.inspectSource({
    id: draft.id,
    expectedVersion: next.version,
    url: "https://example.org/a",
  });
  assert.equal(focused.id, draft.id);
  assert.equal(focused.manifest, null);
  assert.equal(f.skills.list().length, 1);
  assert.equal(f.registry.tools().length, 0);
});

test("the modular learning service hands reviewed procedures into the same skills registry", (t) => {
  const f = fixture(t),
    { RuntimeStore } = require("../src/runtime/store.cjs"),
    L = require("../src/learning/index.cjs");
  const runtime = new RuntimeStore({
    root: path.join(f.root, "protected-learning"),
    assetKey: "b".repeat(64),
  });
  f.cleanup(() => runtime.close());
  runtime.transaction(() => L.SqliteLearningRepository.install(runtime.db));
  const repository = new L.SqliteLearningRepository({
      db: runtime.db,
      transaction: runtime.transaction.bind(runtime),
      seal: (value, key) => runtime.queue.seal(value, "learning:" + key),
      open: (value, key) => runtime.queue.open(value, "learning:" + key),
    }),
    scope = { ownerId: "local-owner", projectId: "project-a" },
    hash = crypto
      .createHash("sha256")
      .update("Verified procedure.")
      .digest("hex"),
    ref = { id: "verified-task", revision: 1, hash };
  const learning = new L.LearningService({
    repository,
    authorize: () => true,
    sources: {
      resolve: () => ({
        ...ref,
        ...scope,
        kind: "verified-task",
        eligible: true,
        verified: true,
      }),
    },
    scan: () => true,
  });
  const proposal = learning.propose(
    {
      kind: "procedure",
      key: "review-source",
      text: "Use approved source checks and verify their actual outcome.",
      source: ref,
      scope,
    },
    scope,
  ).entry;
  const pending = f.skills.importLearningDraft(
    learning,
    { id: proposal.id, expectedRevision: proposal.revision },
    scope,
  );
  assert.equal(pending.status, "draft");
  assert.equal(f.skills.list()[0].lessonStatus, "proposed");
  assert.equal(
    f.skills.importLearningDraft(
      learning,
      { id: proposal.id, expectedRevision: proposal.revision },
      scope,
    ).id,
    pending.id,
  );
  assert.equal(f.skills.list().length, 1);
  const accepted = learning.accept(
    { id: proposal.id, expectedRevision: proposal.revision },
    scope,
  );
  const draft = f.skills.importLearningDraft(
    learning,
    { id: accepted.id, expectedRevision: accepted.revision },
    scope,
  );
  assert.equal(draft.status, "draft");
  assert.equal(draft.id, pending.id);
  assert.equal(f.skills.list().length, 1);
  assert.equal(draft.source.lesson.id, accepted.id);
  assert.equal(f.skills.list()[0].sourceKind, "learned-procedure");
  assert.match(draft.manifest.instructions, /## Procedure/);
  assert.equal(f.registry.tools().length, 0);
});

test("verified-work suggestions appear as normal skills with source provenance", async (t) => {
  const f = fixture(t);
  f.chat.taskRecord = {
    id: crypto.randomUUID(),
    objective: "Review source",
    status: "complete",
    criteria: [
      {
        id: "check",
        verified: true,
        evidence: { source: "command", workspaceHash: "a".repeat(64) },
      },
    ],
  };
  await f.call("workflow-learning", { chatId: f.chat.id, enabled: true });
  await f.desktop.completed(f.chat.id);
  assert.equal(f.skills.list().length, 1);
  assert.equal(f.skills.list()[0].sourceKind, "verified-task");
  assert.equal(f.registry.tools().length, 0);
  const r = renderer(f);
  await r.open();
  assert.equal(
    r.document.querySelectorAll("[data-skills-list] article").length,
    1,
  );
  assert.match(
    r.document.querySelector("[data-skills-list]").textContent,
    /System · verified work/,
  );
  assert.doesNotMatch(
    r.document.querySelector("[data-skills-list]").textContent,
    /No skills yet/,
  );
});

test("skills page creates a template, edits it, and activates only through separate review", async (t) => {
  const f = fixture(t),
    r = renderer(f);
  await r.open();
  await r.button("Draft new skill").onclick();
  await r.button("Draft from template").onclick();
  const review = r.review();
  assert(review);
  assert.match(r.input("Skill instructions", review).value, /## Verification/);
  assert.equal(f.registry.tools().length, 0);
  r.input("Skill name", review).value = "my-reviewed-skill";
  r.input("Skill instructions", review).value = Template.instructions({
    description: "Review source.",
    procedure: "Inspect approved source and report actual checks.",
  });
  await r.button("Save edited draft and scan", review).onclick();
  assert.equal(f.registry.tools().length, 0);
  assert.equal(
    f.calls.find((c) => c.name === "skills-save").payload.expectedVersion,
    2,
  );
  await r.button("Review and activate this version", review).onclick();
  assert(f.registry.tools().length > 0);
  assert(
    f.calls.some((c) => c.name === "capability-preview") &&
      f.calls.some((c) => c.name === "capability-activate"),
  );
});

test("draft from URL fetches, generates and opens the same populated template editor", async (t) => {
  const f = fixture(t),
    r = renderer(f);
  await r.open();
  await r.button("Draft new skill").onclick();
  await r.button("Draft from URL").onclick();
  r.input("Skill, repository or article URL").value =
    "https://example.org/guide";
  r.input("What should the skill help you do?").value = "Review source";
  await r.button("Fetch and draft skill").onclick();
  assert.match(r.input("Skill instructions", r.review()).value, /## Procedure/);
  assert.equal(f.modelCalls, 1);
  assert.equal(f.registry.tools().length, 0);
  assert.match(
    r.document.querySelector("[data-skills-list]").textContent,
    /URL · article/,
  );
});

test("partial source checkbox is explicit in the shared review editor", async (t) => {
  const f = fixture(t),
    r = renderer(f);
  f.source = {
    ...S.snapshot(
      "https://example.org/partial",
      [{ path: "article.txt", content: "Partial source." }],
      "repository",
      "Partial source coverage.",
    ),
    crawl: {
      partial: true,
      directories: 2,
      files: 1,
      bytes: 15,
      skillPaths: [],
      links: [],
    },
  };
  await r.open();
  await r.button("Draft new skill").onclick();
  await r.button("Draft from URL").onclick();
  r.input("Skill, repository or article URL").value =
    "https://example.org/partial";
  await r.button("Fetch and draft skill").onclick();
  assert.equal(
    r.input("Use only the inspected subset", r.review()).checked,
    undefined,
  );
  await r.button("Draft into skill template", r.review()).onclick();
  assert.equal(f.modelCalls, 0);
  assert.match(
    r.review().querySelector('[role="status"]').textContent,
    /partial/,
  );
  r.input("Use only the inspected subset", r.review()).checked = true;
  await r.button("Draft into skill template", r.review()).onclick();
  assert.equal(f.modelCalls, 1);
  assert.match(
    r.input("Skill instructions", r.review()).value,
    /## Verification/,
  );
});

test("skill management is available without a conversation and conversation-only actions are disabled", async (t) => {
  const f = fixture(t),
    r = renderer(f, { chatId: null });
  await r.open();
  assert.equal(r.document.getElementById("workflows-open").disabled, false);
  assert.equal(
    r.button("Suggest a workflow from the verified coding task").disabled,
    true,
  );
  await r.button("Draft new skill").onclick();
  await r.button("Draft from template").onclick();
  assert.equal(
    r.button("Use this workflow in the current conversation", r.review())
      .disabled,
    true,
  );
  assert.equal(f.skills.list().length, 1);
});

test("standalone public SKILL.md URLs retain their importable source format", async () => {
  const result = await S.remote("https://example.org/SKILL.md", {
    request: async () => ({
      url: "https://example.org/SKILL.md",
      status: 200,
      headers: { "content-type": "text/plain" },
      bytes: Buffer.from(
        "---\nname: example\ndescription: Example skill\n---\nUse approved checks.",
      ),
    }),
  });
  assert.equal(result.files[0].path, "SKILL.md");
  assert.equal(S.parseSkill(result).name, "example");
});

test("oversized articles are rejected instead of silently clipped before drafting", async () => {
  await assert.rejects(
    S.remote("https://example.org/long-guide", {
      request: async () => ({
        url: "https://example.org/long-guide",
        status: 200,
        headers: { "content-type": "text/plain" },
        bytes: Buffer.from("A useful source sentence. ".repeat(6000)),
      }),
    }),
    /source text budget/,
  );
});
