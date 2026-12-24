'use strict';
// Item 18 (YOLO mode): a policy flag over the SAME authorities the harness
// already enforces — never a separate execution path. The escalation gate
// (escalationsFor) is structurally OUTSIDE the YOLO policy: it is evaluated for
// every request and can never be configured away. Per the owner ruling
// (2026-12-24): "escalations always prompt" = any request for authority beyond
// the current approved scope (workspace, tools/commands, network, isolation).
// Everything already inside the approved scope runs unasked under YOLO; anything
// that would widen scope is a hard-floor escalation that always prompts.
//
// Scoped-user folder limits and vault alias rules (item 17) are enforced by the
// existing authorities this flag sits over; YOLO never routes around them.

// The approved scope: the authority boundary YOLO may auto-approve WITHIN — and
// only within. Derived from the approved execution config, never from a request.
function approvedScope(config) {
  if (!config || typeof config !== 'object') throw Error('An approved configuration is required');
  const execution = config.execution || {};
  return {
    workspace: config.root,
    commands: (Array.isArray(config.commands) ? config.commands : [])
      .map((c) => c && c.name)
      .filter((n) => typeof n === 'string' && n),
    identity: execution.identity || 'current-user',
    isolation: execution.isolation || 'none',
    network: execution.network || 'inherit-user',
  };
}

// THE HARD FLOOR. Returns every authority dimension a request would widen beyond
// the approved scope. An empty array means the request is wholly inside scope.
// This is evaluated regardless of the YOLO flag; a non-empty result can NEVER be
// auto-approved. Only the dimensions the request actually names are compared —
// an unmentioned dimension is not a widening request.
function escalationsFor(request, scope) {
  if (!request || typeof request !== 'object') throw Error('A request is required');
  if (!scope || typeof scope !== 'object') throw Error('An approved scope is required');
  const widened = [];
  if (request.workspace !== undefined && request.workspace !== scope.workspace) widened.push('workspace');
  const approved = new Set(scope.commands);
  for (const command of Array.isArray(request.commands) ? request.commands : [])
    if (!approved.has(command)) widened.push('command:' + command);
  if (request.identity !== undefined && request.identity !== scope.identity) widened.push('identity');
  if (request.isolation !== undefined && request.isolation !== scope.isolation) widened.push('isolation');
  if (request.network !== undefined && request.network !== scope.network) widened.push('network');
  return widened;
}

// YOLO authorization. Auto-approves ONLY a request wholly inside the approved
// scope, and only when YOLO is enabled. Any escalation always returns
// approved:false — the hard floor is never bypassed by the YOLO flag. The result
// carries `autoApproved` so the run journal can record every action taken without
// asking (item 18 step 4: a full audit trail, always).
function authorizeUnderYolo({ request, scope, yolo }) {
  const escalated = escalationsFor(request, scope);
  if (escalated.length) return { approved: false, autoApproved: false, escalated };
  if (!yolo) return { approved: false, autoApproved: false, escalated: [] };
  return { approved: true, autoApproved: true, escalated: [] };
}

module.exports = { approvedScope, escalationsFor, authorizeUnderYolo };