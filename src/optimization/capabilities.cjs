'use strict';
const {hash} = require('./constraints.cjs');
const BUILTINS = Object.freeze([
  {id: 'llama.cpp/b11960', engine: 'llama.cpp', version: '^b11960(?:-|$)', contextSemantics: 'total', applyMode: 'server_restart', quantizedKvRequiresFlash: true},
  {id: 'strata/native-v1', engine: 'strata', version: '.+', contextSemantics: 'per-slot', applyMode: 'model_reload'},
  {id: 'lmstudio/native-v1', engine: 'lmstudio', version: '.+', contextSemantics: 'per-slot', applyMode: 'model_reload'},
  {id: 'ollama/native-v1', engine: 'ollama', version: '.+', contextSemantics: 'per-slot', applyMode: 'model_reload'}
]);
class CapabilityResolver {
  constructor() {this.manifests = [...BUILTINS];}
  // Registration is an application-owned interface. Downloaded manifests never execute code.
  register(manifest) {
    if (!manifest || manifest.schemaVersion !== 1 || typeof manifest.id !== 'string' || typeof manifest.engine !== 'string' || typeof manifest.version !== 'string' || manifest.version.length > 120 ||
      !['total', 'per-slot'].includes(manifest.contextSemantics) || !['live', 'model_reload', 'server_restart'].includes(manifest.applyMode)) throw Error('Invalid versioned engine manifest');
    if (this.manifests.some(m => m.id === manifest.id)) throw Error('Duplicate engine manifest');
    // Literal build prefixes avoid accepting arbitrary/unbounded regular expressions from providers.
    if (!/^[A-Za-z0-9._-]+$/.test(manifest.version)) throw Error('Provider manifests require a literal build prefix');
    this.manifests.push({...manifest, version: '^' + manifest.version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')});
  }
  resolve({kind, version, definitions = [], captured = {}, manageable = false}) {
    const exactVersion = typeof version === 'string' ? version : null;
    const manifest = this.manifests.find(m => m.engine === kind && exactVersion && new RegExp(m.version).test(exactVersion));
    const capabilities = {};
    for (const def of definitions) {
      const status = def.available === false ? 'unsupported' : !manifest ? 'unknown' : captured.values?.[def.id] != null ? 'observed' : 'advertised';
      capabilities[def.id] = {key: def.id, type: def.type, unit: ['context_tokens', 'max_tokens'].includes(def.id) ? 'tokens' : null,
        min: def.min, max: def.max, options: def.options, support: status, evidence: def.compatibility?.reason || def.rangeSource || 'Versioned InferInt adapter mapping',
        applyMode: status === 'unsupported' ? 'unsupported' : def.scope === 'next-request' ? 'live' : manifest?.applyMode || 'unsupported',
        affects: require('./constraints.cjs').affected([def.id]).slice(1), verification: captured.sources?.[def.id] || 'Engine readback required'};
      if (def.id === 'max_tokens' || def.id === 'context_tokens' && kind === 'llama.cpp' && captured.modelLimit) capabilities[def.id].max = captured.limits?.[def.id]?.max;
    }
    return {schemaVersion: 1, manifestId: manifest?.id || null, id: kind || 'openai-compatible', version: exactVersion,
      contextSemantics: manifest?.contextSemantics || (kind === 'llama.cpp' ? 'total' : 'per-slot'), capabilities,
      manageable: !!manifest && manageable, maxContextPerSlot: captured.modelLimit || null,
      quantizedKvRequiresFlash: manifest?.quantizedKvRequiresFlash === true,
      fingerprint: hash({manifest: manifest?.id || null, kind, version, model: captured.model, identity: captured.identity || captured.modelKey || null}),
      status: manifest ? 'adapter-resolved' : 'unknown-version-or-inference-only',
      limitation: 'Engine support and lifecycle authority do not prove memory feasibility or quality.'};
  }
}
module.exports = {CapabilityResolver, BUILTINS};
