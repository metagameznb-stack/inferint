'use strict';
// Item 8 (tool use): the single tool registry. Tools are adapters registered
// here over one execution authority (execute.cjs). A duplicate name is a
// conflict that throws — parallel tool paths surface at registration instead of
// being silently overwritten. Skills and MCP (item 10) extend the registry by
// registering their own adapters; nothing else changes, and growing coverage is
// always additive: one defineTool spec + one handler.
const { defineTool } = require('./contract.cjs');

class ToolRegistry {
  constructor() {
    this.entries = new Map();
  }
  // Register a pre-built descriptor together with its adapter.
  register(descriptor, adapter, { replace = false } = {}) {
    if (
      !descriptor ||
      !descriptor.function ||
      typeof descriptor.function.name !== 'string'
    )
      throw Error('A typed tool descriptor is required');
    if (typeof adapter !== 'function')
      throw Error(`Tool ${descriptor.function.name} requires an adapter function`);
    const name = descriptor.function.name;
    if (this.entries.has(name) && !replace)
      throw Error(`Tool '${name}' is already registered; tool names are unique`);
    this.entries.set(name, { descriptor, adapter, kind: descriptor.kind });
    return this;
  }
  // The one-liner: define a typed contract and register its adapter in one call.
  add(spec, adapter) {
    return this.register(defineTool(spec), adapter);
  }
  get(name) {
    return this.entries.get(name) || null;
  }
  has(name) {
    return this.entries.has(name);
  }
  size() {
    return this.entries.size;
  }
  names() {
    return [...this.entries.keys()];
  }
  // The function-calling descriptor list the model sees. The Map guarantees
  // uniqueness, so there is exactly one descriptor per tool name.
  expose() {
    return [...this.entries.values()].map((entry) => entry.descriptor);
  }
}

function createRegistry() {
  return new ToolRegistry();
}

module.exports = { ToolRegistry, createRegistry };