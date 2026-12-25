'use strict';
// Predictive, task-aware compression schema: the quick growth calculation, the
// soft predictive trigger, and the hard ceiling that makes compression mandatory
// before overflow (compression can never be deferred indefinitely).
const test = require('node:test'), assert = require('node:assert/strict');
const {
  TASK_PROFILES, taskTypeFor, predictGrowth, compressionPlan,
  shouldCompressEarly, mustCompress,
} = require('../src/context/schema.cjs');

test('schema: task profiles exist for the workload types and default to chat', () => {
  assert.ok(TASK_PROFILES.chat && TASK_PROFILES.coding && TASK_PROFILES.research && TASK_PROFILES.background);
  assert.equal(TASK_PROFILES.chat.toolGrowth, 0, 'plain chat pulls in no tool output');
  assert.ok(TASK_PROFILES.coding.toolGrowth > TASK_PROFILES.chat.toolGrowth, 'coding expects large tool output');
  assert.equal(taskTypeFor({ mode: 'chat' }), 'chat');
  assert.equal(taskTypeFor({ taskRecord: { originKind: 'coding' } }), 'coding');
  assert.equal(taskTypeFor({ origin: 'research' }), 'research');
  assert.equal(taskTypeFor({ mode: 'automation' }), 'background');
  // real harness values: autonomous execution + co-work browser tasks
  assert.equal(taskTypeFor({ mode: 'autonomous' }), 'coding', 'autonomous runs are task/code workloads');
  assert.equal(taskTypeFor({ taskRecord: { originKind: 'cowork' } }), 'research', 'co-work pulls in browser output');
  assert.equal(taskTypeFor({ taskRecord: { originKind: 'automation' } }), 'background', 'scheduled automation is batch-bounded');
  assert.equal(taskTypeFor({}), 'chat', 'unknown falls back to the conservative profile');
  assert.equal(taskTypeFor({ mode: 'nonsense-xyz' }), 'chat');
});

test('schema: predictGrowth is reply reserve + task-type tool allowance', () => {
  const cap = 100000;
  assert.equal(predictGrowth({ replyReserve: 1000, taskType: 'chat', capacity: cap }), 1000, 'chat adds only the reply reserve');
  const coding = predictGrowth({ replyReserve: 1000, taskType: 'coding', capacity: cap });
  assert.equal(coding, 1000 + Math.floor(cap * TASK_PROFILES.coding.toolGrowth), 'coding adds a tool-output allowance');
  assert.ok(coding > 1000);
  // unknown task type is treated conservatively as chat
  assert.equal(predictGrowth({ replyReserve: 500, taskType: 'zzz', capacity: cap }), 500);
});

test('schema: observed recent growth floors the prediction (data-driven)', () => {
  const cap = 100000;
  // small reply reserve but the conversation has been growing ~8k/turn
  const g = predictGrowth({ replyReserve: 500, taskType: 'chat', capacity: cap, recentGrowth: [8000, 9000, 7000] });
  assert.equal(g, 8000, 'data-driven floor wins over the small reserve');
  // non-numeric / negative entries are ignored; the average is over valid values only
  assert.equal(predictGrowth({ replyReserve: 0, taskType: 'chat', capacity: cap, recentGrowth: [20000, null, -5, 'x'] }), 20000);
  assert.equal(predictGrowth({ replyReserve: 0, taskType: 'chat', capacity: cap, recentGrowth: [3000, 6000] }), 4500, 'average of valid entries');
  assert.equal(predictGrowth({ replyReserve: 1000, taskType: 'chat', capacity: cap, recentGrowth: [] }), 1000, 'empty history falls back to reserve');
});

test('schema: compressionPlan derives soft trigger + hard ceiling below the window', () => {
  const cap = 200000;
  const plan = compressionPlan({ capacity: cap, taskType: 'chat' });
  assert.equal(plan.softTrigger, Math.floor(cap * 0.75), 'default soft threshold 0.75');
  assert.equal(plan.hardCeiling, Math.floor(cap * 0.9), 'default hard ceiling 0.90');
  assert.ok(plan.softTrigger < plan.hardCeiling && plan.hardCeiling < cap, 'soft < hard < window leaves a mandatory band');
  assert.equal(plan.tailTurns, TASK_PROFILES.chat.tailTurns);
  // task-type tail
  assert.equal(compressionPlan({ capacity: cap, taskType: 'coding' }).tailTurns, TASK_PROFILES.coding.tailTurns);
  // policy overrides + clamping
  const p2 = compressionPlan({ capacity: cap, taskType: 'chat', policy: { threshold: 0.6, hardRatio: 0.85, tailTurns: 3 } });
  assert.equal(p2.softTrigger, Math.floor(cap * 0.6));
  assert.equal(p2.hardCeiling, Math.floor(cap * 0.85));
  assert.equal(p2.tailTurns, 3);
  // out-of-range values are clamped, never trusted blindly
  const p3 = compressionPlan({ capacity: cap, policy: { threshold: 99, hardRatio: -1, tailTurns: 999 } });
  assert.ok(p3.softThreshold <= 0.95 && p3.softThreshold >= 0.5);
  assert.ok(p3.hardCeiling < cap);
  assert.ok(p3.tailTurns <= 8);
  // unknown capacity => no triggers (caller falls back to server-side check)
  const p4 = compressionPlan({ capacity: null });
  assert.equal(p4.softTrigger, null);
  assert.equal(p4.hardCeiling, null);
});

test('schema: predictive early trigger fires before the turn when growth would run over', () => {
  const plan = compressionPlan({ capacity: 100000, taskType: 'chat' }); // softTrigger 75000
  // occupancy 70k + predicted 6k growth => 76k >= 75k => compress BEFORE the turn
  assert.equal(shouldCompressEarly({ occupancy: 70000, predictedGrowth: 6000, plan }), true);
  // occupancy 60k + 6k => 66k < 75k => no early compression
  assert.equal(shouldCompressEarly({ occupancy: 60000, predictedGrowth: 6000, plan }), false);
  // exactly at the trigger fires (>=)
  assert.equal(shouldCompressEarly({ occupancy: 75000, predictedGrowth: 0, plan }), true);
  // a coding turn's tool allowance makes the same occupancy predict over sooner
  const codingPlan = compressionPlan({ capacity: 100000, taskType: 'coding' });
  const codingGrowth = predictGrowth({ replyReserve: 1000, taskType: 'coding', capacity: 100000 });
  assert.equal(shouldCompressEarly({ occupancy: 70000, predictedGrowth: codingGrowth, plan: codingPlan }), true, 'coding tool allowance trips the trigger earlier');
  // unknown capacity => never predictively triggers
  assert.equal(shouldCompressEarly({ occupancy: 1e9, predictedGrowth: 1e9, plan: compressionPlan({ capacity: null }) }), false);
});

test('schema: hard ceiling makes compression mandatory and is independent of prediction (no infinite deferral)', () => {
  const plan = compressionPlan({ capacity: 100000, taskType: 'chat' }); // hardCeiling 90000
  // at/above the ceiling, compression is forced even with zero predicted growth
  assert.equal(mustCompress({ occupancy: 90000, plan }), true);
  assert.equal(mustCompress({ occupancy: 95000, plan }), true);
  // below the ceiling it is not forced (the soft predictive trigger governs there)
  assert.equal(mustCompress({ occupancy: 89999, plan }), false);
  // the guarantee: the ceiling is strictly below the window, so a conversation
  // that keeps growing is forced to compress before it can reach the window.
  assert.ok(plan.hardCeiling < plan.capacity, 'ceiling sits below the window — overflow is impossible by deferral');
  // deferral cannot escape the ceiling: no matter how many times the soft
  // trigger is postponed, occupancy >= hardCeiling always forces compression.
  for (let occ = plan.hardCeiling; occ < plan.capacity; occ += 1000) {
    assert.equal(mustCompress({ occupancy: occ, plan }), true, `forced at ${occ}`);
  }
  // unknown capacity => never forced
  assert.equal(mustCompress({ occupancy: 1e9, plan: compressionPlan({ capacity: null }) }), false);
});

test('schema: the two triggers compose — soft predicts early, hard is the backstop', () => {
  const plan = compressionPlan({ capacity: 100000, taskType: 'coding' });
  // a coding turn well below the ceiling but with big predicted growth -> soft fires
  const growth = predictGrowth({ replyReserve: 2000, taskType: 'coding', capacity: 100000 });
  assert.equal(shouldCompressEarly({ occupancy: 60000, predictedGrowth: growth, plan }), true);
  assert.equal(mustCompress({ occupancy: 60000, plan }), false, 'hard not forced yet');
  // push occupancy to the ceiling -> hard fires regardless
  assert.equal(mustCompress({ occupancy: plan.hardCeiling, plan }), true);
});
