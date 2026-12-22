"use strict";
// Linux x64 fixture coverage for the Klein local-assets parity branch.
// Platform-injected LocalAssets tests run everywhere; host-platform tests
// (validate, /proc watch) skip on other hosts, matching the repo convention.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto"),
  { spawn } = require("node:child_process"),
  { ZipFile } = require("yazl"),
  {
    LocalAssets,
    pickDeviceMemory,
  } = require("../src/sprite/local-assets.cjs"),
  { validate, linuxNativeMatches } = require("../src/sprite/generators/klein.cjs");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
async function linuxFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sprite-assets-linux-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const z = new ZipFile(),
    chunks = [];
  z.outputStream.on("data", (b) => chunks.push(b));
  const end = new Promise((r) => z.outputStream.on("end", r));
  // The Linux ROCm archive nests its runtime below build/bin/ and carries
  // launcher scripts outside the prefix; extraction must flatten and ignore.
  z.addBuffer(Buffer.from("not an executable; never run"), "build/bin/sd-cli");
  z.addBuffer(Buffer.from("not a library; never loaded"), "build/bin/libggml-hip.so");
  z.addBuffer(Buffer.from("launcher; not part of the runtime"), "start-server.sh");
  z.end();
  await end;
  const zip = Buffer.concat(chunks),
    model = Buffer.from("pinned test model");
  const files = [
    {
      file: "gpu.zip",
      role: "runtime-gpu",
      bytes: zip.length,
      sha256: sha(zip),
      url: "https://fixture/gpu",
    },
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
    platform: "linux",
    arch: "x64",
    source: {
      id: "fixture",
      platform: "linux",
      architecture: "x64",
      release: "fixture",
      extract: {
        prefix: "build/bin/",
        maxEntries: 128,
        maxTotalBytes: 64 * 1024 ** 2,
        maxEntryBytes: 32 * 1024 ** 2,
      },
      files,
    },
    fetcher: async (url) => {
      downloads++;
      return new Response(url.endsWith("model") ? model : zip);
    },
    execute: async () => "ROCm0\tTest device\nCPU\tTest cpu\n",
  });
  return { a, root, get downloads() { return downloads; } };
}
test("linux setup flattens the nested ROCm runtime and detects modified files", async (t) => {
  const f = await linuxFixture(t);
  assert.equal(f.a.supported(), true);
  assert.equal(f.a.status().installed, false);
  await f.a.install();
  assert.equal(f.downloads, 2);
  assert.equal(f.a.status().installed, true);
  const runtime = f.a.runtime("gpu");
  assert.equal(f.a.runtime("cpu"), runtime);
  assert.deepEqual(
    fs.readdirSync(runtime).sort(),
    ["libggml-hip.so", "sd-cli"],
  );
  await f.a.verify();
  const [gpu] = await f.a.devices();
  assert.equal(gpu.id, "ROCm0");
  assert.equal(gpu.name, "Test device");
  fs.writeFileSync(path.join(runtime, "sd-cli"), "changed");
  await assert.rejects(f.a.verify(), /runtime changed/);
});
test("linux setup materializes SONAME link chains as verified copies", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sprite-assets-links-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const z = new ZipFile(),
    chunks = [];
  z.outputStream.on("data", (b) => chunks.push(b));
  const end = new Promise((r) => z.outputStream.on("end", r));
  const real = Buffer.from("real library bytes");
  // SONAME chain: libreal.so -> libreal.so.1 -> libreal.so.1.0.0
  z.addBuffer(real, "build/bin/libreal.so.1.0.0", { mode: 0o100644 });
  z.addBuffer(Buffer.from("libreal.so.1.0.0"), "build/bin/libreal.so.1", {
    mode: 0o120777,
  });
  z.addBuffer(Buffer.from("libreal.so.1"), "build/bin/libreal.so", {
    mode: 0o120777,
  });
  z.addBuffer(Buffer.from("not an executable; never run"), "build/bin/sd-cli", {
    mode: 0o100755,
  });
  z.end();
  await end;
  const zip = Buffer.concat(chunks),
    model = Buffer.from("pinned test model");
  const files = [
    {
      file: "gpu.zip",
      role: "runtime-gpu",
      bytes: zip.length,
      sha256: sha(zip),
      url: "https://fixture/gpu",
    },
    {
      file: "model.gguf",
      role: "diffusion",
      bytes: model.length,
      sha256: sha(model),
      url: "https://fixture/model",
    },
  ];
  const a = new LocalAssets({
    root,
    platform: "linux",
    arch: "x64",
    source: {
      id: "fixture",
      platform: "linux",
      architecture: "x64",
      release: "fixture",
      extract: {
        prefix: "build/bin/",
        maxEntries: 128,
        maxTotalBytes: 64 * 1024 ** 2,
        maxEntryBytes: 32 * 1024 ** 2,
      },
      files,
    },
    fetcher: async (url) =>
      new Response(url.endsWith("model") ? model : zip),
    execute: async () => "ROCm0\tTest device\n",
  });
  await a.install();
  const runtime = a.runtime("gpu");
  assert.deepEqual(fs.readdirSync(runtime).sort(), [
    "libreal.so",
    "libreal.so.1",
    "libreal.so.1.0.0",
    "sd-cli",
  ]);
  for (const name of ["libreal.so", "libreal.so.1"]) {
    const st = fs.lstatSync(path.join(runtime, name));
    assert.ok(st.isFile() && !st.isSymbolicLink(), name + " must be a real copy");
    assert.ok(
      fs.readFileSync(path.join(runtime, name)).equals(real),
      name + " must match its target",
    );
  }
  if (process.platform === "linux")
    assert.ok(
      fs.statSync(path.join(runtime, "sd-cli")).mode & 0o100,
      "sd-cli keeps its executable bit",
    );
  await a.verify();
});
test("linux setup rejects escaping, dangling and cyclic runtime links", async (t) => {
  async function fixtureWith(links) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sprite-assets-badlink-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const z = new ZipFile(),
      chunks = [];
    z.outputStream.on("data", (b) => chunks.push(b));
    const end = new Promise((r) => z.outputStream.on("end", r));
    z.addBuffer(Buffer.from("x"), "build/bin/sd-cli");
    for (const l of links)
      z.addBuffer(Buffer.from(l.to), "build/bin/" + l.name, {
        mode: 0o120777,
      });
    z.end();
    await end;
    const zip = Buffer.concat(chunks),
      model = Buffer.from("pinned test model");
    return new LocalAssets({
      root,
      platform: "linux",
      arch: "x64",
      source: {
        id: "fixture",
        platform: "linux",
        architecture: "x64",
        release: "fixture",
        extract: {
          prefix: "build/bin/",
          maxEntries: 128,
          maxTotalBytes: 64 * 1024 ** 2,
          maxEntryBytes: 32 * 1024 ** 2,
        },
        files: [
          {
            file: "gpu.zip",
            role: "runtime-gpu",
            bytes: zip.length,
            sha256: sha(zip),
            url: "https://fixture/gpu",
          },
          {
            file: "model.gguf",
            role: "diffusion",
            bytes: model.length,
            sha256: sha(model),
            url: "https://fixture/model",
          },
        ],
      },
      fetcher: async (url) =>
        new Response(url.endsWith("model") ? model : zip),
      execute: async () => "ROCm0\tTest device\n",
    });
  }
  await assert.rejects(
    (await fixtureWith([{ name: "bad.so", to: "../outside" }])).install(),
    /Unsupported runtime archive/,
  );
  await assert.rejects(
    (await fixtureWith([{ name: "bad.so", to: "missing.so" }])).install(),
    /Symlink target not found/,
  );
  await assert.rejects(
    (await fixtureWith([
      { name: "a.so", to: "b.so" },
      { name: "b.so", to: "a.so" },
    ])).install(),
    /Cyclic runtime symlink/,
  );
});
test("device memory picks the domain the runtime report matches, else stays unknown", () => {
  const G = 1024 ** 3;
  // Unified-memory APU driver counters: a small visible carve-out plus the
  // GTT pool the ROCm runtime actually allocates from.
  const apu = [
    { totalBytes: 2 * G, usedBytes: 699920384 },
    { totalBytes: 80 * G, usedBytes: 60 * G },
  ];
  // The APU runtime reports the GTT pool (81920 MiB), not the carve-out.
  const a = pickDeviceMemory(81920 * 1024 ** 2, apu);
  assert.equal(a.totalBytes, 80 * G);
  assert.equal(a.freeBytes, 20 * G);
  // Discrete card: the report matches the VRAM domain.
  const d = pickDeviceMemory(
    8 * G,
    [
      { totalBytes: 8 * G, usedBytes: 1 * G },
      { totalBytes: 32 * G, usedBytes: 0 },
    ],
  );
  assert.equal(d.totalBytes, 8 * G);
  assert.equal(d.freeBytes, 7 * G);
  // No report, no domains, unusable counters: unknown, never guessed.
  assert.deepEqual(pickDeviceMemory(null, apu), {
    freeBytes: null,
    totalBytes: null,
  });
  assert.deepEqual(pickDeviceMemory(0, apu), {
    freeBytes: null,
    totalBytes: null,
  });
  assert.deepEqual(pickDeviceMemory(8 * G, null), {
    freeBytes: null,
    totalBytes: null,
  });
  assert.deepEqual(pickDeviceMemory(8 * G, []), {
    freeBytes: null,
    totalBytes: null,
  });
  assert.equal(
    pickDeviceMemory(8 * G, [{ totalBytes: 8 * G, usedBytes: null }]).freeBytes,
    null,
  );
});
test("linux devices attach honest memory from the domain the runtime reports", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sprite-assets-mem-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const G = 1024 ** 3;
  const a = new LocalAssets({
    root,
    platform: "linux",
    arch: "x64",
    source: {
      id: "fixture",
      platform: "linux",
      architecture: "x64",
      release: "fixture",
      files: [],
    },
    execute: async () =>
      "ggml_cuda_init: found 1 ROCm devices (Total VRAM: 81920 MiB):\n" +
      "  Device 0: AMD Radeon Graphics, gfx1151 (0x1151), VMM: no, Wave Size: 32, VRAM: 81920 MiB\n" +
      "load_backend: loaded ROCm backend\n" +
      "ROCm0\tAMD Radeon Graphics\n" +
      "CPU\tAMD RYZEN AI MAX+ 395 w/ Radeon 8060S\n",
  });
  // Simulated live driver counters for a unified-memory APU.
  a.linuxVram = () => [
    { totalBytes: 2 * G, usedBytes: G / 2 },
    { totalBytes: 80 * G, usedBytes: 60 * G },
  ];
  const [gpu] = await a.linuxDevices();
  assert.equal(gpu.id, "ROCm0");
  assert.equal(gpu.name, "AMD Radeon Graphics");
  assert.equal(gpu.totalBytes, 80 * G);
  assert.equal(gpu.freeBytes, 20 * G);
  assert.equal(gpu.source, "sd-cli --list-devices");
  // Without the runtime's report the memory stays unknown, never guessed.
  const b = new LocalAssets({
    root,
    platform: "linux",
    arch: "x64",
    source: {
      id: "fixture",
      platform: "linux",
      architecture: "x64",
      release: "fixture",
      files: [],
    },
    execute: async () => "ROCm0\tAMD Radeon Graphics\n",
  });
  b.linuxVram = () => [
    { totalBytes: 2 * G, usedBytes: G / 2 },
    { totalBytes: 80 * G, usedBytes: 60 * G },
  ];
  const [unknown] = await b.linuxDevices();
  assert.equal(unknown.freeBytes, null);
  assert.equal(unknown.totalBytes, null);
});
test("linux profiles accept ROCm and CPU backends only", { skip: process.platform !== "linux" }, () => {
  const base = { schema: "inferint.sprite-generator/1", adapter: "klein-local" };
  assert.equal(validate({ ...base, backend: "ROCm0" }).backend, "ROCm0");
  assert.equal(validate({ ...base, backend: "CPU" }).backend, "CPU");
  assert.throws(() => validate({ ...base, backend: "Vulkan0" }), /Klein/);
  assert.throws(() => validate({ ...base, backend: "cuda0" }), /Klein/);
});
test("linux recovery watch finds only sd-cli processes carrying the job directory", { skip: process.platform !== "linux" }, async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "klein-watch-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  assert.deepEqual(await linuxNativeMatches({ directory }), []);
  // exec -a makes the live process's argv[0] end in "sd-cli" the way the
  // real generation worker's spawn does; the directory rides along as $1.
  // (bash, not /bin/sh: dash lacks exec -a. The "; true" keeps bash from
  // exec-optimizing a lone sleep away, so argv[0] survives.)
  const child = spawn(
    "/bin/bash",
    ["-c", 'exec -a sd-cli bash -c "sleep 30; true" x "$1"', "unused", directory],
    { stdio: "ignore" },
  );
  t.after(() => child.kill());
  // Wait for the process to be visible in /proc.
  let matches = [];
  for (let i = 0; i < 50; i++) {
    matches = await linuxNativeMatches({ directory });
    if (matches.length) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(matches.includes(child.pid), "watch must see the sd-cli job process");
  child.kill();
  child.unref();
});