"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { configuration } = require("../scripts/release/platform.cjs");
const profiles = require("../src/storage/desktop-profile.cjs");
const alpha = require("../src/alpha-mode.cjs");
const root = path.resolve(__dirname, "..");
for (const platform of ["win32", "linux"]) {
  test(
    platform + " alpha release uses a separate identity and platform launcher",
    () => {
      const config = configuration({
        root,
        profile: "alpha",
        platform,
        output: root,
        icons: root,
        metadata: root,
      });
      assert.equal(config.productName, "Inferint Alpha");
      assert.equal(config.appId, "local.inferint.harness.alpha");
      assert.equal(config.extraMetadata.name, "inferint-alpha");
      assert.equal(config.extraMetadata.inferintRelease.profile, "alpha");
      assert.equal(
        config.extraMetadata.inferintRelease.target.platform,
        platform,
      );
      assert.match(config.artifactName, /\$\{version\}.*alpha/);
      assert.throws(
        () => alpha.configuration(["--inferint-alpha"], {}, platform),
        platform === "linux" ? /launch-inferint\.sh/ : /Start-Alpha\.cmd/,
      );
      if (platform === "linux")
        assert.equal(config.linux.executableName, "inferint-alpha");
      else assert.deepEqual(config.win.target, ["nsis"]);
    },
  );
}
for (const platform of new Set([process.platform, "win32"])) {
  test(
    platform + " packaged alpha starts clean and never adopts production data",
    (t) => {
      const home = fs.mkdtempSync(
        path.join(os.tmpdir(), "inferint-alpha-profile-"),
      );
      t.after(() => fs.rmSync(home, { recursive: true, force: true }));
      const config = path.join(home, "config"),
        data = platform === "linux" ? path.join(home, "data") : config;
      const production = path.join(data, "inferint"),
        isolated = path.join(data, "inferint-alpha");
      fs.mkdirSync(production, { recursive: true });
      fs.writeFileSync(
        path.join(production, "state.json"),
        "production sentinel",
      );
      const app = {
        isPackaged: true,
        getPath: (k) =>
          k === "appData" ? config : path.join(home, "app", "Inferint"),
        setPath() {},
        setAppLogsPath() {},
        commandLine: { appendSwitch() {} },
      };
      const options = {
        app,
        home,
        platform,
        profile: "inferint-alpha",
        env: { XDG_CONFIG_HOME: config, XDG_DATA_HOME: data },
      };
      assert.throws(
        () => profiles.configure({ ...options, explicit: production }),
        /own profile/,
      );
      assert.equal(fs.existsSync(isolated), false);
      const first = profiles.configure(options);
      assert.equal(first.root, fs.realpathSync.native(isolated));
      fs.writeFileSync(path.join(first.root, "state.json"), "alpha sentinel");
      profiles.confirmed(first);
      assert.equal(profiles.configure(options).root, first.root);
      fs.unlinkSync(path.join(first.root, "state.json"));
      assert.throws(() => profiles.configure(options), /missing or invalid/);
      fs.writeFileSync(
        first.pointer,
        JSON.stringify({
          schema: "inferint.profile-location/1",
          profile: "inferint-alpha",
          root: production,
          initialized: true,
        }),
      );
      assert.throws(() => profiles.configure(options), /missing or invalid/);
      assert.deepEqual(fs.readdirSync(production), ["state.json"]);
      assert.equal(
        fs.readFileSync(path.join(production, "state.json"), "utf8"),
        "production sentinel",
      );
    },
  );
}
