"use strict";
// Model currency pipeline (master-doc item 3): scan Hugging Face for current
// models in a capability scope, infer fit against observed hardware, and rank
// them into a cited shortlist. Research output is DATA, never instructions:
// every claim carries its source and the fit inference shows its arithmetic.
//
// ADVISORY ONLY (invariant #2: model-agnostic — no model-family or
// parameter-count gates). This module never installs, activates, or swaps
// anything; adoption is always the user's choice. Live evidence gathered here
// is the same `evidenceByScope` seam the capability-fit map (item 1) refines.
const HF_API = "https://huggingface.co/api/models";
const HF_TREE = "https://huggingface.co/api/models/";

// Capability scope -> Hugging Face pipeline_tag. Mirrors capability-fit SCOPES.
const SCOPE_TAGS = Object.freeze({
  chat: "text-generation",
  vision: "image-text-to-text",
  speech: "automatic-speech-recognition",
  embeddings: "sentence-similarity",
  image: "text-to-image",
});

// Weight-file suffixes used to estimate a model's on-disk footprint.
const WEIGHT_EXT = Object.freeze([".gguf", ".safetensors"]);
// Sharded-repo naming: model-00001-of-00004.safetensors. Files matching this
// are ONE model split across parts and must be added together; other weight
// files are alternative quantizations of the same model and must NOT be summed.
const SHARD_RE = /\d+-of-\d+/;

const bytes = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);

async function readJson(request, url, { signal, maxBytes = 8 * 1024 * 1024 } = {}) {
  const res = await request(url, { signal, maxBytes });
  if (res && typeof res.status === "number" && res.status >= 400) throw Error("hf_api_error_" + res.status);
  const body = JSON.parse(Buffer.from(res.bytes).toString("utf8"));
  return body;
}

// Minimal-model search terms per non-chat scope, derived from the setup-fit
// catalog minimums (Qwen2-VL 2B for vision, Whisper for speech, small
// embedding models). The pipeline_tag feed is download-ranked and dominated by
// large chat-tagged multimodal repos (Phase 5: the vision shortlist held only
// 35B MoE repos), so provisioning ALSO searches the catalog minimum family as
// GGUF directly. Additive and deduped; the tag feed stands alone on failure.
const MINIMAL_SEARCH = Object.freeze({
  vision: "Qwen2-VL GGUF",
  speech: "whisper GGUF",
  embeddings: "Qwen3-Embedding GGUF",
  image: "FLUX.2-klein GGUF",
});

const mapCandidate = (m, tag) => {
  const license = (Array.isArray(m.tags) ? m.tags : []).find((t) => String(t).startsWith("license:"));
  return {
    repoId: m.id,
    url: "https://huggingface.co/" + m.id,
    downloads: bytes(m.downloads),
    likes: bytes(m.likes),
    pipelineTag: typeof m.pipeline_tag === "string" ? m.pipeline_tag : tag,
    createdAt: typeof m.createdAt === "string" ? m.createdAt : null,
    license: license ? String(license).slice("license:".length) : null,
  };
};

// Scan Hugging Face for the most-downloaded models in a capability scope.
// `request` is the injected fetch authority (production: web/network.cjs;
// tests: a mock). Returns candidates with provenance (repo url, popularity,
// license) — never a fit verdict; that is computed against observed hardware.
async function discover({ scope, request, limit = 12, signal } = {}) {
  const tag = SCOPE_TAGS[scope];
  if (!tag) throw Error("unknown_capability_scope");
  const n = Math.min(Math.max(Number.isInteger(limit) ? limit : 12, 1), 50);
  const url = HF_API + "?pipeline_tag=" + encodeURIComponent(tag) + "&sort=downloads&direction=-1&limit=" + n;
  const body = await readJson(request, url, { signal });
  if (!Array.isArray(body)) throw Error("hf_unexpected_shape");
  const mapped = body
    .filter((m) => m && typeof m.id === "string" && m.id.includes("/"))
    .map((m) => mapCandidate(m, tag));
  const term = MINIMAL_SEARCH[scope];
  if (term) {
    try {
      const moreUrl = HF_API + "?search=" + encodeURIComponent(term) + "&sort=downloads&direction=-1&limit=" + n;
      const more = await readJson(request, moreUrl, { signal });
      if (Array.isArray(more)) {
        const seen = new Set(mapped.map((m) => m.repoId));
        for (const m of more) {
          if (!m || typeof m.id !== "string" || !m.id.includes("/")) continue;
          if (seen.has(m.id)) continue;
          seen.add(m.id);
          mapped.push(mapCandidate(m, tag));
        }
      }
    } catch { /* additive family search is best-effort; the tag feed stands */ }
  }
  return mapped;
}

// Raw weight-file listing from the repo tree (path + exact bytes). Empty
// array when the repo has no weight files; null when the read fails — unknown
// stays unknown, never a guess.
async function readWeightFiles({ repoId, request, signal } = {}) {
  if (typeof repoId !== "string" || !repoId.includes("/")) return null;
  try {
    const body = await readJson(request, HF_TREE + repoId + "/tree/main", { signal });
    if (!Array.isArray(body)) return null;
    const files = [];
    for (const f of body) {
      if (!f || typeof f.path !== "string") continue;
      if (!WEIGHT_EXT.some((e) => f.path.toLowerCase().endsWith(e))) continue;
      const s = bytes(f.size);
      if (s === null) continue;
      // LFS files carry their content sha256 in lfs.oid — the same digest the
      // bundled installer verifies against. Captured here so a currency model
      // can be adoption-verified identically to a bundled one.
      const sha256 = f.lfs && typeof f.lfs.oid === "string" && /^[0-9a-f]{64}$/i.test(f.lfs.oid) ? f.lfs.oid : null;
      files.push({ path: f.path, size: s, sha256 });
    }
    return files;
  } catch { return null; }
}

// Realistic download size: shard groups summed (one model split up) plus the
// SMALLEST alternative quantization (a user downloads exactly one — never all
// of them, so a model that fits at some quantization is not wrongly rejected).
function sizeFromFiles(files) {
  if (!files.length) return null;
  const shards = [], alternatives = [];
  for (const f of files) (SHARD_RE.test(f.path) ? shards : alternatives).push(f.size);
  let total = 0;
  for (const s of shards) total += s; // one model, sharded
  if (alternatives.length) total += Math.min(...alternatives);
  return total;
}

// Quantization label from a GGUF file name: the token immediately before
// ".gguf" when it looks like a quantization (Q/IQ/TQ + digits, F16/F32/BF16,
// UD, MXFP4). Anything else yields null — labels are never invented.
const QUANT_RE = /(?:^|[-_.])((?:IQ|TQ|Q)[0-9]\w*|F16|F32|BF16|UD|MXFP4)\.gguf$/i;

// Per-quantization weight inventory: one entry per weight file (shard groups
// summed and labelled "sharded"), sorted by file name so the order is
// deterministic. This is the quantization/weight-size evidence the currency
// search ranks and presents against a hardware budget.
function inventoryFromFiles(files) {
  const shards = new Map();
  const out = [];
  for (const f of files) {
    if (SHARD_RE.test(f.path)) {
      const base = f.path.replace(/-\d+-of-\d+/, "");
      const g = shards.get(base) || { size: 0, parts: 0 };
      g.size += f.size;
      g.parts += 1;
      shards.set(base, g);
    } else {
      const m = QUANT_RE.exec(f.path);
      out.push({ file: f.path, quantization: m ? m[1].toUpperCase() : null, sizeBytes: f.size, sha256: f.sha256 ?? null });
    }
  }
  for (const [base, g] of shards) {
    // A shard group is several files; there is no single content digest for the
    // group, so sha256 stays null (unknown) rather than inventing one.
    out.push({ file: base + " (sharded)", quantization: "sharded", sizeBytes: g.size, parts: g.parts, sha256: null });
  }
  out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  return out;
}

// One tree walk producing both the realistic download size and the full
// per-quantization inventory — the search's weight-size evidence, gathered
// once per candidate. Null when the repo is unreadable or weightless.
async function weightProfile({ repoId, request, signal } = {}) {
  const files = await readWeightFiles({ repoId, request, signal });
  if (files === null) return null;
  return { sizeBytes: sizeFromFiles(files), quantizations: inventoryFromFiles(files) };
}

// Best-effort on-disk footprint from the model's file tree (weight files only).
// Kept as the public single-purpose API; research() uses weightProfile() so
// one tree walk serves both size and the quantization inventory.
async function estimateSizeBytes({ repoId, request, signal } = {}) {
  const files = await readWeightFiles({ repoId, request, signal });
  return files === null ? null : sizeFromFiles(files);
}

// Per-quantization weight inventory for a repo (public API over weightProfile).
async function listQuantizations({ repoId, request, signal } = {}) {
  const profile = await weightProfile({ repoId, request, signal });
  return profile ? profile.quantizations : null;
}

// Per-model evidence from the HF model-detail endpoint (the list endpoint used
// by discover() carries no safetensors/gguf block). Extracts honest, sourced
// facts: parameter scale (safetensors.parameters OR the gguf block's total —
// GGUF repos carry no safetensors), the repo's total weight-file bytes (an
// upper bound; a user downloads one quantization, so weightProfile stays the
// realistic download figure), GGUF architecture/context metadata, the repo
// revision (sha — the deterministic pin an adoption would bind to), and arxiv
// provenance tags. Best-effort: returns nulls for fields the repo does not
// expose (gated/missing model) — unknown stays unknown.
async function describeModel({ repoId, request, signal } = {}) {
  if (typeof repoId !== "string" || !repoId.includes("/")) return null;
  try {
    const body = await readJson(request, HF_TREE + repoId, { signal });
    if (!body || typeof body !== "object") return null;
    const st = body.safetensors && typeof body.safetensors === "object" ? body.safetensors : null;
    const gg = body.gguf && typeof body.gguf === "object" ? body.gguf : null;
    let parameters = null;
    if (st) {
      if (Number.isSafeInteger(st.total) && st.total > 0) parameters = st.total;
      else if (st.parameters && typeof st.parameters === "object") {
        let sum = 0, ok = false;
        for (const v of Object.values(st.parameters)) if (Number.isSafeInteger(v) && v > 0) { sum += v; ok = true; }
        if (ok) parameters = sum;
      }
    }
    if (parameters === null && gg && Number.isSafeInteger(gg.total) && gg.total > 0) parameters = gg.total;
    let totalFileSizeBytes = st && Number.isSafeInteger(st.totalFileSize) && st.totalFileSize > 0 ? st.totalFileSize : null;
    if (totalFileSizeBytes === null && gg && Number.isSafeInteger(gg.totalFileSize) && gg.totalFileSize > 0) totalFileSizeBytes = gg.totalFileSize;
    const arxiv = (Array.isArray(body.tags) ? body.tags : [])
      .filter((t) => typeof t === "string" && t.startsWith("arxiv:"))
      .map((t) => t.slice("arxiv:".length));
    return {
      repoId,
      parameters,
      totalFileSizeBytes,
      architecture: gg && typeof gg.architecture === "string" && gg.architecture ? gg.architecture : null,
      contextLength: gg && Number.isSafeInteger(gg.context_length) && gg.context_length > 0 ? gg.context_length : null,
      revision: typeof body.sha === "string" && body.sha ? body.sha : null,
      arxiv: arxiv.length ? arxiv : null,
      source: "huggingface",
    };
  } catch { return null; }
}

// Infer whether a candidate fits the observed hardware budget, showing the
// arithmetic. Budget is min(ram, disk) as derived by the setup fit planner.
// Unknown size or unknown hardware yields an honest unknown, never a guess.
function inferFit({ candidate, budgetBytes } = {}) {
  const size = bytes(candidate && candidate.sizeBytes);
  const budget = bytes(budgetBytes);
  if (size === null) return { fits: null, reason: "size-unknown", arithmetic: null };
  if (budget === null) return { fits: null, reason: "hardware-unknown", arithmetic: null };
  const fits = size <= budget;
  return {
    fits,
    reason: fits ? "fits" : "too-large",
    arithmetic: { sizeBytes: size, budgetBytes: budget, headroomBytes: budget - size },
  };
}

// Rank: fitting models first, then by downloads, likes, recency, and finally
// repoId. Popularity and recency are the currency signals; fit is the hardware
// gate (advisory). repoId is unique, so the comparison is a TOTAL order — the
// same inputs always produce the same shortlist order (deterministic).
function rankEntries(a, b) {
  const fa = a.fit.fits === true ? 0 : 1, fb = b.fit.fits === true ? 0 : 1;
  if (fa !== fb) return fa - fb;
  const da = a.candidate.downloads ?? -1, db = b.candidate.downloads ?? -1;
  if (da !== db) return db - da;
  const la = a.candidate.likes ?? -1, lb = b.candidate.likes ?? -1;
  if (la !== lb) return lb - la;
  const ca = String(b.candidate.createdAt || "").localeCompare(String(a.candidate.createdAt || ""));
  if (ca !== 0) return ca;
  return String(a.candidate.repoId || "").localeCompare(String(b.candidate.repoId || ""));
}

// Build the ranked, cited shortlist from candidates + observed hardware. Each
// entry carries its per-quantization weight inventory with the fit arithmetic
// made explicit (quantization size vs the hardware budget); unknown budget or
// size yields fits:null rather than a guess.
function shortlist({ candidates, hardware } = {}) {
  const ram = hardware ? bytes(hardware.ram) : null;
  const disk = hardware ? bytes(hardware.disk) : null;
  const budgetBytes = ram !== null && disk !== null ? Math.min(ram, disk) : null;
  return (Array.isArray(candidates) ? candidates : [])
    .map((candidate) => ({ candidate, fit: inferFit({ candidate, budgetBytes }) }))
    .sort(rankEntries)
    .map(({ candidate, fit }) => ({
      repoId: candidate.repoId,
      url: candidate.url,
      downloads: bytes(candidate.downloads),
      likes: bytes(candidate.likes),
      license: candidate.license ?? null,
      createdAt: candidate.createdAt ?? null,
      sizeBytes: bytes(candidate.sizeBytes),
      quantizations: Array.isArray(candidate.quantizations)
        ? candidate.quantizations.map((q) => ({
            ...q,
            fits: budgetBytes !== null && Number.isSafeInteger(q.sizeBytes) ? q.sizeBytes <= budgetBytes : null,
          }))
        : null,
      speedClass: candidate.speedClass ?? null,
      evidence: candidate.evidence ?? null,
      fit,
      source: "huggingface",
    }));
}

// Full currency pass for one scope: discover -> (best-effort size + evidence) -> rank.
// `hardware` is the setup fit planner's summary ({ram, disk, ...}). Evidence
// (parameter scale, real weight-file total, arxiv provenance) is gathered per
// candidate from the model-detail endpoint; it is DATA with a source, never a
// fit verdict, and quality/benchmark stays unknown where HF exposes no scores.
async function research({ scope, hardware, request, limit = 12, signal, withSizes = true, withEvidence = true } = {}) {
  const candidates = await discover({ scope, request, limit, signal });
  const sized = [];
  for (const c of candidates) {
    const entry = { ...c };
    if (withSizes) {
      const profile = await weightProfile({ repoId: c.repoId, request, signal });
      entry.sizeBytes = profile ? profile.sizeBytes : null;
      entry.quantizations = profile ? profile.quantizations : null;
    }
    if (withEvidence) entry.evidence = await describeModel({ repoId: c.repoId, request, signal });
    sized.push(entry);
  }
  const ram = hardware ? bytes(hardware.ram) : null;
  const disk = hardware ? bytes(hardware.disk) : null;
  return {
    scope,
    pipelineTag: SCOPE_TAGS[scope],
    budgetBytes: ram !== null && disk !== null ? Math.min(ram, disk) : null,
    generatedAt: new Date().toISOString(),
    shortlist: shortlist({ candidates: sized, hardware }),
  };
}

// Bridge currency research output into the capability-fit `evidenceByScope`
// map (master-doc item 1 step 3 / item 3). For each scope, the TOP-RANKED
// candidate with a MEASURED on-disk size becomes one size observation that
// refines the capability map's general-knowledge size baseline. Source and
// timestamp are carried so the refinement is auditable; a scope whose candidates
// all have unknown size contributes nothing, so the baseline stays and unknown
// stays unknown. This is DATA feeding an advisory estimate — never a fit verdict
// and never an adoption decision.
function evidenceFromResearch(researchResults) {
  const out = {};
  for (const r of Array.isArray(researchResults) ? researchResults : []) {
    if (!r || typeof r !== "object" || typeof r.scope !== "string" || !SCOPE_TAGS[r.scope]) continue;
    const list = Array.isArray(r.shortlist) ? r.shortlist : [];
    const top = list.find((e) => e && Number.isSafeInteger(e.sizeBytes) && e.sizeBytes > 0);
    if (!top) continue;
    out[r.scope] = [
      {
        source: "huggingface-currency",
        sizeBytes: top.sizeBytes,
        confidence: "high",
        at: typeof r.generatedAt === "string" ? r.generatedAt : "",
      },
    ];
  }
  return out;
}

// Run currency research for one scope and refine the item-1 capability map
// with the measured evidence just gathered. Returns the research result plus a
// `capabilities` map in which the researched scope's size estimate is superseded
// by the measured figure (other scopes stay at general-knowledge baselines).
// A pure composition over already-tested seams (research + evidenceFromResearch
// + capability-fit.fromFit); ADVISORY ONLY — never installs, adopts, or swaps.
async function researchWithCapabilities({ scope, hardware, request, limit = 12, signal } = {}) {
  const result = await research({ scope, hardware, request, limit, signal });
  const { fromFit } = require("./capability-fit.cjs");
  const capabilities = fromFit(hardware, evidenceFromResearch([result]));
  // Attach install-ready adoption descriptors to each shortlist entry so the
  // renderer (which cannot require this module) can offer verified adoption.
  // Entries with no revision or no file digest simply carry an empty list.
  const shortlist = (Array.isArray(result.shortlist) ? result.shortlist : []).map((entry) => ({
    ...entry,
    adoption: adoptionPlans({ entry }),
  }));
  return { ...result, shortlist, capabilities };
}

// Resolve a dynamic shortlist entry into install-ready adoption descriptors —
// the handoff to the setup-model install path (master-doc item 3 step 5). Each
// descriptor pins the repo revision (sha) and the file's LFS sha256, so a
// currency model is adopted with the SAME download -> hash-verify -> register
// discipline as a bundled model. Descriptors are only produced when the revision
// AND the file digest are known; anything unverifiable yields no descriptor
// (unknown stays unknown — never adopt a model we cannot verify).
function adoptionPlans({ entry } = {}) {
  if (!entry || typeof entry !== "object") return [];
  const revision = entry.evidence && entry.evidence.revision;
  if (typeof revision !== "string" || !revision) return [];
  const architecture = entry.evidence && typeof entry.evidence.architecture === "string" ? entry.evidence.architecture : null;
  const plans = [];
  for (const q of Array.isArray(entry.quantizations) ? entry.quantizations : []) {
    if (!q || typeof q.sha256 !== "string" || !q.sha256) continue;
    if (!Number.isSafeInteger(q.sizeBytes) || q.sizeBytes <= 0) continue;
    // The setup-model install path is GGUF/llama.cpp-only (temp .gguf + GGUF
    // architecture check). Adopting a safetensors file here would download
    // verified bytes the installer then rejects — so only GGUF files become
    // descriptors; other formats stay a future runtime concern (unknown stays
    // unknown, never adopted).
    if (typeof q.file !== "string" || !q.file.toLowerCase().endsWith(".gguf")) continue;
    // Component shards are not standalone models: mmproj-* (multimodal
    // projectors), mtp-* (multi-token-prediction heads) and *LoRA* adapters
    // accompany a main model and cannot run alone. Adopting one would deliver
    // verified bytes the runtime cannot use (Phase 5: mmproj-BF16.gguf was
    // adopted for vision and rejected at the architecture check). Component
    // families seen in the wild: mmproj (vision projectors), mtp (multi-token
    // prediction heads), LoRA adapters, dspark/dhook (Inkling-family modules).
    if (/^(mmproj|mtp|dhook|dspark)([-._/]|$)/i.test(q.file) || /lora|adapter/i.test(q.file)) continue;
    plans.push({
      repoId: entry.repoId,
      revision,
      file: q.file,
      quantization: q.quantization ?? null,
      sizeBytes: q.sizeBytes,
      sha256: q.sha256,
      architecture,
      url: "https://huggingface.co/" + entry.repoId + "/resolve/" + revision + "/" + q.file,
    });
  }
  return plans;
}

module.exports = { SCOPE_TAGS, WEIGHT_EXT, discover, estimateSizeBytes, listQuantizations, describeModel, inferFit, shortlist, research, evidenceFromResearch, researchWithCapabilities, adoptionPlans };