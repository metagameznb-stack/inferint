"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  { parseHTML } = require("linkedom");
function fixture() {
  const { window } = parseHTML("<html><body><main></main></body></html>"),
    calls = [];
  const selections = new WeakMap();
  Object.defineProperty(window.HTMLSelectElement.prototype, "value", {
    configurable: true,
    get() {
      return selections.get(this) ?? this.querySelector("option")?.value ?? "";
    },
    set(v) {
      selections.set(this, String(v));
    },
  });
  const check = {
    id: "C001",
    name: "<img src=x onerror=bad()>",
    kind: "smoke",
    method: "http",
    command: "smoke",
    requirementIds: ["R001"],
    taskIds: [],
    milestoneId: null,
    reviewer: "",
    demonstration: "Launch a real workflow",
    http: { port: 8085, path: "/", status: 200, contains: "READY" },
    state: "waived",
    reason: "Owner exception",
    waiver: { note: "Reviewed explicit exception" },
    receipt: { stdout: "<script>bad()</script>" },
  };
  const project = {
    id: "project",
    revision: 2,
    spec: {
      requirements: [
        { id: "R001", when: "opening", expected: "works", method: "automated" },
      ],
    },
    plan: null,
  };
  const api = async (name, p) => {
    calls.push({ name, p });
    if (name === "bootstrap")
      return {
        chats: [
          {
            id: "chat",
            projectId: "project",
            taskRecord: { id: "task", criteria: [] },
          },
        ],
        taskWorkspaces: {
          task: {
            commands: [
              { name: "smoke", executable: "node.exe", args: ["app.cjs"] },
            ],
            verifications: [],
          },
        },
      };
    if (name === "project-read") return project;
    if (name === "project-evidence-view")
      return {
        projectId: "project",
        revision: 1,
        required: true,
        checks: [check],
        requirements: [
          {
            id: "R001",
            criterion: "<unsafe>",
            state: "waived",
            checkIds: ["C001"],
          },
        ],
        baselines: [],
        plan: { definition: { checks: [check] } },
        source: { hash: "hash", platform: { os: "win32", arch: "x64" } },
        notice: "Only observed evidence or an explicit waiver counts",
      };
    if (name === "project-evidence-configure") return { configured: true };
    throw Error("Unexpected " + name);
  };
  vm.runInNewContext(
    fs.readFileSync(
      require.resolve("../src/renderer/project-checks-panel.js"),
      "utf8",
    ),
    {
      window,
      document: window.document,
      Option: function (text, value) {
        const o = window.document.createElement("option");
        o.textContent = text;
        o.value = value;
        return o;
      },
    },
  );
  let refreshed = false;
  window.InferintProjectChecks.mount(window.document.querySelector("main"), {
    chatId: "chat",
    call: api,
    refreshParent: async () => {
      refreshed = true;
    },
  });
  return {
    window,
    calls,
    get refreshed() {
      return refreshed;
    },
    panel: window.document.querySelector(".project-checks-panel"),
  };
}
test("project evidence renders waived states and hostile diagnostic text without claiming a test pass or executing markup", async () => {
  const f = fixture();
  await f.panel.refreshEvidence();
  assert.equal(f.window.document.querySelectorAll("img,script").length, 0);
  assert.match(f.panel.textContent, /C001.*waived/);
  assert.match(f.panel.querySelector("pre").textContent, /<script>/);
  f.window.InferintProjectChecks.update({ project: { busy: true } });
  assert.match(
    f.panel.querySelector("[role=status]").textContent,
    /Running approved/,
  );
});
test("check-plan editor submits actual method, requirement links and HTTP workflow assertions for native review", async () => {
  const f = fixture();
  await f.panel.refreshEvidence();
  await [...f.panel.querySelectorAll("button")]
    .find((b) => b.textContent === "Review check plan")
    .onclick();
  const call = f.calls.find((c) => c.name === "project-evidence-configure");
  assert.ok(call);
  assert.equal(call.p.chatId, "chat");
  assert.equal(call.p.definition.checks[0].method, "http");
  assert.deepEqual([...call.p.definition.checks[0].requirementIds], ["R001"]);
  assert.equal(call.p.definition.checks[0].http.contains, "READY");
  assert.equal(f.refreshed, true);
});
