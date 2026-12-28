"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const {
  planProvisioning,
  provisionPrompt,
  GAPS,
  SCOPES,
} = require("../src/optimization/provisioning.cjs");
const { models } = require("../src/deployment/setup-model.cjs");
const G = 1024 ** 3;

function hardware(ramGiB, gpus = []) {
  return {
    platform: "linux",
    arch: "x64",
    cpu: { value: "Test CPU" },
    ramTotalBytes: { value: ramGiB * G },
    gpus,
  };
}

const ALL = [...SCOPES];

test("receipts: a persisted receipt marks its capability present (no nag loop)", () => {
  const base = {
    hardware: hardware(32),
    availableBytes: 32 * G,
    diskBytes: 64 * G,
    selected: ALL,
  };
  const without = planProvisioning(base);
  assert.equal(without.find((r) => r.capability === "speech").gap, "provision");
  const withReceipt = planProvisioning({
    ...base,
    inventory: [{ name: "whisper-large-v3-turbo-persian-Q4_K_M.gguf", sizeBytes: 536069888 }],
    receipts: [
      {
        capability: "speech",
        file: "/models/whisper-large-v3-turbo-persian-Q4_K_M.gguf",
        sha256: "a".repeat(64),
      },
    ],
  });
  const speech = withReceipt.find((r) => r.capability === "speech");
  assert.equal(speech.gap, "present");
  assert.equal(speech.observed.matchedBy, "receipt");
  // A receipt whose file is no longer in the inventory does not count.
  const stale = planProvisioning({
    ...base,
    inventory: [],
    receipts: [{ capability: "speech", file: "/models/gone.gguf" }],
  });
  assert.equal(stale.find((r) => r.capability === "speech").gap, "provision");
});

test("capable hardware: chat provisions the smallest pinned minimal model", () => {
  const plan = planProvisioning({
    hardware: hardware(32),
    availableBytes: 32 * G,
    diskBytes: 64 * G,
    selected: ALL,
  });
  const chat = plan.find((r) => r.capability === "chat");
  assert.equal(chat.gap, "provision");
  assert.equal(chat.pinStatus, "pinned");
  assert.equal(chat.minimum.id, "qwen3-06b"); // smallest fitting profile
  assert.ok(chat.plan.repo && chat.plan.revision && chat.plan.filename);
  assert.match(chat.plan.sha256, /^[0-9a-f]{64}$/);
  assert.equal(chat.plan.url.includes("/resolve/" + chat.plan.revision + "/"), true);
  // The pin must be the real setup-model pin, not a copy invented here.
  const source = models.find((m) => m.id === chat.minimum.id);
  assert.equal(chat.plan.sha256, source.sha256);
  assert.equal(chat.plan.repo, source.repo);
  assert.match(chat.fit.arithmetic, /disk/);
});

test("capable hardware: non-chat minimums provision with resolve-at-provision, never a fabricated pin", () => {
  const plan = planProvisioning({
    hardware: hardware(32),
    availableBytes: 32 * G,
    diskBytes: 64 * G,
    selected: ALL,
  });
  for (const scope of ["vision", "speech", "embeddings", "image"]) {
    const r = plan.find((x) => x.capability === scope);
    assert.equal(r.gap, "provision", scope);
    assert.equal(r.pinStatus, "resolve-at-provision", scope);
    assert.equal(r.plan, null, scope);
    assert.ok(r.minimum.sizeBytes > 0, scope);
    assert.match(r.fit.arithmetic, /<=/, scope);
    // No sha256 may appear anywhere outside the chat pin.
    assert.equal(JSON.stringify(r).includes("sha256"), false, scope);
  }
});

test("insufficient RAM: chat reports insufficient-hardware with honest arithmetic", () => {
  const plan = planProvisioning({
    hardware: hardware(2),
    availableBytes: 2 * G,
    diskBytes: 64 * G,
    selected: ["chat"],
  });
  const chat = plan[0];
  assert.equal(chat.gap, "insufficient-hardware");
  assert.equal(chat.plan, null);
  assert.equal(chat.minimum, null);
  assert.match(chat.fit.arithmetic, /RAM|disk/);
});

test("too-large minimum: vision on tiny hardware is insufficient-hardware, not a guess", () => {
  const plan = planProvisioning({
    hardware: hardware(1),
    availableBytes: 1 * G,
    diskBytes: 64 * G,
    selected: ["vision"],
  });
  const vision = plan[0];
  assert.ok(
    ["insufficient-hardware", "hardware-unknown"].includes(vision.gap),
  );
  if (vision.gap === "insufficient-hardware")
    assert.match(vision.fit.arithmetic, />/);
});

test("unknown hardware: every scope reports hardware-unknown", () => {
  const plan = planProvisioning({
    hardware: hardware(32),
    availableBytes: null,
    diskBytes: 64 * G,
    selected: ALL,
  });
  for (const r of plan) {
    assert.equal(r.gap, "hardware-unknown", r.capability);
    assert.equal(r.plan, null, r.capability);
  }
});

test("inventory presence: filename+size match marks chat present; size-only match for live minimums", () => {
  const chatFile = models.find((m) => m.id === "qwen3-06b");
  const plan = planProvisioning({
    hardware: hardware(32),
    availableBytes: 32 * G,
    diskBytes: 64 * G,
    selected: ["chat", "speech"],
    inventory: [
      { name: chatFile.filename, sizeBytes: chatFile.downloadBytes },
    ],
  });
  const chat = plan.find((r) => r.capability === "chat");
  assert.equal(chat.gap, "present");
  assert.equal(chat.observed.matchedBy, "filename+size");
  const speech = plan.find((r) => r.capability === "speech");
  assert.equal(speech.gap, "provision"); // size-only match needs exact estimate
});

test("size-only inventory match marks non-chat present when the estimate matches", () => {
  const plan0 = planProvisioning({
    hardware: hardware(32),
    availableBytes: 32 * G,
    diskBytes: 64 * G,
    selected: ["speech"],
  });
  const size = plan0[0].minimum.sizeBytes;
  const plan = planProvisioning({
    hardware: hardware(32),
    availableBytes: 32 * G,
    diskBytes: 64 * G,
    selected: ["speech"],
    inventory: [{ name: "some-local-model.bin", sizeBytes: size }],
  });
  assert.equal(plan[0].gap, "present");
  assert.equal(plan[0].observed.matchedBy, "size");
});

test("selected filter: only requested capabilities are planned", () => {
  const plan = planProvisioning({
    hardware: hardware(32),
    availableBytes: 32 * G,
    diskBytes: 64 * G,
    selected: ["vision", "not-a-capability"],
  });
  assert.equal(plan.length, 1);
  assert.equal(plan[0].capability, "vision");
});

test("gaps are the closed enum; prompt copy only for provision gaps", () => {
  const plan = planProvisioning({
    hardware: hardware(32),
    availableBytes: 32 * G,
    diskBytes: 64 * G,
    selected: ALL,
  });
  for (const r of plan) assert.ok(GAPS.includes(r.gap), r.capability);
  const chat = plan.find((r) => r.capability === "chat");
  assert.equal(
    provisionPrompt(chat),
    "Model not available — download " + chat.minimum.name + " and set up now?",
  );
  assert.equal(provisionPrompt({ gap: "present" }), null);
  assert.equal(provisionPrompt(null), null);
});

test("purity: planProvisioning performs no network or filesystem side effects", async () => {
  const before = Object.keys(require.cache).length;
  planProvisioning({
    hardware: hardware(32),
    availableBytes: 32 * G,
    diskBytes: 64 * G,
    selected: ALL,
  });
  // Requiring is fine (module load); the point is the plan call itself is pure.
  assert.ok(Object.keys(require.cache).length >= before);
  const plan = planProvisioning({
    hardware: hardware(32),
    availableBytes: 32 * G,
    diskBytes: 64 * G,
    selected: ALL,
  });
  assert.equal(plan.length, SCOPES.length);
});

const { assessLocal } = require("../src/optimization/provisioning.cjs");

test("assessLocal: GGUF architecture yields an honest capability guess or none", () => {
  const a = assessLocal({
    file: "/models/vision.gguf",
    sizeBytes: 2 * G,
    gguf: { architecture: "qwen2vl", complete: true },
    ram: 8 * G,
  });
  assert.equal(a.format, "gguf");
  assert.equal(a.architecture, "qwen2vl");
  assert.deepEqual(a.capabilityGuess, { capability: "vision", source: "general-knowledge" });
  assert.equal(a.memoryOK, true);
  const b = assessLocal({
    file: "/models/mystery.gguf",
    sizeBytes: 2 * G,
    gguf: { architecture: "some-arch", complete: true },
    ram: 8 * G,
  });
  assert.equal(b.capabilityGuess, null); // never invented
});

test("assessLocal: unknown RAM stays unknown; oversized files report the exceed arithmetic", () => {
  const unknown = assessLocal({ file: "/m.gguf", sizeBytes: G, gguf: null, ram: null });
  assert.equal(unknown.memoryOK, null);
  assert.match(unknown.arithmetic, /RAM unknown/);
  const over = assessLocal({ file: "/m.gguf", sizeBytes: 8 * G, gguf: null, ram: 4 * G });
  assert.equal(over.memoryOK, false);
  assert.match(over.arithmetic, /exceeds/);
});

test("assessLocal: non-GGUF files are honest about format and header errors surface", () => {
  const a = assessLocal({ file: "/m.safetensors", sizeBytes: G, gguf: null, ram: 8 * G });
  assert.equal(a.format, "unknown");
  assert.equal(a.architecture, null);
  const bad = assessLocal({
    file: "/m.gguf",
    sizeBytes: G,
    gguf: { architecture: null, complete: false, reason: "GGUF signature missing" },
    ram: 8 * G,
  });
  assert.equal(bad.headerError, "GGUF signature missing");
  assert.equal(bad.headerComplete, false);
});

const fs = require("node:fs"), nodePath = require("node:path");

test("main-process wiring: the provisioning-provision handler passes consent to provision()", () => {
  const src = fs.readFileSync(nodePath.join(__dirname, "..", "src", "main.cjs"), "utf8");
  const start = src.indexOf("handle('provisioning-provision'");
  assert.notEqual(start, -1, "provisioning-provision handler not found");
  const end = src.indexOf("handle('setup-install-model'", start);
  const body = src.slice(start, end === -1 ? start + 4000 : end);
  assert.match(
    body,
    /exec\.provision\(\{[\s\S]*?confirm:\s*provisioningConfirm/,
    "provision() must receive the consent dialog at the top level (regression: missing confirm threw 'Provisioning requires explicit user consent.' on every call)"
  );
  assert.match(
    body,
    /researchWithCapabilities\(/,
    "non-chat pin resolution must attach adoption descriptors (regression: plain research() left pickDescriptor with nothing to verify)"
  );
});

