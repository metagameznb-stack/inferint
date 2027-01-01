'use strict';
// Requirement B: when a user creates a skill, the system PROPOSES adding it to
// the discovery shortlist's embedding. The proposal carries the exact retrievable
// purpose text (what the use_skill tool embeds) so the owner sees precisely what
// enters the retrieval corpus. A proposal is visibility + a hook, never a
// permission: the skill becomes retrievable only once activated through the
// normal review gate, and retrieval itself only ever ranks relevance.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { Store } = require("../src/core.cjs"),
  { Capabilities } = require("../src/capabilities/service.cjs"),
  { Skills } = require("../src/skills/service.cjs");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-retrieval-")),
    store = new Store(root),
    registry = new Capabilities({ store }),
    skills = new Skills({ registry, store });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, store, registry, skills };
}

const text =
  "---\nname: deploy-static\ndescription: Deploy a static site to the hosted bucket\n---\nBuild the site and upload it.";

test("creating a skill proposes adding it to the retrieval embedding", (t) => {
  const f = fixture(t),
    d = f.skills.importText(text);
  const r = f.skills.retrievalStatus(d.id);
  assert.ok(r, "a retrieval proposal exists after skill creation");
  assert.equal(r.name, "deploy-static");
  assert.equal(r.purpose, "Deploy a static site to the hosted bucket");
  assert.equal(r.status, "proposed");
  assert.equal(r.retrievable, false, "a draft skill is not yet retrievable");
  assert.match(r.text, /deploy-static/);
  assert.match(r.text, /Deploy a static site/);
});

test("a skill becomes retrievable (indexed) once activated", (t) => {
  const f = fixture(t),
    d = f.skills.importText(text);
  assert.equal(f.skills.retrievalStatus(d.id).retrievable, false);
  f.registry.activate(f.registry.preview({ id: d.id }).token);
  const r = f.skills.retrievalStatus(d.id);
  assert.equal(r.status, "indexed");
  assert.equal(r.retrievable, true);
});

test("the proposal carries the exact purpose text the shortlist embeds", (t) => {
  const f = fixture(t),
    d = f.skills.importText(text);
  const r = f.skills.retrievalStatus(d.id);
  // The use_skill tool description embeds the skill's purpose; the proposal
  // surfaces that same purpose so the owner sees what enters retrieval.
  assert.ok(r.text.includes(r.purpose));
});

test("retrievalQueue lists proposals and detail surfaces retrieval", (t) => {
  const f = fixture(t),
    d = f.skills.importText(text);
  const q = f.skills.retrievalQueue();
  assert.equal(q.length, 1);
  assert.equal(q[0].id, d.id);
  assert.ok(f.skills.detail(d.id).retrieval);
});

test("proposeRetrieval ignores a manifest without a usable name", (t) => {
  const f = fixture(t);
  assert.equal(f.skills.proposeRetrieval("x", null), null);
  assert.equal(
    f.skills.proposeRetrieval("x", { name: "  ", description: "d" }),
    null,
  );
  assert.equal(f.skills.retrievalStatus("x"), null);
});

test("a second save of the same skill updates rather than duplicates the proposal", (t) => {
  const f = fixture(t),
    d = f.skills.importText(text);
  const before = f.skills.retrievalQueue().length;
  f.skills.save({
    id: d.id,
    manifest: { ...d.manifest, description: "Deploy a static site and warm the CDN" },
  });
  const q = f.skills.retrievalQueue();
  assert.equal(q.length, before, "no duplicate proposal for the same skill");
  assert.equal(q[0].purpose, "Deploy a static site and warm the CDN");
});
