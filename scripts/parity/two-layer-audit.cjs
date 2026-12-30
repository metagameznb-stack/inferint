'use strict';
// Item 19 (two-layer UX): formalizes the simple/advanced split and proves
// every renderer control wiring targets a real authority — "no fake panels
// for unconnected internals".
//
// Pinned properties:
//  1. The simple-layer view set is a fixed contract. app.js gates its
//     navigation with exactly this list (simple mode never shows advanced
//     clutter; the advanced layer never hides simple results).
//  2. Every literal control wiring in the renderer resolves to the EFFECTIVE
//     allowlist = the versioned action contract (src/contracts/actions.cjs
//     desktopNames) plus the preload's explicit allowed.add(...) entries
//     (which carry real main-process handlers but may lack a contract row —
//     those are reported separately as a contract-gap ledger, not silently
//     passed). A name in neither is a fake wiring: the preload would throw
//     'Unsupported action' before any handler runs.
//  3. Non-literal (dynamic) references are reported, never silently passed —
//     the test pins the expected set so any new dynamic wiring is a conscious
//     review item.
//
// Renderer IPC shapes covered (verified against the source 2026-12-27):
//   api.call('X', ...) / api.read('X', ...)   — direct preload API, any file
//   action('X', ...)                          — app.js's global IPC helper
//     (only app.js: composer/task-panel/prompt-intent/sprite-display define
//     local action(label, fn) UI helpers, excluded by scanning action( only
//     in app.js)
//   call('X', ...) / options.call('X', ...)   — injected IPC callbacks
const fs = require('node:fs');
const path = require('node:path');
const C = require('../../src/contracts/actions.cjs');

const ROOT = path.join(__dirname, '../..');

// The simple-layer view set — the chat-first surface simple mode shows.
// 'coding' was removed 2026-12-27 (owner ruling: address all gaps): it was a
// ghost entry with no nav button and no view section — the coding experience
// lives inside chat via the mode pin, never as a standalone view.
// 'settings' joined 2026-12-30 (UI proposal 03): theme, tooltips, backup,
// export and the master prompt moved out of the sidebar into a Settings
// surface; it is basic workspace furniture, so simple mode keeps it visible.
// Frequent advanced destinations stay reachable via per-destination pins
// (app.js navPins), which do not change this contract.
const SIMPLE_VIEWS = [
  'chat',
  'servers',
  'health',
  'web',
  'memory',
  'speech',
  'vision',
  'cowork',
  'settings',
];

function rendererSources(root = ROOT) {
  const dir = path.join(root, 'src/renderer');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
}

// The preload's full effective allowlist: the literal Set plus every
// allowed.add(...) and for-of addition between the Set start and the
// exposeInMainWorld boundary.
function preloadAllowlist(root = ROOT) {
  const src = fs.readFileSync(path.join(root, 'src/preload.cjs'), 'utf8');
  const start = src.indexOf('const allowed = new Set([');
  const end = src.indexOf('contextBridge.exposeInMainWorld');
  if (start < 0 || end < 0 || end <= start)
    throw Error('preload allowlist region not found');
  const region = src.slice(start, end);
  const names = new Set(
    [...region.matchAll(/'([a-z][a-z0-9-]*)'/g)]
      .map((m) => m[1])
      .filter((n) => !['a', 'i', 'p'].includes(n)),
  );
  return names;
}

function audit({ root = ROOT, sources = null } = {}) {
  const src = sources || rendererSources(root);
  const appJs = src.find(([f]) => f === 'app.js');
  if (!appJs) throw Error('renderer app.js not found');

  // 1. The split is pinned in app.js (nav hiding + forced-view logic).
  const pinned = `[${SIMPLE_VIEWS.map((v) => `'${v}'`).join(',')}]`;
  const pinCount = appJs[1].split(pinned).length - 1;

  // 2. View inventory: static <section id="view-*"> elements.
  const html = fs.readFileSync(
    path.join(root, 'src/renderer/index.html'),
    'utf8',
  );
  const views = [
    ...html.matchAll(/<section[^>]*\bid="view-([^"]+)"/g),
  ]
    .map((m) => m[1])
    .sort();
  const simple = SIMPLE_VIEWS.filter((v) => views.includes(v));
  const missingFromHtml = SIMPLE_VIEWS.filter((v) => !views.includes(v));
  const advanced = views.filter((v) => !SIMPLE_VIEWS.includes(v));

  // 3. Every literal control wiring -> a real authority.
  const contract = new Set(C.desktopNames);
  const preload = preloadAllowlist(root);
  const effective = new Set([...contract, ...preload]);
  const literal = new Map(); // name -> {files}
  const dynamic = [];
  for (const [file, code] of src) {
    for (const m of code.matchAll(
      /\b(?:api\.call|api\.read|call)\(\s*['"]([^'"]+)['"]/g,
    )) {
      if (!literal.has(m[1])) literal.set(m[1], new Set());
      literal.get(m[1]).add(file);
    }
    // action() is the IPC helper only in app.js (elsewhere it is a local
    // (label, fn) UI-button helper — verified 2026-12-27).
    if (file === 'app.js')
      for (const m of code.matchAll(/\baction\(\s*['"]([^'"]+)['"]/g)) {
        if (!literal.has(m[1])) literal.set(m[1], new Set());
        literal.get(m[1]).add(file);
      }
    for (const m of code.matchAll(
      /\b(?:api\.call|api\.read|action|call)\(\s*([^'\s)()[\]{}][^)]*)\)/g,
    )) {
      const expr = m[1].trim().slice(0, 80);
      // Expressions starting with a string literal are handled by the
      // literal pass above (name already extracted and checked).
      if (/^['"]/.test(expr)) continue;
      // The sanctioned indirections: thin helper wrappers that forward
      // (name|method, payload) to the real IPC call.
      if (/^(?:name|method)\s*,\s*p(?:ayload)?\b/.test(expr)) continue;
      dynamic.push({ file, expr });
    }
  }
  const names = [...literal.keys()].sort();
  const unbacked = names.filter((n) => !effective.has(n));
  const contractGap = [...preload].filter((n) => !contract.has(n)).sort();
  return {
    schema: 'inferint.two-layer-audit/1',
    simpleViews: simple,
    advancedViews: advanced,
    missingFromHtml,
    pinCount,
    views,
    literalActions: names,
    unbacked,
    contractGap,
    dynamic,
  };
}

module.exports = { audit, SIMPLE_VIEWS, preloadAllowlist };

if (require.main === module) {
  const r = audit();
  process.stdout.write(JSON.stringify(r, null, 2) + '\n');
  // The ledgers (unbacked names, contract gap, dynamic wiring, the 'coding'
  // ghost entry) are pinned in test/two-layer.test.cjs — the CLI reports,
  // the test gates.
  process.exit(r.pinCount < 1 ? 1 : 0);
}