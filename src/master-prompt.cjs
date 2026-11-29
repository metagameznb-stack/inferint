"use strict";
// Standing instructions are explicit owner settings. Retrieval and imported
// documents cannot update them; tool/OS permissions remain enforced by the host.
const crypto = require("node:crypto");
const MAX_TEXT = 16000,
  MAX_VERSIONS = 100,
  MAX_HISTORY_BYTES = 1024 * 1024;
const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hash = (text) => crypto.createHash("sha256").update(text).digest("hex");
function object(value, keys) {
  if (
    !value ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.keys(value).some((k) => !keys.includes(k))
  )
    throw Error("Unexpected master prompt fields");
}
function text(value) {
  // Normalize Windows line endings before rejecting control characters. A pasted
  // or imported CRLF prompt is ordinary text, not an invalid control sequence.
  const normalized =
    typeof value === "string" ? value.replace(/\r\n?/g, "\n") : value;
  if (
    typeof value !== "string" ||
    value.length > MAX_TEXT ||
    Buffer.byteLength(value) > 65536 ||
    /[\x00-\x08\x0b-\x1f\x7f]/.test(normalized)
  )
    throw Error(
      "Use at most 16,000 characters of plain text for standing instructions",
    );
  return normalized;
}
function validate(value) {
  object(value, ["schema", "activeVersion", "versions"]);
  if (
    value.schema !== "inferint.master-prompt/1" ||
    !Array.isArray(value.versions) ||
    !value.versions.length ||
    value.versions.length > MAX_VERSIONS ||
    Buffer.byteLength(JSON.stringify(value)) > MAX_HISTORY_BYTES
  )
    throw Error("Master prompt history exceeds its supported limits");
  const ids = new Set();
  const versions = value.versions.map((v) => {
    object(v, ["id", "created", "text", "sha256", "note", "restoredFrom"]);
    if (
      !UUID.test(v.id) ||
      ids.has(v.id) ||
      typeof v.created !== "string" ||
      !Number.isFinite(Date.parse(v.created)) ||
      new Date(v.created).toISOString() !== v.created ||
      typeof v.note !== "string" ||
      v.note.length > 200 ||
      /[\x00-\x1f\x7f]/.test(v.note) ||
      (v.restoredFrom !== null &&
        v.restoredFrom !== "built-in" &&
        !ids.has(v.restoredFrom))
    )
      throw Error("Invalid master prompt history");
    const clean = text(v.text);
    if (clean !== v.text || hash(clean) !== v.sha256)
      throw Error("Master prompt checksum mismatch");
    ids.add(v.id);
    return {
      id: v.id,
      created: v.created,
      text: clean,
      sha256: v.sha256,
      note: v.note,
      restoredFrom: v.restoredFrom,
    };
  });
  if (value.activeVersion !== versions.at(-1).id)
    throw Error("Invalid active master prompt version");
  return { schema: value.schema, activeVersion: value.activeVersion, versions };
}
function current(value) {
  if (value === undefined || value === null)
    return { revision: "built-in", text: "", sha256: hash("") };
  const saved = validate(value),
    version = saved.versions.at(-1);
  return { revision: version.id, text: version.text, sha256: version.sha256 };
}
function portable(value) {
  const active = current(value);
  return {
    schema: "inferint.master-prompt-profile/1",
    text: active.text,
    sha256: active.sha256,
  };
}
function validatePortable(value) {
  object(value, ["schema", "text", "sha256"]);
  const clean = text(value.text);
  if (
    value.schema !== "inferint.master-prompt-profile/1" ||
    clean !== value.text ||
    hash(clean) !== value.sha256
  )
    throw Error("Invalid portable master prompt or checksum");
  return { schema: value.schema, text: clean, sha256: value.sha256 };
}
function append(
  previous,
  { text: input, note = "", restoredFrom = null },
  now = Date.now(),
) {
  const saved = previous ? validate(previous) : { versions: [] };
  const version = {
    id: crypto.randomUUID(),
    created: new Date(now).toISOString(),
    text: text(input),
    note,
    restoredFrom,
  };
  version.sha256 = hash(version.text);
  return validate({
    schema: "inferint.master-prompt/1",
    activeVersion: version.id,
    versions: [...saved.versions, version],
  });
}
class MasterPrompt {
  constructor({
    store,
    busy = () => false,
    onChanged = () => {},
    now = Date.now,
  }) {
    Object.assign(this, { store, busy, onChanged, now });
    this.previews = new Map();
  }
  status() {
    const active = current(this.store.state.masterPrompt),
      saved = this.store.state.masterPrompt;
    const { BASE, basePrompt } = require("./prompts.cjs");
    return {
      ...active,
      builtIn: BASE,
      effective: basePrompt(saved),
      busy: !!this.busy(),
      maxCharacters: MAX_TEXT,
      maxVersions: MAX_VERSIONS,
      history: saved
        ? validate(saved)
            .versions.slice()
            .reverse()
            .map(({ text: _text, ...meta }) => meta)
        : [],
    };
  }
  version(id) {
    if (id === "built-in") return { id, text: "", sha256: hash("") };
    const saved = this.store.state.masterPrompt
      ? validate(this.store.state.masterPrompt)
      : null;
    const version = saved?.versions.find((v) => v.id === id);
    if (!version)
      throw Error("The selected master prompt version is unavailable");
    return version;
  }
  prepare({ expectedRevision, text: input, note = "", restoreVersion } = {}) {
    const active = current(this.store.state.masterPrompt);
    if (expectedRevision !== active.revision)
      throw Error(
        "Standing instructions changed elsewhere. Reload before saving.",
      );
    if (this.busy())
      throw Error(
        "Wait for active work to finish before changing standing instructions",
      );
    const restored =
      restoreVersion === undefined ? null : this.version(restoreVersion);
    const next = append(
      this.store.state.masterPrompt,
      {
        text: restored ? restored.text : input,
        note,
        restoredFrom: restored?.id || null,
      },
      this.now(),
    );
    const token = crypto.randomUUID();
    this.previews.clear();
    this.previews.set(token, {
      before: JSON.stringify(this.store.state.masterPrompt),
      next,
      expires: this.now() + 300000,
    });
    return {
      token,
      text: next.versions.at(-1).text,
      effective: require("./prompts.cjs").basePrompt(next),
      restoredFrom: restored?.id || null,
    };
  }
  apply(token) {
    const p = this.previews.get(token);
    if (
      !p ||
      p.expires < this.now() ||
      p.before !== JSON.stringify(this.store.state.masterPrompt)
    )
      throw Error("Master prompt review changed or expired. Review again.");
    if (this.busy())
      throw Error(
        "Wait for active work to finish before changing standing instructions",
      );
    this.previews.delete(token);
    const before = this.store.state.masterPrompt;
    this.store.state.masterPrompt = validate(p.next);
    try {
      this.store.save();
    } catch (error) {
      this.store.state.masterPrompt = before;
      throw error;
    }
    this.onChanged();
    return this.status();
  }
}
module.exports = {
  MasterPrompt,
  current,
  portable,
  validatePortable,
  validate,
  append,
  text,
  hash,
};
