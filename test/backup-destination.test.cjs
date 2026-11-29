"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { Store } = require("../src/core.cjs");
const { GitHub } = require("../src/repositories/github.cjs");
const { BackupDestination } = require("../src/backup/destination.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "inferint-backup-destination-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root),
    requests = [];
  store.state.githubConnection = { login: "octocat" };
  store.save();
  let clock = 1000;
  let repository = {
    id: 123,
    full_name: "octocat/inferint-backup",
    private: true,
    visibility: "private",
    permissions: { push: true },
  };
  const github = new GitHub({
    store,
    git: "/fixture/git",
    credentialHelper: "/fixture/gcm",
    run: async () => ({
      code: 0,
      stdout: Buffer.from("password=fixture-backup-secret\n"),
      stderr: Buffer.alloc(0),
    }),
    fetcher: async (url, options) => {
      requests.push({ url, options });
      return {
        ok: true,
        status: options.method === "POST" ? 201 : 200,
        text: async () =>
          JSON.stringify(
            url.endsWith("/user") ? { login: "octocat" } : repository,
          ),
      };
    },
  });
  const service = new BackupDestination({ store, github, now: () => clock });
  return {
    store,
    github,
    service,
    requests,
    repo: (value) => (repository = { ...repository, ...value }),
    expire: () => (clock += 300001),
  };
}
test("backup setup is offered without network traffic and Not now persists without granting an upload", (t) => {
  const f = fixture(t);
  assert.equal(f.service.status().shouldPrompt, true);
  assert.equal(f.service.status().backupStatus, "not-created");
  f.service.defer();
  assert.equal(
    new BackupDestination({
      store: new Store(f.store.root),
      github: f.github,
    }).status().shouldPrompt,
    false,
  );
  assert.equal(f.requests.length, 0);
});
test("preparing repository creation has no side effect; apply forces private and verifies a fresh API read", async (t) => {
  const f = fixture(t),
    preview = f.service.prepare({
      mode: "create",
      name: "inferint-backup",
      private: false,
    });
  assert.equal(f.requests.length, 0);
  const result = await f.service.apply(preview.token);
  const post = f.requests.find((r) => r.options.method === "POST");
  assert.deepEqual(JSON.parse(post.options.body), {
    name: "inferint-backup",
    private: true,
    auto_init: true,
    description: "Private Inferint backup repository",
  });
  assert.ok(f.requests.at(-1).url.endsWith("/repos/octocat/inferint-backup"));
  assert.equal(result.destination.private, true);
  assert.equal(result.backupStatus, "not-created");
  assert.equal(result.shouldPrompt, false);
  assert.equal(
    fs.readFileSync(f.store.file, "utf8").includes("fixture-backup-secret"),
    false,
  );
  assert.equal(JSON.stringify(result).includes("fixture-backup-secret"), false);
  await assert.rejects(f.service.apply(preview.token), /expired/);
});
test("public/internal/archived/read-only or mismatched existing repositories cannot become backup destinations", async (t) => {
  const f = fixture(t);
  for (const patch of [
    { private: false },
    { visibility: "internal" },
    { archived: true },
    { disabled: true },
    { permissions: { push: false } },
    { id: 0 },
    { full_name: "octocat/another" },
  ]) {
    f.repo({
      id: 123,
      full_name: "octocat/inferint-backup",
      private: true,
      visibility: "private",
      archived: false,
      disabled: false,
      permissions: { push: true },
      ...patch,
    });
    const p = f.service.prepare({
      mode: "existing",
      fullName: "octocat/inferint-backup",
    });
    await assert.rejects(f.service.apply(p.token));
    assert.equal(f.service.status().destination, null);
    assert.equal(f.service.active, false);
  }
  assert.equal(
    f.requests.some((r) => r.options.method === "POST"),
    false,
  );
});
test("expired, account-switched and locally changed previews never create a repository", async (t) => {
  const f = fixture(t);
  let p = f.service.prepare({ mode: "create", name: "inferint-backup" });
  f.expire();
  await assert.rejects(f.service.apply(p.token), /expired/);
  p = f.service.prepare({ mode: "create", name: "inferint-backup" });
  f.github.epoch++;
  await assert.rejects(f.service.apply(p.token), /changed/);
  p = f.service.prepare({ mode: "create", name: "inferint-backup" });
  f.service.defer();
  await assert.rejects(f.service.apply(p.token), /expired/);
  assert.equal(f.requests.length, 0);
});
test("only private repository creation is an allowed GitHub mutation", async (t) => {
  const f = fixture(t);
  for (const [route, options] of [
    [
      "/user/repos",
      { method: "POST", body: { name: "x", private: false, auto_init: true } },
    ],
    ["/repos/octocat/x", { method: "PATCH", body: { private: true } }],
    ["/repos/octocat/x", { method: "DELETE" }],
    ["/user/repos/../../x", { method: "GET" }],
  ])
    await assert.rejects(
      f.github.request(route, "fixture", options),
      /Unsupported/,
    );
  assert.equal(f.requests.length, 0);
});
test("ambiguous creation is never retried or saved as a successful backup", async (t) => {
  const f = fixture(t);
  await f.github.auth();
  f.github.fetcher = async (_url, options) => {
    f.requests.push({ options });
    throw Error("fixture transport failure");
  };
  const p = f.service.prepare({ mode: "create", name: "inferint-backup" });
  await assert.rejects(f.service.apply(p.token), /could not be confirmed/);
  assert.equal(f.requests.filter((r) => r.options.method === "POST").length, 1);
  assert.equal(f.service.status().destination, null);
});
test("a late repository response cannot cross a GitHub disconnect", async (t) => {
  const f = fixture(t);
  await f.github.auth();
  let release;
  f.github.fetcher = async () => {
    await new Promise((resolve) => (release = resolve));
    return {
      ok: true,
      text: async () =>
        JSON.stringify({
          id: 123,
          full_name: "octocat/inferint-backup",
          private: true,
          permissions: { push: true },
        }),
    };
  };
  const p = f.service.prepare({
      mode: "existing",
      fullName: "octocat/inferint-backup",
    }),
    pending = f.service.apply(p.token);
  await new Promise((resolve) => setImmediate(resolve));
  f.github.disconnect();
  release();
  await assert.rejects(pending, /connection changed/);
  assert.equal(f.service.status().destination, null);
});
test("cancelled native confirmation makes no request; explicit confirmation completes the setup", async (t) => {
  const f = fixture(t),
    handlers = new Map();
  let response = 0;
  const service = require("../src/backup/desktop.cjs").register({
    store: f.store,
    github: f.github,
    handle: (name, callback) => handlers.set(name, callback),
    dialog: { showMessageBox: async () => ({ response }) },
    window: () => null,
    emit() {},
  });
  const p = service.prepare({ mode: "create", name: "inferint-backup" });
  assert.equal(
    (await handlers.get("backup-destination-apply")({ token: p.token }))
      .cancelled,
    true,
  );
  assert.equal(f.requests.length, 0);
  response = 1;
  assert.equal(
    (await handlers.get("backup-destination-apply")({ token: p.token }))
      .destination.fullName,
    "octocat/inferint-backup",
  );
});
test("local persistence failure keeps the old destination and does not claim data protection", async (t) => {
  const f = fixture(t),
    p = f.service.prepare({
      mode: "existing",
      fullName: "octocat/inferint-backup",
    });
  f.store.save = () => {
    throw Error("fixture disk failure");
  };
  await assert.rejects(f.service.apply(p.token), /disk failure/);
  assert.equal(f.store.state.backupDestination, undefined);
  assert.equal(f.service.status().backupStatus, "not-created");
});
