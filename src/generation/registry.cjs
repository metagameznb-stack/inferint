'use strict';
// UA-I01 stage 1: generation provider registry + discovery. Providers
// declare capabilities; discovery reports availability HONESTLY — an
// unavailable provider is reported with its reason, never silently
// substituted. generate() dispatches to a capability-matching provider,
// validates the result against the request, surfaces provider failure
// honestly and honours cancellation via signal.
const {validateRequest, validateResult} = require('./contract.cjs');
const MAX_PROVIDERS = 16;

class GenerationRegistry {
  constructor() {
    this.providers = new Map();
  }
  register(provider) {
    if (!provider || typeof provider !== 'object')
      throw Error('Invalid generation provider');
    if (typeof provider.name !== 'string' || !provider.name.trim() || provider.name.length > 128)
      throw Error('Invalid provider name');
    if (!Array.isArray(provider.operations) || !provider.operations.length || provider.operations.length > 8)
      throw Error('Invalid provider operations');
    if (typeof provider.probe !== 'function' || typeof provider.generate !== 'function')
      throw Error('Provider needs a probe and a generate adapter');
    if (this.providers.has(provider.name))
      throw Error('Provider already registered: ' + provider.name);
    if (this.providers.size >= MAX_PROVIDERS)
      throw Error('Generation provider limit reached');
    this.providers.set(provider.name, {
      name: provider.name,
      operations: [...provider.operations],
      probe: provider.probe,
      generate: provider.generate,
    });
    return {provider: provider.name, registered: true};
  }
  // Honest discovery: every registered provider reports availability with a
  // reason when it is not available. A throwing probe is reported as
  // unavailable with its message — never hides the provider.
  discover() {
    return [...this.providers.values()].map((provider) => {
      try {
        const evidence = provider.probe();
        const available = !!(evidence && evidence.available);
        return {
          provider: provider.name,
          operations: [...provider.operations],
          available,
          reason: available ? null : String((evidence && evidence.reason) || 'unavailable').slice(0, 200),
          evidence: (evidence && evidence.evidence) || null,
        };
      } catch (error) {
        return {
          provider: provider.name,
          operations: [...provider.operations],
          available: false,
          reason: String(error.message).slice(0, 200),
          evidence: null,
        };
      }
    });
  }
  async generate(request, {signal, provider: preferred} = {}) {
    const req = validateRequest(request);
    const candidates = preferred
      ? [this.providers.get(preferred)].filter(Boolean)
      : [...this.providers.values()];
    if (!candidates.length)
      throw Error(preferred ? 'Unknown generation provider: ' + preferred : 'No generation provider registered');
    let lastError = null;
    for (const provider of candidates) {
      if (!provider.operations.includes(req.operation)) {
        lastError = Error('Provider ' + provider.name + ' does not support ' + req.operation);
        continue;
      }
      let evidence;
      try {
        evidence = provider.probe();
      } catch (error) {
        lastError = Error('Provider ' + provider.name + ' probe failed: ' + String(error.message).slice(0, 200));
        continue;
      }
      if (!evidence || !evidence.available) {
        lastError = Error('Provider ' + provider.name + ' unavailable: ' + String((evidence && evidence.reason) || 'unknown').slice(0, 200));
        continue;
      }
      try {
        const result = await provider.generate(req, {signal});
        return validateResult(result, req);
      } catch (error) {
        if (signal && signal.aborted) throw Error('Generation cancelled');
        lastError = error;
      }
    }
    throw lastError || Error('No generation provider available');
  }
}

module.exports = {GenerationRegistry};