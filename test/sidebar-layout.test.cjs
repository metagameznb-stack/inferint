"use strict";
// Sidebar layout contract: conversation history must keep an explicit
// minimum so navigation can never squeeze it to zero height, and the
// navigation list must be height-capped and scrollable instead of pushing
// history (and the composer) out of short windows.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");

const RENDERER = path.join(__dirname, "..", "src", "renderer");
const css = fs.readFileSync(path.join(RENDERER, "app.css"), "utf8");
const html = fs.readFileSync(path.join(RENDERER, "index.html"), "utf8");

function rule(selector) {
  const start = css.indexOf(selector + "{");
  assert.ok(start >= 0, `missing rule for ${selector}`);
  const end = css.indexOf("}", start);
  return css.slice(start, end + 1);
}

test("sidebar navigation is height-capped and scrolls", () => {
  const nav = rule(".sidebar nav");
  assert.match(nav, /max-height:\d+vh/, "nav needs a viewport-relative cap");
  assert.match(nav, /overflow-y:auto/, "nav must scroll when capped");
  assert.doesNotMatch(nav, /min-height:\s*0/, "nav must not collapse");
});

test("conversation history keeps an explicit minimum height", () => {
  const history = rule(".sidebar>#history");
  const min = /min-height:(\d+)px/.exec(history);
  assert.ok(min, "history needs an explicit pixel minimum");
  // Three complete rows of the 12px history buttons (~34px each).
  assert.ok(
    Number(min[1]) >= 102,
    `history minimum ${min[1]}px is too small for three rows`,
  );
  assert.match(history, /flex:/, "history should take the remaining space");
});

test("short windows compact the sidebar chrome", () => {
  assert.match(
    css,
    /@media \(max-height:\d+px\)\{[^}]*\.sidebar\{padding-top/,
    "missing short-window compaction media query",
  );
});

test("new conversation, search, sort and history stay in the sidebar", () => {
  for (const id of ["new-chat", "history-search", "history-sort", "history"]) {
    assert.ok(html.includes(`id="${id}"`), `${id} missing from sidebar markup`);
  }
  const aside = /<aside class="sidebar">([\s\S]*?)<\/aside>/.exec(html);
  assert.ok(aside, "sidebar aside missing");
  for (const id of ["new-chat", "history-search", "history-sort", "history"]) {
    assert.ok(
      aside[1].includes(`id="${id}"`),
      `${id} must live inside the sidebar`,
    );
  }
});

test("settings surface hosts the relocated preferences (proposal 03)", () => {
  // 2026-12-30: theme, tooltips, backup, export and the master prompt moved
  // out of the sidebar into the Settings view; the sidebar keeps only the
  // conversation-first furniture above.
  const settings = /<section id="view-settings"[\s\S]*?<\/section>/.exec(html);
  assert.ok(settings, "view-settings section missing");
  for (const id of [
    "theme-mode",
    "ui-tooltips-toggle",
    "settings-backup-slot",
    "settings-export-slot",
    "settings-master-prompt-slot",
  ]) {
    assert.ok(settings[0].includes(`id="${id}"`), `${id} missing from settings`);
  }
  const aside = /<aside class="sidebar">([\s\S]*?)<\/aside>/.exec(html);
  assert.ok(aside, "sidebar aside missing");
  assert.ok(!aside[1].includes('id="theme-mode"'), "theme select left the sidebar");
  assert.ok(
    !aside[1].includes('id="ui-tooltips-toggle"'),
    "tooltip toggle left the sidebar",
  );
});