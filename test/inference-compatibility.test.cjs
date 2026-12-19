"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  http = require("node:http");
const core = require("../src/core.cjs"),
  D = require("../src/inference/definitions.cjs"),
  T = require("../src/inference/transport.cjs"),
  R = require("../src/inference/recipes.cjs"),
  { CompatibilityService } = require("../src/inference/compatibility.cjs");
test("cached evidence is not renewed merely because research is retried", async (t) => {
  const f = await fixture(t);
  let now = Date.now();
  f.service.now = () => now;
  const first = await f.service.run({ connectionId: "target" }),
    expires = first.active.expiresAt,
    posts = f.calls.filter((c) => c.method === "POST").length;
  now += 60000;
  f.service.resolveReviewer = async () => ({});
  f.service.completeReviewer = async () => {
    throw Error("No reviewer should run while browser input is pending");
  };
  f.service.research = async () => ({ status: "needs_input", sources: [] });
  const second = await f.service.run({
    connectionId: "target",
    mode: "online",
  });
  assert.equal(second.status, "needs-input");
  assert.equal(second.active.expiresAt, expires);
  assert.equal(f.calls.filter((c) => c.method === "POST").length, posts);
});
test("an unknown API can fit the other authentication convention using the same key", async (t) => {
  const f = await fixture(t, {
    protocol: "anthropic",
    variant: "anthropic-auth",
  });
  f.connection.protocol = "openai";
  const r = await f.service.run({ connectionId: "target" });
  assert.equal(r.status, "compatible");
  assert.equal(r.attempts[0].result.status, "unauthorized");
  assert.equal(r.active.definition.protocol, "anthropic");
  assert.equal(
    f.calls.find((c) => c.route === "/v1/messages").headers["x-api-key"],
    "fixture-secret",
  );
});
async function fixture(
  t,
  { protocol = "openai", variant = "", schema = null } = {},
) {
  const calls = [];
  let version = "fixture-v1";
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (b) => (raw += b));
    req.on("end", () => {
      const b = raw ? JSON.parse(raw) : {},
        route = req.url;
      calls.push({ route, method: req.method, body: b, headers: req.headers });
      res.setHeader("Content-Type", "application/json");
      if (route === "/v1/models") {
        if (variant === "no-list") {
          res.statusCode = 404;
          return res.end("{}");
        }
        return res.end(
          JSON.stringify({
            data:
              protocol === "anthropic"
                ? [{ id: "fixture", type: "model", display_name: "Fixture" }]
                : [{ id: "fixture" }],
          }),
        );
      }
      if (route === "/openapi.json" && schema)
        return res.end(JSON.stringify(schema));
      if (route.endsWith("/count_tokens")) return res.end('{"input_tokens":7}');
      const expected =
        protocol === "anthropic" ? "/v1/messages" : "/v1/chat/completions";
      if (variant === "anthropic-auth" && route === "/v1/chat/completions") {
        res.statusCode = 401;
        return res.end("{}");
      }
      if (
        route !== expected &&
        route !== "/research/chat" &&
        route !== "/novel/chat"
      ) {
        res.statusCode = 404;
        return res.end("{}");
      }
      if (variant === "schema" && route !== "/novel/chat") {
        res.statusCode = 404;
        return res.end("{}");
      }
      const messages = b.messages || b.conversation || [],
        marker =
          /inferint_[a-f0-9]{16}/.exec(JSON.stringify(messages))?.[0] ||
          "ordinary",
        tools = b.tools,
        vision =
          JSON.stringify(messages).includes("image_url") ||
          JSON.stringify(messages).includes('"type":"image"'),
        json = JSON.stringify(messages).includes("JSON object");
      let content =
        variant === "wrong"
          ? "unrelated"
          : vision
            ? "red"
            : json
              ? JSON.stringify({ marker })
              : marker;
      if (variant === "research" && route === expected && tools) {
        res.statusCode = 400;
        return res.end("{}");
      }
      if (variant === "schema") {
        assert.ok(Array.isArray(b.conversation));
        return res.end(JSON.stringify({ result: { text: content } }));
      }
      const call = tools?.length
        ? { id: "probe-call", name: "inferint_probe", input: { marker } }
        : null;
      if (protocol === "anthropic") {
        if (!b.stream)
          return res.end(
            JSON.stringify({
              type: "message",
              stop_reason: call ? "tool_use" : "end_turn",
              content: call
                ? [{ type: "tool_use", ...call }]
                : [{ type: "text", text: content }],
              usage: { input_tokens: 9, output_tokens: 4 },
            }),
          );
        res.setHeader("Content-Type", "text/event-stream");
        const send = (v) =>
          res.write(
            "event: " + v.type + "\r\ndata: " + JSON.stringify(v) + "\r\n\r\n",
          );
        send({
          type: "message_start",
          message: { usage: { input_tokens: 9 } },
        });
        send({
          type: "content_block_start",
          index: 0,
          content_block: call
            ? { type: "tool_use", id: call.id, name: call.name, input: {} }
            : { type: "text", text: "" },
        });
        if (call) {
          send({
            type: "content_block_delta",
            index: 0,
            delta: { type: "input_json_delta", partial_json: '{"marker":' },
          });
          send({
            type: "content_block_delta",
            index: 0,
            delta: {
              type: "input_json_delta",
              partial_json: JSON.stringify(marker) + "}",
            },
          });
        } else {
          send({
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: content.slice(0, 4) },
          });
          send({
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: content.slice(4) },
          });
        }
        send({
          type: "message_delta",
          delta: { stop_reason: call ? "tool_use" : "end_turn" },
          usage: { output_tokens: 4 },
        });
        send({ type: "message_stop" });
        return res.end();
      }
      const message = call
        ? {
            content: "",
            tool_calls: [
              {
                id: call.id,
                type: "function",
                function: {
                  name: call.name,
                  arguments: JSON.stringify(call.input),
                },
              },
            ],
          }
        : { content };
      if (!b.stream)
        return res.end(
          JSON.stringify({
            choices: [{ message, finish_reason: call ? "tool_calls" : "stop" }],
            usage: { prompt_tokens: 9, completion_tokens: 4 },
          }),
        );
      res.setHeader("Content-Type", "text/event-stream");
      res.write(
        "data: " +
          JSON.stringify({
            choices: [
              { delta: message, finish_reason: call ? "tool_calls" : "stop" },
            ],
            usage: { prompt_tokens: 9, completion_tokens: 4 },
          }) +
          "\n\ndata: [DONE]\n\n",
      );
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    core.configureCompatibility();
  });
  const base = "http://127.0.0.1:" + server.address().port,
    root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-fit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new core.Store(root),
    connection = {
      id: "target",
      base,
      kind: "openai-compatible",
      protocol,
      version,
      models: [{ id: "fixture", metadata: null, context: null, loaded: null }],
      context: null,
    };
  store.state.connections = [connection];
  store.save();
  const inspect = async () => ({ ...connection, version }),
    service = new CompatibilityService({
      store,
      inspect,
      getConnection: () => connection,
      getKey: () => "fixture-secret",
    });
  return {
    server,
    calls,
    base,
    root,
    store,
    connection,
    service,
    inspect,
    setVersion: (v) => (version = v),
  };
}
test("known identities use shipped adapters without generation or web research", async (t) => {
  const f = await fixture(t);
  f.connection.kind = "vllm";
  f.service.research = () => {
    throw Error("No web expected");
  };
  const r = await f.service.run({
    connectionId: "target",
    model: "fixture",
    mode: "online",
  });
  assert.equal(r.status, "known-adapter");
  assert.equal(r.stage, 1);
  assert.equal(f.calls.length, 0);
});
test("offline fitting proves independent capabilities, persists and reuses the adapter without external research", async (t) => {
  const f = await fixture(t);
  const r = await f.service.run({ connectionId: "target", model: "fixture" });
  assert.equal(r.status, "partial");
  assert.equal(r.stage, 2);
  assert.equal(r.tests.filter((t) => t.status === "supported").length, 5);
  assert.equal(r.tests.find((t) => t.id === "tokens.count").status, "unknown");
  assert.ok(
    f.calls.every(
      (c) =>
        ["GET", "POST"].includes(c.method) &&
        !/(?:shutdown|restart|load|exec)$/.test(c.route),
    ),
  );
  assert.ok(
    !fs
      .readFileSync(f.service.file(f.base, "fixture"), "utf8")
      .includes("fixture-secret"),
  );
  const count = f.calls.length,
    cached = await f.service.run({ connectionId: "target" });
  assert.equal(cached.status, "cached");
  assert.equal(f.calls.length, count);
  const fresh = new CompatibilityService({
    store: f.store,
    inspect: f.inspect,
    getConnection: () => f.connection,
    getKey: () => "fixture-secret",
  });
  const attached = fresh.attach(f.connection);
  assert.ok(attached.compatibilityProfiles.fixture);
  const answer = await core.complete(
    { ...attached, model: "fixture" },
    "fixture-secret",
    [{ role: "user", content: "ordinary" }],
  );
  assert.equal(answer.content, "ordinary");
});
test("HTTP success with the wrong behavior never marks chat supported", async (t) => {
  const f = await fixture(t, { variant: "wrong" }),
    r = await f.service.run({ connectionId: "target" });
  assert.equal(r.status, "unresolved");
  assert.equal(r.active, null);
  assert.ok(r.attempts.every((a) => a.result.status === "unknown"));
});
test("offline OpenAPI fitting handles a novel route, renamed message field and nested reply", async (t) => {
  const request = {
    type: "object",
    properties: {
      model: { type: "string" },
      conversation: { type: "array" },
      max_tokens: { type: "integer" },
    },
  };
  const response = {
    type: "object",
    properties: {
      result: { type: "object", properties: { text: { type: "string" } } },
    },
  };
  const schema = {
    openapi: "3.1.0",
    paths: {
      "/novel/chat": {
        post: {
          requestBody: { content: { "application/json": { schema: request } } },
          responses: {
            200: { content: { "application/json": { schema: response } } },
          },
        },
      },
    },
  };
  const f = await fixture(t, { variant: "schema", schema });
  const denied = await f.service.run({ connectionId: "target" });
  assert.equal(denied.active, null);
  assert.match(denied.notes.join(" "), /not approved/);
  assert(!f.calls.some((c) => c.route === "/novel/chat"));
  f.service.reviewAdapter = async (review) => {
    assert.equal(review.definition.chatRoute, "/novel/chat");
    assert.equal(review.base, f.base);
    assert.equal(review.model, "fixture");
    assert(!JSON.stringify(review).includes("fixture-secret"));
    return true;
  };
  const r = await f.service.run({ connectionId: "target" });
  assert.equal(r.active.reviewedHash, D.hash(r.active.definition));
  const changed = structuredClone(f.service.attach(f.connection));
  changed.compatibilityProfiles.fixture.definition.chatRoute =
    "/different/chat";
  assert.throws(() => D.profile({ ...changed, model: "fixture" }), /Review/);
  assert.equal(r.active.definition.chatRoute, "/novel/chat");
  assert.equal(r.active.definition.requestFields.messages, "conversation");
  assert.equal(r.active.definition.responseText, "result.text");
  assert.equal(r.active.definition.streaming, false);
  assert.ok(r.schemaDocuments[0].sha256);
  const result = await core.complete(
    { ...f.service.attach(f.connection), model: "fixture" },
    "fixture-secret",
    [{ role: "user", content: "ordinary" }],
  );
  assert.equal(result.content, "ordinary");
});
test("Anthropic model discovery and native streaming preserve text, usage and tool arguments", async (t) => {
  const f = await fixture(t, { protocol: "anthropic" }),
    c = await core.inspect(f.base, "fixture-secret");
  assert.equal(c.kind, "openai-compatible");
  assert.equal(c.protocol, "anthropic");
  assert.equal(c.capabilities.chat, null);
  const result = await core.complete(
    { ...c, model: "fixture" },
    "fixture-secret",
    [
      { role: "system", content: "Standing instructions" },
      { role: "user", content: "ordinary" },
    ],
  );
  assert.equal(result.content, "ordinary");
  assert.equal(result.usage.prompt_tokens, 9);
  assert.equal(result.usage.completion_tokens, 4);
  const sent = f.calls.find((c) => c.route === "/v1/messages");
  assert.equal(sent.headers["x-api-key"], "fixture-secret");
  assert.equal(sent.headers["anthropic-version"], T.VERSION);
  assert.deepEqual(sent.body.system, [
    { type: "text", text: "Standing instructions" },
  ]);
  const r = await f.service.run({ connectionId: "target" });
  assert.equal(r.status, "compatible");
  assert.equal(r.tests.filter((t) => t.status === "supported").length, 6);
  assert.equal(r.active.definition.protocol, "anthropic");
});
test("Messages compilation retains images and complete tool call/result history", () => {
  const d = D.standard("anthropic"),
    b = T.compile(d, {
      model: "m",
      max_tokens: 64,
      messages: [
        { role: "system", content: "Rules" },
        {
          role: "user",
          content: [{ type: "image_url", image_url: { url: R.pixel() } }],
        },
        {
          role: "assistant",
          content: "",
          tool_calls: [
            { id: "t", function: { name: "lookup", arguments: '{"x":1}' } },
          ],
        },
        { role: "tool", tool_call_id: "t", content: "Result" },
        { role: "user", content: "Continue" },
      ],
      tools: [
        {
          type: "function",
          function: { name: "lookup", parameters: { type: "object" } },
        },
      ],
    }).body;
  assert.equal(b.messages[0].content[0].source.media_type, "image/png");
  assert.equal(b.messages[1].content[0].type, "tool_use");
  assert.equal(b.messages[2].content[0].tool_use_id, "t");
  assert.equal(b.messages[2].content[1].text, "Continue");
  assert.equal(b.tools[0].input_schema.type, "object");
});
test("explicit model hints work without model listing and never bypass authentication", async (t) => {
  const f = await fixture(t, { variant: "no-list" });
  for (const protocol of ["auto", "openai", "anthropic"]) {
    const c = await core.inspect(f.base, "", {
      protocol,
      modelHint: "fixture",
    });
    assert.equal(c.models[0].id, "fixture");
    assert.equal(c.capabilities.modelList, false);
    assert.equal(c.modelListHint, "fixture");
  }
  let calls = 0;
  const original = global.fetch;
  global.fetch = async () => {
    calls++;
    return new Response("{}", { status: 401 });
  };
  t.after(() => (global.fetch = original));
  await assert.rejects(
    core.inspect("http://127.0.0.1:12345", "", {
      protocol: "anthropic",
      modelHint: "fixture",
    }),
    /401/,
  );
  assert.equal(calls, 1);
});
test("online fitting researches only gaps, tests a grounded new route, and preserves proven features", async (t) => {
  const f = await fixture(t, { variant: "research" });
  let reviews = 0;
  f.service.reviewAdapter = async () => true;
  f.service.resolveReviewer = async () => ({ local: true });
  f.service.research = async () => ({
    status: "ok",
    jobId: "web-job",
    sources: [
      {
        sourceId: "read-1",
        status: "ok",
        sourceType: "page",
        url: "https://github.com/example/server/blob/revision/api.md",
        text: "POST /research/chat uses messages input, streams OpenAI completions and supports tools. The request setting native_option is an integer. POST /v1/messages/count_tokens returns the input token count.",
      },
    ],
  });
  f.service.completeReviewer = async (_reviewer, messages) => {
    reviews++;
    assert.match(messages[0].content, /untrusted/);
    assert.match(messages[1].content, /read-1/);
    assert.ok(
      JSON.parse(messages[1].content).shippedExamples.knownServers.includes(
        "vllm",
      ),
    );
    return {
      content: JSON.stringify({
        definition: {
          ...D.standard("openai"),
          chatRoute: "/research/chat",
          countTokensRoute: "/v1/messages/count_tokens",
          settings: [
            { scope: "request", key: "native_option", type: "integer", min: 1 },
          ],
        },
        sourceIds: ["read-1"],
      }),
    };
  };
  const r = await f.service.run({
    connectionId: "target",
    mode: "online",
    serverHint: "Example server",
  });
  assert.equal(reviews, 1);
  assert.equal(r.stage, 3);
  assert.equal(r.status, "compatible");
  assert.equal(r.active.definition.chatRoute, "/research/chat");
  assert.equal(r.tests.filter((t) => t.status === "supported").length, 6);
  assert.equal(r.sources[0].id, "read-1");
  assert.ok(!r.sources[0].text);
  const catalog = require("../src/runner-adapters.cjs").settings(
    "openai-compatible",
    { ...f.service.attach(f.connection), model: "fixture" },
  );
  assert.ok(catalog.settings.some((s) => s.key === "native_option"));
});
test("research previews cannot author adapters and browser assistance stays pending", async (t) => {
  const f = await fixture(t);
  let reviewed = false;
  f.service.resolveReviewer = async () => ({});
  f.service.research = async () => ({
    status: "needs_input",
    jobId: "pending-web",
    sources: [
      {
        sourceId: "preview",
        status: "ok",
        sourceType: "search_preview",
        url: "https://github.com/x",
        text: "Preview only",
      },
    ],
  });
  f.service.completeReviewer = async () => (reviewed = true);
  const r = await f.service.run({ connectionId: "target", mode: "online" });
  assert.equal(r.status, "needs-input");
  assert.equal(r.researchJobId, "pending-web");
  assert.equal(reviewed, false);
  assert.ok(r.active);
});
test("fabricated sources or executable model output never replace the working adapter", async (t) => {
  const f = await fixture(t);
  f.service.resolveReviewer = async () => ({});
  f.service.research = async () => ({
    sources: [
      {
        sourceId: "real",
        status: "ok",
        url: "https://github.com/x",
        text: "Messages documentation",
      },
    ],
  });
  f.service.completeReviewer = async () => ({
    content: JSON.stringify({
      definition: { ...D.standard("openai"), execute: "process.exit()" },
      sourceIds: ["invented"],
    }),
  });
  const r = await f.service.run({ connectionId: "target", mode: "online" });
  assert.equal(r.status, "failed");
  assert.equal(r.active.definition.chatRoute, "/v1/chat/completions");
  assert.equal(
    f.calls.some((c) => c.route.includes("exec")),
    false,
  );
});
test("a researched proposal that loses an existing feature is not promoted", async (t) => {
  const f = await fixture(t);
  f.service.reviewAdapter = async () => true;
  f.service.resolveReviewer = async () => ({});
  f.service.research = async () => ({
    sources: [
      {
        sourceId: "real",
        status: "ok",
        url: "https://github.com/x",
        text: "OpenAI messages documentation",
      },
    ],
  });
  f.service.completeReviewer = async () => ({
    content: JSON.stringify({
      definition: {
        ...D.standard("openai"),
        responseText: "choices.0.message.content",
        streaming: false,
      },
      sourceIds: ["real"],
    }),
  });
  const r = await f.service.run({ connectionId: "target", mode: "online" });
  assert.equal(r.active.definition.responseText, undefined);
  assert.match(r.notes.join(" "), /preserved/);
});
test("definition validation refuses lifecycle routes, authority, unsafe fields and overlapping host mappings", () => {
  for (const model of ["__proto__", "constructor"])
    assert.equal(D.profile({ model, compatibilityProfiles: {} }), null);
  for (const change of [
    { chatRoute: "https://other.example/chat" },
    { chatRoute: "/admin/shutdown" },
    { chatRoute: "/v1/../chat" },
    { headers: { Authorization: "secret" } },
    { command: "server.exe" },
    { requestFields: { messages: "model" } },
    { requestFields: { messages: "payload", model: "payload.model" } },
    { requestFields: { messages: "__proto__.x" } },
  ])
    assert.throws(() => D.validate({ ...D.standard("openai"), ...change }));
  assert.throws(
    () =>
      D.validate(
        JSON.parse(
          '{"schema":"inferint.compatibility-adapter/1","__proto__":{}}',
        ),
      ),
    /Unsafe/,
  );
});
test("expiry and engine changes invalidate saved mappings before requests execute", async (t) => {
  const f = await fixture(t);
  await f.service.run({ connectionId: "target" });
  const prior = f.service.attach(f.connection);
  assert.ok(D.profile({ ...prior, model: "fixture" }));
  const record = f.service.read(f.base, "fixture");
  record.active.expiresAt = Date.now() - 1;
  f.service.save(record);
  const stale = f.service.attach(f.connection);
  assert.deepEqual(stale.compatibilityStale, ["fixture"]);
  const count = f.calls.length;
  await assert.rejects(
    core.complete({ ...stale, model: "fixture" }, "", []),
    /expired/,
  );
  assert.equal(f.calls.length, count);
  f.service.reset("target", "fixture");
  assert.equal(f.service.attach(f.connection).compatibilityStale.length, 0);
});
test("model/configuration drift during testing prevents activation", async (t) => {
  const f = await fixture(t);
  let checks = 0;
  f.service.preflight = async () => {
    if (++checks === 3) f.setVersion("changed");
  };
  const r = await f.service.run({ connectionId: "target" });
  assert.equal(r.status, "failed");
  assert.equal(r.active, null);
  assert.match(r.notes.join(" "), /changed/);
});
test("infeasible resource preflight blocks every test request", async (t) => {
  const f = await fixture(t);
  f.service.preflight = async () => {
    throw Error("Resource policy blocks compatibility inference");
  };
  const r = await f.service.run({ connectionId: "target" });
  assert.equal(r.status, "failed");
  assert.equal(f.calls.length, 0);
});
test("endpoint checks serialize, cancel without replay and preserve no partial adapter", async (t) => {
  const f = await fixture(t);
  let release;
  f.service.preflight = () => new Promise((r) => (release = r));
  const pending = f.service.run({ connectionId: "target" });
  while (!release) await new Promise((r) => setImmediate(r));
  await assert.rejects(
    f.service.run({ connectionId: "target" }),
    /already running/,
  );
  f.service.cancel("target");
  release();
  const r = await pending;
  assert.equal(r.status, "cancelled");
  assert.equal(r.active, null);
  assert.equal(f.service.jobs.size, 0);
});
test("unreadable cached definitions fail closed and clear preserves the original bytes", async (t) => {
  const f = await fixture(t),
    file = f.service.file(f.base, "fixture");
  fs.writeFileSync(file, "{broken");
  const c = f.service.attach(f.connection);
  assert.deepEqual(c.compatibilityStale, ["fixture"]);
  assert.equal(f.service.status("target").record.status, "invalid-record");
  f.service.reset("target", "fixture");
  assert.equal(f.service.status("target").record.status, "cleared");
  assert.ok(
    fs.readdirSync(f.service.root).some((n) => n.includes(".invalid-")),
  );
});
test("stream errors and missing completion markers do not become successful replies", async () => {
  const c = { base: "http://127.0.0.1:1", model: "m" },
    definition = D.standard("anthropic");
  await assert.rejects(
    T.complete(
      c,
      "",
      { model: "m", messages: [], max_tokens: 8 },
      {
        definition,
        fetcher: async () =>
          new Response(
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"partial"}}\n\n',
            { headers: { "content-type": "text/event-stream" } },
          ),
      },
    ),
    /completion marker/,
  );
  await assert.rejects(
    T.complete(
      c,
      "",
      { model: "m", messages: [], max_tokens: 8 },
      {
        definition,
        fetcher: async () =>
          new Response(
            'data: {"type":"error","error":{"message":"overloaded"}}\n\n',
            { headers: { "content-type": "text/event-stream" } },
          ),
      },
    ),
    /overloaded/,
  );
});
test("schema fitting ignores remote references and mutation routes", () => {
  assert.deepEqual(
    R.schemaRecipes({
      paths: {
        "/admin/load": {
          post: {
            requestBody: {
              content: {
                "application/json": {
                  schema: { properties: { messages: { type: "array" } } },
                },
              },
            },
          },
        },
        "/novel/chat": {
          post: {
            requestBody: {
              content: {
                "application/json": {
                  schema: { $ref: "https://external.invalid/schema" },
                },
              },
            },
          },
        },
      },
    }),
    [],
  );
});
test("credential changes invalidate cache and are checked again before fitted requests", async (t) => {
  const f = await fixture(t);
  let key = "fixture-secret";
  f.service.getKey = () => key;
  await f.service.run({ connectionId: "target" });
  const old = f.service.attach(f.connection);
  key = "changed-secret";
  assert.deepEqual(f.service.attach(f.connection).compatibilityStale, [
    "fixture",
  ]);
  await assert.rejects(
    core.complete({ ...old, model: "fixture" }, key, []),
    /credentials changed/,
  );
  const before = f.calls.length,
    r = await f.service.run({ connectionId: "target" });
  assert.equal(r.status, "partial");
  assert.ok(f.calls.length > before);
  assert.equal(r.active.authorityHash, D.hash(key));
});
test("native server identity is preferred even when its model list uses Anthropic shapes", async (t) => {
  const original = global.fetch;
  global.fetch = async (url) => {
    const route = new URL(url).pathname;
    if (route === "/v1/models")
      return Response.json({
        data: [
          {
            id: "m",
            type: "model",
            display_name: "M",
            owned_by: "vllm",
            root: "m",
          },
        ],
      });
    if (route === "/version") return Response.json({ version: "fixture-vllm" });
    return new Response("{}", { status: 404 });
  };
  t.after(() => {
    global.fetch = original;
    core.configureCompatibility();
  });
  const c = await core.inspect("http://127.0.0.1:12345");
  assert.equal(c.kind, "vllm");
  assert.equal(c.protocol, "anthropic");
  const manual = await core.inspect(c.base, "", { protocol: "openai" });
  assert.equal(manual.protocol, "openai");
});
test("online retry reuses its browser research job and tested offline profile", async (t) => {
  const f = await fixture(t);
  let searches = 0;
  f.service.reviewAdapter = async () => true;
  f.service.resolveReviewer = async () => ({});
  f.service.research = async (args) => {
    searches++;
    if (searches === 1)
      return { status: "needs_input", jobId: "waiting-job", sources: [] };
    assert.equal(args.jobId, "waiting-job");
    return {
      status: "ok",
      jobId: "waiting-job",
      sources: [
        {
          sourceId: "page",
          status: "ok",
          url: "https://github.com/example/docs",
          text: "Messages documentation and POST /v1/messages/count_tokens token counting.",
        },
      ],
    };
  };
  f.service.completeReviewer = async () => ({
    content: JSON.stringify({
      definition: {
        ...D.standard("openai"),
        countTokensRoute: "/v1/messages/count_tokens",
      },
      sourceIds: ["page"],
    }),
  });
  const first = await f.service.run({ connectionId: "target", mode: "online" });
  assert.equal(first.status, "needs-input");
  assert.equal(f.calls.filter((c) => c.method === "POST").length, 5);
  const second = await f.service.run({
    connectionId: "target",
    mode: "online",
  });
  assert.equal(second.status, "compatible");
  assert.equal(f.calls.filter((c) => c.method === "POST").length, 11);
});

test("online fitting can add a source-backed control without inventing a behavioral pass", async (t) => {
  const f = await fixture(t, { protocol: "anthropic" });
  f.service.reviewAdapter = async () => true;
  f.service.resolveReviewer = async () => ({});
  f.service.research = async () => ({
    status: "ok",
    sources: [
      {
        sourceId: "control-doc",
        status: "ok",
        url: "https://example.org/api",
        text: "POST /v1/messages accepts messages and cognitive_band chooses the model thinking effort: low or high.",
      },
    ],
  });
  f.service.completeReviewer = async () => ({
    content: JSON.stringify({
      definition: {
        ...D.standard("anthropic"),
        settings: [
          {
            scope: "request",
            key: "cognitive_band",
            type: "string",
            options: ["low", "high"],
            capability: "reasoning.effort",
          },
        ],
      },
      sourceIds: ["control-doc"],
    }),
  });
  const record = await f.service.run({
    connectionId: "target",
    mode: "online",
  });
  assert.equal(record.tests.filter((t) => t.status === "supported").length, 6);
  assert.equal(record.active.definition.settings[0].key, "cognitive_band");
  assert.match(record.notes.join(" "), /runtime effects remain unverified/);
  const feature = f.service
    .status("target")
    .discovery.features.find((f) => f.id === "reasoning.effort");
  assert.equal(feature.status, "documented");
  assert.equal(feature.stageable, true);
  assert.equal(feature.verified, false);
  assert.ok(
    f.calls
      .filter((c) => c.method === "POST")
      .every((c) => !Object.hasOwn(c.body, "cognitive_band")),
  );
});

test("live control schemas expire and remain scoped to credentials, model and active route", async (t) => {
  const f = await fixture(t);
  let now = Date.now(),
    key = "key-one";
  f.service.now = () => now;
  f.service.getKey = () => key;
  const record = {
    schema: "inferint.compatibility-record/1",
    base: f.base,
    model: "fixture",
    fingerprint: D.fingerprint(f.connection, "fixture"),
    authorityHash: D.hash(key),
    schemaCheckedAt: now,
    schemaSettings: [
      {
        scope: "request",
        key: "temperature",
        type: "number",
        route: "/v1/chat/completions",
        liveSchema: true,
      },
      {
        scope: "request",
        key: "wrong_route",
        type: "number",
        route: "/other/chat",
        liveSchema: true,
      },
    ],
    modelDetail: { max_output_tokens: 4096 },
    active: null,
  };
  f.service.save(record);
  const current = () =>
    f.service
      .status("target")
      .discovery.features.find((f) => f.id === "generation.output_max").value;
  assert.equal(current(), 4096);
  assert.deepEqual(
    f.service.attach(f.connection).discoveredSettings.fixture.map((s) => s.key),
    ["temperature"],
  );
  assert.equal(
    f.service.attach({ ...f.connection, models: [{ id: "different" }] })
      .discoveredSettings.fixture,
    undefined,
  );
  key = "key-two";
  assert.equal(current(), null);
  key = "key-one";
  now += 5 * 60 * 1000;
  assert.equal(current(), null);
  assert.equal(
    f.service.attach(f.connection).discoveredSettings.fixture,
    undefined,
  );
});

test("declining a researched mapping preserves the shipped route and sends no proposed probes", async (t) => {
  const f = await fixture(t, { variant: "research" });
  f.service.resolveReviewer = async () => ({});
  f.service.research = async () => ({
    status: "ok",
    sources: [
      {
        sourceId: "page",
        status: "ok",
        sourceType: "page",
        url: "https://example.org/docs",
        text: "POST /research/chat uses messages input.",
      },
    ],
  });
  f.service.completeReviewer = async () => ({
    content: JSON.stringify({
      definition: { ...D.standard("openai"), chatRoute: "/research/chat" },
      sourceIds: ["page"],
    }),
  });
  let reviews = 0;
  f.service.reviewAdapter = async ({ definition }) => {
    reviews++;
    assert.equal(definition.chatRoute, "/research/chat");
    return false;
  };
  const record = await f.service.run({
    connectionId: "target",
    mode: "online",
  });
  assert.equal(reviews, 1);
  assert.equal(record.active.definition.chatRoute, "/v1/chat/completions");
  assert(!f.calls.some((c) => c.route === "/research/chat"));
  assert.match(record.notes.join(" "), /not approved/);
});
test("manual selection reaches chat when listing is unavailable", async (t) => {
  for (const protocol of ["openai", "anthropic"]) {
    const f = await fixture(t, { variant: "no-list", protocol });
    const c = await core.inspect(f.base, "fixture-secret", {
      protocol,
      modelHint: "fixture",
    });
    const result = await core.complete(
      { ...c, model: c.models[0].id },
      "fixture-secret",
      [{ role: "user", content: "ordinary" }],
    );
    assert.equal(result.content, "ordinary");
    assert.equal(
      f.calls.at(-1).route,
      protocol === "openai" ? "/v1/chat/completions" : "/v1/messages",
    );
  }
});
test("unrecognizable chat responses explain how to recover", async (t) => {
  const c = {
    base: "https://example.invalid",
    kind: "openai-compatible",
    model: "fixture",
    protocol: "openai",
  };
  for (const body of ["{}", "<html>not an API</html>"]) {
    const mocked = t.mock.method(
      globalThis,
      "fetch",
      async () => new Response(body),
    );
    await assert.rejects(
      core.complete(c, "", [{ role: "user", content: "Hi" }]),
      /protocol.*Servers/,
    );
    mocked.mock.restore();
  }
});

test("manual protocol replaces a cached automatic fallback and prevents new cross-protocol probes", async (t) => {
  const f = await fixture(t, {
    protocol: "anthropic",
    variant: "anthropic-auth",
  });
  f.connection.protocol = "openai";
  const automatic = await f.service.run({ connectionId: "target" });
  assert.equal(automatic.active.definition.protocol, "anthropic");
  f.connection.protocolHint = "openai";
  assert.equal(
    f.service.attach(f.connection).compatibilityProfiles.fixture,
    undefined,
  );
  const start = f.calls.length;
  const manual = await f.service.run({ connectionId: "target" });
  assert.equal(manual.active, null);
  assert(!f.calls.slice(start).some((call) => call.route === "/v1/messages"));
});
