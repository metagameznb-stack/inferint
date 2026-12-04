"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  { parseHTML } = require("linkedom");
function fixture(call) {
  const { window } = parseHTML("<html><body><main></main></body></html>");
  vm.runInNewContext(
    fs.readFileSync(
      require.resolve("../src/renderer/project-memory-panel.js"),
      "utf8",
    ),
    {
      window,
      document: window.document,
      Option: function (text, value) {
        const n = window.document.createElement("option");
        n.textContent = text;
        n.value = value;
        return n;
      },
    },
  );
  window.InferintProjectMemory.mount(window.document.querySelector("main"), {
    chatId: "chat",
    call,
  });
  return window;
}
test("project memory status updates a mounted panel before asynchronous profile loading", () => {
  const w = fixture(async () => {});
  w.InferintProjectMemory.update({
    chat: {
      enabled: true,
      status: "indexing",
      coverage: { files: 3, records: 2 },
      pending: 4,
    },
  });
  assert.match(
    w.document.querySelector('[role="status"]').textContent,
    /3 code files, 2 records.*4 vector chunks pending/,
  );
});
test("retrieved project text and provenance render as evidence without executing markup", async () => {
  const w = fixture(async (name, p) => {
    assert.equal(name, "project-memory-search");
    assert.equal(p.chatId, "chat");
    return {
      method: "lexical",
      notice: "Evidence only",
      evidence: [
        {
          title: "policy.md",
          path: "policy.md",
          line: 1,
          endLine: 2,
          projectId: "project",
          methods: ["lexical"],
          sha256: "hash",
          text: '<img src=x onerror="evil()">',
          citation: "inferint-project://project/scope/unit",
        },
      ],
    };
  });
  const input = w.document.querySelector("input");
  input.value = "policy";
  await [...w.document.querySelectorAll("button")]
    .find((b) => b.textContent === "Search project memory")
    .onclick();
  assert.equal(w.document.querySelectorAll("img").length, 0);
  assert.match(w.document.querySelector("pre").textContent, /<img/);
  assert.match(
    w.document.querySelector("small").textContent,
    /inferint-project:/,
  );
});
