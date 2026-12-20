'use strict';
// UA-C01 stage 1: operation descriptors. Guidance metadata over Inferint's
// native operations — risk class, permission scope, side-effect class and
// resource requirements — plus a pure dispatch-time revalidation against the
// current environment policy. Descriptors NEVER grant or replace authority:
// the existing policy/permission checks remain the sole authority (spec
// constraint). They exist so discovery, UI and pre-dispatch checks can reason
// about operations uniformly instead of improvising.
const RISK = Object.freeze(['low', 'medium', 'high', 'critical']);
const EFFECT = Object.freeze(['read', 'write', 'external', 'internal', 'capture']);
const resource = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Invalid descriptor resources');
  for (const key of ['network', 'capture', 'model'])
    if (value[key] !== undefined && typeof value[key] !== 'boolean')
      throw Error('Invalid descriptor resource flag');
  return Object.freeze({
    network: value.network ?? false,
    capture: value.capture ?? false,
    model: value.model ?? false,
  });
};
function descriptor(input) {
  if (!input || typeof input !== 'object') throw Error('Invalid descriptor');
  const {operation, risk, scope, effect, feature = null, provider = null} = input;
  if (typeof operation !== 'string' || !/^[a-z][a-z0-9_.-]{0,79}$/.test(operation))
    throw Error('Invalid operation identity');
  if (!RISK.includes(risk)) throw Error('Invalid risk class');
  if (!EFFECT.includes(effect)) throw Error('Invalid side-effect class');
  if (typeof scope !== 'string' || !scope.trim() || scope.length > 120)
    throw Error('Invalid permission scope');
  if (feature !== null && (typeof feature !== 'string' || !feature.trim()))
    throw Error('Invalid feature reference');
  if (provider !== null && (typeof provider !== 'string' || !provider.trim()))
    throw Error('Invalid provider reference');
  return Object.freeze({
    operation, risk, scope, effect, feature, provider,
    resources: resource(input.resources || {}),
  });
}

// Native coding operations dispatched by the TaskExecutor tool loop. Risk and
// effect mirror the existing effect classes (read/write) plus the external
// launch paths (run_command recipes, finish_task verification).
const CODING_OPERATIONS = Object.freeze([
  descriptor({operation: 'list_files', risk: 'low', scope: 'approved-workspace', effect: 'read'}),
  descriptor({operation: 'read_file', risk: 'low', scope: 'approved-workspace', effect: 'read'}),
  descriptor({operation: 'search_files', risk: 'low', scope: 'approved-workspace', effect: 'read'}),
  descriptor({operation: 'write_file', risk: 'medium', scope: 'approved-workspace', effect: 'write'}),
  descriptor({operation: 'edit_file', risk: 'medium', scope: 'approved-workspace', effect: 'write'}),
  descriptor({operation: 'run_command', risk: 'high', scope: 'approved-command-recipes', effect: 'external'}),
  descriptor({operation: 'update_plan', risk: 'low', scope: 'task-plan', effect: 'internal'}),
  descriptor({operation: 'report_blocker', risk: 'low', scope: 'task-plan', effect: 'internal'}),
  descriptor({operation: 'finish_task', risk: 'medium', scope: 'approved-workspace', effect: 'external'}),
]);

// Capability families exposed through the resolver. Skills are instruction-only
// (no permissions); MCP/HTTP connectors reach remote providers and require
// per-call approval of the exact tool and arguments.
const CAPABILITY_OPERATIONS = Object.freeze([
  descriptor({operation: 'use_skill', risk: 'low', scope: 'approved-skill', effect: 'read'}),
  descriptor({operation: 'read_reference', risk: 'low', scope: 'approved-skill', effect: 'read'}),
  descriptor({operation: 'cap_connector', risk: 'high', scope: 'approved-connector+per-call-approval', effect: 'write', feature: 'web', provider: 'connector', resources: {network: true}}),
]);

// Privacy-sensitive capture families (catalog features carrying capture=true).
const CAPTURE_OPERATIONS = Object.freeze([
  descriptor({operation: 'vision_camera', risk: 'high', scope: 'session-scoped-webcam', effect: 'capture', feature: 'vision.camera', resources: {capture: true}}),
  descriptor({operation: 'vision_screen', risk: 'high', scope: 'session-scoped-window', effect: 'capture', feature: 'vision.screen', resources: {capture: true}}),
  descriptor({operation: 'speech_microphone', risk: 'high', scope: 'session-scoped-microphone', effect: 'capture', feature: 'speech.microphone', resources: {capture: true}}),
]);

const REGISTRY = Object.freeze([
  ...CODING_OPERATIONS, ...CAPABILITY_OPERATIONS, ...CAPTURE_OPERATIONS,
]);
const BY_OPERATION = Object.freeze(new Map(REGISTRY.map(d => [d.operation, d])));

// Pure dispatch-time revalidation. policy is the managed environment policy
// (catalog.managedPolicy shape: disabled, localOnly, denyCapture,
// allowedProviders); context carries task-level flags such as network denial.
// Returns {allowed, reason} — a deny is guidance for the typed refusal path,
// never a bypass of the real authority checks.
function revalidate(desc, {policy = {}, context = {}} = {}) {
  if (!desc || !BY_OPERATION.has(desc.operation))
    return {allowed: false, reason: 'Operation is not a described native operation'};
  const disabled = Array.isArray(policy.disabled) ? policy.disabled : [];
  if (desc.feature && disabled.includes(desc.feature))
    return {allowed: false, reason: 'Feature is disabled by environment policy'};
  if (policy.denyCapture === true && desc.effect === 'capture')
    return {allowed: false, reason: 'Capture is denied by environment policy'};
  if (desc.resources.network) {
    if (policy.localOnly === true)
      return {allowed: false, reason: 'Local-only policy denies network resources'};
    if (context.network === false)
      return {allowed: false, reason: 'This task denies network access'};
  }
  if (desc.feature && desc.provider) {
    const allowed = policy.allowedProviders?.[desc.feature];
    if (Array.isArray(allowed) && !allowed.includes(desc.provider))
      return {allowed: false, reason: 'Provider is not allowed for this feature'};
  }
  return {allowed: true, reason: null};
}

module.exports = {
  descriptor, revalidate, REGISTRY, BY_OPERATION,
  CODING_OPERATIONS, CAPABILITY_OPERATIONS, CAPTURE_OPERATIONS,
  RISK, EFFECT,
};