'use strict';
// Predictive, task-aware compression schema with a hard ceiling.
//
// Industry-standard shape (matches what strong harnesses do): honest measurement
// + a data/heuristic prediction of the NEXT turn's growth + compress BEFORE the
// turn when that prediction crosses a soft threshold + a hard ceiling below the
// context window that makes compression MANDATORY before any further processing
// (so compression can never be deferred indefinitely) + fail-closed shrink.
//
// The prediction is deliberately a quick calculation, not a model: token
// measurement is already exact (real tokenizer when the runner exposes one), so
// the only uncertain part is how much the next turn adds. We estimate it from
// the reply reserve + a task-type tool-output allowance, floored by the
// conversation's own recent growth when it is known. Over-predicting costs a
// slightly early compression (acceptable slowdown); under-predicting is caught
// by the hard ceiling. Both error directions are safe.

// Task profiles: how a workload type grows the context, and how much recent
// history to keep verbatim. `toolGrowth` is a conservative fraction of the
// context window reserved for tool OUTPUTS the next turn is likely to pull in
// (file reads, test results, web pages) on top of the reply reserve. Plain chat
// pulls in none; coding/research pull in a lot; background is batch-bounded.
const TASK_PROFILES = Object.freeze({
  chat: Object.freeze({ toolGrowth: 0.0, tailTurns: 2 }),
  coding: Object.freeze({ toolGrowth: 0.25, tailTurns: 1 }),
  research: Object.freeze({ toolGrowth: 0.25, tailTurns: 1 }),
  background: Object.freeze({ toolGrowth: 0.1, tailTurns: 1 }),
});
const DEFAULT_TASK = 'chat';

// Map an execution record to a task profile key. `taskRecord`/`mode`/`origin`
// are the shapes the chat executor and runtime already carry; anything we do
// not recognise falls back to the conservative `chat` profile (predict less,
// let the hard ceiling catch surprises) rather than guessing aggressively.
function taskTypeFor({ taskRecord = null, mode = null, origin = null } = {}) {
  const raw = String(
    taskRecord?.originKind || mode || origin || '',
  ).toLowerCase();
  if (/coding|task|repository|code|autonomous/.test(raw)) return 'coding';
  if (/research|web|browse|search|cowork/.test(raw)) return 'research';
  if (/schedul|automat|background|cron|report/.test(raw)) return 'background';
  if (/chat|conversation/.test(raw)) return 'chat';
  return DEFAULT_TASK;
}

// The quick calculation: predicted token growth of the NEXT turn.
//   replyReserve  — the reply budget already planned for this turn.
//   toolGrowth    — task-type allowance for tool OUTPUTS the turn will pull in.
//   recentGrowth  — optional observed average growth of recent completed turns;
//                   used as a data-driven floor so a conversation that has been
//                   growing fast is predicted to keep growing fast.
function predictGrowth({
  replyReserve = 0,
  taskType = DEFAULT_TASK,
  capacity = null,
  recentGrowth = null,
} = {}) {
  const profile = TASK_PROFILES[taskType] || TASK_PROFILES[DEFAULT_TASK];
  const toolAllowance =
    Number.isFinite(capacity) && capacity > 0
      ? Math.floor(capacity * profile.toolGrowth)
      : 0;
  let growth = Math.max(0, Math.floor(replyReserve)) + toolAllowance;
  if (Array.isArray(recentGrowth) && recentGrowth.length) {
    const observed = recentGrowth.filter(
      (n) => Number.isFinite(n) && n >= 0,
    );
    if (observed.length) {
      const avg = Math.ceil(
        observed.reduce((a, b) => a + b, 0) / observed.length,
      );
      growth = Math.max(growth, avg); // data-driven floor
    }
  }
  return growth;
}

// The schema for one conversation: thresholds + tail, derived from the context
// window, the task profile, and any per-conversation policy overrides.
//   softTrigger  — compress BEFORE the turn when occupancy + predicted growth
//                  reaches this (the predictive early trigger).
//   hardCeiling  — compress is MANDATORY at/above this, regardless of task type
//                  or prediction. This is the guarantee that compression cannot
//                  be deferred indefinitely: a ceiling strictly below the window
//                  that forces the issue before any further processing.
//   tailTurns    — recent user-turn boundaries kept verbatim; older turns are
//                  archived + summarized (never silently truncated).
function compressionPlan({
  capacity = null,
  taskType = DEFAULT_TASK,
  policy = {},
} = {}) {
  const profile = TASK_PROFILES[taskType] || TASK_PROFILES[DEFAULT_TASK];
  const softThreshold = clamp(
    policy.threshold ?? 0.75,
    0.5,
    0.95,
  );
  // Hard ceiling sits above the soft trigger and below the window, leaving a
  // mandatory-compression band. Default 0.90; never at/above 1.0.
  const hardRatio = clamp(policy.hardRatio ?? 0.9, softThreshold, 0.98);
  const tailTurns = clampInt(policy.tailTurns ?? profile.tailTurns, 1, 8);
  const finite = Number.isFinite(capacity) && capacity > 0;
  return {
    capacity: finite ? capacity : null,
    taskType: TASK_PROFILES[taskType] ? taskType : DEFAULT_TASK,
    softThreshold,
    softTrigger: finite ? Math.floor(capacity * softThreshold) : null,
    hardRatio,
    hardCeiling: finite ? Math.floor(capacity * hardRatio) : null,
    tailTurns,
  };
}

// Predictive early trigger: "the next turn is likely to run over." True when
// current occupancy + predicted next-turn growth reaches the soft trigger.
function shouldCompressEarly({ occupancy = 0, predictedGrowth = 0, plan } = {}) {
  if (!plan || !Number.isFinite(plan.softTrigger)) return false;
  return occupancy + predictedGrowth >= plan.softTrigger;
}

// Hard ceiling: compression is mandatory now. This is the no-infinite-deferral
// guarantee — once occupancy reaches the ceiling, the next turn is NOT processed
// (it is held) until compression has run. Independent of prediction.
function mustCompress({ occupancy = 0, plan } = {}) {
  if (!plan || !Number.isFinite(plan.hardCeiling)) return false;
  return occupancy >= plan.hardCeiling;
}

function clamp(n, lo, hi) {
  const v = Number.isFinite(n) ? n : lo;
  return Math.min(hi, Math.max(lo, v));
}
function clampInt(n, lo, hi) {
  const v = Number.isSafeInteger(n) ? n : lo;
  return Math.min(hi, Math.max(lo, v));
}

module.exports = {
  TASK_PROFILES,
  DEFAULT_TASK,
  taskTypeFor,
  predictGrowth,
  compressionPlan,
  shouldCompressEarly,
  mustCompress,
};
