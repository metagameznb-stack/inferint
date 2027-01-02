"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os");
const { Readable } = require("node:stream");
const {
  install,
  models,
  selected,
  assess,
} = require("../src/deployment/setup-model.cjs");
async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "model-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return {
    root,
    id: "qwen3-06b",
    inspectFit: async () => ({ disk: 1e10, ram: 1e10 }),
    confirm: async () => true,
    fetcher: async () => assert.fail("unexpected network"),
  };
}
test("catalog pins, licenses and fit", () => {
  assert.throws(() => selected("../other"));
  assert.deepEqual(
    models.map((m) => m.license),
    ["Apache 2.0", "Qwen Research License", "Apache 2.0"],
  );
  for (const m of models) {
    assert.match(m.sha256, /^[a-f0-9]{64}$/);
    assert.match(m.url, /\/resolve\/[a-f0-9]{40}\//);
    assert.equal(assess(m, {}).diskOK, false);
    assert.equal(assess(m, { ram: 1e10 }).memoryOK, true);
  }
});
test("low space blocks consent and allows retry", async (t) => {
  const opts = await setup(t);
  let reviews = 0;
  opts.confirm = async (m) => {
    reviews++;
    assert(m.diskOK);
    return false;
  };
  await assert.rejects(
    install({ ...opts, inspectFit: async () => ({ disk: 1 }) }),
    /free space/,
  );
  assert.equal(reviews, 0);
  assert.deepEqual(await install(opts), { cancelled: true });
  assert.equal(reviews, 1);
  assert.deepEqual(await fs.readdir(opts.root), []);
});
test("interruption, disk exhaustion and truncated bytes remove partial files", async (t) => {
  const opts = await setup(t);
  for (const code of ["ENOSPC", "abort", "short"]) {
    const controller = new AbortController();
    async function* stream() {
      yield Buffer.alloc(128);
      if (code === "abort") controller.abort();
      if (code === "ENOSPC") throw Object.assign(Error(), { code });
    }
    await assert.rejects(
      install({
        ...opts,
        signal: controller.signal,
        fetcher: async (url) => ({
          ok: true,
          url,
          body: Readable.from(stream()),
        }),
      }),
      code === "abort" ? /abort/i : code === "short" ? /corrupt/ : /ran out/,
    );
    assert.deepEqual(await fs.readdir(path.join(opts.root, "models")), []);
  }
});
test("never replaces an occupied destination", async (t) => {
  const opts = await setup(t),
    dir = path.join(opts.root, "models"),
    file = path.join(dir, selected(opts.id).filename);
  await fs.mkdir(dir);
  await fs.writeFile(file, "keep");
  await assert.rejects(install(opts), /No file was overwritten/);
  assert.equal(await fs.readFile(file, "utf8"), "keep");
});

const CURRENCY_DESCRIPTOR = {
  repoId: "org/model",
  revision: "rev123",
  file: "m-Q4_K_M.gguf",
  quantization: "Q4_K_M",
  sizeBytes: 500,
  sha256: "a".repeat(64),
  architecture: "qwen3",
  url: "https://huggingface.co/org/model/resolve/rev123/m-Q4_K_M.gguf",
};

test("fromAdoption maps a currency descriptor onto the install model shape", () => {
  const { fromAdoption } = require("../src/deployment/setup-model.cjs");
  const m = fromAdoption(CURRENCY_DESCRIPTOR);
  assert.equal(m.filename, "m-Q4_K_M.gguf");
  assert.equal(m.downloadBytes, 500);
  assert.equal(m.memoryBytes, 500); // file size reused as the GGUF load estimate
  assert.equal(m.sha256, "a".repeat(64));
  assert.equal(m.architecture, "qwen3");
  assert.equal(m.revision, "rev123");
  assert.equal(m.url, CURRENCY_DESCRIPTOR.url);
  assert.equal(m.license, null); // unknown stays unknown
  assert.equal(m.name, "m-Q4_K_M.gguf"); // consent dialog labels non-chat downloads by file (was undefined)
});

test("install adopts a currency descriptor-resolved model behind the same gates", async (t) => {
  const opts = await setup(t);
  const { fromAdoption } = require("../src/deployment/setup-model.cjs");
  const model = fromAdoption(CURRENCY_DESCRIPTOR);
  // Consent gate still applies to a currency model (nothing auto-installs).
  let seen = null;
  assert.deepEqual(
    await install({ ...opts, model, confirm: async (m) => ((seen = m), false) }),
    { cancelled: true },
  );
  assert.equal(seen.diskOK, true);
  assert.equal(seen.filename, "m-Q4_K_M.gguf");
  assert.equal(seen.sha256, "a".repeat(64));
  // Space gate blocks before consent, same as a bundled pin.
  await assert.rejects(
    install({ ...opts, model, inspectFit: async () => ({ disk: 1 }) }),
    /free space/,
  );
  assert.deepEqual(await fs.readdir(opts.root), []);
});

test("install: unknown adoption architecture does not block hash-verified GGUF; a wrong claim still does", async (t) => {
  const opts = await setup(t);
  const crypto = require("node:crypto");
  const { fromAdoption } = require("../src/deployment/setup-model.cjs");
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const str = (s) => Buffer.concat([u64(Buffer.byteLength(s)), Buffer.from(s)]);
  const bytes = Buffer.concat([
    Buffer.from("GGUF"), u32(3), u64(0), u64(1),
    str("general.architecture"), u32(8), str("llama"),
  ]);
  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  const fetcher = async (url) => ({ ok: true, url, body: Readable.from([bytes]) });
  const unknown = fromAdoption({
    repoId: "org/m", revision: "rev1", file: "m-Q4_K_M.gguf", quantization: "Q4_K_M",
    sizeBytes: bytes.length, sha256, architecture: null,
    url: "https://huggingface.co/org/m/resolve/rev1/m-Q4_K_M.gguf",
  });
  // HF exposed no GGUF block -> architecture claim is null; SHA-256+size still
  // pin the bytes, so the install must NOT reject on the missing claim.
  const res = await install({ ...opts, model: unknown, fetcher });
  assert.ok(res.file.endsWith("m-Q4_K_M.gguf"));
  assert.equal((await fs.stat(res.file)).size, bytes.length);
  // A stated-but-wrong architecture claim still rejects (claim check intact).
  // Fresh root so the reuse check does not short-circuit the download path.
  const opts2 = await setup(t);
  await assert.rejects(
    install({ ...opts2, model: { ...unknown, architecture: "qwen3" }, fetcher }),
    /Unexpected GGUF architecture/,
  );
});

test("install reports rich Windows-style progress (percent, bytes, speed, ETA) while streaming", async (t) => {
  const opts = await setup(t);
  const { fromAdoption } = require("../src/deployment/setup-model.cjs");
  const model = fromAdoption(CURRENCY_DESCRIPTOR); // downloadBytes: 500
  const events = [];
  const controller = new AbortController();
  async function* stream() {
    yield Buffer.alloc(125); // 25% of 500
    yield Buffer.alloc(125); // 50%
    controller.abort();
  }
  await assert.rejects(
    install({
      ...opts,
      model,
      signal: controller.signal,
      progress: (p) => events.push(p),
      fetcher: async (url) => ({ ok: true, url, body: Readable.from(stream()) }),
    }),
  );
  assert.ok(events.length >= 1, "progress fired during streaming");
  const first = events[0];
  assert.equal(typeof first.percent, "number");
  assert.equal(first.bytes, 125);
  assert.equal(first.total, 500);
  assert.equal(typeof first.mbPerSec, "number");
  assert.ok(first.mbPerSec >= 0, "speed is a non-negative number");
  assert.equal(typeof first.etaSeconds, "number");
  assert.ok(first.etaSeconds >= 0, "ETA is a non-negative number");
  // Percent is monotonic and never exceeds 100.
  for (let i = 1; i < events.length; i++)
    assert.ok(events[i].percent >= events[i - 1].percent, "monotonic");
  for (const e of events) assert.ok(e.percent >= 0 && e.percent <= 100);
});
