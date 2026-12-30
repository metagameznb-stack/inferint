"use strict";
// UI proposal 03 (2026-12-30): destination pinning + Settings surface.
// Pins the pin infrastructure: every nav destination carries a pin control,
// pin state persists under a versioned localStorage key, pins are an explicit
// OR on both simple/advanced gates, and the relocated runtime injections
// (backup, master prompt, export) target the settings slots — never the
// sidebar footer again.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");

const RENDERER = path.join(__dirname, "..", "src", "renderer");
const html = fs.readFileSync(path.join(RENDERER, "index.html"), "utf8");
const appJs = fs.readFileSync(path.join(RENDERER, "app.js"), "utf8");

test("every nav destination carries a pin button", () => {
  const views = [
    ...html.matchAll(/<button data-view="([a-z]+)"[^>]*>/g),
  ].map((m) => m[1]);
  assert.equal(views.length, 18, "expected 18 destinations incl. settings");
  const pins = [
    ...html.matchAll(/class="nav-pin" data-pin="([a-z]+)"/g),
  ].map((m) => m[1]);
  assert.deepEqual(pins.sort(), [...views].sort());
  // Each destination button is wrapped together with its pin in .nav-item.
  assert.equal((html.match(/<div class="nav-item">/g) || []).length, 18);
  for (const view of views) {
    assert.ok(
      html.includes(`data-pin="${view}"`) && html.includes("aria-label=\"Pin "),
      `pin control missing for ${view}`,
    );
  }
});

test("pin state persists under a versioned key and gates layout explicitly", () => {
  assert.match(appJs, /NAV_PIN_KEY='inferint\.nav\.pins\.v1'/);
  assert.match(appJs, /localStorage\.getItem\(NAV_PIN_KEY\)/);
  assert.match(appJs, /localStorage\.setItem\(NAV_PIN_KEY/);
  assert.match(appJs, /function toggleNavPin/);
  assert.match(appJs, /function syncNavPins/);
  // Pins are an explicit OR on both gates (nav hiding + forced view) so a
  // pinned advanced destination survives simple mode on both paths.
  assert.ok(appJs.includes("&&!navPins.includes(n.dataset.view)"));
  assert.ok(appJs.includes("&&!navPins.includes(view)"));
});

test("relocated runtime injections target the settings slots", () => {
  const backup = fs.readFileSync(
    path.join(RENDERER, "backup-panel.js"),
    "utf8",
  );
  const master = fs.readFileSync(path.join(RENDERER, "master-prompt.js"), "utf8");
  const deploy = fs.readFileSync(
    path.join(RENDERER, "deployment-panel.js"),
    "utf8",
  );
  assert.ok(
    backup.includes("#settings-backup-slot"),
    "backup injection must target the settings slot",
  );
  assert.ok(!backup.includes(".sidebar-bottom"), "backup left the sidebar");
  assert.ok(
    master.includes("#settings-master-prompt-slot"),
    "master prompt injection must target the settings slot",
  );
  assert.ok(!master.includes(".sidebar-bottom"), "master prompt left the sidebar");
  assert.ok(
    deploy.includes("#settings-export-slot"),
    "export injection must target the settings slot",
  );
  assert.ok(deploy.includes(".discovery-card"), "export keeps its discovery entry point");
  assert.ok(!deploy.includes(".sidebar-bottom"), "export left the sidebar");
});

test("settings view keeps help coverage and the theme wiring", () => {
  const help = fs.readFileSync(path.join(RENDERER, "ui-help.js"), "utf8");
  assert.match(help, /'view-settings':\[/);
  // The theme select keeps its id (app.js syncThemeSelect and the theme
  // tests rely on it) but no longer lives in the sidebar.
  assert.ok(html.includes('id="theme-mode"'));
  assert.ok(
    !/<aside class="sidebar">[\s\S]*?id="theme-mode"[\s\S]*?<\/aside>/.test(html),
    "theme select must not remain in the sidebar",
  );
});