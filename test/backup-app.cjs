"use strict";
// Real Electron main/preload/renderer flow. GitHub transport, credentials and
// native confirmation responses are fixtures; no actual repository is created.
const { app, dialog } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const http = require("node:http");
const { PREFIX, blobHash } = require("../src/backup/github-transport.cjs");
const snapshotFiles = new Map(),
  snapshotBlobs = new Map();
let uploads = 0;
const server = http.createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/v1/models")
    return res.end(JSON.stringify({ data: [{ id: "fixture" }] }));
  if (req.url === "/health") return res.end(JSON.stringify({ status: "ok" }));
  res.writeHead(404);
  res.end("{}");
});
const base = path.resolve(__dirname, ".."),
  root = process.env.INFERINT_BACKUP_APP_DIR;
if (!root || !path.isAbsolute(root) || fs.existsSync(root))
  throw Error("Choose a fresh absolute backup-app directory");
fs.mkdirSync(root, { recursive: true });
process.env.INFERINT_DATA_DIR = path.join(root, "data");
app.getAppPath = () => base;
const protocols = require("../src/native/protocols.cjs");
protocols.registerAppSchemes(require("electron").protocol);
protocols.registerAppSchemes = () => {};
const { GitHub } = require("../src/repositories/github.cjs");
const originalStatus = GitHub.prototype.status;
GitHub.prototype.status = function () {
  return { ...originalStatus.call(this), available: true };
};
GitHub.prototype.credential = async () => "fixture-backup-app-secret";
let nativeResponse = 0,
  posts = 0,
  publicSelection = false,
  nativeConfirmations = 0;
dialog.showMessageBox = async (_window, options) => {
  assert.ok(
    ["Private backup repository", "Private setup backup"].includes(
      options.title,
    ),
  );
  nativeConfirmations++;
  return { response: nativeResponse };
};
const actualFetch = global.fetch;
global.fetch = async (url, options) => {
  if (!String(url).startsWith("https://api.github.com/"))
    return actualFetch(url, options);
  if (String(url).endsWith("/user"))
    return new Response(JSON.stringify({ login: "fixture" }));
  const prefix =
    "https://api.github.com/repos/fixture/inferint-backup/contents/" + PREFIX;
  if (options.method === "PUT") {
    uploads++;
    const body = JSON.parse(options.body);
    assert.equal(body.sha, undefined);
    const bytes = Buffer.from(body.content, "base64"),
      snapshot = JSON.parse(bytes.toString()),
      sha = blobHash(bytes);
    snapshotFiles.set(snapshot.id, {
      name: snapshot.id + ".json",
      path: PREFIX + "/" + snapshot.id + ".json",
      size: bytes.length,
      type: "file",
      sha,
    });
    snapshotBlobs.set(sha, bytes);
    return new Response(JSON.stringify({ content: { sha } }), { status: 201 });
  }
  if (String(url) === prefix)
    return new Response(JSON.stringify([...snapshotFiles.values()]));
  if (String(url).startsWith(prefix + "/"))
    return new Response(
      JSON.stringify(
        snapshotFiles.get(String(url).slice(prefix.length + 1, -5)),
      ),
    );
  if (String(url).includes("/git/blobs/")) {
    const sha = String(url).split("/").at(-1),
      bytes = snapshotBlobs.get(sha);
    return new Response(
      JSON.stringify({
        sha,
        size: bytes.length,
        encoding: "base64",
        content: bytes.toString("base64"),
      }),
    );
  }
  if (options.method === "POST") {
    const body = JSON.parse(options.body);
    assert.equal(body.private, true);
    assert.equal(body.name, "inferint-backup");
    posts++;
  }
  return new Response(
    JSON.stringify({
      id: 123,
      full_name: "fixture/inferint-backup",
      private: !publicSelection,
      visibility: publicSelection ? "public" : "private",
      permissions: { push: true },
    }),
  );
};
const wait = async (fn, label) => {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw Error("Backup UI timed out: " + label);
};
const fail = (error) => {
  fs.writeFileSync(path.join(root, "error.txt"), error.stack);
  app.exit(1);
};
process.on("unhandledRejection", fail);
process.on("uncaughtException", fail);
app
  .whenReady()
  .then(async () => {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { Store } = require("../src/core.cjs"),
      store = new Store(process.env.INFERINT_DATA_DIR);
    store.state.advancedMode = true;
    store.state.connections = [
      {
        id: "fixture",
        base: "http://127.0.0.1:" + server.address().port,
        kind: "generic",
        models: [{ id: "fixture" }],
      },
    ];
    store.state.githubConnection = { login: "fixture" };
    store.save();
    let selected = false;
    app.on("browser-window-created", (_event, win) => {
      if (selected) return;
      selected = true;
      win.webContents.setBackgroundThrottling(false);
      win.webContents.once("did-finish-load", async () => {
        try {
          const js = (code) => win.webContents.executeJavaScript(code);
          const call = (name, payload) =>
            js(
              "window.inferint.call(" +
                JSON.stringify(name) +
                "," +
                JSON.stringify(payload) +
                ")",
            );
          await wait(
            () => js('!!window.InferintBackup && typeof state !== "undefined"'),
            "renderer ready",
          );
          const found = await call("discover", { port: server.address().port });
          assert.equal(found.candidates.length, 1);
          await js("showDiscoveryResults(" + JSON.stringify(found) + ")");
          await js(
            'document.querySelector("#discovery-results button").click()',
          );
          await wait(
            () =>
              js(
                'document.body.dataset.onboarding === "false" && document.getElementById("backup-repository-prompt").getBoundingClientRect().height > 0',
              ),
            "visible first setup offer",
          );
          assert.equal(posts, 0);
          await js(
            '[...document.querySelectorAll("#backup-repository-prompt button")].find(b=>b.textContent==="Not now").click()',
          );
          await wait(
            async () => !(await call("backup-destination-status")).shouldPrompt,
            "persist Not now",
          );
          assert.equal(
            await js(
              'document.getElementById("backup-repository-prompt").hidden',
            ),
            true,
          );
          await js(
            'document.querySelector(".backup-repository-controls button").click()',
          );
          await wait(
            () =>
              js('!!document.getElementById("backup-repository-dialog")?.open'),
            "manual reopen",
          );
          await js(
            'document.getElementById("backup-repository-review").click()',
          );
          await wait(
            () => nativeConfirmations === 1,
            "cancelled native confirmation",
          );
          assert.equal(posts, 0);
          assert.equal(
            (await call("backup-destination-status")).destination,
            null,
          );
          await wait(
            () =>
              js(
                '!document.getElementById("backup-repository-review").disabled',
              ),
            "cancel finished",
          );
          nativeResponse = 1;
          publicSelection = true;
          await js(
            'const d=document.getElementById("backup-repository-dialog");d.querySelector("select").value="existing";d.querySelector("select").dispatchEvent(new Event("change"));d.querySelector("input[placeholder]").value="fixture/inferint-backup";document.getElementById("backup-repository-review").click()',
          );
          await wait(
            () =>
              js(
                'document.querySelector("#backup-repository-dialog [role=alert]").textContent.includes("private GitHub repository")',
              ),
            "reject public destination",
          );
          assert.equal(
            (await call("backup-destination-status")).destination,
            null,
          );
          publicSelection = false;
          await js(
            'document.getElementById("backup-repository-dialog").querySelector("select").value="create";document.getElementById("backup-repository-dialog").querySelector("select").dispatchEvent(new Event("change"));document.getElementById("backup-repository-review").click()',
          );
          await wait(
            async () =>
              (await call("backup-destination-status")).destination
                ?.fullName === "fixture/inferint-backup",
            "confirmed private creation",
          );
          assert.equal(posts, 1);
          await wait(
            () =>
              js(
                'document.getElementById("backup-repository-dialog").textContent.includes("No backup has been uploaded yet")',
              ),
            "honest backup status",
          );
          const status = await call("backup-destination-status");
          assert.equal(status.backupStatus, "not-created");
          await wait(
            () =>
              js(
                '!document.getElementById("backup-repository-review").disabled',
              ),
            "setup finished",
          );
          await js(
            'document.getElementById("backup-repository-review").click()',
          );
          await wait(
            () => nativeConfirmations === 4,
            "repeat review uses existing destination",
          );
          await wait(
            () =>
              js(
                '!document.getElementById("backup-repository-review").disabled',
              ),
            "existing review finished",
          );
          assert.equal(
            posts,
            1,
            "A completed setup retried repository creation",
          );
          const setMaster = async (text) => {
            const current = await call("master-prompt-status");
            const preview = await call("master-prompt-prepare", {
              expectedRevision: current.revision,
              text,
            });
            return call("master-prompt-apply", { token: preview.token });
          };
          await setMaster("BACKED_UP_OWNER_INSTRUCTIONS");
          await js('document.getElementById("backup-new-review").click()');
          await wait(
            () => js('!!document.getElementById("backup-reviewed-action")'),
            "full setup preview",
          );
          assert.equal(uploads, 0);
          assert.ok(
            await js(
              'document.querySelector("#backup-snapshots textarea").value.includes("inferint.setup-snapshot/2")',
            ),
          );
          await js(
            "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))",
          );
          fs.writeFileSync(
            path.join(root, "backup-preview.png"),
            (await win.webContents.capturePage()).toPNG(),
          );
          nativeResponse = 0;
          await js('document.getElementById("backup-reviewed-action").click()');
          await wait(() => nativeConfirmations === 5, "cancel upload");
          await wait(
            () =>
              js('!document.getElementById("backup-reviewed-action").disabled'),
            "cancel upload finished",
          );
          assert.equal(uploads, 0);
          nativeResponse = 1;
          await js('document.getElementById("backup-reviewed-action").click()');
          await wait(
            () =>
              js(
                'document.getElementById("backup-snapshots").textContent.includes("exact reviewed bytes were verified")',
              ),
            "verified upload",
          );
          assert.equal(uploads, 1);
          assert.equal(
            (await call("backup-destination-status")).backupStatus,
            "verified",
          );
          const originalPolicy = await call("resource-policy");
          await setMaster("LOCAL_NEWER_OWNER_INSTRUCTIONS");
          await call("resource-policy", {
            policy: { ...originalPolicy, reserveFraction: 0.35 },
          });
          await js('document.getElementById("backup-list-refresh").click()');
          await wait(
            () =>
              js(
                '!![...document.querySelectorAll("#backup-snapshots button")].find(b=>b.textContent==="Review restore")',
              ),
            "saved snapshot list",
          );
          await js(
            '[...document.querySelectorAll("#backup-snapshots button")].find(b=>b.textContent==="Review restore").click()',
          );
          await wait(
            () =>
              js(
                'document.getElementById("backup-reviewed-action")?.textContent==="Restore reviewed setup…"',
              ),
            "restore policy and files review",
          );
          assert.ok(
            await js(
              'document.querySelector("#backup-snapshots textarea").value.includes("0.35")',
            ),
          );
          nativeResponse = 0;
          await js('document.getElementById("backup-reviewed-action").click()');
          await wait(() => nativeConfirmations === 7, "cancel restore");
          await wait(
            () =>
              js('!document.getElementById("backup-reviewed-action").disabled'),
            "cancel restore finished",
          );
          assert.equal((await call("resource-policy")).reserveFraction, 0.35);
          assert.equal(
            (await call("master-prompt-status")).text,
            "LOCAL_NEWER_OWNER_INSTRUCTIONS",
          );
          nativeResponse = 1;
          await js('document.getElementById("backup-reviewed-action").click()');
          await wait(
            () =>
              js(
                'document.getElementById("backup-snapshots").textContent.includes("Reviewed settings restored")',
              ),
            "completed restore",
          );
          assert.equal(
            (await call("resource-policy")).reserveFraction,
            originalPolicy.reserveFraction,
          );
          const durable = new Store(process.env.INFERINT_DATA_DIR);
          assert.equal(
            durable.state.backupSnapshots.lastBackup.id,
            [...snapshotFiles.keys()][0],
          );
          assert.equal(
            durable.state.backupSnapshots.lastRestore.connectionsForReview,
            1,
          );
          assert.equal(durable.state.connections.length, 1);
          assert.equal(
            durable.state.masterPrompt.versions.at(-1).text,
            "BACKED_UP_OWNER_INSTRUCTIONS",
          );
          assert.equal(durable.state.masterPrompt.versions.length, 3);
          assert.equal(
            durable.state.backupSnapshots.lastRestore.masterPromptApplied,
            true,
          );
          assert.equal(uploads, 1);
          assert.equal(posts, 1);
          await js(
            "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))",
          );
          const body = fs.readFileSync(
            path.join(process.env.INFERINT_DATA_DIR, "state.json"),
            "utf8",
          );
          assert.equal(body.includes("fixture-backup-app-secret"), false);
          const bounds = await js(
            '(()=>{const b=document.querySelector(".backup-repository-controls button").getBoundingClientRect(),s=document.querySelector(".sidebar").getBoundingClientRect();return {right:b.right,sidebarRight:s.right,top:b.top,bottom:b.bottom,height:b.height,viewport:innerHeight};})()',
          );
          assert.ok(
            bounds.right <= bounds.sidebarRight,
            "Backup button overflows sidebar",
          );
          assert.ok(
            bounds.top >= 0 &&
              bounds.bottom <= bounds.viewport &&
              bounds.height > 0,
            "Backup button is outside the visible sidebar",
          );
          fs.writeFileSync(
            path.join(root, "backup-dialog.png"),
            (await win.webContents.capturePage()).toPNG(),
          );
          fs.writeFileSync(
            path.join(root, "result.json"),
            JSON.stringify(
              {
                passed: true,
                actualMainPreloadRenderer: true,
                firstRunOffer: true,
                laterPersisted: true,
                manualReopen: true,
                nativeCancelPreventedCreation: true,
                publicRepositoryRejected: true,
                privateCreatedAndVerified: true,
                noBackupClaimed: true,
                uploadCancelPreventedWrite: true,
                uploadedBytesVerified: true,
                savedSnapshotListed: true,
                restoreCancelledWithoutChanges: true,
                resourcePolicyRestored: true,
                masterPromptRestoredAsNewVersion: true,
                referencesSavedForReview: true,
                durableBackupAndRestoreMetadata: true,
                actualUploads: 0,
                credentialNotPersisted: true,
                githubTransportSimulated: true,
                nativeConfirmationResponseSimulated: true,
                actualRepositoriesCreated: 0,
              },
              null,
              2,
            ),
          );
          server.close();
          app.quit();
        } catch (error) {
          fail(error);
        }
      });
    });
    process.argv.push("--web-ui-test");
    require("../src/main.cjs");
  })
  .catch(fail);
setTimeout(
  () => fail(Error("Backup app qualification timed out")),
  60000,
).unref();
