"use strict";
const D = require("./definitions.cjs");
const VERSION = "2023-06-01"; // Widely implemented Messages compatibility version.
function headers(protocol, key = "") {
  return {
    "Content-Type": "application/json",
    ...(protocol === "anthropic"
      ? { "anthropic-version": VERSION, ...(key ? { "x-api-key": key } : {}) }
      : key
        ? { Authorization: "Bearer " + key }
        : {}),
  };
}
function image(part) {
  const raw = part.image_url?.url,
    m = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(
      raw || "",
    );
  if (!m)
    throw Error("Messages image input requires supported inline image data");
  return {
    type: "image",
    source: { type: "base64", media_type: m[1], data: m[2] },
  };
}
function messages(input) {
  const out = [],
    system = [];
  for (const m of input) {
    if (m.role === "system") {
      if (typeof m.content !== "string")
        throw Error("Messages system instructions must be text");
      system.push({ type: "text", text: m.content });
      continue;
    }
    let role = m.role,
      content = [];
    if (role === "tool") {
      role = "user";
      content = [
        {
          type: "tool_result",
          tool_use_id: m.tool_call_id,
          content:
            typeof m.content === "string"
              ? m.content
              : JSON.stringify(m.content),
        },
      ];
    } else {
      if (!["user", "assistant"].includes(role))
        throw Error("Unsupported Messages role");
      if (typeof m.content === "string" && m.content)
        content.push({ type: "text", text: m.content });
      else if (Array.isArray(m.content))
        for (const p of m.content) {
          if (p.type === "text") content.push({ type: "text", text: p.text });
          else if (p.type === "image_url") content.push(image(p));
          else throw Error("Unsupported Messages content");
        }
      for (const t of m.tool_calls || [])
        content.push({
          type: "tool_use",
          id: t.id,
          name: t.function.name,
          input: JSON.parse(t.function.arguments || "{}"),
        });
    }
    if (!content.length) content = [{ type: "text", text: " " }];
    const previous = out.at(-1);
    if (previous?.role === role) previous.content.push(...content);
    else out.push({ role, content });
  }
  return { messages: out, ...(system.length ? { system } : {}) };
}
function compile(definition, body, { stream = definition.streaming } = {}) {
  const d = D.validate(definition);
  let request;
  if (d.protocol === "anthropic") {
    request = {
      model: body.model,
      ...messages(body.messages),
      max_tokens: body.max_tokens,
      stream,
    };
    for (const k of ["temperature", "top_p", "top_k", "stop_sequences"])
      if (body[k] != null) request[k] = body[k];
    if (body.tools?.length)
      request.tools = body.tools.map((t) => ({
        name: t.function.name,
        description: t.function.description || "",
        input_schema: t.function.parameters,
      }));
    if (body.tool_choice) {
      const t = body.tool_choice;
      request.tool_choice =
        typeof t === "string"
          ? { type: t === "required" ? "any" : t }
          : t.type === "function"
            ? { type: "tool", name: t.function.name }
            : t;
    }
  } else {
    request = { ...body, stream };
    if (!stream) delete request.stream_options;
  }
  for (const [canonical, path] of Object.entries(d.requestFields || {})) {
    if (!Object.hasOwn(request, canonical) || path === canonical) continue;
    const value = request[canonical];
    delete request[canonical];
    D.set(request, path, value);
  }
  return { route: d.chatRoute, body: request, protocol: d.protocol, stream };
}
function normalize(d) {
  const blocks = new Map();
  let stopped = false,
    usage = {};
  return {
    get stopped() {
      return stopped;
    },
    consume(frame) {
      if (frame.error || frame.type === "error")
        throw Error(frame.error?.message || "Inference stream error");
      if (d.responseText) {
        const text = D.get(frame, d.responseText);
        if (typeof text !== "string")
          throw Error("Configured response field did not contain text");
        stopped = true;
        return { text };
      }
      if (d.protocol === "openai") {
        const choice = frame.choices?.[0];
        if (choice?.finish_reason != null) stopped = true;
        const delta = choice?.delta || choice?.message || {};
        if (frame.usage) usage = frame.usage;
        return {
          text: delta.content || "",
          reasoning: delta.reasoning_content || delta.reasoning || "",
          calls: delta.tool_calls || [],
          usage,
        };
      }
      if (frame.type === "message") {
        stopped = frame.stop_reason != null;
        usage = {
          prompt_tokens: frame.usage?.input_tokens,
          completion_tokens: frame.usage?.output_tokens,
        };
        return {
          text: (frame.content || [])
            .filter((c) => c.type === "text")
            .map((c) => c.text)
            .join(""),
          reasoning: (frame.content || [])
            .filter((c) => c.type === "thinking")
            .map((c) => c.thinking)
            .join(""),
          calls: (frame.content || [])
            .filter((c) => c.type === "tool_use")
            .map((c, i) => ({
              index: i,
              id: c.id,
              function: { name: c.name, arguments: JSON.stringify(c.input) },
            })),
          usage,
        };
      }
      if (frame.type === "message_start") {
        usage.prompt_tokens = frame.message?.usage?.input_tokens;
        usage.completion_tokens = frame.message?.usage?.output_tokens || 0;
      }
      if (frame.type === "message_delta") {
        if (frame.usage?.output_tokens != null)
          usage.completion_tokens = frame.usage.output_tokens;
      }
      if (frame.type === "message_stop") stopped = true;
      if (frame.type === "content_block_start") {
        const b = frame.content_block;
        blocks.set(frame.index, b);
        if (b?.type === "tool_use")
          return {
            calls: [
              {
                index: frame.index,
                id: b.id,
                function: {
                  name: b.name,
                  arguments:
                    b.input && Object.keys(b.input).length
                      ? JSON.stringify(b.input)
                      : "",
                },
              },
            ],
          };
        if (b?.type === "text") return { text: b.text || "" };
        if (b?.type === "thinking") return { reasoning: b.thinking || "" };
      }
      if (frame.type === "content_block_delta") {
        const delta = frame.delta || {};
        if (delta.type === "text_delta") return { text: delta.text || "" };
        if (delta.type === "thinking_delta")
          return { reasoning: delta.thinking || "" };
        if (
          delta.type === "input_json_delta" &&
          blocks.get(frame.index)?.type === "tool_use"
        )
          return {
            calls: [
              {
                index: frame.index,
                function: { arguments: delta.partial_json || "" },
              },
            ],
          };
      }
      return { usage };
    },
  };
}
async function readJson(response, limit = 2 * 1024 ** 2) {
  const reader = response.body.getReader(),
    parts = [];
  let n = 0;
  try {
    while (true) {
      const p = await reader.read();
      if (p.done) break;
      if ((n += p.value.byteLength) > limit)
        throw Error("Inference JSON exceeds response budget");
      parts.push(p.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}
async function complete(
  c,
  key,
  body,
  {
    definition = D.profile(c) ||
      D.standard(c.protocol === "anthropic" ? "anthropic" : "openai"),
    signal,
    onDelta = () => {},
    fetcher = fetch,
    stream = definition.streaming,
  } = {},
) {
  const active =
    c.compatibilityProfiles && Object.hasOwn(c.compatibilityProfiles, c.model)
      ? c.compatibilityProfiles[c.model]
      : null;
  if (active && active.authorityHash !== D.hash(key))
    throw Error("Connection credentials changed; check compatibility again");
  const d = D.validate(definition),
    request = compile(d, body, { stream }),
    response = await fetcher(c.base + request.route, {
      method: "POST",
      headers: headers(d.protocol, key),
      body: JSON.stringify(request.body),
      redirect: "error",
      signal,
    });
  if (!response.ok) {
    const error = Error("Inference HTTP " + response.status);
    error.status = response.status;
    throw error;
  }
  const decoder = normalize(d),
    calls = new Map(),
    guard = new (require("../tasks/output-guard.cjs").OutputGuard)();
  let content = "",
    reasoning = "",
    usage = null,
    chunks = 0,
    first = null,
    last = null,
    doneMarker = false;
  const consume = (j) => {
    const value = decoder.consume(j);
    if (
      (typeof value.text !== "string" && value.text != null) ||
      (typeof value.reasoning !== "string" && value.reasoning != null)
    )
      throw Error("Invalid inference delta");
    if (value.text) {
      content += value.text;
      onDelta({ text: value.text });
      chunks++;
    }
    if (value.reasoning) {
      reasoning += value.reasoning;
      onDelta({ reasoning: value.reasoning });
    }
    if (value.text || value.reasoning || value.calls?.length) {
      first ??= Date.now();
      last = Date.now();
    }
    if (value.usage) usage = value.usage;
    for (const t of value.calls || []) {
      const index = t.index ?? 0,
        call = calls.get(index) || {
          id: "",
          type: "function",
          function: { name: "", arguments: "" },
        };
      if (t.id) call.id = t.id;
      if (t.function?.name) call.function.name += t.function.name;
      if (t.function?.arguments) {
        if (typeof t.function.arguments !== "string")
          throw Error("Invalid streamed tool arguments");
        call.function.arguments += t.function.arguments;
        const loop = guard.observe("tool " + index, t.function.arguments);
        if (loop) {
          const error = Error(loop.message);
          error.code = "OUTPUT_LOOP";
          error.partialToolCalls = [...calls.values(), call];
          throw error;
        }
      }
      calls.set(index, call);
    }
  };
  const sse = (response.headers.get("content-type") || "").includes(
    "text/event-stream",
  );
  if (sse) {
    const reader = response.body.getReader(),
      utf8 = new TextDecoder();
    let buffer = "",
      received = 0,
      data = [];
    const line = (value) => {
      if (value === "") {
        if (data.length) {
          const raw = data.join("\n");
          data = [];
          if (raw === "[DONE]" && d.protocol === "openai") {
            doneMarker = true;
            return;
          }
          consume(JSON.parse(raw));
        }
      } else if (value.startsWith("data:"))
        data.push(value.slice(5).trimStart());
    };
    try {
      while (true) {
        const p = await reader.read();
        if (p.done) break;
        if ((received += p.value.byteLength) > 16 * 1024 ** 2)
          throw Error("Inference stream exceeds 16 MiB");
        buffer += utf8.decode(p.value, { stream: true });
        if (buffer.length > 4 * 1024 ** 2)
          throw Error("Inference frame exceeds 4 MiB");
        let i;
        while ((i = buffer.indexOf("\n")) >= 0) {
          line(buffer.slice(0, i).replace(/\r$/, ""));
          buffer = buffer.slice(i + 1);
        }
      }
      buffer += utf8.decode();
      if (buffer) line(buffer.replace(/\r$/, ""));
      line("");
    } finally {
      await reader.cancel().catch(() => {});
    }
  } else consume(await readJson(response, 16 * 1024 ** 2));
  signal?.throwIfAborted();
  if (!decoder.stopped && !doneMarker)
    throw require("./incomplete.cjs").incomplete(content, reasoning, [
      ...calls.values(),
    ]);
  if (usage) {
    usage = {
      ...usage,
      total_tokens:
        usage.total_tokens ??
        (usage.prompt_tokens || 0) + (usage.completion_tokens || 0),
    };
  }
  return {
    content,
    reasoning,
    usage,
    timings: null,
    tool_calls: [...calls.values()],
    streamed: sse,
    streamChunks: chunks,
    clientDecodeTokensPerSecond:
      first != null && last > first && usage?.completion_tokens > 1
        ? (usage.completion_tokens - 1) / ((last - first) / 1000)
        : null,
  };
}
module.exports = {
  VERSION,
  headers,
  messages,
  compile,
  normalize,
  readJson,
  complete,
};
