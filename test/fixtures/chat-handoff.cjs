"use strict";
// Simulate memory pressure and one controllable instance on the disposable
// O2 loopback endpoint. Never add a control grant to the real store.
const assert = require("node:assert/strict");
module.exports = function install(base, model) {
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const host = require("../../src/sprite/host.cjs");
  const desktop = require("../../src/sprite/desktop.cjs");
  const createHost = host.createHost, register = desktop.registerSpriteDesktop;
  let loaded = true;
  const events = [];
  host.createHost = opts => {
    const binding = { id: "fixture", base, model, kind: "fixture", status: "ready",
      authority: { model }, approvedAt: "fixture" };
    const store = { get state() { return { ...opts.store.state,
      profiles: [], runnerControls: { fixture: binding } }; },
      save: () => opts.store.save(), audit: (...args) => opts.store.audit(...args) };
    const read = async () => ({ loaded, busy: 0, context: 8192 });
    const driver = {
      actions: ["unload"], read,
      async execute(b, before, changes, action) {
        assert.equal(action, "unload");
        assert.equal(loaded, true);
        loaded = false;
        events.push("unload");
      },
      async restore(b, before) {
        assert.equal(before.context, 8192);
        loaded = true;
        events.push("reload");
      },
      async verify(c, b, before, changes, action) { assert.equal(loaded, action === "load"); },
    };
    const control = { drivers: {fixture: driver}, locks: new Set(), inspect: async () => ({}),
      sync: async () => ({ online: true, captured: await read(), fingerprint: String(loaded) }) };
    return createHost({ ...opts, store, control, managed: () => new Map() });
  };
  desktop.registerSpriteDesktop = opts => {
    const result = register(opts);
    const resources = result.local.resources;
    result.local.resources = async () => {
      const h = await resources();
      // Reduce reported capacity only. The generator still checks actual free memory.
      if (loaded) h.ramAvailableBytes = Math.min(h.ramAvailableBytes, 1024 ** 3);
      return h;
    };
    return result;
  };
  return () => assert.deepEqual(events, ["unload", "reload"]);
};
