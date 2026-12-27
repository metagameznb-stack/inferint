'use strict';
// Item 8 (tool use): the broad tool catalog. This is where coverage lives — each
// core tool family the harness exposes is a typed contract registered into the
// one registry, with an adapter delegating to a host-supplied handler. Growing
// coverage is additive: append a spec here (and a handler on the host). A family
// with no handler is left unregistered rather than advertised, so the registry
// never promises a tool the host cannot run.
const { createRegistry } = require('./registry.cjs');

// The core families (master doc item 8, step 1). Each entry is the typed
// contract; the adapter stays a thin delegation so the contract is the single
// source of truth for a tool's shape and permission class.
const FAMILIES = [
  {
    name: 'web_search',
    kind: 'read',
    description:
      'Search the configured web provider. Returns previews and source identifiers, not full page reads.',
    properties: {
      query: { type: 'string', maxLength: 500 },
      sites: { type: 'array', items: { type: 'string' }, maxItems: 5 },
      freshness: { type: 'string', enum: ['day', 'week', 'month', 'year'] },
    },
    required: ['query'],
  },
  {
    name: 'web_read',
    kind: 'read',
    description:
      'Read a saved public HTTPS source by identifier, returning anchored text and coverage.',
    properties: {
      jobId: { type: 'string', maxLength: 200 },
      sourceId: { type: 'string', maxLength: 200 },
      offset: { type: 'integer', minimum: 0 },
      maxCharacters: { type: 'integer', minimum: 1000, maximum: 20000 },
    },
    required: ['jobId', 'sourceId'],
  },
  {
    name: 'create_file',
    kind: 'write',
    description:
      'Create a file inside the approved workspace. Never executes what it writes.',
    properties: {
      path: { type: 'string', maxLength: 500 },
      content: { type: 'string', maxLength: 2048 },
    },
    required: ['path', 'content'],
  },
  {
    name: 'ingest_document',
    kind: 'read',
    description:
      'Read and parse a document inside the approved folders into reference text. Ingested content is never auto-executed.',
    properties: {
      path: { type: 'string', maxLength: 500 },
    },
    required: ['path'],
  },
  {
    name: 'run_scoped_command',
    kind: 'effect',
    description:
      'Run an approved command under the scoped user. Only commands inside the approved scope run; anything wider is an escalation.',
    properties: {
      command: { type: 'string', maxLength: 500 },
      args: { type: 'array', items: { type: 'string' }, maxItems: 16 },
    },
    required: ['command'],
  },
  {
    name: 'generate_image',
    kind: 'effect',
    description:
      'Generate an image with the installed local provider and index it as an artifact.',
    properties: {
      style: { type: 'string', maxLength: 500 },
      compute: { type: 'string', enum: ['cpu', 'gpu'] },
    },
    required: ['style'],
  },
];

// Build a registry pre-populated with the broad catalog. `handlers` maps a tool
// name to the host function that performs it; a family whose handler is absent
// is skipped, so coverage only ever advertises tools the host can actually run.
function buildCatalog(handlers = {}, { include = null } = {}) {
  const registry = createRegistry();
  for (const family of FAMILIES) {
    if (include && !include.includes(family.name)) continue;
    if (typeof handlers[family.name] !== 'function') continue;
    const { name, kind, description, properties, required } = family;
    registry.add(
      { name, kind, description, properties, required },
      (args, context) => handlers[name](args, context),
    );
  }
  return registry;
}

module.exports = { buildCatalog, FAMILIES };