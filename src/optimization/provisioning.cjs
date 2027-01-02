"use strict";
// Model provisioning contract — Phase 1 of
// docs/plans/2026-12-28-model-provisioning.md.
//
// Given observed hardware, the capabilities selected at install time, and the
// local model inventory, compute a typed provisioning plan per capability:
// the minimal profile that fits, whether it is already present, the gap, and
// — when a verifiable pin exists — the exact install plan that
// setup-model.install() consumes (revision-pinned repo + per-file sha256).
//
// ADVISORY ONLY: this module never downloads, never loads weights, and never
// fabricates pins. Capability minimums without a static pin (vision / speech /
// image / embeddings) carry pinStatus "resolve-at-provision": the pin is
// resolved live from Hugging Face at provision time through the model-currency
// adoption path (revision sha + LFS sha256 captured from the API). Unknown
// stays unknown — hardware gaps produce honest "cannot verify" gaps, never
// optimistic defaults.

const { fit } = require("./setup-fit.cjs");
const { SCOPES, fromFit } = require("./capability-fit.cjs");
const { models } = require("../deployment/setup-model.cjs");

const GIB = 1024 ** 3;
const GAPS = Object.freeze([
  "present",
  "provision",
  "insufficient-hardware",
  "hardware-unknown",
]);

const fmt = (n) =>
  typeof n === "number" && Number.isFinite(n)
    ? (n / GIB).toFixed(2) + " GiB"
    : "unknown";

function parseRevision(url) {
  const m = /\/resolve\/([^/]+)\//.exec(url || "");
  return m ? m[1] : null;
}

// Match a local inventory entry ({name?, sizeBytes}) against a minimum.
// Static pins match on filename + exact size; live-resolved minimums (no
// filename until provision time) match on size only, which is weaker evidence
// and is reported as such.
function inventoryMatch(inventory, minimum) {
  for (const item of Array.isArray(inventory) ? inventory : []) {
    if (!item || typeof item !== "object") continue;
    const size =
      typeof item.sizeBytes === "number" && item.sizeBytes >= 0
        ? item.sizeBytes
        : null;
    if (size == null) continue;
    if (
      minimum.filename &&
      typeof item.name === "string" &&
      item.name === minimum.filename &&
      size === minimum.downloadBytes
    )
      return { matchedBy: "filename+size", file: item.name };
    if (
      !minimum.filename &&
      typeof minimum.sizeBytes === "number" &&
      size === minimum.sizeBytes
    )
      return { matchedBy: "size", file: item.name || null };
  }
  return null;
}

// A persisted receipt is the user's explicit consent record: if its file is
// in the inventory, the capability is provisioned — even when the adopted
// model is not the catalog minimum's exact size (Phase 5: receipts for
// Qwen2.5-VL-3B / whisper-large-v3-turbo did not match baseline sizes and the
// plan nagged "provision" in a loop). Receipt beats the size heuristic.
function receiptMatch(receipts, scope, inventory) {
  if (!Array.isArray(receipts)) return null;
  for (const r of receipts) {
    if (!r || r.capability !== scope || typeof r.file !== "string") continue;
    const base = r.file.split("/").pop();
    for (const item of Array.isArray(inventory) ? inventory : []) {
      if (item && (item.name === base || item.path === r.file)) {
        return { matchedBy: "receipt", file: item.name || base };
      }
    }
  }
  return null;
}

// The setup-fit catalog is ordered largest→smallest and fit() already applied
// the disk/memory gates, so the last fitting option is the minimal chat model.
function chatMinimum(summary) {
  const options = Array.isArray(summary.options) ? summary.options : [];
  return options.length ? options[options.length - 1] : null;
}

function chatRecord(summary, inventory, receipts = []) {
  const minimum = chatMinimum(summary);
  if (!minimum) {
    const reason =
      summary.reason === "disk"
        ? "no listed profile fits the free disk"
        : summary.reason === "memory"
          ? "no listed profile fits the available RAM"
          : "hardware evidence is insufficient";
    return {
      capability: "chat",
      minimum: null,
      requiredBytes: null,
      memoryBytes: null,
      fit: { memoryOK: null, diskOK: null, device: null, arithmetic: reason },
      observed: { present: false, matchedBy: null },
      gap:
        summary.ram == null || summary.disk == null
          ? "hardware-unknown"
          : "insufficient-hardware",
      plan: null,
      pinStatus: "none",
    };
  }
  const pin = models.find((m) => m.id === minimum.id) || null;
  const observed =
    receiptMatch(receipts, "chat", inventory) ||
    inventoryMatch(
      inventory,
      pin
        ? { filename: pin.filename, downloadBytes: minimum.downloadBytes }
        : { downloadBytes: minimum.downloadBytes },
    );
  return {
    capability: "chat",
    minimum: {
      id: minimum.id,
      name: minimum.name,
      downloadBytes: minimum.downloadBytes,
      memoryBytes: minimum.memoryBytes,
    },
    requiredBytes: minimum.downloadBytes,
    memoryBytes: minimum.memoryBytes,
    fit: {
      memoryOK: true, // fit() admitted this option only after its gates passed
      diskOK: true,
      device: minimum.device || null,
      arithmetic:
        `download ${fmt(minimum.downloadBytes)} + 512 MiB <= disk ${fmt(summary.disk)}; ` +
        `memory ${fmt(minimum.memoryBytes)} (+1 GiB headroom) fits ` +
        (minimum.device === "gpu"
          ? `VRAM ${fmt(summary.vram)}`
          : `RAM ${fmt(summary.ram)}`),
    },
    observed: observed
      ? { present: true, matchedBy: observed.matchedBy, file: observed.file }
      : { present: false, matchedBy: null },
    gap: observed ? "present" : "provision",
    plan: pin
      ? {
          repo: pin.repo,
          revision: parseRevision(pin.url),
          filename: pin.filename,
          sha256: pin.sha256,
          url: pin.url,
          architecture: pin.architecture,
          license: pin.license,
          licenseUrl: pin.licenseUrl,
        }
      : null,
    pinStatus: pin ? "pinned" : "none",
  };
}

function scopeRecord(scope, summary, entry, inventory, receipts = []) {
  const baseline = entry
    ? {
        id: entry.id,
        name: entry.name,
        quant: entry.quant,
        runtime: entry.runtime,
        sizeBytes: entry.sizeBytes,
        sizeConfidence: entry.sizeConfidence,
        sizeSource: entry.sizeSource,
        speedClass: entry.speedClass,
      }
    : null;
  const unknown = {
    capability: scope,
    minimum: baseline,
    requiredBytes: baseline ? baseline.sizeBytes : null,
    memoryBytes: null,
    fit: { memoryOK: null, diskOK: null, device: null, arithmetic: "hardware unknown" },
    observed: { present: false, matchedBy: null },
    gap: "hardware-unknown",
    plan: null,
    pinStatus: "none",
  };
  if (
    !entry ||
    entry.status === "unknown" ||
    summary.ram == null ||
    summary.disk == null
  )
    return unknown;
  const budget = Math.min(summary.ram, summary.disk);
  const observed =
    receiptMatch(receipts, scope, inventory) ||
    inventoryMatch(inventory, { sizeBytes: entry.sizeBytes });
  if (observed)
    return {
      ...unknown,
      observed: {
        present: true,
        matchedBy: observed.matchedBy,
        file: observed.file,
      },
      gap: "present",
    };
  if (entry.status === "too-large")
    return {
      ...unknown,
      fit: {
        memoryOK: false,
        diskOK: summary.disk >= entry.sizeBytes,
        device: null,
        arithmetic: `estimated ${fmt(entry.sizeBytes)} > min(RAM, disk) = ${fmt(budget)}`,
      },
      gap: "insufficient-hardware",
    };
  return {
    ...unknown,
    fit: {
      memoryOK: entry.sizeBytes <= summary.ram,
      diskOK: entry.sizeBytes <= summary.disk,
      device: null,
      arithmetic: `estimated ${fmt(entry.sizeBytes)} <= min(RAM, disk) = ${fmt(budget)}`,
    },
    gap: "provision",
    // No static pin exists for this capability minimum: the verified pin is
    // resolved live from Hugging Face at provision time (revision sha + LFS
    // sha256), via the model-currency adoption path. Never fabricated here.
    pinStatus: "resolve-at-provision",
  };
}

// Typed provisioning plan for the selected capabilities. Pure: no network, no
// filesystem, no downloads. Execution belongs to setup-model.install().
function planProvisioning({
  hardware = {},
  availableBytes = null,
  diskBytes = null,
  selected = SCOPES,
  inventory = [],
  receipts = [],
} = {}) {
  const summary = fit({ hardware, availableBytes, diskBytes });
  const scopeFit = Object.fromEntries(
    fromFit(summary).map((e) => [e.scope, e]),
  );
  const wanted = (Array.isArray(selected) ? selected : []).filter((s) =>
    SCOPES.includes(s),
  );
  return wanted.map((scope) =>
    scope === "chat"
      ? chatRecord(summary, inventory, receipts)
      : scopeRecord(scope, summary, scopeFit[scope], inventory, receipts),
  );
}

// Phase 3 prompt copy, derived from the gap. Refusal memory and the actual
// download consent live in the caller — this stays pure and advisory.
function provisionPrompt(record) {
  if (!record || record.gap !== "provision") return null;
  const name =
    record.minimum && record.minimum.name
      ? record.minimum.name
      : "the minimal model";
  return `Model not available — download ${name} and set up now?`;
}

// Phase 4 browse route: assess a locally browsed model file. Pure given the
// IO results (stat + bounded GGUF header read supplied by the caller). The
// memory rule matches setup-model.assess: file size + 1 GiB headroom <= RAM.
// Capability guesses come only from a general-knowledge architecture map —
// never invented; unknown stays null.
const ARCH_CAPABILITY = Object.freeze({
  qwen2vl: "vision",
  llava: "vision",
  whisper: "speech",
});
function assessLocal({ file = "", sizeBytes = null, gguf = null, ram = null } = {}) {
  const format = /\.gguf$/i.test(file) ? "gguf" : "unknown";
  const architecture =
    gguf && typeof gguf === "object" && typeof gguf.architecture === "string"
      ? gguf.architecture
      : null;
  const memoryOK =
    typeof sizeBytes !== "number" || ram == null
      ? null
      : sizeBytes + GIB <= ram;
  const arithmetic =
    ram == null
      ? "Available RAM unknown"
      : memoryOK
        ? `load estimate ${fmt(sizeBytes)} + 1 GiB headroom <= RAM ${fmt(ram)}`
        : `load estimate ${fmt(sizeBytes)} + 1 GiB headroom exceeds RAM ${fmt(ram)}`;
  const guess = architecture && ARCH_CAPABILITY[architecture];
  return {
    file,
    sizeBytes,
    format,
    architecture,
    memoryOK,
    arithmetic,
    capabilityGuess: guess ? { capability: guess, source: "general-knowledge" } : null,
    headerComplete: gguf && typeof gguf === "object" ? !!gguf.complete : null,
    headerError: gguf && typeof gguf === "object" && gguf.reason ? gguf.reason : null,
  };
}

// Approximate download time at a nominal line rate (default 10 Mbps). Advisory
// copy only — the real transfer rate is whatever the network delivers. 10 Mbps
// = 1.25 MB/s (decimal megabits, the standard unit for line rates).
function formatDuration(seconds) {
  if (seconds < 60) return "under a minute";
  const m = Math.round(seconds / 60);
  if (m < 60) return "about " + m + " min";
  const h = Math.floor(m / 60),
    r = m % 60;
  return r ? "about " + h + " h " + r + " min" : "about " + h + " h";
}
function estimateDownload(bytes, mbps = 10) {
  const n = Number(bytes),
    rate = Number(mbps);
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(rate) || rate <= 0)
    return { seconds: null, label: "size unknown" };
  const seconds = Math.max(1, Math.round(n / ((rate * 1e6) / 8)));
  return { seconds, label: formatDuration(seconds) };
}

module.exports = {
  planProvisioning,
  provisionPrompt,
  assessLocal,
  estimateDownload,
  GAPS,
  SCOPES,
};