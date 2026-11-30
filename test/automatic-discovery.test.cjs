"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const {
    PlatformAdapter,
    parseListeningEndpoints,
    evidence,
  } = require("../src/platform.cjs"),
  {
    EnvironmentService,
    discoveryTargets,
    PORTS,
  } = require("../src/environment-service.cjs"),
  { Store } = require("../src/core.cjs");

test("Windows listeners include custom IPv4/IPv6 ports without remote-only or established sockets", () => {
  const rows = parseListeningEndpoints(
    [
      "TCP 0.0.0.0:23456 0.0.0.0:0 LISTENING 1",
      "TCP 127.0.0.1:23456 0.0.0.0:0 LISTENING 1",
      "TCP [::1]:23457 [::]:0 LISTENING 2",
      "TCP [::]:23458 [::]:0 LISTENING 3",
      "TCP 192.168.1.5:23459 0.0.0.0:0 LISTENING 4",
      "TCP 127.0.0.1:23460 127.0.0.1:1 ESTABLISHED 5",
    ].join("\n"),
    "netstat",
  );
  assert.deepEqual(rows, [
    { host: "127.0.0.1", port: 23456 },
    { host: "::1", port: 23457 },
    { host: "::1", port: 23458 },
  ]);
});
test("Linux listener enumeration uses TCP listen state and local addresses in both proc tables", async () => {
  const a = new PlatformAdapter({
    platform: "linux",
    files: {
      readFile: async (p) =>
        "header\n 0: " +
        (p.endsWith("tcp6") ? "00000000000000000000000001000000" : "0100007F") +
        ":5BA0 00000000:0000 0A 0 0 0 0 0 42 1\n 1: 0101A8C0:5BA1 00000000:0000 0A 0 0 0 0 0 43 1",
    },
  });
  assert.deepEqual(await a.listeningEndpoints(), [
    { host: "127.0.0.1", port: 23456 },
    { host: "::1", port: 23456 },
  ]);
});
test("discovery includes saved custom local endpoints, known ports and OS listeners with a bounded list", async () => {
  const store = {
    state: {
      connections: [
        { base: "http://127.0.0.1:29101/v1" },
        { base: "https://private.example" },
      ],
      profiles: [{ base: "http://[::1]:29102" }],
    },
  };
  const r = await discoveryTargets(store, {
    listeningEndpoints: async () =>
      Array.from({ length: 300 }, (_, i) => ({
        host: "127.0.0.1",
        port: 30000 + i,
      })).concat([{ host: "other.example", port: 80 }]),
  });
  assert.equal(r.bases.length, 128);
  assert.equal(r.limited, true);
  assert.equal(r.bases[0], "http://127.0.0.1:29101");
  assert.equal(r.bases[1], "http://[::1]:29102");
  assert.ok(PORTS.every((p) => r.bases.includes("http://127.0.0.1:" + p)));
  assert.ok(
    !r.bases.some(
      (b) => b.includes("private.example") || b.includes("other.example"),
    ),
  );
  assert.deepEqual(await discoveryTargets(store, {}, 29103), {
    bases: ["http://127.0.0.1:29103"],
    limited: false,
  });
});
test("OS enumeration permission failure retains known and saved endpoints", async () => {
  const r = await discoveryTargets(
    {
      state: {
        connections: [],
        profiles: [{ base: "http://127.0.0.1:29100" }],
      },
    },
    {
      listeningEndpoints: async () => {
        throw Error("Denied");
      },
    },
  );
  assert.ok(r.bases.includes("http://127.0.0.1:29100"));
  assert.ok(r.bases.includes("http://127.0.0.1:" + PORTS[0]));
});

test("default HTTP port is normalized without losing socket metadata or connection identity", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-default-port-"));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const store = new Store(root),
    ports = [],
    adapter = {
      platform: "win32",
      inventory: async () => ({ arch: "x64", gpus: [] }),
      processAt: async (port) => {
        ports.push(port);
        return {
          pid: evidence(42, "fixture"),
          executable: evidence(null, "fixture"),
          arguments: evidence(null, "fixture"),
        };
      },
    };
  const service = new EnvironmentService({
    store,
    adapter,
    inspect: async (base) => ({
      base,
      kind: "llama.cpp",
      models: [{ id: "model" }],
      context: 2048,
    }),
  });
  const result = await service.discover({ port: 80 });
  assert.equal(result.candidates[0].endpoint.base, "http://127.0.0.1");
  assert.equal(result.candidates[0].endpoint.port, 80);
  assert.deepEqual(ports, [80]);
});
test("automatic targets discover a custom-port server with at most eight concurrent inspections and no grant", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-auto-"));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const store = new Store(root),
    calls = [];
  let active = 0,
    peak = 0;
  const adapter = {
    platform: "win32",
    listeningEndpoints: async () => [{ host: "127.0.0.1", port: 29123 }],
    inventory: async () => ({ arch: "x64", gpus: [] }),
    processAt: async () => ({
      pid: evidence(42, "fixture"),
      executable: evidence(null, "fixture"),
      arguments: evidence(null, "fixture"),
    }),
  };
  const service = new EnvironmentService({
    store,
    adapter,
    inspect: async (base) => {
      calls.push(base);
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 2));
      active--;
      if (!base.endsWith(":29123")) throw Error("not an inference server");
      return {
        base,
        kind: "llama.cpp",
        models: [{ id: "model" }],
        context: 2048,
      };
    },
  });
  const result = await service.discover();
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].endpoint.base, "http://127.0.0.1:29123");
  assert.ok(peak <= 8);
  assert.ok(calls.length > 1);
  assert.equal(store.state.environment, undefined);
  assert.equal(store.state.profiles.length, 0);
  assert.equal(result.candidates[0].management.launchPermission, false);
});
test("a known running server without models is reported separately and cannot be approved for chat", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-empty-server-"));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const store = new Store(root),
    adapter = {
      platform: "win32",
      inventory: async () => ({ arch: "x64", gpus: [] }),
      processAt: async () => ({
        pid: evidence(null, "fixture"),
        executable: evidence(null, "fixture"),
        arguments: evidence(null, "fixture"),
      }),
    };
  const service = new EnvironmentService({
    store,
    adapter,
    inspect: async (base) => ({
      base,
      kind: "ollama",
      models: [],
      context: null,
    }),
  });
  const result = await service.discover({ port: 29123 });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].verification.modelsListed, false);
  await assert.rejects(
    service.approve(result.candidates[0].id),
    /no model is listed/,
  );
  assert.equal(store.state.environment, undefined);
});
