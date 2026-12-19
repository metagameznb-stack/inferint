"use strict";
// Explicit opt-in integration run. Download only the pinned public CPU archives.
// Never run a foreign binary or change the installed application.
const { install } = require("../src/deployment/setup-runtime.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
async function main() {
  if (!process.argv.includes("--download"))
    throw Error("Use --download to fetch the official runtime archives.");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-o5-"));
  try {
    for (const platform of process.platform === "linux"
      ? ["linux", "win32"]
      : ["win32"]) {
      let reviewed = 0;
      const options = {
        root,
        platform,
        confirm: async (p) => {
          reviewed++;
          console.log(platform, p.url, p.bytes, p.location);
          return true;
        },
      };
      await assert.rejects(
        install({
          ...options,
          fetcher: async (url) => ({
            ok: true,
            url,
            body: (async function* () {
              yield Buffer.from("partial");
              throw Error("interrupted");
            })(),
          }),
        }),
        /interrupted/,
      );
      const result = await install(options);
      assert(!result.reused);
      const again = await install(options);
      assert(again.reused);
      assert.equal(again.executable, result.executable);
      assert.equal(reviewed, 2);
      if (platform === process.platform) {
        const probe = require("node:child_process").spawnSync(
          result.executable,
          ["--version"],
          { encoding: "utf8", timeout: 15000, windowsHide: true },
        );
        assert.equal(probe.status, 0, probe.stderr);
        assert.match(probe.stdout + probe.stderr, /11960/);
        console.log("Native version check passed");
      }
      console.log("Verified archive, extraction, retry and reuse:", platform);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
