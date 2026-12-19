"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { parseHTML } = require("linkedom");
const { planTurn } = require("../src/chat/turn-plan.cjs");
const { collect, mount } = require("../src/renderer/chat-activity.js");
const { ContextService } = require("../src/context/service.cjs");
const List = require("../src/renderer/message-list.js");
const tool = (name) => ({ type: "function", function: { name } });
function plan(options = {}) {
  const {
    text = "Write a poem",
    active = false,
    toolMode = "auto",
    turns = 1,
    explicit,
    flexible = true,
    size = 1000,
  } = options;
  return planTurn({
    context: {
      connection: {
        model: "m",
        context: 4096,
        models: [{ id: "m", metadata: { n_ctx_train: 8192 } }],
      },
      generation: { max_tokens: explicit },
      tools: [
        "cap_web_search",
        "cap_memory_search",
        "cap_answer_check",
        "cap_conversation_search",
        "other",
      ].map(tool),
      plainChatSystem: "Owner instructions",
      compression: { enabled: true, threshold: 0.75, toolMode },
    },
    text,
    system: "Owner instructions plus grounding",
    history: [{ role: "user", content: text }],
    active,
    turns,
    flexible,
    measure: async (messages, tools) => {
      assert.equal(messages.at(-1).content, text);
      assert.match(messages[0].content, /Owner instructions/);
      return {
        tokens: size + tools.length * 700,
        estimated: true,
        source: "fixture",
      };
    },
  });
}
test("draft and dispatch prefer fitting tools, keep explicit budgets and protect required checks", async () => {
  const text = await plan();
  assert.equal(text.report.mode, "text");
  assert.equal(text.reply, 1024);
  const web = await plan({ text: "Search the web" });
  assert.deepEqual(
    web.tools.map((t) => t.function.name),
    ["cap_web_search"],
  );
  const factual = await plan({ active: true, text: "What happened?" });
  assert(factual.tools.some((t) => t.function.name === "cap_answer_check"));
  assert(factual.tools.some((t) => t.function.name === "cap_memory_search"));
  assert(
    factual.tools.some((t) => t.function.name === "cap_conversation_search"),
  );
  for (const opts of [
    { toolMode: "all" },
    { flexible: false },
    { text: "Open the file" },
  ]) {
    const { report } = await plan(opts);
    assert.equal(report.selected, 5);
    assert(!report.fits);
    assert.equal(report.suggested, 6144);
  }
  const automatic = await plan({ size: 3600 });
  assert.equal(automatic.reply, 488);
  const fixed = await plan({ size: 3600, explicit: 1024 });
  assert.equal(fixed.reply, 1024);
  assert(!fixed.report.fits);
  const long = await plan({ size: 3600, turns: 3 });
  assert(long.report.compress);
});
test("activity is collapsed and chat-scoped, with redacted calls and no visible tool payloads", () => {
  const { document } = parseHTML(
    '<details id="log"></details><div id="chat"></div>',
  );
  const root = document.querySelector("details"),
    show = mount(root),
    container = document.getElementById("chat");
  const messages = [
    { id: "q", role: "user", content: "Question" },
    {
      id: "call",
      role: "assistant",
      tool_calls: [
        {
          id: "abc",
          function: { name: "cap_web_search", arguments: "private args" },
        },
      ],
    },
    {
      id: "tool",
      role: "tool",
      tool_call_id: "abc",
      content: "private result",
      toolTrace: { elapsedMs: 17 },
    },
    {
      id: "a",
      role: "assistant",
      content: "Answer",
      reasoning: "private trace",
      usage: { total_tokens: 100 },
    },
  ];
  const chat = { id: "first", messages };
  show(chat);
  assert(!root.open);
  assert(!root.querySelector("li"));
  root.open = true;
  root.ontoggle();
  assert.match(root.textContent, /cap_web_search/);
  assert.match(root.textContent, /17 ms/);
  assert.doesNotMatch(root.textContent, /private/);
  const list = List({
    container,
    welcome: document.createElement("p"),
    build: (m) => {
      const n = document.createElement("article");
      n.textContent = m.content;
      return n;
    },
  });
  list.render(chat);
  assert.equal(container.textContent, "QuestionAnswer");
  assert.equal(messages.length, 4);
  assert.match(
    collect([{ role: "tool", content: '{"error":"private"}' }])[0].detail,
    /Failed/,
  );
  show({ id: "second", messages: [] });
  assert(!root.open && root.hidden);
  assert.doesNotMatch(root.textContent, /web_search/);
});
test("remote draft estimation never sends unsent text to the provider", async () => {
  let calls = 0;
  const service = new ContextService({
    request: async () => {
      calls++;
      throw Error("unexpected");
    },
  });
  for (const kind of ["llama.cpp", "ollama"]) {
    const c = {
      base: "https://example.org",
      kind,
      model: "m",
      models: [{ id: "m" }],
      native: {
        tags: { models: [{ name: "m", digest: "d" }] },
        shows: {
          m: {
            model_info: {
              "tokenizer.ggml.pre": "qwen2",
              "tokenizer.ggml.model": "gpt2",
            },
          },
        },
      },
    };
    assert(
      (
        await service.measure(c, [{ role: "user", content: "not sent" }], [], {
          allowRemote: false,
        })
      ).estimated,
    );
  }
  assert.equal(calls, 0);
});
