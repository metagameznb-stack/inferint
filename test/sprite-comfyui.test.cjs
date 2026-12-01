"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  http = require("node:http");
const C = require("../src/sprite/generators/comfyui.cjs"),
  M = require("../src/sprite/manifest.cjs"),
  kit = require("./fixtures/sprite-kit.cjs");
async function server(t, { pending = false, outputNode = "9" } = {}) {
  const calls = [],
    posted = [];
  const app = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const b = Buffer.concat(chunks);
    calls.push(req.url);
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/system_stats")
      return res.end(
        JSON.stringify({ devices: [{ type: "cpu", vram_free: 0 }] }),
      );
    if (req.url === "/upload/image") {
      const name = /filename="([^"]+)"/.exec(b.toString())[1];
      return res.end(
        JSON.stringify({ name, subfolder: "inferint-sprites", type: "input" }),
      );
    }
    if (req.url === "/prompt") {
      posted.push(JSON.parse(b));
      return res.end('{"prompt_id":"owned-job"}');
    }
    if (req.url === "/history/owned-job")
      return res.end(
        JSON.stringify(
          pending
            ? {}
            : {
                "owned-job": {
                  status: { completed: true, status_str: "success" },
                  outputs: {
                    [outputNode]: {
                      images: [
                        {
                          filename: "sheet.png",
                          subfolder: "inferint-sprites",
                          type: "output",
                        },
                      ],
                    },
                  },
                },
              },
        ),
      );
    if (req.url.startsWith("/view?")) {
      res.setHeader("Content-Type", "image/png");
      return res.end(kit.png());
    }
    if (req.url === "/queue") {
      posted.push(JSON.parse(b));
      return res.end("{}");
    }
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise((r) => app.listen(0, "127.0.0.1", r));
  t.after(() => {
    app.closeAllConnections();
    app.close();
  });
  return { base: "http://127.0.0.1:" + app.address().port, calls, posted };
}
test("local adapter rejects cloud targets, unknown executable/API nodes, disconnected references and oversized batches", () => {
  const p = kit.profile();
  assert.equal(C.validate(p).adapter, "comfyui");
  assert.throws(
    () => C.validate({ ...p, endpoint: "https://example.com" }),
    /loopback/,
  );
  const bad = structuredClone(p);
  bad.workflow["1"].class_type = "HTTPRequest";
  assert.throws(() => C.validate(bad), /Unsupported/);
  const detached = structuredClone(p);
  detached.referenceNodes = ["7"];
  assert.throws(() => C.validate(detached), /LoadImage/);
  const batch = structuredClone(p);
  batch.workflow["3"].inputs.batch_size = 4;
  assert.throws(() => C.validate(batch), /batch size/);
});
test("local protocol uploads explicit references and returns one sheet through the bound workflow without model involvement at display time", async (t) => {
  const s = await server(t),
    adapter = C.create({ freeMemory: () => 8 * 1024 ** 3 }),
    controller = new AbortController();
  const image = await adapter.generate(kit.profile(s.base), {
    references: [{ bytes: kit.png(128, 128) }],
    style: "blue scarf",
    prompt: M.GENERATION_PROMPT,
    signal: controller.signal,
  });
  assert.deepEqual(image, kit.png());
  assert.match(s.posted[0].prompt["2"].inputs.text, /blue scarf/);
  assert.match(s.posted[0].prompt["1"].inputs.image, /^inferint-sprites\//);
  assert.equal(s.posted[0].prompt["3"].inputs.width, 1024);
  assert.equal(s.posted[0].prompt["3"].inputs.height, 512);
  assert.ok(!s.calls.includes("/interrupt"));
});
test("insufficient RAM fails before uploading/submitting, and cancellation deletes only the owned queued job", async (t) => {
  const s = await server(t, { pending: true }),
    p = kit.profile(s.base),
    controller = new AbortController();
  await assert.rejects(
    C.create({ freeMemory: () => 0 }).generate(p, {
      references: [{ bytes: kit.png(128, 128) }],
      prompt: "test",
      signal: controller.signal,
    }),
    /RAM/,
  );
  assert.ok(!s.calls.includes("/prompt"));
  await assert.rejects(
    C.create({ freeMemory: () => 8 * 1024 ** 3, pollMs: 1 }).generate(p, {
      references: [{ bytes: kit.png(128, 128) }],
      prompt: "test",
      signal: controller.signal,
      progress: (phase) => {
        if (phase === "creating sprite sheet")
          controller.abort(Error("Cancel fixture"));
      },
    }),
    /Cancel fixture/,
  );
  assert.deepEqual(s.posted.at(-1), { delete: ["owned-job"] });
  assert.ok(!s.calls.includes("/interrupt"));
});
