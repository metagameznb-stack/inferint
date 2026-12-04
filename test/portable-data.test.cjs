"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto");
const IO = require("../src/deployment/io.cjs"),
  Projects = require("../src/portable/projects.cjs"),
  Avatars = require("../src/portable/avatars.cjs"),
  { Store } = require("../src/core.cjs");
const { seed } = require("./fixtures/portable-kit.cjs"),
  { png } = require("./fixtures/sprite-kit.cjs"),
  { SpriteService } = require("../src/sprite/service.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-portable-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(path.join(root, "source"));
  store.newChat("c", "m");
  const kit = seed(store);
  return { root, store, kit, dest: path.join(root, "destination") };
}
const sourceFor = (c) => (d) =>
  c.sources.find((f) => f.target === d.target).source;
test("project ID collisions preserve existing documents and repeat restoration preserves destination edits", async (t) => {
  const f = fixture(t),
    captured = await Projects.capture(f.store.root, null, {
      chats: f.store.state.chats,
    }),
    entry = captured.manifest.entries[0],
    namespace = crypto.randomUUID();
  const options = {
    manifest: captured.manifest,
    root: f.dest,
    namespace,
    sourceFor: sourceFor(captured),
  };
  const collision = (await Projects.restore(options)).get(entry.id),
    old = await IO.json(path.join(f.dest, "projects", collision + ".json"));
  old.name = "Existing local project";
  delete old.portability;
  IO.atomic(path.join(f.dest, "projects", collision + ".json"), old);
  const map = await Projects.restore(options),
    id = map.get(entry.id);
  assert.notEqual(id, collision);
  assert.deepEqual(
    await IO.json(path.join(f.dest, "projects", collision + ".json")),
    old,
  );
  const file = path.join(f.dest, "projects", id + ".json"),
    p = await IO.json(file);
  p.name = "Destination edit";
  IO.atomic(file, p);
  assert.equal((await Projects.restore(options)).get(entry.id), id);
  assert.equal((await IO.json(file)).name, "Destination edit");
});
test("avatar collisions never overwrite a local image or its selected presentation", async (t) => {
  const f = fixture(t),
    captured = await Avatars.capture(f.store.root),
    e = captured.manifest.entries[0],
    namespace = crypto.randomUUID();
  const local = new SpriteService({ root: f.dest, decode: () => true });
  local.importStatic(png(32, 32), "Existing local portrait");
  const oldId = local.config.activeId,
    id = IO.uuid(
      namespace,
      "avatar:" + e.id + ":" + e.sheet.sha256 + ":" + e.manifest.sha256 + ":0",
    );
  fs.renameSync(local.directory(oldId), local.directory(id));
  local.save({ activeId: id, position: "window", size: 384 });
  const old = fs.readFileSync(path.join(local.directory(id), "sheet.png")),
    result = await Avatars.restore({
      manifest: captured.manifest,
      root: f.dest,
      namespace,
      sourceFor: sourceFor(captured),
    });
  assert.notEqual(result.ids.get(e.id), id);
  assert.deepEqual(
    fs.readFileSync(path.join(local.directory(id), "sheet.png")),
    old,
  );
  const reopened = new SpriteService({ root: f.dest, decode: () => true });
  assert.equal(reopened.config.activeId, id);
  assert.equal(reopened.config.position, "window");
  assert.match(result.warnings.join(), /retained/);
});
test("corrupt or missing avatar payloads fail before installing display settings", async (t) => {
  const f = fixture(t),
    c = await Avatars.capture(f.store.root),
    e = c.manifest.entries[0],
    file = sourceFor(c)(e.sheet);
  fs.appendFileSync(file, "tampered");
  await assert.rejects(
    Avatars.restore({
      manifest: c.manifest,
      root: f.dest,
      namespace: "fixture",
      sourceFor: sourceFor(c),
    }),
    /corrupt/,
  );
  assert.equal(fs.existsSync(f.dest), false);
  fs.unlinkSync(file);
  await assert.rejects(Avatars.capture(f.store.root), /ENOENT/);
});
test("linked project and avatar storage is rejected instead of reading another directory", async (t) => {
  const f = fixture(t),
    outside = path.join(f.root, "outside");
  fs.mkdirSync(outside);
  const file = path.join(f.store.root, "projects", f.kit.id + ".json");
  fs.renameSync(file, path.join(outside, f.kit.id + ".json"));
  fs.rmdirSync(path.dirname(file));
  fs.symlinkSync(outside, path.dirname(file), "junction");
  await assert.rejects(
    Projects.capture(f.store.root, null, { chats: f.store.state.chats }),
    /link/,
  );
  const avatars = path.join(f.store.root, "sprite-display", "avatars"),
    original = path.join(f.root, "original-avatars");
  fs.renameSync(avatars, original);
  fs.symlinkSync(original, avatars, "junction");
  await assert.rejects(Avatars.capture(f.store.root), /link/);
});

test("a revised specification with a stale milestone definition restores as a draft with archived progress", async (t) => {
  const f = fixture(t),
    p = f.kit.projects.get(f.kit.id);
  p.specRevision++;
  p.spec.objective = "A revised objective with an old plan";
  f.kit.projects.write(p);
  const c = await Projects.capture(f.store.root, null, {
      chats: f.store.state.chats,
    }),
    map = await Projects.restore({
      manifest: c.manifest,
      root: f.dest,
      namespace: "stale-plan",
      sourceFor: sourceFor(c),
    }),
    next = await IO.json(
      path.join(f.dest, "projects", map.get(p.id) + ".json"),
    );
  assert.equal(next.spec.objective, p.spec.objective);
  assert.equal(next.plan, undefined);
  assert.equal(next.acceptance, null);
  assert.equal(next.portability.progress.T001.status, "done");
  assert.ok(
    (
      await IO.json(
        IO.inside(f.dest, next.portability.archive + "/record.json"),
      )
    ).plan.definition,
  );
});

test("cancelling portable inventory aborts hashing submitted project sources", async (t) => {
  const f = fixture(t),
    controller = new AbortController(),
    prior = IO.digest;
  let readSource = false;
  IO.digest = async (file, options) => {
    if (file === f.kit.source) {
      readSource = true;
      controller.abort();
    }
    return prior(file, options);
  };
  try {
    await assert.rejects(
      require("../src/portable/setup.cjs").capture(f.store.root, {
        signal: controller.signal,
        chats: f.store.state.chats,
      }),
      (e) => e.name === "AbortError",
    );
    assert.equal(readSource, true);
  } finally {
    IO.digest = prior;
  }
});

test("a changed historical check ledger gets a new snapshot without overwriting destination history", async (t) => {
  const f = fixture(t),
    options = { root: f.dest, namespace: "evidence-update" },
    a = await Projects.capture(f.store.root, null, {
      chats: f.store.state.chats,
    }),
    first = (
      await Projects.restore({
        ...options,
        manifest: a.manifest,
        sourceFor: sourceFor(a),
      })
    ).get(f.kit.id);
  const file = path.join(f.store.root, "project-evidence", f.kit.id + ".json"),
    ledger = await IO.json(file);
  ledger.blockers[0].answer = "Markdown";
  IO.atomic(file, ledger);
  const b = await Projects.capture(f.store.root, null, {
    chats: f.store.state.chats,
  });
  assert.equal(
    a.manifest.entries[0].record.sha256,
    b.manifest.entries[0].record.sha256,
  );
  const second = (
    await Projects.restore({
      ...options,
      manifest: b.manifest,
      sourceFor: sourceFor(b),
    })
  ).get(f.kit.id);
  assert.notEqual(first, second);
  assert.equal(
    (await IO.json(path.join(f.dest, "project-imports", first, "checks.json")))
      .blockers[0].answer,
    "JSON",
  );
  assert.equal(
    (await IO.json(path.join(f.dest, "project-imports", second, "checks.json")))
      .blockers[0].answer,
    "Markdown",
  );
});
