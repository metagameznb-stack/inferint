'use strict';
// Item 8 (tool use): the host bridge. Builds the single tool registry from the
// live tool surfaces and the capability bridge, so every tool the harness
// exposes is an adapter registered over one execution authority. Growing
// coverage is additive: a new surface or capability registers here; dispatch
// never grows a parallel branch. Precedence matches the historical assembler —
// native surfaces win over the capability bridge for a duplicate name.
const { createRegistry } = require('./registry.cjs');

// A native tool surface (recall, sources, skills, memory, native web, sprite)
// exposes tools() descriptors and call(name, args, ctx). Register each of its
// tools as an adapter delegating to the surface's own call(). A surface that is
// absent or malformed is skipped, never fatal.
function registerSurface(registry, surface) {
  if (
    !surface ||
    typeof surface.tools !== 'function' ||
    typeof surface.call !== 'function'
  )
    return registry;
  for (const descriptor of surface.tools() || []) {
    const name = descriptor && descriptor.function && descriptor.function.name;
    if (!name || registry.has(name)) continue;
    registry.register(descriptor, (args, ctx) => surface.call(name, args, ctx));
  }
  return registry;
}

// Build the registry. `surfaces` are the native tool surfaces available for the
// current context; `capabilityBridge` is the connector bridge (also a
// tools()/call() surface); `extra` registers tools the surfaces do not expose
// (create_file, legacy web) with a caller-supplied descriptor + adapter.
function buildHostRegistry({ surfaces = [], capabilityBridge = null, extra = [] } = {}) {
  const registry = createRegistry();
  // Native surfaces first — they win over the capability bridge for a name.
  for (const surface of surfaces) registerSurface(registry, surface);
  if (capabilityBridge) registerSurface(registry, capabilityBridge);
  for (const { descriptor, adapter } of extra) {
    const name = descriptor && descriptor.function && descriptor.function.name;
    if (!name || typeof adapter !== 'function' || registry.has(name)) continue;
    registry.register(descriptor, adapter);
  }
  return registry;
}

module.exports = { buildHostRegistry, registerSurface };