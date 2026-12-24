"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { install, plan, listInstalled } = require("../src/deployment/setup-runtime.cjs");
function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint runtime "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
for (const platform of ["linux", "win32"]) {
  test(
    platform + " review occurs before any writes or network activity",
    async (t) => {
      const root = temp(t);
      const result = await install({
        root,
        platform,
        confirm: async (p) => {
          assert.equal(p.version, "b11960");
          assert.match(
            p.url,
            /^https:\/\/github.com\/ggml-org\/llama\.cpp\/releases\/download\/b11960\//,
          );
          assert(p.bytes > 20000000);
          assert.equal(path.dirname(p.executable), p.location);
          assert(p.location.startsWith(root + path.sep));
          assert.match(p.sha256, /^[a-f0-9]{64}$/);
          return false;
        },
        fetcher: () => assert.fail("unapproved download"),
      });
      assert(result.cancelled);
      assert.deepEqual(fs.readdirSync(root), []);
    },
  );
  test(
    platform +
      " partial, corrupt and aborted downloads leave no runtime or staging directory",
    async (t) => {
      const root = temp(t),
        p = plan(root, platform);
      for (const scenario of ["partial", "corrupt", "abort"]) {
        const ctrl = new AbortController();
        const fetcher = async (url) => ({
          ok: true,
          url,
          body: (async function* () {
            yield Buffer.alloc(12);
            if (scenario === "partial") throw Error("interrupted");
            if (scenario === "abort") {
              ctrl.abort();
              return;
            }
            yield Buffer.alloc(p.bytes - 12);
          })(),
        });
        await assert.rejects(
          install({
            root,
            platform,
            signal: ctrl.signal,
            confirm: () => true,
            fetcher,
          }),
          scenario === "partial"
            ? /interrupted/
            : scenario === "abort"
              ? /abort/i
              : /corrupt/,
        );
        assert.deepEqual(fs.readdirSync(path.dirname(p.location)), []);
      }
    },
  );
  test(platform + " an existing unverified folder is preserved", async (t) => {
    const root = temp(t),
      p = plan(root, platform);
    fs.mkdirSync(p.location, { recursive: true });
    fs.writeFileSync(p.executable, "existing");
    await assert.rejects(
      install({ root, platform, confirm: () => assert.fail() }),
      /changed/,
    );
    assert.equal(fs.readFileSync(p.executable, "utf8"), "existing");
  });
}

test(
  "download progress is honest: per-percent reports, monotonic, never 100 before verification",
  async (t) => {
    const root = temp(t),
      p = plan(root, "linux");
    const events = [];
    const ctrl = new AbortController();
    const chunkBytes = Math.floor(p.bytes / 40);
    const fetcher = async (url) => ({
      ok: true,
      url,
      body: (async function* () {
        for (let i = 0; i < 40; i++) {
          yield Buffer.alloc(chunkBytes);
          if (i === 3) ctrl.abort();
        }
      })(),
    });
    await assert.rejects(
      install({
        root,
        platform: "linux",
        signal: ctrl.signal,
        confirm: () => true,
        fetcher,
        onProgress: (e) => events.push(e),
      }),
      /abort/i,
    );
    const downloads = events.filter((e) => e.phase === "download");
    assert(downloads.length >= 1, "progress was reported at all");
    const percents = downloads.map((e) => e.percent);
    for (let i = 1; i < percents.length; i++)
      assert(percents[i] >= percents[i - 1], "progress never goes backwards");
    assert(Math.max(...percents) <= 99, "download never claims 100 (verification is separate)");
    assert(!events.some((e) => e.phase === "extract" || e.phase === "verify"), "no phase claims after an aborted download");
  },
);

test(
  "listInstalled reports the truth: empty root, damaged target, rollback candidate, foreign folders ignored",
  async (t) => {
    const root = temp(t);
    let inv = await listInstalled(root, "linux");
    assert.deepEqual(inv.installed, [], "no runtimes installed yet");
    assert.equal(inv.target.version, "b11960");
    assert(inv.target.executable.startsWith(root + path.sep));

    // A damaged target-version folder: verified false with a reason, never a fake pass.
    const p = plan(root, "linux");
    fs.mkdirSync(p.location, { recursive: true });
    fs.writeFileSync(p.executable, "not-a-real-server");
    inv = await listInstalled(root, "linux");
    assert.equal(inv.installed.length, 1);
    assert.equal(inv.installed[0].version, "b11960");
    assert.equal(inv.installed[0].verified, false);
    assert(inv.installed[0].reason, "a damaged install explains itself");

    // An older version with a Linux x64 ELF executable: structural check only.
    // The header is synthesized (magic + ELFCLASS64 + little-endian + x86-64
    // machine, >=64 bytes — exactly what binaryTarget inspects) so this test
    // runs on any host platform instead of depending on /bin/true existing.
    const older = path.join(root, "runtimes", "llama.cpp-b11959-linux-x64");
    fs.mkdirSync(older, { recursive: true });
    const elf = Buffer.alloc(128);
    elf.write("\x7fELF", 0, "ascii");
    elf[4] = 2;
    elf[5] = 1;
    elf.writeUInt16LE(62, 18);
    fs.writeFileSync(path.join(older, "llama-server"), elf);
    // Foreign folders are not runtimes and must not appear.
    fs.mkdirSync(path.join(root, "runtimes", "some-other-tool-linux-x64"), {
      recursive: true,
    });
    inv = await listInstalled(root, "linux");
    assert.equal(inv.installed.length, 2);
    assert.equal(inv.installed[0].version, "b11959", "sorted by name");
    assert.equal(inv.installed[0].verified, null, "older version is not re-verified against this build's pins");
    assert.match(inv.installed[0].reason, /structural check only/);
    assert.equal(inv.installed[1].version, "b11960");
  },
);
