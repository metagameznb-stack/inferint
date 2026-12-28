"use strict";
// Provisioning execution — Phase 2 of docs/plans/2026-12-28-model-provisioning.md.
//
// Thin orchestration over INJECTED primitives so the whole path is unit-testable
// without Electron or network:
//   install  — setup-model.install (pinned download -> size+sha256 verify ->
//              GGUF architecture check -> register; consent dialog supplied by caller)
//   research — model-currency.research (live HF scan for a capability scope)
//
// Policy: chat capabilities provision the smallest pinned minimal profile from
// the Phase 1 plan. Non-chat capabilities resolve their pin live from HF at
// provision time (revision sha + LFS sha256 captured from the API) and adopt
// it through the SAME verified install path via setup-model.fromAdoption.
// Nothing is ever fabricated: if HF cannot supply a verified descriptor, the
// provision fails honestly — unknown stays unknown.
//
// This module performs no downloads and no side effects of its own; it returns
// a receipt the caller persists.

function receiptFor(capability, model, file, reused) {
  return {
    capability,
    modelId: model.id,
    repo: model.repo || null,
    file,
    sha256: model.sha256 || null,
    sizeBytes: model.downloadBytes,
    reused: !!reused,
    at: new Date().toISOString(),
  };
}

// Pick the first shortlist entry that carries a verified adoption descriptor
// (revision + file sha256). The currency pipeline already ranks entries by fit
// against observed hardware; we take the best VERIFIABLE one, never invent a
// pin for an unverifiable entry.
// Catalog-minimum family per capability (the setup-fit minimums): adoption
// prefers the planned family so provisioning delivers the model the plan
// promised (Qwen2-VL 2B for vision, Whisper Small for speech), not merely the
// largest verified file within budget (Phase 5: a Persian whisper-large-v3-turbo
// fine-tune won the budget race over whisper-small). Family match is a
// substring test on repoId, case-insensitive; no family known -> no preference.
const MINIMAL_FAMILY = Object.freeze({
  vision: "qwen2-vl",
  speech: "whisper-small",
  embeddings: "qwen3-embedding",
  image: "klein",
});

function pickDescriptor(shortlist, budgetBytes, family) {
  const verified = [];
  for (const entry of Array.isArray(shortlist) ? shortlist : []) {
    const adoption = Array.isArray(entry && entry.adoption) ? entry.adoption : [];
    for (const descriptor of adoption) verified.push({ entry, descriptor });
  }
  if (!verified.length) return null;
  const budget = Number.isSafeInteger(budgetBytes) && budgetBytes > 0 ? budgetBytes : null;
  const sizeOf = (v) => (Number.isSafeInteger(v.descriptor.sizeBytes) ? v.descriptor.sizeBytes : null);
  if (budget) {
    // Strict minimal: only verified models within the planned budget are
    // adopted. A model many times the plan size is not "the minimal model"
    // the provisioning prompt promises — when nothing verified fits, the
    // honest answer is "none" (the swap/recommendation route covers the rest).
    const within = verified.filter((v) => sizeOf(v) !== null && sizeOf(v) <= budget);
    if (!within.length) return null;
    // Planned family first (the model the plan promised); within each group,
    // the largest that fits = most capable choice at minimum size.
    const fam = typeof family === "string" && family ? family.toLowerCase() : null;
    const inFamily = (v) =>
      !fam || String(v.entry.repoId || "").toLowerCase().includes(fam);
    const famWithin = within.filter(inFamily);
    const pool = famWithin.length ? famWithin : within;
    return [...pool].sort((a, b) => sizeOf(b) - sizeOf(a))[0];
  }
  // No budget: smallest verified descriptor (deterministic; ties keep order).
  const sorted = [...verified].sort((a, b) => {
    const as = sizeOf(a), bs = sizeOf(b);
    if (as === null || bs === null || as === bs) return 0;
    return as - bs;
  });
  return sorted[0];
}

async function provision({
  record, // Phase 1 plan record for one capability
  hardware, // inspectFit summary for live research
  install, // setup-model.install (injected)
  research, // (scope, hardware) -> currency result (injected)
  fromAdoption, // setup-model.fromAdoption (injected)
  confirm, // caller-supplied consent (injected; required)
  signal,
  progress,
} = {}) {
  if (!record || typeof record !== "object")
    throw Error("No provisioning record.");
  const capability = record.capability;
  if (record.gap === "present")
    return { skipped: "present", capability };
  if (record.gap !== "provision")
    throw Error(
      record.gap === "insufficient-hardware"
        ? "This machine does not meet the minimum requirements for " +
            capability +
            "."
        : "Hardware evidence is insufficient to provision " + capability + ".",
    );
  if (typeof confirm !== "function")
    throw Error("Provisioning requires explicit user consent.");
  const shared = { confirm, signal, progress };
  if (capability === "chat") {
    if (!record.plan || record.pinStatus !== "pinned")
      throw Error("Chat provisioning requires a pinned minimal profile.");
    const result = await install({ ...shared, id: record.minimum.id });
    if (result && result.cancelled) return { cancelled: true, capability };
    return {
      receipt: receiptFor(capability, pinnedModel(record), result.file, result.reused),
      capability,
    };
  }
  // Non-chat: resolve the pin live, adopt through the same verified path.
  if (typeof research !== "function")
    throw Error("Live pin resolution is unavailable for " + capability + ".");
  const result = await research(capability, hardware);
  const picked = pickDescriptor(result && result.shortlist, record.requiredBytes, MINIMAL_FAMILY[capability]);
  if (!picked)
    throw Error(
      "No verified Hugging Face model could be resolved for " +
        capability +
        ". Nothing was downloaded.",
    );
  const model = fromAdoption(picked.descriptor);
  const installed = await install({ ...shared, model });
  if (installed && installed.cancelled) return { cancelled: true, capability };
  return {
    receipt: receiptFor(capability, model, installed.file, installed.reused),
    capability,
  };
}

// The chat pin as a model-shaped object for the receipt (id/repo/sha256/size).
function pinnedModel(record) {
  const plan = record.plan || {};
  return {
    id: record.minimum ? record.minimum.id : plan.repo + ":" + plan.filename,
    repo: plan.repo || null,
    sha256: plan.sha256 || null,
    downloadBytes: record.requiredBytes,
  };
}

module.exports = { provision, pickDescriptor, receiptFor };