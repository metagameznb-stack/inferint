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

// --- Known-defect ledger (owner review pending, 2026-12-27) ---------------
// model-currency-adopt: main.cjs has a real handler and the renderer has a
// wired Adopt button, but the preload allowlist and the action contract have
// no row for it — the button throws 'Unsupported action' before reaching the
// handler. MASTER_DOCUMENT item 3 records adoption as deliberately withheld
// pending a ruling on verifying arbitrary (non-pinned) repos, so the wired
// button contradicts the documented intent. Resolution is an owner ruling:
// complete the wiring (contract + preload rows) or remove/hide the button.
const KNOWN_UNBACKED = ['model-currency-adopt'];

// --- Contract-gap ledger (formalization debt, 2026-12-27) ------------------
// These 18 actions are reachable (preload allows them via allowed.add(...)
// and real main-process handlers exist in deployment/desktop.cjs,
// optimization/desktop.cjs and automations/desktop.cjs) but carry no
// versioned contract row. The action-contracts parity test only extracts the
// literal Set, so it cannot see allowed.add() entries — a known blind spot.
// Closing the gap = 18 contract rows (portal/group/kind metadata per action;
// deployment-build transfers secrets and is an effect) or a documented
// exemption. Owner decision pending.
const KNOWN_CONTRACT_GAP = [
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
  assert.equal(r.simpleViews.length, 8);
  assert.deepEqual(
    r.advancedViews,
    ['artifacts', 'channels', 'extensions', 'journey', 'logs', 'projects', 'runners', 'sources', 'studio'],
  );
  // Known quirk: 'coding' is in the pinned simple allowlist but has no
  // nav button or view section — the coding experience lives inside chat
  // (mode pin, coding notices), never as a standalone view. The ghost entry
  // is dead weight, not a fake panel; cleanup is an owner-approved touch of
  // app.js. Pinned so the quirk stays understood, not mysterious.
  assert.deepEqual(r.missingFromHtml, ['coding']);
  assert.ok(SIMPLE_VIEWS.includes('coding'));
});

test('every literal renderer control wiring targets a real authority', () => {
  const r = audit();
  assert.ok(r.literalActions.length >= 390, 'control-wiring inventory must stay broad');
  // No fake panels: the only wiring without an authority is the known
  // defect, pinned and awaiting an owner ruling. A NEW unbacked name fails
  // this test — that is the whole point of the audit.
  assert.deepEqual(r.unbacked, KNOWN_UNBACKED);
  for (const name of KNOWN_UNBACKED)
    assert.ok(!C.desktopNames.includes(name), `${name} must not be silently contracted`);
});

test('the preload contract-gap ledger is pinned (handlers exist, contract rows do not)', () => {
  const r = audit();
  assert.deepEqual(r.contractGap, KNOWN_CONTRACT_GAP);
  // Every gap name is still genuinely reachable through the preload — the
  // audit reads the live allowlist, so a removed preload entry changes the
  // ledger and fails here rather than hiding.
  const allow = preloadAllowlist();
  for (const name of KNOWN_CONTRACT_GAP) assert.ok(allow.has(name), name);
});

test('dynamic renderer wiring is a reviewed ledger, never silent drift', () => {
  const r = audit();
  const key = (d) => d.file + '\u0000' + d.expr;
  assert.deepEqual(
    [...r.dynamic].map(key).sort(),
    KNOWN_DYNAMIC.map(key).sort(),
  );
});