"use strict";
// A deliberately small, typed setup profile. Never serialize the state database:
// it also contains conversations, credentials, permissions and live machine data.
const crypto = require("node:crypto");
const { normalizeBase } = require("../core.cjs");
const { policy } = require("../optimization/constraints.cjs");
const manifest = require("../capabilities/manifest.cjs");
const settings = require("../../schemas/control-settings.json");
const Master = require("../master-prompt.cjs");
const MAX_BYTES = 512 * 1024;
const ID =
  /^\d{8}T\d{9}Z-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hash = (value) =>
  crypto
    .createHash("sha256")
    .update(
      typeof value === "string" || Buffer.isBuffer(value)
        ? value
        : JSON.stringify(value),
    )
    .digest("hex");
function object(value, keys) {
  if (
    !value ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.keys(value).some((k) => !keys.includes(k))
  )
    throw Error("Unexpected setup snapshot fields");
}
function text(value, max) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\x00-\x08\x0b-\x1f]/.test(value)
  )
    throw Error("Invalid setup snapshot text");
  return value;
}
function array(value, max) {
  if (!Array.isArray(value) || value.length > max)
    throw Error("Setup snapshot list exceeds limits");
  return value;
}
function preset(value) {
  object(
    value,
    settings.map((s) => s.id),
  );
  const result = {};
  for (const def of settings)
    if (Object.hasOwn(value, def.id)) {
      const v = value[def.id];
      if (
        !Number.isFinite(v) ||
        (def.type === "integer" && !Number.isSafeInteger(v)) ||
        v < def.min ||
        v > def.max
      )
        throw Error("Invalid generation preset: " + def.id);
      result[def.id] = v;
    }
  return result;
}
function endpoint(value) {
  text(value, 2000);
  return normalizeBase(value);
}
function payload(value) {
  object(value, [
    "resourcePolicy",
    "connections",
    "presets",
    "skills",
    "masterPrompt",
  ]);
  const connections = array(value.connections, 128).map((c) => {
    object(c, ["base", "kind", "models"]);
    return {
      base: endpoint(c.base),
      kind: text(c.kind, 80),
      models: array(c.models, 256).map((m) => text(m, 500)),
    };
  });
  const presets = array(value.presets, 128).map((p) => {
    object(p, ["base", "model", "overrides"]);
    return {
      base: endpoint(p.base),
      model: text(p.model, 500),
      overrides: preset(p.overrides),
    };
  });
  const skills = array(value.skills, 32).map((s) => {
    if (s?.kind !== "skill" || s.schema !== "inferint.capability/2")
      throw Error("Only instruction-only skills can be backed up");
    const v = manifest.validate(s);
    return {
      schema: v.schema,
      kind: v.kind,
      name: v.name,
      description: v.description,
      instructions: v.instructions,
    };
  });
  if (new Set(skills.map(hash)).size !== skills.length)
    throw Error("Duplicate setup skills");
  return {
    resourcePolicy: policy(value.resourcePolicy),
    connections,
    presets,
    skills,
    ...(Object.hasOwn(value, "masterPrompt")
      ? { masterPrompt: Master.validatePortable(value.masterPrompt) }
      : {}),
  };
}
function skillsAvailable(capabilities) {
  const available = [];
  let unavailable = 0;
  for (const row of Object.values(capabilities?.registry?.entries || {})) {
    try {
      const artifact = capabilities.artifact(
        row.id,
        row.activeVersion || row.version,
      );
      if (artifact.manifest?.kind !== "skill") continue;
      const skill = manifest.validate(artifact.manifest);
      available.push({ id: row.id, name: skill.name, manifest: skill });
    } catch {
      unavailable++;
    }
  }
  return {
    available: available.sort((a, b) => a.id.localeCompare(b.id)),
    unavailable,
  };
}
function capture(store, capabilities, options) {
  object(options, ["includeReferences", "skillIds"]);
  if (typeof options.includeReferences !== "boolean")
    throw Error("Choose whether to include connection references");
  const ids = array(options.skillIds, 32);
  if (
    ids.some((id) => typeof id !== "string") ||
    new Set(ids).size !== ids.length
  )
    throw Error("Choose unique registered skills");
  const available = skillsAvailable(capabilities).available;
  const skills = [...ids].sort().map((id) => {
    const selected = available.find((s) => s.id === id);
    if (!selected)
      throw Error("A selected skill is no longer available. Review again.");
    return selected.manifest;
  });
  return payload({
    resourcePolicy: policy(store.state.resourcePolicy || {}),
    masterPrompt: Master.portable(store.state.masterPrompt),
    connections: options.includeReferences
      ? (store.state.connections || []).map((c) => ({
          base: c.base,
          kind: c.kind || "generic",
          models: (c.models || []).map((m) => m.id),
        }))
      : [],
    presets: options.includeReferences
      ? Object.values(store.state.runnerControls || {})
          .map((b) => ({
            base: b.base,
            model: b.model,
            overrides: Object.fromEntries(
              settings
                .filter((s) => Object.hasOwn(b.overrides || {}, s.id))
                .map((s) => [s.id, b.overrides[s.id]]),
            ),
          }))
          .filter((b) => Object.keys(b.overrides).length)
      : [],
    skills,
  });
}
function create(
  data,
  {
    name,
    now = Date.now(),
    appVersion = require("../../package.json").version,
  } = {},
) {
  const clean = payload(data);
  const result = {
    schema: Object.hasOwn(clean, "masterPrompt")
      ? "inferint.setup-snapshot/2"
      : "inferint.setup-snapshot/1",
    id:
      new Date(now).toISOString().replace(/[-:.]/g, "") +
      "-" +
      crypto.randomUUID(),
    name: text(name, 100),
    created: new Date(now).toISOString(),
    appVersion,
    payload: clean,
    sha256: hash(clean),
  };
  encode(result);
  return result;
}
function validate(value) {
  object(value, [
    "schema",
    "id",
    "name",
    "created",
    "appVersion",
    "payload",
    "sha256",
  ]);
  if (
    !["inferint.setup-snapshot/1", "inferint.setup-snapshot/2"].includes(
      value.schema,
    ) ||
    !ID.test(value.id) ||
    !/^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/.test(value.appVersion)
  )
    throw Error("Unsupported setup snapshot");
  if (
    typeof value.created !== "string" ||
    !Number.isFinite(Date.parse(value.created)) ||
    new Date(value.created).toISOString() !== value.created ||
    !value.id.startsWith(value.created.replace(/[-:.]/g, ""))
  )
    throw Error("Invalid snapshot creation time");
  const clean = payload(value.payload);
  if (
    (value.schema === "inferint.setup-snapshot/2") !==
    Object.hasOwn(clean, "masterPrompt")
  )
    throw Error("Master prompt does not match the snapshot format");
  if (value.sha256 !== hash(clean))
    throw Error("Setup snapshot checksum mismatch");
  return {
    schema: value.schema,
    id: value.id,
    name: text(value.name, 100),
    created: value.created,
    appVersion: value.appVersion,
    payload: clean,
    sha256: value.sha256,
  };
}
function encode(value) {
  const bytes = Buffer.from(JSON.stringify(validate(value), null, 2) + "\n");
  if (bytes.length > MAX_BYTES)
    throw Error("Setup snapshot exceeds 512 KiB; select fewer skills");
  return bytes;
}
function decode(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_BYTES)
    throw Error("Setup snapshot exceeds limits");
  return validate(
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
  );
}
module.exports = {
  MAX_BYTES,
  ID,
  hash,
  payload,
  capture,
  skillsAvailable,
  create,
  validate,
  encode,
  decode,
};
