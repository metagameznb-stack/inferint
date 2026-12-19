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
