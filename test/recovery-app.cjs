'use strict';
const { app, safeStorage, dialog } = require('electron'),
  fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http'),
  crypto = require('node:crypto'),
  assert = require('node:assert/strict');
const protocols = require('../src/native/protocols.cjs');
protocols.registerAppSchemes(require('electron').protocol);
protocols.registerAppSchemes = () => {};
// Exercise real setup/Tray behavior, while the independent native fixture owns
// actual monitor spawning. This app test must never relaunch the test harness.
let monitorLaunchRequests = 0;
require('../src/lifecycle/service.cjs').LifecycleService.prototype.startMonitor =
  function () {
    if (this.policy()?.enabled && !this.policy().paused)
      monitorLaunchRequests++;
  };
const root = process.env.INFERINT_RECOVERY_APP_DIR,
  base = path.resolve(__dirname, '..');
// Electron was started with this fixture file; normal `electron .` supplies the
// project directory. Keep the application-path contract identical to that launch.
app.getAppPath = () => base;
if (!root || fs.existsSync(root))
  throw Error('Choose a fresh recovery-app profile');
fs.mkdirSync(root, { recursive: true });
process.env.INFERINT_DATA_DIR = path.join(root, 'data');
let requests = 0,
  mainWindow = false,
  step = 'startup';
const fail = (e) => {
  fs.writeFileSync(
    path.join(root, 'error.txt'),
    step + '\n' + (e.stack || String(e)),
  );
  app.exit(1);
};
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
const server = http.createServer((req, res) => {
  if (req.url === '/v1/models')
    return res.end(JSON.stringify({ data: [{ id: 'fixture' }] }));
  if (req.url !== '/v1/chat/completions') {
    res.writeHead(404);
    return res.end('{}');
  }
  requests++;
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.end(
    'data: ' +
      JSON.stringify({
        choices: [
          { delta: { content: 'RECOVERY_CONFIRMED' }, finish_reason: 'stop' },
        ],
        usage: { prompt_tokens_details: { cached_tokens: 0 } },
      }) +
      '\n\ndata: [DONE]\n\n',
  );
});
const wait = async (fn) => {
  for (let i = 0; i < 400; i++) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw Error('Recovery app condition timed out');
};
app
  .whenReady()
  .then(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { Store } = require('../src/core.cjs'),
      store = new Store(process.env.INFERINT_DATA_DIR, {
        recoverWriting: false,
      }),
      chat = store.newChat('fixture', 'fixture');
    store.state.advancedMode = true;
    store.state.connections = [
      {
        id: 'fixture',
        base: 'http://127.0.0.1:' + server.address().port,
        kind: 'generic',
        models: [{ id: 'fixture' }],
        context: 100000,
      },
    ];
    chat.messages = [
      {
        id: crypto.randomUUID(),
        role: 'user',
        content: 'Original saved request',
        status: 'complete',
      },
      {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'saved-tool',
            type: 'function',
            function: { name: 'fixture_read', arguments: '{}' },
          },
        ],
        status: 'complete',
      },
      {
        id: crypto.randomUUID(),
        role: 'tool',
        tool_call_id: 'saved-tool',
        content: 'Previously saved result',
        status: 'complete',
      },
    ];
    chat.summary = 'Saved context summary';
    store.save();
    const runtimeRoot = path.join(store.root, 'runtime'),
      key = require('../src/runtime/vault.cjs').assetKey(
        runtimeRoot,
        safeStorage,
      ),
      { RuntimeStore } = require('../src/runtime/store.cjs'),
      native = new RuntimeStore({ root: runtimeRoot, assetKey: key }),
      config = {
        mode: 'chat',
        text: 'Original saved request',
        trackTask: false,
        action: 'send',
        connectionId: 'fixture',
        model: 'fixture',
      };
    const meta = native.executions.acquire({
        chat,
        config,
        expectedRevision: 0,
      }),
      value = native.executions.read(chat.id).value;
    value.chat.messages.push({
      id: crypto.randomUUID(),
      role: 'assistant',
      content: 'Protected partial answer',
      status: 'writing',
    });
    native.executions.write(
      chat.id,
      meta.epoch,
      meta.revision,
      value,
      'running',
    );
    let feature = native.status().features.find((f) => f.id === 'web');
    native.configure({
      feature: 'web',
      provider: 'web.public',
      enabled: true,
      expectedRevision: feature.revision,
    });
    const route = {
        actorId: 'local-owner',
        audienceId: 'private',
        routeId: 'conversation',
        chatId: chat.id,
      },
      put = (name, effect) =>
        native.queue.put({
          sourceKey: name,
          feature: 'web',
          provider: 'web.public',
          revision: native.revision('web'),
          effect,
          request: { name, args: {} },
          route,
        }),
      unknown = put('fixture_effect', 'send'),
      reply = put('fixture_reply', 'read');
    native.queue.claim({
      id: unknown.id,
      route,
      revision: native.revision('web'),
    });
    const effectFile = path.join(root, 'external-effect.txt');
    fs.writeFileSync(effectFile, 'EXECUTED_ONCE');
    const claim = native.queue.claim({
        id: reply.id,
        route,
        revision: native.revision('web'),
      }),
      out = native.queue.result({
        id: reply.id,
        route,
        token: claim.token,
        result: { kind: 'inline', value: { text: 'Undelivered saved reply' } },
        format: 'json',
      });
    native.queue.take({ jobId: reply.id, route, claim: true });
    native.close();
    dialog.showMessageBox = async () => ({ response: 1 });
    app.on('browser-window-created', (_e, win) => {
      if (mainWindow) return;
      mainWindow = true;
      win.webContents.setBackgroundThrottling(false);
      win.webContents.once('did-finish-load', async () => {
        try {
          const js = async (s) => {
              try {
                return await win.webContents.executeJavaScript(s);
              } catch (e) {
                throw Error(
                  'Renderer expression failed: ' +
                    s.slice(0, 350) +
                    '\n' +
                    e.message,
                );
              }
            },
            call = (name, p) =>
              js(
                'window.inferint.call(' +
                  JSON.stringify(name) +
                  ',' +
                  JSON.stringify(p) +
                  ')',
              );
          let state = await wait(() => call('bootstrap'));
          await js(
            'chatId=' +
              JSON.stringify(chat.id) +
              ';connectionId="fixture";render();setView("chat");',
          );
          state = await call('bootstrap');
          let report = state.recoveryReports[chat.id];
          assert.equal(report.source, 'runtime_checkpoint');
          assert.equal(report.context.state, 'rebuild_pending');
          assert.equal(report.interrupted.replies, 1);
          assert.equal(report.restored.toolResults, 1);
          assert.equal(
            report.blockers.filter((b) =>
              ['capability', 'delivery'].includes(b.kind),
            ).length,
            2,
          );
          assert.equal(requests, 0);
          assert.equal(
            await js('document.getElementById("send").disabled'),
            true,
          );
          await assert.rejects(
            call('send', { id: chat.id, text: 'Hello again', mode: 'chat' }),
            /Recovery review/,
          );
          assert.equal(requests, 0);
          await js(
            'document.querySelector("#conversation-recovery button").click();',
          );
          await wait(() =>
            js('!!document.querySelector(".recovery-dialog h3")'),
          );
          const text = await js(
            'document.querySelector(".recovery-dialog").textContent',
          );
          assert.match(text, /Restored/);
          assert.match(text, /Context and cache/);
          assert.match(text, /Interrupted/);
          assert.equal(await js('document.querySelector(".recovery-dialog").open'),true);
          await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
          fs.writeFileSync(
            path.join(root, 'recovery-review.png'),
            (await win.webContents.capturePage()).toPNG(),
          );
          await js(
            '[...document.querySelectorAll(".recovery-dialog button")].find(b=>b.textContent==="Review capability outcome").click();',
          );
          await wait(() =>
            js('document.getElementById("view-extensions").hidden===false'),
          );
          await js(
            '(()=>{const row=[...document.querySelectorAll("#capability-controls article")].find(n=>n.textContent.includes("outcome_unknown"));row.querySelector("select").value="completed";row.querySelector("textarea").value="Inspected the external effect file: EXECUTED_ONCE is present. No retry is needed.";row.querySelector("button").click();})();',
          );
          await wait(async () => {
            state = await call('bootstrap');
            return !state.recoveryReports[chat.id].blockers.some(
              (b) => b.kind === 'capability',
            );
          });
          assert.equal(requests, 0);
          assert.equal(state.recoveryReports[chat.id].canContinue, false);
          await js(
            'setView("chat");document.querySelector("#conversation-recovery button").click();',
          );
          await wait(() =>
            js('!!document.querySelector(".recovery-dialog textarea")'),
          );
          const old = state.recoveryReports[chat.id].blockers.find(
            (b) => b.kind === 'delivery',
          );
          await js(
            'document.querySelector(".recovery-dialog textarea").value="Compared saved conversation and external effects. Discard this undelivered reply without retrying.";[...document.querySelectorAll(".recovery-dialog button")].find(b=>b.textContent==="Discard reviewed saved reply").click();',
          );
          await wait(async () => {
            state = await call('bootstrap');
            return state.recoveryReports[chat.id].canContinue;
          });
          assert.equal(requests, 0);
          await assert.rejects(
            call('recovery-discard-reply', {
              chatId: chat.id,
              id: out.id,
              expectedUpdated: old.updated,
              note: 'Already reviewed; this second request must not change anything.',
            }),
            /changed/,
          );
          // An explicit setup request opens the native-backed form without asking a model.
          await js(
            "document.getElementById('input').value='Set up Inferint as a service';document.getElementById('prompt-mode').value='auto';document.getElementById('composer').requestSubmit();true;",
          );
          await wait(() => js("!!document.querySelector('.lifecycle-dialog')"));
          assert.match(
            await js("document.querySelector('.lifecycle-dialog').textContent"),
            /after Windows sign-in/,
          );
          await js(
            "document.querySelector('.lifecycle-dialog input[type=checkbox]').click();[...document.querySelectorAll('.lifecycle-dialog button')].find(b=>b.textContent==='Review startup settings').click();true;",
          );
          await wait(() =>
            js("!document.querySelector('.lifecycle-dialog pre').hidden"),
          );
          assert.equal(requests, 0);
          assert.equal(await js('document.querySelector(".lifecycle-dialog").open'),true);
          await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
          fs.writeFileSync(
            path.join(root, 'startup-setup.png'),
            (await win.webContents.capturePage()).toPNG(),
          );
          await js(
            "[...document.querySelectorAll('.lifecycle-dialog button')].find(b=>b.textContent==='Apply reviewed startup settings').click();true;",
          );
          await wait(async () => {
            state = await call('bootstrap');
            return state.lifecycle.enabled;
          });
          assert.ok(monitorLaunchRequests >= 1);
          assert.equal(state.lifecycle.startAtLogin, false);
          win.emit('query-session-end');
          assert.ok(
            JSON.parse(
              fs.readFileSync(
                path.join(root, 'data/lifecycle/config.json'),
                'utf8',
              ),
            ).sessionEndingToken,
          );
          win.close();
          assert.equal(win.isDestroyed(), false);
          assert.equal(win.isVisible(), false);
          await call('lifecycle-pause');
          assert.equal((await call('lifecycle-status')).paused, true);
          await call('lifecycle-resume');
          assert.ok(monitorLaunchRequests >= 2);
          const disabled = await call('lifecycle-prepare', {
            enabled: false,
            startAtLogin: false,
          });
          await call('lifecycle-apply', { token: disabled.token });
          assert.equal((await call('lifecycle-status')).enabled, false);
          await js(
            "[...document.querySelectorAll('.lifecycle-dialog button')].find(b=>b.textContent==='Close').click();true;",
          );
          await call('send', {
            id: chat.id,
            text: 'Hello again',
            mode: 'chat',
          });
          await wait(async () => {
            state = await call('bootstrap');
            return (
              !state.busyChatIds.includes(chat.id) &&
              state.chats.find((c) => c.id === chat.id).messages.at(-1)
                ?.status === 'complete'
            );
          });
          assert.equal(requests, 1);
          assert.equal(state.recoveryReports[chat.id].context.state, 'rebuilt');
          assert.equal(fs.readFileSync(effectFile, 'utf8'), 'EXECUTED_ONCE');
          assert.ok(
            state.chats
              .find((c) => c.id === chat.id)
              .messages.some(
                (m) =>
                  m.content === 'Protected partial answer' &&
                  m.status === 'interrupted',
              ),
          );
          fs.writeFileSync(
            path.join(root, 'result.json'),
            JSON.stringify(
              {
                passed: true,
                actualMainPreloadRenderer: true,
                actualProtectedRuntimeCheckpoint: true,
                interruptedReplyRetained: true,
                restoredRebuiltInterruptedVisible: true,
                sendBlockedUntilBothReviews: true,
                unknownEffectReconciled: true,
                uncertainDeliveryDiscardedWithoutReplay: true,
                staleReviewRejected: true,
                promptSetupOpenedWithoutInference: true,
                realStartupReviewAndTray: true,
                closeKeptAppAlive: true,
                pauseResumeAndDisable: true,
                monitorSpawningMockedInUiFixture: true,
                modelRequestsBeforeReview: 0,
                modelRequestsAfterExplicitContinue: requests,
                externalEffectUnchanged: true,
                modelSimulated: true,
              },
              null,
              2,
            ),
          );
          app.quit();
          server.close();
        } catch (e) {
          fail(e);
        }
      });
    });
    process.argv.push('--web-ui-test');
    require('../src/main.cjs');
  })
  .catch(fail);
setTimeout(() => fail(Error('Recovery app timed out')), 60000).unref();
