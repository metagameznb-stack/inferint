"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  M = require("../src/sprite/manifest.cjs"),
  Player = require("../src/renderer/sprite-player.js"),
  { SpriteService } = require("../src/sprite/service.cjs"),
  kit = require("./fixtures/sprite-kit.cjs");
test("static pictures survive restart with one frame and no animation callbacks", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sprite-static-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const s = new SpriteService({ root, decode: () => true });
  s.setReference(kit.png(256, 320), "Portrait");
  s.importStatic(s.reference().bytes, "My picture");
  s.save({ enabled: true });
  const a = new SpriteService({ root, decode: () => true }).active();
  assert.equal(a.manifest.presentation, "static");
  assert.equal(a.manifest.frameHeight, 320);
  const p = new Player({
    draw: () => {},
    schedule: () => assert.fail("static images must not schedule"),
  });
  p.set_sheet({ image: {}, manifest: a.manifest });
  p.enable(true);
  assert.equal(p.play_sequence("talk"), false);
  assert.equal(p.timer, null);
  assert.throws(
    () => M.manifest({ ...a.manifest, columns: 2 }),
    /one image cell/,
  );
});
test("starter selection reuses the same stored avatar without growing the library", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sprite-starter-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "sheet.png"), kit.png());
  fs.writeFileSync(
    path.join(root, "manifest.json"),
    JSON.stringify(M.target()),
  );
  const options = {
    root,
    decode: () => true,
    builtins: [
      { id: "relay", name: "Relay", file: path.join(root, "manifest.json") },
    ],
  };
  const s = new SpriteService(options),
    id = s.config.activeId;
  assert.ok(id);
  assert.equal(s.config.enabled, false);
  s.selectBuiltin("relay");
  assert.equal(s.list().length, 1);
  assert.equal(s.config.activeId, id);
  assert.equal(
    new SpriteService(options).selectBuiltin("relay").settings.activeId,
    id,
  );
});
test("native generated manifests meet the published structural contract and actual grid rules", () => {
  const m = require("../src/sprite/workflow.cjs").manifest(),
    schema = require("../schemas/sprite-sheet.schema.json");
  assert.deepEqual(schema.properties.sequences.required, M.REQUIRED);
  assert.equal(
    M.manifest(m, { width: 1024, height: 768 }).sequences.talk.frames.length,
    6,
  );
  assert.throws(
    () =>
      M.manifest({
        ...m,
        sequences: {
          ...m.sequences,
          talk: { frames: [12], fps: 8, loop: true },
        },
      }),
    /Invalid frame sequence/,
  );
});
