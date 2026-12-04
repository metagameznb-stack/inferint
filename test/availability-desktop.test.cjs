"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  net = require("node:net"),
  crypto = require("node:crypto");
const { Store } = require("../src/core.cjs"),
  { registerAvailability } = require("../src/availability/desktop.cjs");
async function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-availability-")),
    store = new Store(root),
    handlers = new Map(),
    models = () => [{ connectionId: crypto.randomUUID(), model: "test" }];
  const targets = models();
  let writes = 0,
    cleanup = 0;
  const probe = net.createServer();
  await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const desktop = registerAvailability({
    store,
    handle: (n, f) => handlers.set(n, f),
    dialog: {
      showMessageBox: options.confirm || (async () => ({ response: 1 })),
    },
    window: () => null,
    emit: () => {},
    models: () => targets,
    send: async () => {},
    stop: () => {},
    isBusy: () => false,
    maintenance: async () => ({}),
    reviewScheduler: { status: () => ({ policy: {} }) },
    shell: { openExternal: async () => {} },
    tunnel: {
      inspect: async () => ({
        origin: "https://fixture.test.ts.net:8443",
        config: {},
      }),
      occupied: () => false,
      owned: () => false,
      enable: async () => {
        writes++;
        if (options.failTunnel) throw Error("Fixture readback failed");
      },
      disable: async () => {
        cleanup++;
      },
    },
  });
  t.after(async () => {
    await desktop.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    desktop,
    handlers,
    targets,
    port,
    get writes() {
      return writes;
    },
    get cleanup() {
      return cleanup;
    },
    prepare: () =>
      handlers.get("remote-prepare")({
        password: "unique desktop test passphrase",
        targets,
        port,
      }),
  };
}
test("remote publication requires local confirmation and excludes overlapping changes", async (t) => {
  let resolve, entered;
  const ready = new Promise((r) => (entered = r)),
    f = await fixture(t, {
      confirm: () => {
        entered();
        return new Promise((r) => (resolve = r));
      },
    }),
    p = await f.prepare(),
    applying = f.handlers.get("remote-enable")({ token: p.token });
  await ready;
  await assert.rejects(
    f.handlers.get("remote-disable")(),
    /current remote setup/,
  );
  resolve({ response: 0 });
  assert.equal((await applying).cancelled, true);
  assert.equal(f.writes, 0);
  assert.equal(f.desktop.portal.status().listening, false);
});
test("a changed portal invalidates a prepared approval and setup links are fixed", async (t) => {
  const f = await fixture(t),
    p = await f.prepare();
  f.desktop.portal.config = await f.desktop.portal.prepare({
    password: "replacement desktop passphrase",
    targets: f.targets,
    port: f.port,
    origin: "https://fixture.test.ts.net:8443",
  });
  await assert.rejects(
    f.handlers.get("remote-enable")({ token: p.token }),
    /settings changed/,
  );
  assert.equal(f.writes, 0);
  await assert.rejects(
    f.handlers.get("remote-setup-link")({ kind: "javascript:evil" }),
    /Unknown/,
  );
});
test("failed tunnel readback disables the real listener and attempts only scoped cleanup", async (t) => {
  const f = await fixture(t, { failTunnel: true }),
    p = await f.prepare();
  await assert.rejects(
    f.handlers.get("remote-enable")({ token: p.token }),
    /readback failed/,
  );
  assert.equal(f.desktop.portal.status().enabled, false);
  assert.equal(f.desktop.portal.status().listening, false);
  assert.equal(f.writes, 1);
  assert.equal(f.cleanup, 1);
});
