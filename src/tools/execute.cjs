'use strict';
// Item 8 (tool use): the single tool execution authority. Every tool call the
// harness makes routes through execute() — arguments validated against the
// typed contract, permissions gated (reads run; writes/effects require approval
// when YOLO is off), the adapter run, and the call journaled with secrets
// redacted at the journal boundary. There is no second tool execution path.
const { validateArguments } = require('./contract.cjs');
const { escalationError } = require('../execution/yolo.cjs');

// Journal-boundary redaction: mask anything that looks like a credential so a
// journaled tool call can never become a secret leak. Key-shape first (the
// field name gives it away), then a value-shape fallback for common token forms.
// Over-redaction is the safe bias: losing a debug field beats leaking a secret.
const SECRET_KEY =
  /(token|secret|passw(or)?d|api[_-]?key|authorization|cookie|credential|session|private[_-]?key|access[_-]?key|auth)/i;
const SECRET_VALUE =
  /(bearer\s+[A-Za-z0-9._~+/=-]{8,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|xox[abprs]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i;

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value))
      out[key] = SECRET_KEY.test(key) ? '[redacted]' : redact(val);
    return out;
  }
  if (typeof value === 'string' && SECRET_VALUE.test(value)) return '[redacted]';
  return value;
}

// `validate` defaults on (the typed contract is enforced). The host migration
// can pass validate:false to preserve a surface's own argument handling exactly
// while dispatch is being unified; validation is re-enabled per tool once its
// schema is verified against the surface.
function createToolAuthority({ registry, journal = null, authorize = null, yolo = false, validate = true } = {}) {
  if (!registry || typeof registry.get !== 'function')
    throw Error('A tool registry is required');
  return {
    async execute(name, args, context = {}) {
      const entry = registry.get(name);
      // An unknown tool is a hard failure, never a fallback to another path.
      if (!entry) throw Error(`Tool '${name}' is not registered`);
      if (validate) validateArguments(entry.descriptor, args);
      // Permission gate. A tool without an explicit kind keeps its historical
      // behavior (it runs); only tools explicitly marked write/effect widen
      // scope and are approval-gated when YOLO is off. The host supplies the
      // real approval authority (scoped user, item 17) through `authorize`.
      if (entry.kind === 'write' || entry.kind === 'effect') {
        const decision = authorize
          ? authorize({ tool: name, kind: entry.kind, args, context })
          : { approved: yolo, autoApproved: yolo };
        if (!decision || !decision.approved)
          throw escalationError(`Tool '${name}' (${entry.kind}) requires approval`);
      }
      const started = Date.now();
      const result = await entry.adapter(args, context);
      if (journal && typeof journal.record === 'function')
        journal.record({
          tool: name,
          kind: entry.kind,
          args: redact(args),
          result: redact(result),
          at: new Date().toISOString(),
          ms: Date.now() - started,
        });
      return result;
    },
  };
}

module.exports = { createToolAuthority, redact };