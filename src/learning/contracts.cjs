"use strict";
const { createHash } = require("node:crypto");

const LIMITS = Object.freeze({
  entries: 500,
  text: 12000,
  sourceText: 32000,
  sources: 8,
  proposals: 8,
  snapshot: 12000,
});
const KINDS = Object.freeze(["preference", "fact", "procedure"]);
const STATES = Object.freeze([
  "proposed",
  "accepted",
  "superseded",
  "rejected",
  "forgotten",
]);
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const copy = (value) => structuredClone(value);

function exact(value, fields) {
  if (
    !value ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.keys(value).some((key) => !fields.includes(key))
  )
    throw Error("Invalid learning contract");
}
function text(value, max = LIMITS.text) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(
      value,
    )
  )
    throw Error("Invalid learning text");
  return value.trim();
}
function reference(value) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_.:-]{1,160}$/.test(value))
    throw Error("Invalid learning reference");
  return value;
}
function revision(value) {
  if (!Number.isSafeInteger(value) || value < 1)
    throw Error("Invalid learning revision");
  return value;
}
function scope(value) {
  exact(value, ["ownerId", "projectId"]);
  return {
    ownerId: reference(value.ownerId),
    projectId: value.projectId == null ? null : reference(value.projectId),
  };
}
function sourceRef(value) {
  exact(value, ["id", "revision", "hash"]);
  if (typeof value.hash !== "string" || !/^[a-f0-9]{64}$/.test(value.hash))
    throw Error("Invalid learning source hash");
  return {
    id: reference(value.id),
    revision: revision(value.revision),
    hash: value.hash,
  };
}
function lesson(value) {
  exact(value, ["kind", "key", "text", "scope", "source"]);
  if (
    !KINDS.includes(value.kind) ||
    typeof value.key !== "string" ||
    !/^[a-z][a-z0-9-]{0,63}$/.test(value.key)
  )
    throw Error("Invalid learning kind or key");
  return {
    kind: value.kind,
    key: value.key,
    text: text(value.text),
    scope: scope(value.scope),
    source: sourceRef(value.source),
  };
}
function sameScope(a, b) {
  return a.ownerId === b.ownerId && a.projectId === b.projectId;
}
function family(a, b) {
  return a.kind === b.kind && a.key === b.key && sameScope(a.scope, b.scope);
}
function visible(entry, context) {
  return (
    entry.scope.ownerId === context.ownerId &&
    (entry.scope.projectId === null ||
      entry.scope.projectId === context.projectId)
  );
}
function sync(value) {
  if (value && typeof value.then === "function") {
    Promise.resolve(value).catch(() => {});
    throw Error("Learning host checks and storage must be synchronous");
  }
  return value;
}
function versioned(entry, expectedRevision) {
  revision(expectedRevision);
  if (!entry || entry.revision !== expectedRevision)
    throw Error("Learning entry changed; refresh before continuing");
}
module.exports = {
  LIMITS,
  KINDS,
  STATES,
  hash,
  copy,
  exact,
  text,
  reference,
  revision,
  scope,
  sourceRef,
  lesson,
  sameScope,
  family,
  visible,
  sync,
  versioned,
};
