'use strict';
// Integration: the predictive, task-aware compression schema is actually wired
// into the live turn planner. Proves the schema is not dead code — a coding turn
// compresses BEFORE the turn (earlier than plain chat) because it is predicted to
// pull in tool output, and the hard-ceiling region forces compression.
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../src/core.cjs');
const { planTurn } = require('../src/chat/turn-plan.cjs');
const { TASK_PROFILES } = require('../src/context/schema.cjs');

const CAP = 100000;            // context window
const TEXT = 'hello';          // a short user turn
const SYSTEM = 'sys';
// The reply reserve planTurn will budget for this turn (computed the same way).
const REQUESTED = core.chatBudget([], TEXT, CAP, SYSTEM, undefined).maxTokens;

async function compressFor({ occupancy, taskType, enabled = true }) {
  const context = {
    connection: { context: CAP, modelTools: true },
    compression: { enabled, threshold: 0.75 },
    generation: {},
    tools: [],
  };
  const history = [{ role: 'user', content: 'prior turn' }];
  const measure = async () => ({ tokens: occupancy });
  const { report } = await planTurn({
    context, history, system: SYSTEM, text: TEXT,
    turns: 2, taskType, measure,
  });
  return report.compress;
}

test('wiring: plain chat below the soft trigger does not compress', async () => {
  assert.equal(await compressFor({ occupancy: 10000, taskType: 'chat' }), false);
});

test('wiring: plain chat at/above the soft trigger compresses before the turn', async () => {
  // occupancy alone already clears the 0.75 soft trigger, so the exact reply
  // reserve cannot change the outcome.
  assert.equal(await compressFor({ occupancy: 80000, taskType: 'chat' }), true);
});

test('wiring: task type is predictive — coding compresses earlier than chat', async () => {
  // Choose occupancy so that occupancy + reserve sits strictly between the
  // coding and chat triggers for ANY reply reserve:
  //   chat   fires at  occupancy + reserve >= 0.75*CAP
  //   coding fires at  occupancy + reserve + toolAllowance >= 0.75*CAP
  // occupancy = midpoint(0.50, 0.75)*CAP - reserve = 62500 - reserve puts the
  // pair below chat's trigger but above coding's, independent of reserve size.
  const occupancy = Math.max(0, 62500 - REQUESTED);
  assert.equal(await compressFor({ occupancy, taskType: 'chat' }), false,
    'chat stays put below its trigger');
  assert.equal(await compressFor({ occupancy, taskType: 'coding' }), true,
    'coding is predicted to pull in tool output, so it compresses now');
  // the differential is exactly the tool-output allowance the profile reserves
  const allowance = Math.floor(CAP * TASK_PROFILES.coding.toolGrowth);
  assert.ok(allowance > 0, 'coding profile reserves a tool-output allowance');
});

test('wiring: the hard-ceiling region forces compression regardless of task type', async () => {
  // At/above the 0.90 hard ceiling the turn is held until compression has run.
  assert.equal(await compressFor({ occupancy: 95000, taskType: 'chat' }), true);
  assert.equal(await compressFor({ occupancy: 95000, taskType: 'coding' }), true);
});

test('wiring: compression disabled never fires even near the ceiling', async () => {
  assert.equal(await compressFor({ occupancy: 95000, taskType: 'chat', enabled: false }), false);
});