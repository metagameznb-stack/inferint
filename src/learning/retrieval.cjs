"use strict";
const C = require("./contracts.cjs");
function contextEntry(entry) {
  return {
    id: entry.id,
    revision: entry.revision,
    kind: entry.kind,
    key: entry.key,
    text: entry.text,
    scope: C.copy(entry.scope),
    source: C.copy(entry.source),
  };
}
function admitted(records, context, eligible) {
  const selected = new Map();
  for (const entry of records) {
    if (!C.visible(entry, context) || !eligible(entry)) continue;
    const key = entry.kind + ":" + entry.key,
      prior = selected.get(key);
    if (!prior || entry.scope.projectId !== null) selected.set(key, entry);
  }
  return [...selected.values()];
}
function generation(records) {
  return C.hash(
    records
      .map((entry) => [entry.id, entry.revision])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}
function buildSnapshot(
  records,
  context,
  { query = "", maxChars = C.LIMITS.snapshot } = {},
  eligible,
) {
  if (
    typeof query !== "string" ||
    query.length > 500 ||
    !Number.isSafeInteger(maxChars) ||
    maxChars < 1 ||
    maxChars > C.LIMITS.snapshot
  )
    throw Error("Invalid learning context budget");
  const current = admitted(records, context, eligible),
    words = query.toLowerCase().match(/[\p{L}\p{N}_-]+/gu) || [];
  const ranked = current
    .map((entry) => ({
      entry,
      score: words.filter((word) =>
        (entry.key + " " + entry.text).toLowerCase().includes(word),
      ).length,
    }))
    .filter(
      ({ entry, score }) =>
        entry.kind === "preference" || !words.length || score > 0,
    )
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.entry.updatedAt - a.entry.updatedAt ||
        a.entry.id.localeCompare(b.entry.id),
    );
  const entries = [];
  let used = 0;
  for (const { entry } of ranked) {
    const item = contextEntry(entry),
      size = JSON.stringify(item).length;
    if (used + size > maxChars) continue;
    entries.push(item);
    used += size;
  }
  const snapshot = {
    schema: "inferint.learning-snapshot/1",
    scope: C.copy(context),
    authority: "reference-only",
    generation: generation(current),
    entries,
  };
  return { ...snapshot, fingerprint: C.hash(snapshot) };
}
module.exports = { buildSnapshot, contextEntry, admitted, generation };
