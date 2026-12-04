"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  http = require("node:http");
const core = require("../src/core.cjs"),
  T = require("../src/inference/transport.cjs");
const event = (value) => "data: " + JSON.stringify(value) + "\r\n\r\n";
const partial = {
  choices: [
    {
      delta: { content: "Saved partial café", reasoning_content: "Consider" },
      finish_reason: null,
    },
  ],
};
async function server(t, reply) {
  const s = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, { "content-type": "text/event-stream" });
    reply(res);
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return { base: "http://127.0.0.1:" + s.address().port, model: "fixture" };
}
for (const [name, complete] of [
  ["ordinary", (c, o) => core.complete(c, "", [], o)],
  ["fitted", (c, o) => T.complete(c, "", { model: c.model, messages: [] }, o)],
]) {
  test(
    name +
      " rejects clean EOF and retains partial text/reasoning without executing tools",
    async (t) => {
      const c = await server(t, (r) =>
        r.end(
          event(partial) +
            event({
              choices: [
                {
                  delta: {
                    tool_calls: [
                      {
                        index: 0,
                        id: "unfinished",
                        function: { name: "write_file", arguments: '{"path":' },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            }),
        ),
      );
      const deltas = [];
      await assert.rejects(
        complete(c, { onDelta: (d) => deltas.push(d) }),
        (e) =>
          e.code === "INFERENCE_INCOMPLETE" &&
          e.partialContent === "Saved partial café" &&
          e.partialReasoning === "Consider" &&
          e.partialToolCalls[0].function.arguments === '{"path":',
      );
      assert.equal(deltas[0].text, "Saved partial café");
    },
  );
  for (const [end, tail] of [
    ["DONE", "data: [DONE]"],
    [
      "finish reason",
      event({ choices: [{ delta: {}, finish_reason: "length" }] }),
    ],
  ])
    test(
      name + " accepts " + end + " with fragmented UTF-8 and preserves usage",
      async (t) => {
        const bytes = Buffer.from(
          event(partial) +
            event({
              choices: [],
              usage: { completion_tokens: 3, prompt_tokens: 9 },
            }) +
            tail,
        );
        const c = await server(t, (r) => {
          const n = bytes.indexOf(Buffer.from("é")) + 1;
          r.write(bytes.subarray(0, n));
          setImmediate(() => r.end(bytes.subarray(n)));
        });
        const result = await complete(c, {});
        assert.equal(result.content, "Saved partial café");
        assert.equal(result.usage.completion_tokens, 3);
      },
    );
  test(
    name + " preserves complete tool calls only after a terminal marker",
    async (t) => {
      const c = await server(t, (r) =>
        r.end(
          event({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: "a",
                      function: { name: "inspect", arguments: "{}" },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
          }),
        ),
      );
      assert.equal(
        (await complete(c, {})).tool_calls[0].function.name,
        "inspect",
      );
    },
  );
  test(
    name + " abort is never converted into successful completion",
    async (t) => {
      const c = await server(t, (r) => r.write(event(partial))),
        controller = new AbortController();
      await assert.rejects(
        complete(c, {
          signal: controller.signal,
          onDelta: () => controller.abort(),
        }),
        (e) => e.name === "AbortError",
      );
    },
  );
}
