"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const M = require("../src/sprite/manifest.cjs"),
  { SpriteService } = require("../src/sprite/service.cjs"),
  Player = require("../src/renderer/sprite-player.js"),
  kit = require("./fixtures/sprite-kit.cjs");
function service(t, extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-sprite-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, s: new SpriteService({ root, decode: () => true, ...extra }) };
}
test("sprite manifests reject traversal, out-of-grid frames, missing states and excessive timing/dimensions", () => {
  const m = M.target();
  assert.equal(
    M.manifest(m, { width: 1024, height: 512 }).sequences.error.frames.length,
    4,
  );
  for (const bad of [
    { ...m, image: "../other.png" },
    {
      ...m,
      sequences: {
        ...m.sequences,
        error: { frames: [32], fps: 8, loop: false },
      },
    },
    { ...m, sequences: { idle: m.sequences.idle } },
    { ...m, frameWidth: 99999 },
    {
      ...m,
      sequences: { ...m.sequences, talk: { ...m.sequences.talk, fps: 999 } },
    },
  ])
    assert.throws(() => M.manifest(bad));
  assert.throws(() => M.manifest(m, { width: 512, height: 512 }), /dimensions/);
});
test("disabled is the default; validated immutable imports persist while malformed replacement preserves the current sheet", (t) => {
  const f = service(t);
  assert.equal(f.s.active(), null);
  assert.equal(f.s.status().settings.enabled, false);
  f.s.importBytes(M.target(), kit.png());
  const before = f.s.status().settings.activeId;
  assert.equal(f.s.active(), null);
  f.s.save({ enabled: true, position: "background", opacity: 0.2 });
  assert.match(f.s.active().imageData, /^data:image\/png;base64,/);
  assert.throws(
    () => f.s.importBytes({ ...M.target(), columns: 4 }, kit.png()),
    /dimensions/,
  );
  assert.equal(f.s.status().settings.activeId, before);
  assert.throws(() => f.s.save({ opacity: 1.1 }));
  assert.equal(
    new SpriteService({ root: f.root, decode: () => true }).active().id,
    before,
  );
  f.s.save({ enabled: false });
  assert.equal(f.s.active(), null);
});
test("a corrupt optional configuration disables only the sprite module without calling a generator", (t) => {
  const f = service(t);
  fs.writeFileSync(
    path.join(f.root, "sprite-display/settings.json"),
    "{broken",
  );
  let calls = 0;
  const s = new SpriteService({
    root: f.root,
    decode: () => true,
    generators: {
      fake: {
        generate() {
          calls++;
        },
      },
    },
  });
  assert.equal(s.status().settings.enabled, false);
  assert.match(s.status().warning, /chat is unaffected/);
  assert.equal(calls, 0);
});
test("cancelled generation ignores a late result and keeps the prior active avatar", async (t) => {
  let release;
  const adapter = {
      validate: (p) => p,
      generate: () =>
        new Promise((r) => {
          release = r;
        }),
    },
    f = service(t, { generators: { fixture: adapter } });
  f.s.importBytes(M.target(), kit.png());
  const previous = f.s.status().settings.activeId;
  f.s.configure({ adapter: "fixture" });
  const work = f.s.generate([{ bytes: kit.png(128, 128) }]);
  f.s.cancel();
  release(kit.png());
  await assert.rejects(work, /cancelled/);
  assert.equal(f.s.status().settings.activeId, previous);
  assert.equal(f.s.status().job, null);
});
test("an interrupted generation is reported after restart and is never automatically resubmitted", (t) => {
  const f = service(t);
  f.s.importBytes(M.target(), kit.png());
  const id = f.s.status().settings.activeId;
  fs.writeFileSync(
    path.join(f.root, "sprite-display/generation.json"),
    JSON.stringify({ id: "old-job", status: "running" }),
  );
  let attempts = 0;
  const restarted = new SpriteService({
    root: f.root,
    decode: () => true,
    generators: {
      fixture: {
        validate: (p) => p,
        generate() {
          attempts++;
        },
      },
    },
  });
  assert.match(restarted.status().warning, /interrupted/);
  assert.equal(restarted.status().settings.activeId, id);
  assert.equal(restarted.status().job, null);
  assert.equal(attempts, 0);
});
function clock() {
  let now = 0,
    number = 0;
  const pending = new Map(),
    draws = [];
  const player = new Player({
    draw: (f) => draws.push(f),
    now: () => now,
    schedule: (fn, ms) => {
      pending.set(++number, { fn, ms });
      return number;
    },
    cancel: (id) => pending.delete(id),
  });
  return {
    player,
    pending,
    draws,
    advance(ms) {
      now += ms;
      const old = [...pending.values()];
      pending.clear();
      for (const x of old) x.fn();
    },
  };
}
test("player has no timer while disabled/hidden/reduced-motion, restores idle after one-shots and destroys cleanly", () => {
  const c = clock();
  c.player.set_sheet({ manifest: M.target(), image: {} });
  assert.equal(c.pending.size, 0);
  c.player.enable(true);
  assert.equal(c.pending.size, 1);
  c.advance(125);
  assert.equal(c.draws.at(-1).frame, 1);
  c.player.play_sequence("blink");
  c.advance(500);
  assert.equal(c.draws.at(-1).name, "idle");
  c.player.set_visible(false);
  assert.equal(c.pending.size, 0);
  c.player.set_visible(true);
  assert.equal(c.pending.size, 1);
  c.player.set_reduced_motion(true);
  assert.equal(c.pending.size, 0);
  c.player.set_reduced_motion(false);
  assert.equal(c.pending.size, 1);
  c.player.destroy();
  assert.equal(c.pending.size, 0);
  assert.equal(c.player.sheet, null);
});
test("unknown signals do nothing, error priority survives busy events, and stale callbacks cannot paint a replacement sheet", () => {
  const c = clock();
  c.player.set_sheet({ manifest: M.target(), image: { id: "old" } });
  c.player.enable(true);
  const stale = [...c.pending.values()][0].fn;
  c.player.play_sequence("error", { priority: 4 });
  assert.equal(c.player.play_sequence("thinking"), false);
  assert.equal(c.player.play_sequence("download-and-execute"), false);
  c.advance(600);
  assert.equal(c.player.name, "idle");
  c.player.set_sheet({ manifest: M.target(), image: { id: "new" } });
  const count = c.draws.length;
  stale();
  assert.equal(c.draws.length, count);
  assert.equal(c.draws.at(-1).image.id, "new");
  c.player.destroy();
});
