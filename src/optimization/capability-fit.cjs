"use strict";
// Adaptive per-capability fit estimation (master-doc item 1 step 3 / item 3).
//
// One representative model per capability scope (chat, vision, speech,
// embeddings, image). Speed and size are ADAPTIVE estimates: they start from
// general-knowledge / published-benchmark baselines and improve as observed
// evidence accumulates (local calibration, measured benchmarks, and — later —
// the item-3/13 currency pipeline). More evidence yields a better estimate;
// contradictions are surfaced, never hidden. Unknown stays unknown.
//
// ADVISORY ONLY. This is a recommendation aid, never a hard admission gate
// (invariant #2: model-agnostic — no model-family or parameter-count gates).
const G = 1024 ** 3;

const SCOPES = Object.freeze(["chat", "vision", "speech", "embeddings", "image"]);
const SPEED_CLASSES = Object.freeze(["slow", "medium", "fast"]);
const CONFIDENCE_RANK = Object.freeze({ low: 0, medium: 1, high: 2, measured: 3 });

// One representative model per scope. Baselines are GENERAL-KNOWLEDGE /
// benchmark-informed estimates: source + asOf + confidence are carried so the
// estimate is honest about its provenance and refinable by evidence. Sizes are
// approximate on purpose — the refinement below replaces them with measured
// values as the harness learns more.
const BASELINES = Object.freeze({
  chat: { id: "qwen3-4b-instruct", name: "Qwen3 4B Instruct", quant: "Q4_K_M", runtime: "llama.cpp", sizeBytes: 2.5 * G, speedClass: "fast", source: "general-knowledge", asOf: "2026-12", confidence: "low" },
  vision: { id: "qwen2-vl-2b", name: "Qwen2-VL 2B Instruct", quant: "Q4_K_M", runtime: "llama.cpp (multimodal)", sizeBytes: 2 * G, speedClass: "medium", source: "general-knowledge", asOf: "2026-12", confidence: "low" },
  speech: { id: "whisper-small", name: "Whisper Small (speech-to-text)", quant: "Q5", runtime: "whisper.cpp", sizeBytes: 0.5 * G, speedClass: "fast", source: "general-knowledge", asOf: "2026-12", confidence: "low" },
  // Grounded 2026-12-28 (HF tree verified, exact bytes): Qwen3-Embedding-0.6B
  // Q8_0 = 639,150,592 B (official Qwen repo); FLUX.2 Klein 4B Q4_0 =
  // 2,460,394,048 B — the repo's own pinned image pipeline model
  // (src/sprite/local-assets.cjs "FLUX.2 Klein 4B Q4_0"). The image runtime
  // assembles the full pipeline (VAE + text encoder) from existing pinned
  // assets; provisioning downloads the main diffusion model.
  embeddings: { id: "qwen3-embedding-0.6b", name: "Qwen3 Embedding 0.6B", quant: "Q8_0", runtime: "llama.cpp", sizeBytes: 0.65 * G, speedClass: "fast", source: "hf-verified", asOf: "2026-12", confidence: "high" },
  image: { id: "flux2-klein-4b", name: "FLUX.2 Klein 4B", quant: "Q4_0", runtime: "diffusion", sizeBytes: 2.3 * G, speedClass: "medium", source: "hf-verified", asOf: "2026-12", confidence: "high" },
});

const rank = (c) => CONFIDENCE_RANK[c] ?? -1;

// Refine one scope's baseline estimate with observed evidence. Evidence entries
// are {source, sizeBytes?, speedClass?, tokensPerSec?, confidence, at}. The
// strongest (highest-confidence, then most-recent) observation for each field
// supersedes the baseline; conflicting equal-confidence observations are
// surfaced as contradictions rather than silently resolved.
function refine(baseline, evidence = []) {
  const out = {
    sizeBytes: baseline.sizeBytes,
    sizeConfidence: baseline.confidence,
    sizeSource: baseline.source,
    speedClass: baseline.speedClass,
    speedConfidence: baseline.confidence,
    speedSource: baseline.source,
    tokensPerSec: null,
    contradictions: [],
  };
  const sizeObs = [], speedObs = [];
  for (const e of Array.isArray(evidence) ? evidence : []) {
    if (!e || typeof e !== "object") continue;
    const conf = typeof e.confidence === "string" ? e.confidence : "low";
    const at = typeof e.at === "string" ? e.at : "";
    if (typeof e.sizeBytes === "number" && e.sizeBytes > 0) sizeObs.push({ value: e.sizeBytes, conf, at, source: e.source || "observation" });
    if (typeof e.speedClass === "string" && SPEED_CLASSES.includes(e.speedClass)) speedObs.push({ value: e.speedClass, conf, at, source: e.source || "observation" });
    if (typeof e.tokensPerSec === "number" && e.tokensPerSec > 0) out.tokensPerSec = e.tokensPerSec, out.speedConfidence = conf, out.speedSource = e.source || "observation";
  }
  const pick = (obs, field) => {
    if (!obs.length) return;
    obs.sort((a, b) => rank(b.conf) - rank(a.conf) || (b.at > a.at ? 1 : b.at < a.at ? -1 : 0));
    const best = obs[0];
    const conflict = obs.some((o) => o !== best && rank(o.conf) === rank(best.conf) && o.value !== best.value);
    if (conflict) out.contradictions.push({ field, values: [...new Set(obs.map((o) => o.value))] });
    if (field === "size") { out.sizeBytes = best.value; out.sizeConfidence = best.conf; out.sizeSource = best.source; }
    else { out.speedClass = best.value; out.speedConfidence = best.conf; out.speedSource = best.source; }
  };
  pick(sizeObs, "size");
  pick(speedObs, "speed");
  return out;
}

// Per-scope fit recommendations for observed hardware. `evidenceByScope` maps a
// scope to its accumulated evidence array. Returns one entry per scope with the
// adaptive estimate and whether it fits the available memory/disk. Unknown
// hardware yields an honest unknown rather than a guess.
function capabilities(hardware, evidenceByScope = {}) {
  const out = [];
  const ram = hardware && typeof hardware.ramTotalBytes === "number" ? hardware.ramTotalBytes : null;
  const disk = hardware && typeof hardware.diskBytes === "number" ? hardware.diskBytes : null;
  for (const scope of SCOPES) {
    const baseline = BASELINES[scope];
    if (!baseline) { out.push({ scope, status: "unknown", reason: "no-baseline" }); continue; }
    const est = refine(baseline, evidenceByScope[scope] || []);
    const entry = { scope, id: baseline.id, name: baseline.name, quant: baseline.quant, runtime: baseline.runtime, sizeBytes: est.sizeBytes, sizeConfidence: est.sizeConfidence, sizeSource: est.sizeSource, speedClass: est.speedClass, speedConfidence: est.speedConfidence, speedSource: est.speedSource, tokensPerSec: est.tokensPerSec, contradictions: est.contradictions };
    if (ram == null || disk == null) { entry.status = "unknown"; entry.reason = "hardware-unknown"; out.push(entry); continue; }
    // First-order fit: the model must fit within the smaller of available
    // RAM/disk. Runtime + context headroom is not yet modelled here; this is an
    // advisory estimate, and the refinement layer replaces baselines with
    // measured values as evidence arrives.
    const budget = Math.min(ram, disk);
    entry.fits = est.sizeBytes <= budget;
    entry.status = entry.fits ? "fits" : "too-large";
    out.push(entry);
  }
  return out;
}

// Wire the adaptive capability map onto an already-computed hardware fit
// summary (the setup-fit inspectFit shape: {ram, disk, ...}). `ram`/`disk` are
// the usable budgets the planner already derived; null/absent yields an honest
// unknown rather than a guess. `evidenceByScope` is optional and defaults to
// empty (general-knowledge baselines) — the item-3/13 currency pipeline will
// supply live online-benchmark evidence through this same seam.
function fromFit(fit, evidenceByScope = {}) {
  return capabilities(
    {
      ramTotalBytes: fit && typeof fit.ram === "number" ? fit.ram : null,
      diskBytes: fit && typeof fit.disk === "number" ? fit.disk : null,
    },
    evidenceByScope,
  );
}

module.exports = { SCOPES, SPEED_CLASSES, BASELINES, refine, capabilities, fromFit };