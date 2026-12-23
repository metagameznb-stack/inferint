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
  return body
    .filter((m) => m && typeof m.id === "string" && m.id.includes("/"))
    .map((m) => {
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
    });
}

// Best-effort on-disk footprint from the model's file tree (weight files only).
// A repo's weight files are either ONE model split into shards
// ("…-00001-of-00004…", summed) or several ALTERNATIVE quantizations of the
// same model (a user downloads exactly one — never summed; estimated at the
// smallest variant so a model that fits at some quantization is not wrongly
// rejected). Returns null when no weight file is visible or the read fails —
// unknown stays unknown, never a guess.
async function estimateSizeBytes({ repoId, request, signal } = {}) {
  if (typeof repoId !== "string" || !repoId.includes("/")) return null;
  try {
    const body = await readJson(request, HF_TREE + repoId + "/tree/main", { signal });
    if (!Array.isArray(body)) return null;
    const shards = [], alternatives = [];
    let found = false;
    for (const f of body) {
      if (!f || typeof f.path !== "string") continue;
      if (!WEIGHT_EXT.some((e) => f.path.toLowerCase().endsWith(e))) continue;
      const s = bytes(f.size);
      if (s === null) continue;
      found = true;
      (SHARD_RE.test(f.path) ? shards : alternatives).push(s);
    }
    if (!found) return null;
    let total = 0;
    for (const s of shards) total += s; // one model, sharded
    if (alternatives.length) total += Math.min(...alternatives); // smallest quantization
    return total;
  } catch { return null; }
}

// Per-model evidence from the HF model-detail endpoint (the list endpoint used
// by discover() carries no safetensors block). Extracts honest, sourced facts:
// exact parameter scale (safetensors.parameters), the repo's total weight-file
// bytes (safetensors.totalFileSize — an upper bound; a user downloads one
// quantization, so estimateSizeBytes stays the realistic download figure), and
// arxiv provenance tags. Best-effort: returns nulls for fields the repo does
// not expose (gated/missing model, no safetensors) — unknown stays unknown.
async function describeModel({ repoId, request, signal } = {}) {
  if (typeof repoId !== "string" || !repoId.includes("/")) return null;
  try {
    const body = await readJson(request, HF_TREE + repoId, { signal });
    if (!body || typeof body !== "object") return null;
    const st = body.safetensors && typeof body.safetensors === "object" ? body.safetensors : null;
    let parameters = null;
    if (st) {
      if (Number.isSafeInteger(st.total) && st.total > 0) parameters = st.total;
      else if (st.parameters && typeof st.parameters === "object") {
        let sum = 0, ok = false;
        for (const v of Object.values(st.parameters)) if (Number.isSafeInteger(v) && v > 0) { sum += v; ok = true; }
        if (ok) parameters = sum;
      }
    }
    const totalFileSizeBytes = st && Number.isSafeInteger(st.totalFileSize) && st.totalFileSize > 0 ? st.totalFileSize : null;
    const arxiv = (Array.isArray(body.tags) ? body.tags : [])
      .filter((t) => typeof t === "string" && t.startsWith("arxiv:"))
      .map((t) => t.slice("arxiv:".length));
    return {
      repoId,
      parameters,
      totalFileSizeBytes,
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

// Rank: fitting models first, then by downloads, likes, and recency. Popularity
// and recency are the currency signals; fit is the hardware gate (advisory).
function rankEntries(a, b) {
  const fa = a.fit.fits === true ? 0 : 1, fb = b.fit.fits === true ? 0 : 1;
  if (fa !== fb) return fa - fb;
  const da = a.candidate.downloads ?? -1, db = b.candidate.downloads ?? -1;
  if (da !== db) return db - da;
  const la = a.candidate.likes ?? -1, lb = b.candidate.likes ?? -1;
  if (la !== lb) return lb - la;
  return String(b.candidate.createdAt || "").localeCompare(String(a.candidate.createdAt || ""));
}

// Build the ranked, cited shortlist from candidates + observed hardware.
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
    if (withSizes) entry.sizeBytes = await estimateSizeBytes({ repoId: c.repoId, request, signal });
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
  return { ...result, capabilities };
}

module.exports = { SCOPE_TAGS, WEIGHT_EXT, discover, estimateSizeBytes, describeModel, inferFit, shortlist, research, evidenceFromResearch, researchWithCapabilities };