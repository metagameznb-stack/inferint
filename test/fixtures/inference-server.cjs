"use strict";
const http = require("node:http");
const { once } = require("node:events");
const { createHash } = require("node:crypto");
const models = Object.freeze(["fixture-small", "fixture-large"]);
const chunks = ["Inferint ", "fixture OK"];
const answer = chunks.join("");
const digest = (value) => createHash("sha256").update(value).digest("hex");

async function startInferenceServer({
  key = "",
  tls,
  metadata = {},
  anthropic = false,
  omitList = false,
  rejectTools = false,
  captureSampling = false,
  requestSprite = false,
} = {}) {
  const expected = key ? digest("Bearer " + key) : null;
  key = "";
  const requests = [],
    queue = [];
  function next({ delayMs = 0, mode = "normal" } = {}) {
    if (
      !Number.isSafeInteger(delayMs) ||
      delayMs < 0 ||
      delayMs > 2147483647 ||
      !["normal", "disconnect", "stall", "json"].includes(mode)
    )
      throw Error("Invalid fixture scenario");
    queue.push({ delayMs, mode });
  }
  async function handle(req, res) {
    const json = (status, data) =>
      res
        .writeHead(status, { "content-type": "application/json" })
        .end(JSON.stringify(data));
    const route = req.url.split("?")[0];
    const list = route === "/v1/models" && req.method === "GET";
    const chat =
      route === (anthropic ? "/v1/messages" : "/v1/chat/completions") &&
      req.method === "POST";
    const probe = req.method === "GET" && Object.hasOwn(metadata, route);
    if (!list && !chat && !probe) {
      req.resume();
      return json(404, {});
    }
    const authorized =
      !expected ||
      (anthropic
        ? !!req.headers["anthropic-version"] &&
          digest("Bearer " + (req.headers["x-api-key"] || "")) === expected
        : digest(req.headers.authorization || "") === expected);
    // Only retain known route constants, fixture IDs and structural metadata.
    const record = { route, method: req.method, authorized };
    requests.push(record);
    if (!authorized) {
      req.resume();
      return json(401, { error: { message: "HTTP 401" } });
    }
    if (list && omitList) return json(404, {});
    if (probe) return json(200, metadata[route]);
    if (list)
      return json(200, {
        object: "list",
        data: models.map((id) =>
          anthropic
            ? { id, type: "model", display_name: id }
            : { id, object: "model" },
        ),
      });
    const buffers = [];
    let size = 0;
    for await (const part of req) {
      size += part.length;
      if (size > 1024 * 1024) return json(413, {});
      buffers.push(part);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(buffers).toString());
    } catch {
      return json(400, {});
    }
    if (!models.includes(body?.model) || !Array.isArray(body.messages))
      return json(400, {});
    if (rejectTools && body.tools?.length)
      return json(400, { error: { message: "HTTP 400 unsupported tools" } });
    // Opt-in capture of numeric controls only. Never retain messages or arbitrary keys.
    if (captureSampling) {
      record.hasTools = Object.hasOwn(body, "tools");
      const numeric = [
        "temperature",
        "top_p",
        "top_k",
        "min_p",
        "repeat_penalty",
        "repeat_last_n",
        "presence_penalty",
        "frequency_penalty",
        "seed",
        "max_tokens",
      ];
      record.sampling = Object.fromEntries(
        numeric
          .filter((k) => Object.hasOwn(body, k))
          .map((k) => [k, Number.isFinite(body[k]) ? body[k] : "invalid"]),
      );
      record.hasLifecycleFields = [
        "context_tokens",
        "parallel",
        "threads",
        "gpu_layers",
      ].some((k) => Object.hasOwn(body, k));
    }
    const { model } = body;
    Object.assign(record, {
      model,
      stream: body.stream === true,
      messageCount: body.messages.length,
      maxTokens: Number.isSafeInteger(body.max_tokens) ? body.max_tokens : null,
    });
    const { delayMs, mode } = queue.shift() || { delayMs: 0, mode: "normal" };
    let timer;
    res.once("close", () => {
      clearTimeout(timer);
      record.closedEarly = !res.writableFinished;
    });
    function reply() {
      if (res.destroyed) return;
      if (!record.stream || mode === "json") {
        if (anthropic)
          return json(200, {
            type: "message",
            role: "assistant",
            model,
            stop_reason: "end_turn",
            content: [{ type: "text", text: answer }],
            usage: { input_tokens: 8, output_tokens: 4 },
          });
        return json(200, {
          model,
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: answer },
              finish_reason: "stop",
            },
          ],
        });
      }
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
      });
      if (anthropic) {
        const event = (type, data = {}) =>
          res.write(
            "event: " +
              type +
              "\ndata: " +
              JSON.stringify({ type, ...data }) +
              "\n\n",
          );
        const delta = (text) =>
          event("content_block_delta", {
            index: 0,
            delta: { type: "text_delta", text },
          });
        event("message_start", {
          message: { type: "message", role: "assistant", model, content: [] },
        });
        event("content_block_start", {
          index: 0,
          content_block: { type: "text", text: "" },
        });
        delta(chunks[0]);
        if (mode === "stall") return;
        timer = setTimeout(() => {
          if (mode === "disconnect") return res.destroy();
          delta(chunks[1]);
          event("content_block_stop", { index: 0 });
          event("message_delta", { delta: { stop_reason: "end_turn" } });
          event("message_stop");
          res.end();
        }, 10);
        return;
      }
      if (requestSprite && body.messages.at(-1)?.content === "Generate a sprite sheet in ink") {
        record.spriteOffered = body.tools?.some(t => t.function.name === "cap_image_generate");
        const call = { index: 0, id: "sprite1", type: "function",
          function: { name: "cap_image_generate", arguments: JSON.stringify({ style: "ink" }) } };
        const delta = { role: "assistant", tool_calls: [call] };
        res.end("data: " + JSON.stringify({ model, choices: [{ index: 0, delta, finish_reason: "tool_calls" }] }) + "\n\ndata: [DONE]\n\n");
        return;
      }
      function send(content, finish_reason = null) {
        res.write(
          "data: " +
            JSON.stringify({
              model,
              choices: [{ index: 0, delta: { content }, finish_reason }],
            }) +
            "\n\n",
        );
      }
      send(chunks[0]);
      if (mode === "stall") return;
      timer = setTimeout(
        () => {
          if (mode === "disconnect") return res.destroy();
          send(chunks[1], "stop");
          res.end("data: [DONE]\n\n");
        },
        mode === "disconnect" ? 75 : 5,
      );
    }
    if (delayMs) timer = setTimeout(reply, delayMs);
    else reply();
  }
  const listener = (req, res) => {
    handle(req, res).catch(() => res.destroy());
  };
  const server = tls
    ? require("node:https").createServer(tls, listener)
    : http.createServer(listener);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    base: (tls ? "https" : "http") + "://127.0.0.1:" + server.address().port,
    requests,
    next,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}
module.exports = { startInferenceServer, models, answer };
