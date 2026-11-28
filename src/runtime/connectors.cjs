'use strict';
const {hash} = require('./store.cjs');

// Reuses reviewed connectors, including their credential and per-invocation
// approval paths. It neither downloads code nor turns an MCP tool into a read.
class CapabilityConnectorBridge {
  constructor({registry, controls}) { this.registry = registry; this.controls = controls; }
  async sync() {
    const providers = [];
    for (const row of this.registry.summary()) {
      try {
        const value = this.registry.approved(this.registry.entry(row.id));
        if (!['http', 'mcp'].includes(value.kind)) continue;
        providers.push({id: 'connector.' + row.id, feature: 'web', label: row.name.slice(0, 200), network: 'public', implemented: true, kind: 'reviewed-connector', contractHash: hash(value)});
      } catch { /* An unapproved draft cannot become a replacement provider. */ }
    }
    return this.controls.registerProviders(providers);
  }
  owner(name) { return this.registry.rowFor(name); }
  bound(row) { return (this.controls.snapshot.bindings || []).find(b => b.provider === 'connector.' + row.id); }
  allowed(name) {
    const row = this.owner(name), value = this.registry.approved(row);
    if (value.kind === 'skill') return true;
    if (!this.controls.snapshot.available || this.controls.snapshot.managed.localOnly) return false;
    const binding = this.bound(row);
    if (!binding) return true; // Independently approved, unassigned connectors retain their existing grants.
    const feature = this.controls.feature(binding.feature);
    return !!feature?.effective && feature.provider === binding.provider;
  }
  tools(options) { return this.registry.tools(options).filter(tool => { try { return this.allowed(tool.function.name); } catch { return false; } }); }
  local(name) { return this.registry.local(name); }
  effect(name) { return this.registry.effect(name); }
  async call(name, args, options = {}) {
    if (!this.allowed(name)) throw Error('Connector is disabled by its capability or environment policy');
    const row = this.owner(name), binding = this.bound(row);
    if (!binding) return this.registry.call(name, args, options);
    // Even GET endpoints can have server-side effects; do not infer replay safety.
    const context = options.context || {};
    const destination = {actorId: 'local-owner', audienceId: 'private', routeId: context.chatId ? 'conversation' : 'preview', ...(context.chatId ? {chatId: context.chatId} : {}), ...(context.taskId ? {taskId: context.taskId} : {}), ...(context.callId ? {callId: context.callId} : {})};
    return this.controls.operation(binding.feature, binding.provider, {name, args}, (saved, attempt) => this.registry.call(saved.name, saved.args, {...options, signal: attempt.signal}), {...options, destination, ...(context.callId ? {sourceKey: context.callId} : {}), effect: 'send'});
  }
  deliveryMarker(receipt, content) { return this.controls.deliveryMarker(receipt, content); }
  ackDelivery(receipt) { return this.controls.ackDelivery(receipt); }
  cancelBound() {
    for (const binding of this.controls.snapshot.bindings || []) if (binding.feature === 'web') this.registry.cancel(binding.provider.slice('connector.'.length));
  }
}
module.exports = {CapabilityConnectorBridge};
