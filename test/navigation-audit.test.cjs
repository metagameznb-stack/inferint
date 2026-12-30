"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { audit, domMap } = require("../scripts/parity/navigation-audit.cjs");

test("U1 navigation audit maps every documented control and panel", () => {
  const r = audit();
  assert.equal(r.schema, "inferint.navigation-audit/1");
  assert.equal(r.counts.controls, 148);
  // 2026-12-30 (UI proposal 03): the Settings view joined the panel catalog
  // (theme/tooltip/backup/export/master-prompt moved out of the sidebar).
  assert.equal(r.counts.panels, 29);
  assert.equal(r.counts.mapped, 177);
  assert.equal(r.views.length, 18);
  assert.ok(r.views.includes("view-chat"));
  assert.ok(r.views.includes("view-settings"));
  // No unreachable, duplicate or deeper-than-two-menu paths.
  assert.deepEqual(r.flags.dead, []);
  assert.deepEqual(r.flags.duplicates, []);
  assert.deepEqual(r.flags.deep, []);
  // Known informational gaps: these views exist but have no panel-level help.
  assert.deepEqual(r.flags.viewsWithoutHelp, ["view-artifacts", "view-projects"]);
});

test("U1 static controls map to their view/panel path and depth", () => {
  const r = audit();
  const setup = r.map["setup-local"];
  assert.equal(setup.source, "static:src/renderer/index.html");
  assert.equal(setup.panel, "onboarding");
  assert.equal(setup.depth, 1);
  // A view itself sits at depth 0; the default chat view is a real section.
  assert.equal(r.map["view-chat"].source, "static:src/renderer/index.html");
  assert.equal(r.map["view-chat"].depth, 0);
});

test("U1 runtime-created controls are reachable through their module", () => {
  const r = audit();
  const voice = r.map["composer-voice"];
  assert.equal(voice.source, "runtime:src/renderer/composer.js");
  const compression = r.map["context-compression-enabled"];
  assert.equal(
    compression.source,
    "runtime:src/renderer/context-panel.js",
  );
  // Every mapped entry names its reachability source.
  for (const [id, l] of Object.entries(r.map))
    assert.match(l.source, /^(static|runtime):/, id);
});

test("U1 domMap records ancestors, duplicates and ignores void tags", () => {
  const { byId, duplicates } = domMap(
    '<section id="view-a"><div id="p-panel"><button id="b1"></button><input id="i1"><br><div id="p-panel"></div></div></section>',
  );
  assert.equal(byId.get("b1").ancestors.join(","), "view-a,p-panel");
  assert.deepEqual(duplicates, ["p-panel"]);
  // Void tags never enter the stack; siblings do not become ancestors.
  assert.equal(byId.get("i1").ancestors.join(","), "view-a,p-panel");
});
