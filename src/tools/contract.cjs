'use strict';
// Item 8 (tool use): the single typed tool contract. Every tool the harness
// exposes is described through defineTool — one descriptor shape, one argument
// validation authority (the capabilities schema validator every tool call
// already passes through), and a permission class (kind) carried on the
// contract itself. Adding a tool is defineTool + registry.register (or the
// registry's add() one-liner); there is no second descriptor helper and no
// parallel dispatch path.
const { validate, input } = require('../capabilities/schema.cjs');

const KINDS = Object.freeze(['read', 'write', 'effect']);
// kind: 'read'   — observes state, never mutates; runs without approval.
//       'write'  — mutates the workspace or artifacts; approval-gated when YOLO is off.
//       'effect' — reaches beyond the workspace (network, shell, external services);
//                  approval-gated, and the clearest escalation candidates.

function defineTool(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec))
    throw Error('A tool spec object is required');
  const { name, description, properties = {}, required = [], kind = 'read' } = spec;
  if (typeof name !== 'string' || !name.trim())
    throw Error('A tool name is required');
  if (typeof description !== 'string' || !description.trim())
    throw Error('A tool description is required');
  if (!KINDS.includes(kind))
    throw Error(`Unknown tool kind '${kind}'; expected one of ${KINDS.join(', ')}`);
  const schema = {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
  validate(schema); // fail fast at registration, not at call time
  return {
    type: 'function',
    function: { name, description, parameters: schema },
    kind,
  };
}

// Validate a call's arguments against the contract using the same authority the
// capability catalog already uses (capabilities/schema.cjs input()).
function validateArguments(descriptor, args) {
  if (!descriptor || !descriptor.function || !descriptor.function.parameters)
    throw Error('Invalid tool descriptor');
  return input(descriptor.function.parameters, args);
}

module.exports = { defineTool, validateArguments, KINDS };