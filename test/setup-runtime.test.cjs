"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { install, plan } = require("../src/deployment/setup-runtime.cjs");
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
