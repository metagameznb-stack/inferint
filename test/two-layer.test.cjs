'use strict';
// Item 19 (two-layer UX): pins the formalized simple/advanced split and the
// "no fake panels for unconnected internals" authority rule. The audit itself
// lives in scripts/parity/two-layer-audit.cjs; this test freezes its ledgers
// so any new control wiring, dynamic reference, or split change is a
// conscious, reviewed update — never a silent drift.
const test = require('node:test'),
  assert = require('node:assert/strict');
const { audit, SIMPLE_VIEWS, preloadAllowlist } = require('../scripts/parity/two-layer-audit.cjs');
const C = require('../src/contracts/actions.cjs');

// --- Known-defect ledger (RESOLVED 2026-12-27) ------------------------------
// model-currency-adopt was the last unbacked wiring: main.cjs had a real
// handler and the renderer a wired Adopt button, but no preload/contract row,
// so the button threw 'Unsupported action'. Owner ruling 2026-12-27 ("address
// all of the gaps based on best practices"): complete the wiring — the
// consent-gated handler (repo@revision, size, URL, SHA-256 stated in the
// consent dialog; license flagged not-stated; nothing downloads without the
// user's explicit choice) is now the reviewed authority. Ledger stays pinned
// so any NEW unbacked wiring fails the suite.
const KNOWN_UNBACKED = [];

// --- Contract-gap ledger (CLOSED 2026-12-27) --------------------------------
// The 18 deployment/optimization/automations-benchmark actions that were
// preload-allowed via allowed.add(...) loops with real handlers but no
// versioned contract row now all have contract rows in
// src/contracts/actions.cjs and live in the single visible preload Set; the
// parity test scans the whole allowlist region, so the blind spot is gone.
// The names stay pinned here to prove the closure holds: they must remain
// reachable through the preload AND contracted.
const CLOSED_CONTRACT_GAP = [
  'automations-benchmark-research-preview',
  'deployment-build',
  'deployment-cancel',
  'deployment-inventory',
  'deployment-pick-asset',
  'deployment-sources',
  'deployment-status',
  'optimization-apply',
  'optimization-baseline-cancel',
  'optimization-baseline-start',
  'optimization-baseline-status',
  'optimization-benchmark-advisory',
  'optimization-cancel',
  'optimization-draft-register',
  'optimization-preview',
  'optimization-recovery-acknowledge',
  'optimization-start',
  'optimization-status',
];

// --- Dynamic-wiring ledger (verified indirections, 2026-12-27) -------------
// Renderer references that choose the action name at runtime. Every entry is
// a thin helper indirection (a (label, fn) dialog wrapper, a (name, payload)
// forwarder, or a voice/speech ternary whose branches are both contracted
// names). Pinned exactly: a new dynamic reference must be reviewed here.
const KNOWN_DYNAMIC = [
  { file: 'speech-panel.js', expr: "inputId==='voice'?'voice-capture-start':'speech-capture-start',inputId==='voice'" },
  { file: 'speech-panel.js', expr: "target==='voice'?'voice-capture-finish':'speech-capture-finish',target==='voice'" },
  { file: 'task-panel.js', expr: 'd,label,fn,error' },
  { file: 'task-panel.js', expr: "d,'Save task',async(" },
  { file: 'task-panel.js', expr: "replaceCompleted?'task-create-next':'task-create',{chatId:chat.id,objective:obje" },
  { file: 'task-panel.js', expr: "d,'Choose project folder',async(" },
  { file: 'task-panel.js', expr: "d,'Add command executable',async(" },
  { file: 'task-panel.js', expr: "d,'Manage worker identity',(" },
  { file: 'task-panel.js', expr: "d,'Review and approve',async(" },
  { file: 'task-panel.js', expr: "d,'Reply and resume',async(" },
  { file: 'task-panel.js', expr: "d,label,async(" },
  { file: 'task-panel.js', expr: "d,'Preview restore',async(" },
  { file: 'task-panel.js', expr: "review.d,preview.conflict?'Replace reviewed external edits (back up current byte" },
  { file: 'task-panel.js', expr: "d,item.name?'Unprotect checkpoint':'Protect checkpoint',async(" },
  { file: 'task-panel.js', expr: "d,'Record my verification',async(" },
  { file: 'task-panel.js', expr: "d,'Save recovery approach',async(" },
];

test('the simple/advanced split is a pinned contract over the real views', () => {
  const r = audit();
  assert.equal(r.schema, 'inferint.two-layer-audit/1');
  // app.js gates its navigation with exactly the pinned list (nav hiding +
  // forced-view logic) — the split cannot drift silently.
  assert.ok(r.pinCount >= 2, 'allowlist must gate both nav hiding and forced view');
  // 2026-12-30 (UI proposal 03): 'settings' joined the simple layer — the
  // sidebar's theme/tooltip/backup/export/master-prompt controls moved into
  // the Settings view, which simple mode keeps visible.
  assert.equal(r.simpleViews.length, 9);
  assert.deepEqual(
    r.advancedViews,
    ['artifacts', 'channels', 'extensions', 'journey', 'logs', 'projects', 'runners', 'sources', 'studio'],
  );
  // 'coding' was a ghost entry (in the pinned allowlist but with no nav
  // button and no view section — the coding experience lives inside chat via
  // the mode pin). Removed 2026-12-27 per owner ruling; pinned so no simple
  // view is ever missing from the HTML again.
  assert.deepEqual(r.missingFromHtml, []);
  assert.ok(!SIMPLE_VIEWS.includes('coding'));
});

test('every literal renderer control wiring targets a real authority', () => {
  const r = audit();
  assert.ok(r.literalActions.length >= 390, 'control-wiring inventory must stay broad');
  // No fake panels: the known defect (model-currency-adopt) is resolved —
  // it now has a contract + preload row. The ledger stays pinned EMPTY so
  // any NEW unbacked wiring fails this test — that is the whole point.
  assert.deepEqual(r.unbacked, KNOWN_UNBACKED);
  for (const name of KNOWN_UNBACKED)
    assert.ok(!C.desktopNames.includes(name), `${name} must not be silently contracted`);
});

test('the closed contract-gap names stay reachable and contracted (closure holds)', () => {
  const r = audit();
  // The gap ledger must stay empty — a re-emergence fails here.
  assert.deepEqual(r.contractGap, []);
  const allow = preloadAllowlist();
  for (const name of CLOSED_CONTRACT_GAP) {
    assert.ok(allow.has(name), `${name} must stay reachable through the preload`);
    assert.ok(C.desktopNames.includes(name), `${name} must stay contracted`);
  }
});

test('dynamic renderer wiring is a reviewed ledger, never silent drift', () => {
  const r = audit();
  const key = (d) => d.file + '\u0000' + d.expr;
  assert.deepEqual(
    [...r.dynamic].map(key).sort(),
    KNOWN_DYNAMIC.map(key).sort(),
  );
});