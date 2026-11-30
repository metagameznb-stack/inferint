"use strict";
// Each recipe has a behavioral assertion. HTTP success alone earns no support.
const crypto = require("node:crypto"),
  zlib = require("node:zlib"),
  D = require("./definitions.cjs"),
  T = require("./transport.cjs");
const LIBRARY = Object.freeze([
  { id: "chat.text", label: "Text replies", budget: 32 },
  { id: "chat.streaming", label: "Completed streaming replies", budget: 32 },
  {
    id: "chat.tools",
    label: "Structured tool calls (never executed)",
    budget: 64,
  },
  { id: "chat.vision", label: "Small image understanding", budget: 32 },
  { id: "chat.json", label: "JSON reply behavior", budget: 48 },
  { id: "tokens.count", label: "Native token counting", budget: 0 },
]);
function pixel() {
  function crc(b) {
    let c = 0xffffffff;
    for (const v of b) {
      c ^= v;
      for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return (c ^ 0xffffffff) >>> 0;
  }
  function chunk(type, body) {
    const name = Buffer.from(type),
      size = Buffer.alloc(4),
      check = Buffer.alloc(4);
    size.writeUInt32BE(body.length);
    check.writeUInt32BE(crc(Buffer.concat([name, body])));
    return Buffer.concat([size, name, body, check]);
  }
  const h = Buffer.alloc(13);
  h.writeUInt32BE(2);
  h.writeUInt32BE(2, 4);
  h[8] = 8;
  h[9] = 2;
  return (
    "data:image/png;base64," +
    Buffer.concat([
      Buffer.from("89504e470d0a1a0a", "hex"),
      chunk("IHDR", h),
      chunk(
        "IDAT",
        zlib.deflateSync(
          Buffer.from([0, 255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 255, 0, 0]),
        ),
      ),
      chunk("IEND", Buffer.alloc(0)),
    ]).toString("base64")
  );
}
function body(id, model, marker) {
  const base = {
    model,
    messages: [
      {
        role: "user",
        content: "Return exactly " + marker + " and nothing else.",
      },
    ],
    max_tokens: 32,
  };
  if (id === "chat.tools") {
    base.max_tokens = 64;
    base.messages = [
      {
        role: "user",
        content:
          "Call inferint_probe with marker " +
          marker +
          ". Do not answer with text.",
      },
    ];
    base.tools = [
      {
        type: "function",
        function: {
          name: "inferint_probe",
          description:
            "Compatibility test only. This function is never executed.",
          parameters: {
            type: "object",
            properties: { marker: { type: "string", enum: [marker] } },
            required: ["marker"],
            additionalProperties: false,
          },
        },
      },
    ];
    base.tool_choice = {
      type: "function",
      function: { name: "inferint_probe" },
    };
  }
  if (id === "chat.vision")
    base.messages = [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "What is the solid color of this image? Reply with only the color name.",
          },
          { type: "image_url", image_url: { url: pixel() } },
        ],
      },
    ];
  if (id === "chat.json") {
    base.max_tokens = 48;
    base.messages = [
      {
        role: "user",
        content:
          "Return only a JSON object with the key marker and value " +
          marker +
          ".",
      },
    ];
    base.response_format = { type: "json_object" };
  }
  return base;
}
async function probe(id, c, key, definition, { signal, fetcher = fetch } = {}) {
  const started = Date.now(),
    marker = "inferint_" + crypto.randomBytes(8).toString("hex");
  try {
    let result;
    if (id === "tokens.count") {
      if (!definition.countTokensRoute)
        return {
          id,
          status: "unknown",
          reason: "No mapped native count endpoint",
          milliseconds: 0,
        };
      const r = await fetcher(c.base + definition.countTokensRoute, {
        method: "POST",
        redirect: "error",
        headers: T.headers(definition.protocol, key),
        body: JSON.stringify({
          model: c.model,
          messages: [{ role: "user", content: marker }],
        }),
        signal,
      });
      if (!r.ok) {
        const e = Error("Token counter HTTP " + r.status);
        e.status = r.status;
        throw e;
      }
      const data = await T.readJson(r);
      if (!Number.isSafeInteger(data.input_tokens) || data.input_tokens < 1)
        throw Error("Counter did not return a positive input token count");
      result = { count: data.input_tokens };
    } else {
      result = await T.complete(c, key, body(id, c.model, marker), {
        definition,
        signal,
        fetcher,
        stream: id === "chat.streaming",
      });
      if (id === "chat.text" || id === "chat.streaming") {
        if (result.content.trim() !== marker)
          throw Error("Reply did not match the test marker");
        if (
          id === "chat.streaming" &&
          (!result.streamed || result.streamChunks < 1)
        )
          throw Error("Server did not return a completed event stream");
      }
      if (id === "chat.tools") {
        if (
          result.tool_calls.length !== 1 ||
          result.tool_calls[0].function.name !== "inferint_probe" ||
          !result.tool_calls[0].id ||
          JSON.parse(result.tool_calls[0].function.arguments).marker !== marker
        )
          throw Error("Tool call did not match the test schema");
      }
      if (id === "chat.vision" && !/^red[.!]?$/i.test(result.content.trim()))
        throw Error("Image result did not identify the test color");
      if (id === "chat.json" && JSON.parse(result.content).marker !== marker)
        throw Error("JSON reply did not match the test marker");
    }
    return {
      id,
      status: "supported",
      evidence: "bounded-behavioral-test",
      sampleHash: D.hash(result),
      milliseconds: Date.now() - started,
    };
  } catch (e) {
    if (signal?.aborted) signal.throwIfAborted();
    return {
      id,
      status: [401, 403].includes(e.status) ? "unauthorized" : "unknown",
      reason: e.status ? "HTTP " + e.status : "Behavioral assertion failed",
      milliseconds: Date.now() - started,
    };
  }
}
function resolveLocal(schema, value, depth = 0) {
  if (depth > 8) return null;
  if (value?.$ref) {
    if (!value.$ref.startsWith("#/")) return null;
    return resolveLocal(
      schema,
      value.$ref
        .slice(2)
        .split("/")
        .reduce(
          (v, k) => v?.[k.replaceAll("~1", "/").replaceAll("~0", "~")],
          schema,
        ),
      depth + 1,
    );
  }
  return value;
}
// Schema fitting uses the same server's passive OpenAPI document, not web access.
function schemaRecipes(schema) {
  if (
    !schema ||
    typeof schema !== "object" ||
    Object.keys(schema.paths || {}).length > 1000
  )
    return [];
  const result = [];
  for (const [path, operations] of Object.entries(schema.paths || {})) {
    if (result.length >= 3) break;
    let safe;
    try {
      safe = D.route(path);
    } catch {
      continue;
    }
    const op = operations.post,
      req = resolveLocal(
        schema,
        op?.requestBody?.content?.["application/json"]?.schema,
      ),
      props = req?.properties || {};
    const messageKey = ["messages", "conversation", "input"].find(
      (k) => resolveLocal(schema, props[k])?.type === "array",
    );
    if (!messageKey) continue;
    const modelKey = ["model", "model_id"].find((k) => props[k]),
      streamKey = ["stream", "streaming"].find((k) => props[k]),
      tokenKey = ["max_tokens", "max_new_tokens", "max_completion_tokens"].find(
        (k) => props[k],
      );
    const mapping = {
      ...(messageKey !== "messages" ? { messages: messageKey } : {}),
      ...(modelKey && modelKey !== "model" ? { model: modelKey } : {}),
      ...(streamKey && streamKey !== "stream" ? { stream: streamKey } : {}),
      ...(tokenKey && tokenKey !== "max_tokens"
        ? { max_tokens: tokenKey }
        : {}),
    };
    let responseText;
    const response = resolveLocal(
      schema,
      op?.responses?.["200"]?.content?.["application/json"]?.schema,
    );
    function find(s, prefix = "", depth = 0) {
      s = resolveLocal(schema, s);
      if (depth > 3 || !s?.properties) return;
      for (const [key, v] of Object.entries(s.properties)) {
        const p = prefix ? prefix + "." + key : key,
          child = resolveLocal(schema, v);
        if (
          ["text", "content", "response"].includes(key) &&
          child?.type === "string"
        ) {
          responseText = p;
          return;
        }
        if (child?.type === "object") {
          find(child, p, depth + 1);
          if (responseText) return;
        }
      }
    }
    find(response);
    result.push(
      D.validate({
        ...D.standard(/messages$/.test(safe) ? "anthropic" : "openai"),
        chatRoute: safe,
        requestFields: mapping,
        ...(responseText ? { responseText, streaming: false } : {}),
      }),
    );
  }
  return result;
}
module.exports = { LIBRARY, body, pixel, probe, schemaRecipes };
