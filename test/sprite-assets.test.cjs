"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto"),
  { ZipFile } = require("yazl"),
  { LocalAssets } = require("../src/sprite/local-assets.cjs");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sprite-assets-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const z = new ZipFile(),
    chunks = [];
  z.outputStream.on("data", (b) => chunks.push(b));
  const end = new Promise((r) => z.outputStream.on("end", r));
  z.addBuffer(Buffer.from("not an executable; never run"), "sd-cli.exe");
  z.addBuffer(Buffer.from("not a DLL; never loaded"), "ggml.dll");
  z.end();
  await end;
  const zip = Buffer.concat(chunks),
    model = Buffer.from("pinned test model");
  const files = [
    ...["cpu", "vulkan"].map((k) => ({
      file: k + ".zip",
      role: "runtime-" + k,
      bytes: zip.length,
      sha256: sha(zip),
      url: "https://fixture/" + k,
    })),
    {
      file: "model.gguf",
      role: "diffusion",
      bytes: model.length,
      sha256: sha(model),
      url: "https://fixture/model",
    },
  ];
  let downloads = 0;
  const a = new LocalAssets({
    root,
    platform: "win32",
    arch: "x64",
    source: {
      id: "fixture",
      platform: "win32",
      architecture: "x64",
      release: "fixture",
      files,
    },
    fetcher: async (url) => {
      downloads++;
      return new Response(url.endsWith("model") ? model : zip);
    },
    execute: async () =>
      JSON.stringify([
        {
          id: "Vulkan0",
          name: "Test device",
          freeBytes: 6 * 1024 ** 3,
          totalBytes: 8 * 1024 ** 3,
        },
      ]),
  });
  return {
    a,
    root,
    get downloads() {
      return downloads;
    },
  };
}
test("optional setup checks downloads, extracts bounded runtimes and detects modified native files", async (t) => {
  const f = await fixture(t);
  assert.equal(f.a.status().installed, false);
  await f.a.install();
  assert.equal(f.downloads, 3);
  assert.equal(f.a.status().installed, true);
  await f.a.verify();
  const [gpu] = await f.a.devices();
  assert.equal(gpu.id, "Vulkan0");
  assert.equal(gpu.freeBytes, 6 * 1024 ** 3);
  const extra = path.join(f.a.runtime("vulkan"), "ggml-unexpected.dll");
  fs.writeFileSync(extra, "never loaded test bytes");
  await assert.rejects(f.a.verify(), /unexpected files/);
  fs.rmSync(extra);
  fs.writeFileSync(path.join(f.a.runtime("cpu"), "sd-cli.exe"), "changed");
  await assert.rejects(f.a.verify(), /runtime changed/);
});
test("cancelled optional setup never makes a partial installation usable", async (t) => {
  const f = await fixture(t),
    controller = new AbortController();
  controller.abort(Error("cancel setup"));
  await assert.rejects(
    f.a.install({ signal: controller.signal }),
    /cancel setup/,
  );
  assert.equal(f.a.status().installed, false);
  assert.equal(f.downloads, 0);
  assert.equal(f.a.installing, false);
});
