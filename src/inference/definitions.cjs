"use strict";
// Generated adapters are bounded data. No expressions, modules, credentials,
// executable commands or lifecycle permissions are accepted in this contract.
const crypto = require("node:crypto");
const CAPABILITIES = Object.freeze([
  "chat.text",
  "chat.streaming",
  "chat.tools",
  "chat.vision",
  "chat.json",
  "tokens.count",
]);
const fields = new Set([
  "model",
  "messages",
  "stream",
  "max_tokens",
  "temperature",
  "top_p",
  "tools",
  "tool_choice",
  "response_format",
]);
const unsafe = new Set(["__proto__", "prototype", "constructor"]);
function inert(value) {
  let n = 0;
  function visit(v, depth) {
    if (++n > 12000 || depth > 14)
      throw Error("Adapter definition exceeds structural bounds");
    if (
      v === null ||
      ["string", "boolean"].includes(typeof v) ||
      (typeof v === "number" && Number.isFinite(v))
    )
      return;
    if (
      !v ||
      typeof v !== "object" ||
      (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype)
    )
      throw Error("Adapter must contain JSON data");
    for (const [k, x] of Object.entries(v)) {
      if (unsafe.has(k)) throw Error("Unsafe adapter key");
      visit(x, depth + 1);
    }
  }
  visit(value, 0);
  const raw = JSON.stringify(value);
  if (Buffer.byteLength(raw) > 65536)
    throw Error("Adapter definition exceeds 64 KiB");
  return JSON.parse(raw);
}
function keys(v, allowed) {
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    Object.keys(v).some((k) => !allowed.includes(k))
  )
    throw Error("Unknown adapter definition fields");
}
function route(v) {
  if (
    typeof v !== "string" ||
    v.length > 200 ||
    !/^\/[A-Za-z0-9_./-]+$/.test(v) ||
    v.startsWith("//") ||
    v.split("/").includes("..") ||
    /(?:^|\/)(?:admin|shutdown|restart|reload|load|unload|delete|exec|config|settings|save)(?:\/|$)/i.test(
      v,
    )
  )
    throw Error("Adapter route is not a bounded inference route");
  return v;
}
function fieldPath(v) {
  if (
    typeof v !== "string" ||
    !/^[$A-Za-z_][A-Za-z0-9_]*(?:\.(?:[A-Za-z_][A-Za-z0-9_]*|[0-9]{1,2})){0,5}$/.test(
      v,
    ) ||
    v.split(".").some((k) => unsafe.has(k))
  )
    throw Error("Invalid adapter field path");
  return v;
}
function get(value, p) {
  return p
    .split(".")
    .reduce(
      (v, k) => (v != null && Object.hasOwn(v, k) ? v[k] : undefined),
      value,
    );
}
function set(value, p, v) {
  const parts = p.split(".");
  let out = value;
  for (const k of parts.slice(0, -1)) {
    if (!Object.hasOwn(out, k)) out[k] = {};
    if (!out[k] || typeof out[k] !== "object" || Array.isArray(out[k]))
      throw Error("Overlapping adapter field mappings");
    out = out[k];
  }
  out[parts.at(-1)] = v;
}
function validate(input) {
  const d = inert(input);
  keys(d, [
    "schema",
    "protocol",
    "chatRoute",
    "countTokensRoute",
    "streaming",
    "requestFields",
    "responseText",
    "settings",
  ]);
  if (
    d.schema !== "inferint.compatibility-adapter/1" ||
    !["openai", "anthropic"].includes(d.protocol) ||
    typeof d.streaming !== "boolean"
  )
    throw Error("Invalid compatibility adapter");
  route(d.chatRoute);
  if (d.countTokensRoute != null) route(d.countTokensRoute);
  keys(d.requestFields || {}, [...fields]);
  const mapped = [];
  for (const [canonical, v] of Object.entries(d.requestFields || {})) {
    fieldPath(v);
    if (fields.has(v.split(".")[0]) && v !== canonical)
      throw Error("Adapter mapping cannot replace another host field");
    if (
      mapped.some(
        (p) => p === v || p.startsWith(v + ".") || v.startsWith(p + "."),
      )
    )
      throw Error("Overlapping adapter field mappings");
    mapped.push(v);
  }
  if (d.responseText != null) {
    fieldPath(d.responseText);
    if (d.streaming)
      throw Error("Custom text paths require non-streaming responses");
  }
  if (d.settings !== undefined) {
    if (!Array.isArray(d.settings) || d.settings.length > 256)
      throw Error("Too many generated settings");
    for (const s of d.settings) {
      keys(s, [
        "scope",
        "key",
        "type",
        "min",
        "max",
        "options",
        "nullable",
        "capability",
      ]);
      if (
        !["request", "startup", "environment", "model"].includes(s.scope) ||
        typeof s.key !== "string" ||
        s.key.length > 160 ||
        !/^[A-Za-z_$-][A-Za-z0-9_.$-]*$/.test(s.key) ||
        ![
          "integer",
          "number",
          "string",
          "boolean",
          "array",
          "object",
          "json",
        ].includes(s.type)
      )
        throw Error("Invalid generated setting");
      if (
        s.capability !== undefined &&
        (!require("./settings-discovery.cjs").BY_ID.has(s.capability) ||
          require("./settings-discovery.cjs").BY_ID.get(s.capability).readOnly)
      )
        throw Error("Invalid configurable capability mapping");
      for (const k of ["min", "max"])
        if (s[k] != null && !Number.isFinite(s[k]))
          throw Error("Invalid generated range");
      if (
        s.options &&
        (!Array.isArray(s.options) ||
          s.options.length > 64 ||
          s.options.some(
            (v) => !["number", "string", "boolean"].includes(typeof v),
          ))
      )
        throw Error("Invalid generated choices");
    }
  }
  return d;
}
const standard = (protocol) =>
  validate({
    schema: "inferint.compatibility-adapter/1",
    protocol,
    chatRoute:
      protocol === "anthropic" ? "/v1/messages" : "/v1/chat/completions",
    ...(protocol === "anthropic"
      ? { countTokensRoute: "/v1/messages/count_tokens" }
      : {}),
    streaming: true,
  });
const hash = (v) =>
  crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
function fingerprint(c, model) {
  const m = c.models?.find((m) => m.id === model);
  if (!m) throw Error("Model is no longer listed");
  return hash({
    base: c.base,
    kind: c.kind,
    protocol: c.protocol,
    version: c.version ?? null,
    model: {
      id: m.id,
      metadata: m.metadata ?? null,
      context: m.context ?? null,
      ...(m.advertised ? { advertised: m.advertised } : {}),
    },
    // Runtime requests use the selected model's window. Compare the server
    // observation used at fitting, independently of that request budget.
    context: (Object.hasOwn(c, "serverContext") ? c.serverContext : c.context) ?? null,
    configuration:
      c.native?.sgServer?.server_args ??
      c.native?.vllmConfig?.config ??
      c.props?.default_generation_settings?.n_ctx ??
      null,
  });
}
// A shipped protocol may fall back to a single JSON reply without changing its mapping.
function shipped(definition) {
  return require("node:util").isDeepStrictEqual(definition, {
    ...standard(definition.protocol),
    streaming: definition.streaming,
  });
}
function acceptsProtocol(c, definition) {
  return (
    !["openai", "anthropic"].includes(c.protocolHint) ||
    definition.protocol === c.protocolHint
  );
}
function profile(c) {
  if (c.compatibilityStale?.includes(c.model))
    throw Error(
      "Compatibility evidence changed or expired; check this model again",
    );
  const p =
    c.compatibilityProfiles && Object.hasOwn(c.compatibilityProfiles, c.model)
      ? c.compatibilityProfiles[c.model]
      : null;
  if (!p || !acceptsProtocol(c, p.definition)) return null;
  if (p.expiresAt <= Date.now() || p.fingerprint !== fingerprint(c, c.model))
    throw Error(
      "Compatibility evidence changed or expired; check this model again",
    );
  const d = validate(p.definition);
  if (
    (!shipped(d) || p.source === "researched-and-tested") &&
    p.reviewedHash !== hash(d)
  )
    throw Error("Review the proposed adapter before using it.");
  return d;
}
module.exports = {
  CAPABILITIES,
  inert,
  route,
  fieldPath,
  get,
  set,
  validate,
  standard,
  shipped,
  acceptsProtocol,
  hash,
  fingerprint,
  profile,
};
