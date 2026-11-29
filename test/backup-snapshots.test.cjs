"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { Store } = require("../src/core.cjs");
const { GitHub } = require("../src/repositories/github.cjs");
const { BackupDestination } = require("../src/backup/destination.cjs");
const { Snapshots } = require("../src/backup/snapshots.cjs");
const {
  PREFIX,
  blobHash,
  GitHubTransport,
} = require("../src/backup/github-transport.cjs");
const P = require("../src/backup/profile.cjs");
const Master = require("../src/master-prompt.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-setup-backup-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root),
    requests = [],
    blobs = new Map(),
    files = new Map();
  store.state.githubConnection = { login: "fixture" };
  store.state.backupDestination = {
    schema: "inferint.backup-destination/1",
    promptDecision: "configured",
    account: "fixture",
    repository: { id: 123, fullName: "fixture/backup", private: true },
  };
  store.state.connections = [
    {
      id: "local-id",
      base: "http://127.0.0.1:8080",
      kind: "llama.cpp",
      secret: "do-not-upload",
      models: [{ id: "example/model", details: "not-selected" }],
    },
  ];
  store.state.runnerControls = {
    x: {
      base: "http://127.0.0.1:8080",
      model: "example/model",
      overrides: { temperature: 0.4, max_tokens: 512, stop: ["private"] },
      authority: { granted: true },
    },
  };
  store.state.chats = [
    { id: "private-chat", messages: [{ content: "private-conversation" }] },
  ];
  store.save();
  let clock = Date.parse("2026-11-29T16:00:00.000Z"),
    busy = false;
  const skill = {
    schema: "inferint.capability/2",
    kind: "skill",
    name: "Example",
    description: "Fixture guidance",
    instructions: "Read the project plan first.",
  };
  const caps = {
    registry: { entries: { s: { id: "s", version: "v1" } } },
    artifact: () => ({ manifest: skill }),
  };
  const controls = {
    public: false,
    repositoryId: 123,
    failPut: false,
    failReads: false,
    mismatch: false,
    duringPut: null,
  };
  const fetcher = async (url, options) => {
    requests.push({ url, options });
    const route = new URL(url).pathname;
    assert.equal(options.redirect, "error");
    if (route === "/repos/fixture/backup")
      return new Response(
        JSON.stringify({
          id: controls.repositoryId,
          full_name: "fixture/backup",
          private: !controls.public,
          visibility: controls.public ? "public" : "private",
          permissions: { push: true },
        }),
      );
    if (route === "/user")
      return new Response(JSON.stringify({ login: "fixture" }));
    const prefix = "/repos/fixture/backup/contents/" + PREFIX;
    if (options.method === "PUT") {
      const body = JSON.parse(options.body);
      assert.deepEqual(Object.keys(body).sort(), ["content", "message"]);
      const bytes = Buffer.from(body.content, "base64"),
        snapshot = P.decode(bytes),
        sha = blobHash(bytes);
      assert.equal(route, prefix + "/" + snapshot.id + ".json");
      if (files.has(snapshot.id)) return new Response("{}", { status: 422 });
      blobs.set(sha, bytes);
      files.set(snapshot.id, {
        name: snapshot.id + ".json",
        path: PREFIX + "/" + snapshot.id + ".json",
        type: "file",
        sha,
        size: bytes.length,
      });
      controls.duringPut?.();
      if (controls.failPut) throw Error("fixture timeout after remote commit");
      return new Response(JSON.stringify({ content: { sha } }), {
        status: 201,
      });
    }
    if (route === prefix)
      return new Response(JSON.stringify([...files.values()]));
    if (route.startsWith(prefix + "/")) {
      if (controls.failReads) throw Error("fixture read failure");
      const id = route.slice(prefix.length + 1, -5),
        entry = files.get(id);
      return new Response(JSON.stringify(entry || {}), {
        status: entry ? 200 : 404,
      });
    }
    if (route.startsWith("/repos/fixture/backup/git/blobs/")) {
      if (controls.failReads) throw Error("fixture blob read failure");
      const sha = route.split("/").at(-1),
        bytes = blobs.get(sha);
      return new Response(
        JSON.stringify({
          sha,
          encoding: "base64",
          size: bytes.length,
          content: (controls.mismatch ? Buffer.from("wrong") : bytes).toString(
            "base64",
          ),
        }),
      );
    }
    throw Error("Unexpected route " + route);
  };
  const github = new GitHub({ store, fetcher });
  github.token = "fixture-memory-only-token";
  const destination = new BackupDestination({ store, github });
  const service = new Snapshots({
    store,
    github,
    destination,
    capabilities: () => caps,
    busy: () => busy,
    now: () => clock,
  });
  destination.externalBusy = () => service.active;
  return {
    store,
    github,
    destination,
    service,
    requests,
    files,
    blobs,
    controls,
    skill,
    caps,
    root,
    expire: () => (clock += 300001),
    busy: (value) => (busy = value),
    prepare: () =>
      service.prepareBackup({
        name: "Office setup",
        includeReferences: true,
        skillIds: ["s"],
      }),
  };
}
test("typed setup preview is local, bounded and excludes secrets, conversations and approvals", (t) => {
  const f = fixture(t),
    p = f.prepare(),
    text = JSON.stringify(p);
  assert.equal(f.requests.length, 0);
  assert.ok(
    !/do-not-upload|private-conversation|private-chat|local-id|not-selected|fixture-memory-only-token|authority|stop/.test(
      text,
    ),
  );
  assert.equal(p.snapshot.payload.skills.length, 1);
  assert.deepEqual(p.snapshot.payload.presets[0].overrides, {
    temperature: 0.4,
    max_tokens: 512,
  });
  assert.equal(
    P.encode(P.decode(P.encode(p.snapshot))).toString(),
    P.encode(p.snapshot).toString(),
  );
  const large = { ...f.skill, instructions: "💡".repeat(6000) };
  const payload = {
    ...p.snapshot.payload,
    skills: Array.from({ length: 32 }, (_, i) => ({
      ...large,
      name: "Skill " + i,
    })),
  };
  assert.throws(() => P.create(payload, { name: "Too large" }), /512 KiB/);
});
test("upload is append-only and marked verified only after exact remote readback; survives a new Store", async (t) => {
  const f = fixture(t),
    p = f.prepare();
  const result = await f.service.upload(p.token);
  assert.equal(result.pendingUpload, null);
  assert.equal(result.lastBackup.id, p.snapshot.id);
  assert.equal(f.requests.filter((r) => r.options.method === "PUT").length, 1);
  assert.equal(result.lastBackup.bytesHash, P.hash(P.encode(p.snapshot)));
  assert.equal(f.destination.status().backupStatus, "verified");
  const restarted = new Store(f.root);
  assert.equal(restarted.state.backupSnapshots.lastBackup.id, p.snapshot.id);
  assert.ok(
    !fs
      .readFileSync(f.store.file, "utf8")
      .includes("fixture-memory-only-token"),
  );
  await assert.rejects(f.service.upload(p.token), /expired/);
});
test("restore validates a fresh snapshot, applies resource settings and keeps skills inactive review files", async (t) => {
  const f = fixture(t),
    original = f.prepare();
  await f.service.upload(original.token);
  f.store.state.resourcePolicy = {
    ...original.snapshot.payload.resourcePolicy,
    reserveFraction: 0.3,
  };
  f.store.save();
  const entry = (await f.service.list()).entries[0],
    preview = await f.service.prepareRestore(entry);
  const before = JSON.stringify(f.store.state);
  assert.equal(preview.beforePolicy.reserveFraction, 0.3);
  assert.equal(JSON.stringify(f.store.state), before);
  const result = await f.service.restore(preview.token),
    folder = await f.service.restoredFolder();
  assert.equal(f.store.state.resourcePolicy.reserveFraction, 0.2);
  assert.equal(result.lastRestore.inactiveSkillsForReview, 1);
  assert.deepEqual(f.store.state.chats, [
    { id: "private-chat", messages: [{ content: "private-conversation" }] },
  ]);
  assert.equal(f.store.state.connections[0].secret, "do-not-upload");
  assert.equal(f.caps.registry.entries.s.version, "v1");
  assert.equal(
    fs
      .readFileSync(
        path.join(folder, "skills", P.hash(f.skill), "SKILL.md"),
        "utf8",
      )
      .includes(f.skill.instructions),
    true,
  );
  for (const [name, file] of Object.entries(result.lastRestore.files))
    assert.equal(P.hash(fs.readFileSync(path.join(folder, name))), file.sha256);
  assert.equal(
    JSON.parse(
      fs.readFileSync(path.join(folder, "before-resource-policy.json")),
    ).reserveFraction,
    0.3,
  );
  await assert.rejects(f.service.restore(preview.token), /expired/);
});
test("unknown fields, invalid endpoints, modified checksums and executable capabilities cannot restore", (t) => {
  const f = fixture(t),
    p = f.prepare().snapshot;
  for (const mutate of [
    (s) => (s.payload.extra = true),
    (s) =>
      (s.payload.connections[0].base = "https://user:password@example.com"),
    (s) => (s.payload.connections[0].base = "http://remote.example.com"),
    (s) => (s.payload.presets[0].overrides.max_tokens = 1e9),
    (s) => (s.payload.skills[0].kind = "mcp"),
    (s) => (s.payload.skills[0].command = "execute"),
    (s) => (s.payload.resourcePolicy.ramFloorBytes = 0),
    (s) => (s.sha256 = "0".repeat(64)),
    (s) => (s.id = "../../overwrite"),
    (s) => (s.appVersion = "not-a-version"),
  ]) {
    const value = structuredClone(p);
    mutate(value);
    assert.throws(() => P.decode(Buffer.from(JSON.stringify(value))));
  }
  assert.throws(() => P.decode(Buffer.from([0xff])));
  assert.throws(() => P.decode(Buffer.alloc(P.MAX_BYTES + 1)), /limits/);
});
test("stale source, expired tickets, account switches and destination edits cannot upload", async (t) => {
  const f = fixture(t);
  let p = f.prepare();
  f.skill.instructions += " Changed.";
  await assert.rejects(f.service.upload(p.token), /changed/);
  p = f.prepare();
  f.expire();
  await assert.rejects(f.service.upload(p.token), /expired/);
  p = f.prepare();
  f.github.epoch++;
  await assert.rejects(f.service.upload(p.token), /changed/);
  p = f.prepare();
  f.store.state.backupDestination.verifiedAt = "changed";
  await assert.rejects(f.service.upload(p.token), /changed/);
  assert.equal(f.requests.length, 0);
});
test("public or recreated repositories block transfer before the snapshot PUT", async (t) => {
  const f = fixture(t),
    p = f.prepare();
  f.controls.public = true;
  await assert.rejects(f.service.upload(p.token), /unverified/);
  assert.equal(f.requests.filter((r) => r.options.method === "PUT").length, 0);
  assert.ok(f.service.status().pendingUpload);
  f.service.clearPending();
  f.controls.public = false;
  f.controls.repositoryId = 999;
  await assert.rejects(f.service.list(), /identity changed/);
});
test("a lost upload response is reconciled by reads, without a second PUT", async (t) => {
  const f = fixture(t);
  f.controls.failPut = true;
  const result = await f.service.upload(f.prepare().token);
  assert.ok(result.lastBackup);
  assert.equal(result.pendingUpload, null);
  assert.equal(f.requests.filter((r) => r.options.method === "PUT").length, 1);
});
test("unverified uploads persist, block duplicate attempts and can be verified after restart", async (t) => {
  const f = fixture(t);
  f.controls.failReads = true;
  const p = f.prepare();
  await assert.rejects(f.service.upload(p.token), /unverified/);
  assert.equal(f.destination.status().backupStatus, "not-created");
  assert.throws(() => f.prepare(), /unverified/);
  const store = new Store(f.root),
    destination = new BackupDestination({ store, github: f.github });
  const service = new Snapshots({ store, github: f.github, destination });
  assert.equal(service.status().pendingUpload.id, p.snapshot.id);
  f.controls.failReads = false;
  await service.verifyPending();
  assert.equal(service.status().lastBackup.id, p.snapshot.id);
  assert.equal(f.requests.filter((r) => r.options.method === "PUT").length, 1);
});
test("corrupt readback and privacy/account changes during upload never claim verification", async (t) => {
  const f = fixture(t);
  f.controls.mismatch = true;
  await assert.rejects(f.service.upload(f.prepare().token), /unverified/);
  assert.equal(f.service.status().lastBackup, null);
  f.service.clearPending();
  f.controls.mismatch = false;
  f.controls.duringPut = () => (f.controls.public = true);
  await assert.rejects(f.service.upload(f.prepare().token), /unverified/);
  assert.equal(f.service.status().lastBackup, null);
  f.service.clearPending();
  f.controls.public = false;
  f.controls.duringPut = () => f.github.epoch++;
  await assert.rejects(f.service.upload(f.prepare().token), /changed/);
  assert.equal(f.service.status().lastBackup, null);
});
test("pending persistence failure prevents every remote upload", async (t) => {
  const f = fixture(t),
    p = f.prepare();
  f.store.save = () => {
    throw Error("fixture full disk");
  };
  await assert.rejects(f.service.upload(p.token), /full disk/);
  assert.equal(f.requests.length, 0);
  assert.equal(f.service.status().pendingUpload, null);
});
test("restore refuses active tasks, changed policies and failed local persistence", async (t) => {
  const f = fixture(t);
  await f.service.upload(f.prepare().token);
  const entry = (await f.service.list()).entries[0];
  f.busy(true);
  await assert.rejects(f.service.prepareRestore(entry), /active tasks/);
  f.busy(false);
  let preview = await f.service.prepareRestore(entry);
  f.busy(true);
  await assert.rejects(f.service.restore(preview.token), /active tasks/);
  f.busy(false);
  f.store.state.resourcePolicy = {
    ...preview.beforePolicy,
    reserveFraction: 0.4,
  };
  await assert.rejects(f.service.restore(preview.token), /settings changed/);
  preview = await f.service.prepareRestore(entry);
  const before = structuredClone(f.store.state.resourcePolicy);
  f.store.save = () => {
    throw Error("fixture persistence error");
  };
  await assert.rejects(f.service.restore(preview.token), /not applied/);
  assert.deepEqual(f.store.state.resourcePolicy, before);
  assert.equal(f.service.status().lastRestore, null);
  assert.equal(fs.readdirSync(path.join(f.root, "backup-restores")).length, 1);
});
test("restore rejects a linked recovery folder and never follows snapshot-supplied paths", async (t) => {
  const f = fixture(t);
  await f.service.upload(f.prepare().token);
  const entry = (await f.service.list()).entries[0],
    preview = await f.service.prepareRestore(entry);
  const outside = path.join(f.root, "outside");
  fs.mkdirSync(outside);
  fs.symlinkSync(
    outside,
    path.join(f.root, "backup-restores"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await assert.rejects(f.service.restore(preview.token), /link/);
  assert.deepEqual(fs.readdirSync(outside), []);
});
test("transport only reads its fixed namespace and refuses arbitrary source-code writes", async (t) => {
  const f = fixture(t),
    transport = new GitHubTransport(f.github),
    context = await transport.context(f.destination.status().destination);
  const before = f.requests.length;
  for (const suffix of [
    "/contents/README.md",
    "/contents/.github/workflows/publish.yml",
    "/git/refs/heads/main",
    "/contents/" + PREFIX + "/../../state.json",
  ])
    await assert.rejects(
      transport.request(context, suffix, { content: Buffer.from("x") }),
      /Unsupported/,
    );
  assert.equal(f.requests.length, before);
  await assert.rejects(
    f.service.prepareRestore({
      id: f.prepare().snapshot.id,
      blobSha: "0".repeat(40),
    }),
    /selection changed/,
  );
});
test("snapshot limits are explicit and a full repository never receives another PUT", async (t) => {
  const f = fixture(t),
    sample = f.prepare().snapshot;
  for (let i = 0; i < 200; i++) {
    const id = P.create(sample.payload, { name: "Snapshot " + i }).id;
    f.files.set(id, {
      name: id + ".json",
      path: PREFIX + "/" + id + ".json",
      type: "file",
      sha: "0".repeat(40),
      size: 512,
    });
  }
  const listed = await f.service.list();
  assert.equal(listed.total, 200);
  assert.equal(listed.entries.length, 50);
  await assert.rejects(
    f.service.upload(f.prepare().token),
    /200-snapshot limit/,
  );
  assert.equal(f.requests.filter((r) => r.options.method === "PUT").length, 0);
  assert.throws(
    () =>
      f.destination.prepare({ mode: "existing", fullName: "fixture/another" }),
    /unverified upload/,
  );
  f.service.clearPending();
  f.files.set("unexpected", {
    name: "unexpected.json",
    path: PREFIX + "/unexpected.json",
    type: "file",
    sha: "0".repeat(40),
    size: 100,
  });
  await assert.rejects(f.service.list(), /200-snapshot limit/);
});
test("overlapping operations block destination changes; oversized responses are bounded", async (t) => {
  const f = fixture(t);
  let release;
  const listing = f.service.operation(
    async () => await new Promise((resolve) => (release = resolve)),
  );
  assert.throws(
    () =>
      f.destination.prepare({ mode: "existing", fullName: "fixture/another" }),
    /already running/,
  );
  await assert.rejects(f.service.list(), /operation is running/);
  release();
  await listing;
  const transport = new GitHubTransport(f.github),
    context = await transport.context(f.destination.status().destination);
  const fetcher = f.github.fetcher;
  f.github.fetcher = async (url, options) =>
    String(url).includes("/contents/")
      ? new Response("x".repeat(2 * 1024 ** 2 + 1))
      : fetcher(url, options);
  await assert.rejects(
    transport.request(context, "/contents/" + PREFIX),
    /exceeds limits/,
  );
});
test("clearing an uncertain upload requires confirmation and refuses a changed pending record", async (t) => {
  const f = fixture(t);
  f.controls.failReads = true;
  await assert.rejects(f.service.upload(f.prepare().token), /unverified/);
  const handlers = new Map();
  let response = 0,
    release;
  require("../src/backup/desktop.cjs").register({
    store: f.store,
    github: f.github,
    handle: (name, fn) => handlers.set(name, fn),
    emit() {},
    window: () => null,
    dialog: {
      showMessageBox: async () =>
        response === 0
          ? { response: 0 }
          : await new Promise((resolve) => (release = resolve)),
    },
  });
  const clear = handlers.get("backup-clear-pending");
  assert.equal((await clear()).cancelled, true);
  assert.ok(f.service.status().pendingUpload);
  response = 1;
  const clearing = clear();
  await new Promise((resolve) => setImmediate(resolve));
  f.store.state.backupSnapshots.pendingUpload.bytesHash = "changed";
  release({ response: 1 });
  await assert.rejects(clearing, /pending upload changed/);
  assert.ok(f.service.status().pendingUpload);
});
test("format 2 backs up only the active master prompt and restores it as a new local version", async (t) => {
  const f = fixture(t);
  f.store.state.masterPrompt = Master.append(null, {
    text: "PRIVATE_OLD_VERSION",
  });
  f.store.state.masterPrompt = Master.append(f.store.state.masterPrompt, {
    text: "ACTIVE_TEAM_INSTRUCTIONS",
  });
  const p = f.prepare();
  assert.equal(p.snapshot.schema, "inferint.setup-snapshot/2");
  assert.equal(
    p.snapshot.payload.masterPrompt.text,
    "ACTIVE_TEAM_INSTRUCTIONS",
  );
  assert.ok(!P.encode(p.snapshot).includes(Buffer.from("PRIVATE_OLD_VERSION")));
  await f.service.upload(p.token);
  f.store.state.masterPrompt = Master.append(f.store.state.masterPrompt, {
    text: "LOCAL_NEWER_INSTRUCTIONS",
  });
  f.store.save();
  const previous = structuredClone(f.store.state.masterPrompt),
    entry = (await f.service.list()).entries[0],
    preview = await f.service.prepareRestore(entry);
  assert.equal(preview.beforeMasterPrompt.text, "LOCAL_NEWER_INSTRUCTIONS");
  const result = await f.service.restore(preview.token);
  assert.equal(
    Master.current(f.store.state.masterPrompt).text,
    "ACTIVE_TEAM_INSTRUCTIONS",
  );
  assert.equal(f.store.state.masterPrompt.versions.length, 4);
  assert.equal(result.lastRestore.masterPromptApplied, true);
  const folder = await f.service.restoredFolder();
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(folder, "before-master-prompt.json"))),
    previous,
  );
});
test("legacy format 1 restores resource settings without replacing current standing instructions", async (t) => {
  const f = fixture(t),
    data = f.prepare().snapshot.payload;
  delete data.masterPrompt;
  const legacy = P.create(data, { name: "Legacy setup" }),
    bytes = P.encode(legacy),
    sha = blobHash(bytes);
  assert.equal(legacy.schema, "inferint.setup-snapshot/1");
  f.blobs.set(sha, bytes);
  f.files.set(legacy.id, {
    name: legacy.id + ".json",
    path: PREFIX + "/" + legacy.id + ".json",
    type: "file",
    sha,
    size: bytes.length,
  });
  f.store.state.masterPrompt = Master.append(null, {
    text: "Keep current owner instructions",
  });
  const before = JSON.stringify(f.store.state.masterPrompt),
    preview = await f.service.prepareRestore(
      (await f.service.list()).entries[0],
    );
  const result = await f.service.restore(preview.token);
  assert.equal(result.lastRestore.masterPromptApplied, false);
  assert.equal(JSON.stringify(f.store.state.masterPrompt), before);
});
test("master prompt drift and failed persistence cannot partially commit a setup restore", async (t) => {
  const f = fixture(t);
  f.store.state.masterPrompt = Master.append(null, {
    text: "Backed up instructions",
  });
  await f.service.upload(f.prepare().token);
  const entry = (await f.service.list()).entries[0];
  let preview = await f.service.prepareRestore(entry);
  f.store.state.masterPrompt = Master.append(f.store.state.masterPrompt, {
    text: "Keep this local version",
  });
  await assert.rejects(
    f.service.restore(preview.token),
    /Standing instructions changed/,
  );
  preview = await f.service.prepareRestore(entry);
  const previous = structuredClone(f.store.state.masterPrompt);
  f.store.save = () => {
    throw Error("fixture disk full");
  };
  await assert.rejects(
    f.service.restore(preview.token),
    /settings were not applied/,
  );
  assert.deepEqual(f.store.state.masterPrompt, previous);
  assert.equal(f.service.status().lastRestore, null);
});
