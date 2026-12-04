"use strict";
// Reuse the notebook provider's identity checks, prefixes and serialized lease.
// This operation creates no notebook, generation or selection and stores no text.
const crypto = require("node:crypto");
const { exact } = require("../../runtime/store.cjs");
function profiles(semantic) {
  semantic.memory.authority();
  return semantic.db
    .prepare("SELECT id FROM memory_embedding_profiles")
    .all()
    .map((r) => semantic.profileSummary(semantic.profile(r.id)));
}
async function embed(semantic, input) {
  exact(input, ["profileId", "profileHash", "kind", "text", "requestId"]);
  semantic.memory.authority();
  if (
    !input ||
    !["query", "document"].includes(input.kind) ||
    typeof input.text !== "string" ||
    !input.text.trim() ||
    input.text.length > 1800 ||
    !/^[a-f0-9-]{36}$/.test(input.requestId) ||
    semantic.requests.has(input.requestId) ||
    semantic.requests.size >= 8
  )
    throw Error("Invalid or overloaded project embedding request");
  const profile = semantic.profile(input.profileId);
  if (profile.profileHash !== input.profileHash)
    throw Error("Project embedding profile changed");
  const revision = semantic.runtime.revision("memory"),
    controller = new AbortController();
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(90000),
  ]);
  semantic.requests.set(input.requestId, controller);
  try {
    const provider = semantic.provider(profile);
    const mediaGuard = () => {
      const r = semantic.runtime,
        s = r.speech;
      if (
        r.vision?.job ||
        s?.busy ||
        s?.capture ||
        s?.playback ||
        s?.playbackStarting ||
        s?.pending?.size
      )
        throw Error(
          "Active speech or vision has priority over project embeddings",
        );
    };
    mediaGuard();
    const result = await semantic.lease(
      () => {
        mediaGuard();
        return input.kind === "query"
          ? provider.query(input.text, signal)
          : provider.segments(
              { start: 0, end: input.text.length, text: input.text },
              signal,
            );
      },
      signal,
      input.kind === "query" ? 0 : 2,
    );
    signal.throwIfAborted();
    semantic.memory.authority();
    if (semantic.runtime.revision("memory") !== revision)
      throw Error("Project memory permission changed");
    const parts =
      input.kind === "query"
        ? [{ start: 0, end: input.text.length, vector: result }]
        : result;
    if (!parts.length || parts.length > 12)
      throw Error(
        "Choose a profile with a larger project embedding token budget",
      );
    return {
      profileHash: profile.profileHash,
      dimension: profile.dimension,
      parts: parts.map((p) => ({
        start: p.start,
        end: p.end,
        textHash: crypto
          .createHash("sha256")
          .update(input.text.slice(p.start, p.end))
          .digest("hex"),
        data: Buffer.from(
          p.vector.buffer,
          p.vector.byteOffset,
          p.vector.byteLength,
        ).toString("base64"),
      })),
    };
  } finally {
    semantic.requests.delete(input.requestId);
  }
}
module.exports = { profiles, embed };
