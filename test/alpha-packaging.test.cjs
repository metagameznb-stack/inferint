"use strict";
// Tiny staging fixtures exercise real packaging code. They contain no runnable
// app, model weights or personal profiles, and do not qualify a distributable.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const a = require("../scripts/alpha-files.cjs"),
  S = require("../scripts/sprite-release.cjs"),
  A = require("../scripts/alpha-metadata.cjs"),
  { stage } = require("../scripts/package-alpha.cjs");
const project = path.resolve(__dirname, ".."),
  version = require("../package.json").version;
test(
  "an unrendered launcher exits before creating any alpha profile",
  { skip: process.platform !== "win32" },
  async (t) => {
    const root = temporary(t),
      folder = path.join(root, "template folder"),
      local = path.join(root, "local-data");
    templates(folder);
    const { error, stdout } = await new Promise((resolve) =>
      require("node:child_process").execFile(
        path.join(process.env.SystemRoot, "System32/cmd.exe"),
        ["/d", "/c", path.join(folder, "Start-Alpha.cmd")],
        { windowsHide: true, env: { ...process.env, LOCALAPPDATA: local } },
        (error, stdout) => resolve({ error, stdout }),
      ),
    );
    assert.equal(error?.code, 1);
    assert.match(stdout, /unrendered release template/);
    assert.equal(fs.existsSync(local), false);
  },
);
function temporary(t) {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "inferint-alpha-packaging-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
function starters(root) {
  const folder = path.join(root, "resources/sprite/starters");
  fs.cpSync(path.join(project, "resources/sprite/starters"), folder, {
    recursive: true,
  });
  return folder;
}
function templates(root) {
  fs.mkdirSync(root, { recursive: true });
  for (const file of ["README_ALPHA.md", "Start-Alpha.cmd"])
    fs.copyFileSync(
      path.join(project, "resources/alpha", file),
      path.join(root, file),
    );
}
test("starter inventory includes every catalogued sheet, manifest, style and notice with exact pins", async () => {
  const pins = await S.starterResources(project);
  assert.equal(pins.length, 10);
  assert.equal(
    pins.reduce((n, p) => n + p.bytes, 0),
    1218670,
  );
  for (const pin of pins) {
    assert.match(pin.file, /^starters\//);
    assert.match(pin.sha256, /^[a-f0-9]{64}$/);
  }
  for (const id of ["relay", "orbit", "scout"])
    assert.ok(pins.some((p) => p.file === `starters/${id}/sheet.png`));
  S.assertStarterInventory({ files: pins }, pins);
  assert.throws(
    () => S.assertStarterInventory({ files: [] }, pins),
    /missing or has changed/,
  );
  assert.throws(
    () =>
      S.assertStarterInventory(
        {
          files: pins.map((p, i) => (i ? p : { ...p, sha256: "0".repeat(64) })),
        },
        pins,
      ),
    /missing or has changed/,
  );
});
test("preparation rejects changed sheets, unsafe catalog paths and unexpected source assets", async (t) => {
  const root = temporary(t),
    folder = starters(root),
    file = path.join(folder, "relay/sheet.png"),
    original = fs.readFileSync(file);
  fs.appendFileSync(file, "changed");
  await assert.rejects(S.starterResources(root), /catalog pin/);
  fs.writeFileSync(file, original);
  fs.writeFileSync(path.join(folder, "private-photo.png"), original);
  await assert.rejects(S.starterResources(root), /Unexpected files/);
  fs.rmSync(path.join(folder, "private-photo.png"));
  const catalog = JSON.parse(
    fs.readFileSync(path.join(folder, "catalog.json")),
  );
  catalog.avatars[0].file = "../outside/manifest.json";
  fs.writeFileSync(path.join(folder, "catalog.json"), JSON.stringify(catalog));
  await assert.rejects(S.starterResources(root), /catalog entry/);
});
test("preparation checks frame bounds instead of merely hashing the manifest", async (t) => {
  const root = temporary(t),
    folder = starters(root),
    file = path.join(folder, "scout/manifest.json"),
    m = JSON.parse(fs.readFileSync(file));
  m.sequences.talk.frames = [9999];
  fs.writeFileSync(file, JSON.stringify(m));
  await assert.rejects(S.starterResources(root), /sequence/);
});
test("packaged starter verification detects omitted, changed and extra files independently of inventory", async (t) => {
  const root = temporary(t);
  starters(root);
  const packaged = path.join(root, "packaged");
  fs.cpSync(
    path.join(root, "resources/sprite"),
    path.join(packaged, "sprite"),
    { recursive: true },
  );
  assert.equal((await S.verifyStarterResources(root, packaged)).length, 10);
  const sheet = path.join(packaged, "sprite/starters/scout/sheet.png"),
    original = fs.readFileSync(sheet);
  fs.writeFileSync(sheet, "damaged");
  await assert.rejects(
    S.verifyStarterResources(root, packaged),
    /missing or changed/,
  );
  fs.rmSync(sheet);
  await assert.rejects(
    S.verifyStarterResources(root, packaged),
    /missing or changed/,
  );
  fs.writeFileSync(sheet, original);
  fs.writeFileSync(
    path.join(packaged, "sprite/model.gguf"),
    "not weights; never loaded",
  );
  await assert.rejects(
    S.verifyStarterResources(root, packaged),
    /Unexpected files/,
  );
});
test("alpha identity renders one version-specific isolated profile and rejects unsafe build values", (t) => {
  const root = temporary(t);
  templates(root);
  const id = A.writeAlphaMetadata(root, "0.54.0"),
    cmd = fs.readFileSync(path.join(root, "Start-Alpha.cmd"), "utf8"),
    readme = fs.readFileSync(path.join(root, "README_ALPHA.md"), "utf8"),
    metadata = JSON.parse(fs.readFileSync(path.join(root, "alpha-build.json")));
  assert.equal(id.build, "0.54.0-alpha.1");
  assert.equal(id.profileDirectory, "Inferint-Alpha\\0.54.0-alpha.1");
  assert.equal(metadata.build, id.build);
  assert.match(cmd, /set "INFERINT_ALPHA_BUILD=0\.54\.0-alpha\.1"/);
  assert.match(cmd, /%LOCALAPPDATA%\\Inferint-Alpha\\%INFERINT_ALPHA_BUILD%/);
  assert.match(readme, /%LOCALAPPDATA%\\Inferint-Alpha\\0\.54\.0-alpha\.1/);
  assert.ok(!cmd.includes("@@") && !readme.includes("@@"));
  assert.ok(!cmd.includes("0.51.0") && !readme.includes("0.51.0"));
  for (const bad of ["0.54.0&echo x", "../1.2.3", "0.54.0-alpha.1", "0.54.0\n", null])
    assert.throws(() => A.identity(bad), /numeric source version/);
});
test("template failures do not partially write launcher metadata", (t) => {
  const root = temporary(t);
  templates(root);
  const file = path.join(root, "Start-Alpha.cmd"),
    before = fs.readFileSync(file, "utf8");
  fs.appendFileSync(path.join(root, "README_ALPHA.md"), "@@UNKNOWN_VALUE@@");
  assert.throws(() => A.writeAlphaMetadata(root, version), /Unresolved/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.equal(fs.existsSync(path.join(root, "alpha-build.json")), false);
});
async function stagingFixture(t, version = require("../package.json").version) {
  const root = temporary(t);
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ version }),
  );
  starters(root);
  fs.cpSync(
    path.join(project, "resources/alpha"),
    path.join(root, "resources/alpha"),
    { recursive: true },
  );
  const app = path.join(root, "dist-" + version, "win-unpacked"),
    resources = path.join(app, "resources"),
    qualification = path.join(root, "docs/qualification-" + version);
  fs.mkdirSync(resources, { recursive: true });
  fs.mkdirSync(qualification, { recursive: true });
  fs.cpSync(
    path.join(root, "resources/sprite"),
    path.join(resources, "sprite"),
    { recursive: true },
  );
  fs.writeFileSync(
    path.join(app, "Inferint.exe"),
    "nonexecutable staging fixture; never run",
  );
  fs.writeFileSync(
    path.join(resources, "app.asar"),
    "opaque staging fixture; never run",
  );
  const hash = await a.hash(path.join(resources, "app.asar"));
  fs.writeFileSync(
    path.join(qualification, "package-integrity.json"),
    JSON.stringify({ passed: true, version, archiveSha256: hash }),
  );
  const receipt = {
    passed: true,
    version,
    spriteStarterPinsIncluded: true,
    spriteStarterFiles: 10,
  };
  fs.writeFileSync(
    path.join(qualification, "resource-integrity.json"),
    JSON.stringify(receipt),
  );
  for (const relative of [
    ".cache/speech/nemo-cpu/nemo-speech-0.3.0-windows-x86_64-cpu/share/licenses/nemo-speech/fixture.txt",
    ".cache/speech/kokoro/kokoro-int8-multi-lang-v1_0/LICENSE",
    "resources/speech/Silero-LICENSE.txt",
  ]) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "fixture notice; test-only, not a distribution");
  }
  return {
    root,
    resources,
    qualification,
    receipt,
    output: path.join(root, "staged"),
  };
}
test("real staging code renders consistent labels, copies all starters and hashes generated metadata", async (t) => {
  const f = await stagingFixture(t, "1.2.3"),
    result = await stage(f.output, { projectRoot: f.root });
  assert.equal(result.passed, true);
  const m = JSON.parse(
      fs.readFileSync(path.join(f.output, "package-manifest.json")),
    ),
    id = A.identity("1.2.3");
  assert.equal(m.build, id.build);
  assert.equal(m.profileDirectory, id.profileDirectory);
  const matrix = JSON.parse(
    fs.readFileSync(path.join(f.output, "SUPPORT_MATRIX.json")),
  );
  assert.equal(matrix.version, id.version);
  assert.equal(matrix.build, id.build);
  assert.ok(
    fs
      .readFileSync(path.join(f.output, "SUPPORT_MATRIX.md"), "utf8")
      .includes("Build " + id.build),
  );
  assert.ok(m.files.some((p) => p.path === "alpha-build.json"));
  assert.equal(
    m.files.filter((p) => p.path.startsWith("app/resources/sprite/")).length,
    10,
  );
  assert.equal((await a.verify(f.output, m)).passed, true);
  assert.ok(
    !fs
      .readFileSync(path.join(f.output, "Start-Alpha.cmd"), "utf8")
      .includes("@@"),
  );
  fs.appendFileSync(path.join(f.output, "alpha-build.json"), "changed");
  await assert.rejects(a.verify(f.output, m), /mismatch/);
});
test("staging refuses old resource receipts and missing starter files before creating a payload", async (t) => {
  const f = await stagingFixture(t);
  delete f.receipt.spriteStarterPinsIncluded;
  fs.writeFileSync(
    path.join(f.qualification, "resource-integrity.json"),
    JSON.stringify(f.receipt),
  );
  await assert.rejects(stage(f.output, { projectRoot: f.root }), /Qualify/);
  assert.equal(fs.existsSync(f.output), false);
  f.receipt.spriteStarterPinsIncluded = true;
  fs.writeFileSync(
    path.join(f.qualification, "resource-integrity.json"),
    JSON.stringify(f.receipt),
  );
  fs.rmSync(path.join(f.resources, "sprite/starters/relay/sheet.png"));
  await assert.rejects(
    stage(f.output, { projectRoot: f.root }),
    /missing or changed/,
  );
  assert.equal(fs.existsSync(f.output), false);
});
