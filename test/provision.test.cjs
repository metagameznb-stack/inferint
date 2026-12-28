"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const {
  provision,
  pickDescriptor,
  receiptFor,
} = require("../src/deployment/provision.cjs");

const confirm = async () => true;

function chatRecord(gap = "provision") {
  return {
    capability: "chat",
    minimum: { id: "qwen3-06b", name: "Qwen3 0.6B" },
    requiredBytes: 396705472,
    gap,
    pinStatus: "pinned",
    plan: {
      repo: "unsloth/Qwen3-0.6B-GGUF",
      revision: "50968a4468ef4233ed78cd7c3de230dd1d61a56b",
      filename: "Qwen3-0.6B-Q4_K_M.gguf",
      sha256: "ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a",
      url: "https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf",
    },
  };
}

function visionRecord(gap = "provision") {
  return {
    capability: "vision",
    minimum: { id: "qwen2-vl-2b", name: "Qwen2-VL 2B Instruct", sizeBytes: 2 * 1024 ** 3 },
    requiredBytes: 2 * 1024 ** 3,
    gap,
    pinStatus: "resolve-at-provision",
    plan: null,
  };
}

test("chat: provisions the pinned minimal profile and returns a receipt", async () => {
  const calls = [];
  const result = await provision({
    record: chatRecord(),
    install: async (opts) => {
      calls.push(opts);
      return { file: "/models/Qwen3-0.6B-Q4_K_M.gguf", reused: false };
    },
    confirm,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].id, "qwen3-06b");
  assert.equal(result.receipt.capability, "chat");
  assert.equal(result.receipt.modelId, "qwen3-06b");
  assert.equal(result.receipt.repo, "unsloth/Qwen3-0.6B-GGUF");
  assert.equal(result.receipt.sizeBytes, 396705472);
  assert.equal(result.receipt.reused, false);
  assert.ok(result.receipt.at);
});

test("non-chat: resolves the pin live and adopts through the same install path", async () => {
  const descriptor = {
    repoId: "some/vision-gguf",
    revision: "abc123",
    file: "vision-q4.gguf",
    sizeBytes: 2147483648,
    sha256: "b".repeat(64),
    url: "https://huggingface.co/some/vision-gguf/resolve/abc123/vision-q4.gguf",
    architecture: "qwen2vl",
  };
  const calls = [];
  const result = await provision({
    record: visionRecord(),
    hardware: { ram: 32 * 1024 ** 3, disk: 64 * 1024 ** 3 },
    research: async (scope, hardware) => {
      assert.equal(scope, "vision");
      assert.ok(hardware);
      return { shortlist: [{ repoId: "unverified/no-digest", adoption: [] }, { repoId: "some/vision-gguf", adoption: [descriptor] }] };
    },
    fromAdoption: (d) => ({ ...d, id: d.repoId + ":" + d.file, repo: d.repoId, downloadBytes: d.sizeBytes }),
    install: async (opts) => {
      calls.push(opts);
      return { file: "/models/vision-q4.gguf", reused: false };
    },
    confirm,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model.repoId, "some/vision-gguf");
  assert.equal(result.receipt.repo, "some/vision-gguf");
  assert.equal(result.receipt.sha256, "b".repeat(64));
});

test("non-chat: no verified descriptor anywhere in the shortlist fails honestly", async () => {
  await assert.rejects(
    provision({
      record: visionRecord(),
      research: async () => ({ shortlist: [{ repoId: "x/y", adoption: [] }] }),
      fromAdoption: (d) => d,
      install: async () => ({ file: "/x" }),
      confirm,
    }),
    /No verified Hugging Face model/,
  );
});

test("consent is mandatory: no confirm function means no download attempt", async () => {
  let called = false;
  await assert.rejects(
    provision({
      record: chatRecord(),
      install: async () => {
        called = true;
        return { file: "/x" };
      },
    }),
    /explicit user consent/,
  );
  assert.equal(called, false);
});

test("cancelled consent yields a cancelled result, not a receipt", async () => {
  const result = await provision({
    record: chatRecord(),
    install: async () => ({ cancelled: true }),
    confirm: async () => false,
  });
  assert.equal(result.cancelled, true);
  assert.equal(result.receipt, undefined);
});

test("present and insufficient gaps never download", async () => {
  const present = await provision({
    record: chatRecord("present"),
    install: async () => {
      throw Error("must not run");
    },
    confirm,
  });
  assert.equal(present.skipped, "present");
  await assert.rejects(
    provision({
      record: chatRecord("insufficient-hardware"),
      install: async () => {
        throw Error("must not run");
      },
      confirm,
    }),
    /does not meet the minimum/,
  );
  await assert.rejects(
    provision({
      record: chatRecord("hardware-unknown"),
      install: async () => {
        throw Error("must not run");
      },
      confirm,
    }),
    /Hardware evidence is insufficient/,
  );
});

test("pickDescriptor takes the best VERIFIABLE entry, skipping unverifiable ones", () => {
  assert.equal(pickDescriptor([]), null);
  assert.equal(pickDescriptor(null), null);
  const picked = pickDescriptor([
    { repoId: "a", adoption: [] },
    { repoId: "b", adoption: [{ file: "x" }] },
  ]);
  assert.equal(picked.descriptor.file, "x");
});

test("pickDescriptor is strictly minimal: only verified models within the planned budget", () => {
  const shortlist = [
    { repoId: "big", adoption: [{ file: "big.gguf", sizeBytes: 4_300_000_000 }] },
    { repoId: "small", adoption: [{ file: "small.gguf", sizeBytes: 400_000_000 }] },
    { repoId: "mid", adoption: [{ file: "mid.gguf", sizeBytes: 900_000_000 }] },
  ];
  // Largest that fits the 1GB plan budget = most capable choice at minimum size.
  assert.equal(pickDescriptor(shortlist, 1_000_000_000).descriptor.file, "mid.gguf");
  // Nothing verified within budget -> honest "none" (never a surprise giant).
  assert.equal(pickDescriptor(shortlist, 300_000_000), null);
  // No budget -> smallest verified.
  assert.equal(pickDescriptor(shortlist).descriptor.file, "small.gguf");
});

test("pickDescriptor prefers the planned catalog family within budget", () => {
  const shortlist = [
    { repoId: "givia/whisper-large-v3-turbo-persian-gguf", adoption: [{ file: "w-q4.gguf", sizeBytes: 536_000_000 }] },
    { repoId: "handy-computer/whisper-small-gguf", adoption: [{ file: "ws-q5.gguf", sizeBytes: 174_000_000 }] },
  ];
  // The plan promised Whisper Small: family wins over the larger non-family file.
  assert.equal(pickDescriptor(shortlist, 536_870_912, "whisper-small").descriptor.file, "ws-q5.gguf");
  // No family match within budget -> largest non-family within budget.
  const shortlist2 = [
    { repoId: "a/other-model", adoption: [{ file: "o.gguf", sizeBytes: 400_000_000 }] },
    { repoId: "b/whisper-small-gguf", adoption: [{ file: "ws.gguf", sizeBytes: 700_000_000 }] },
  ];
  assert.equal(pickDescriptor(shortlist2, 536_870_912, "whisper-small").descriptor.file, "o.gguf");
  // Nothing verified within budget at all -> honest "none".
  assert.equal(pickDescriptor(shortlist, 100_000_000, "whisper-small"), null);
});

test("receiptFor carries provenance, never invented fields", () => {
  const r = receiptFor("chat", { id: "m", repo: null, sha256: null, downloadBytes: 10 }, "/f", true);
  assert.equal(r.reused, true);
  assert.equal(r.repo, null);
  assert.equal(r.sha256, null);
});