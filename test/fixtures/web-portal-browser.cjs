"use strict";
const { BrowserWindow, session } = require("electron"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  net = require("node:net"),
  fs = require("node:fs"),
  path = require("node:path");
module.exports = async function ({ availability, chat, root, wait }) {
  const listener = net.createServer();
  await new Promise((r) => listener.listen(0, "127.0.0.1", r));
  const port = listener.address().port;
  await new Promise((r) => listener.close(r));
  const origin = "https://web-fixture.example.ts.net:8443",
    password = "source app web test passphrase";
  await availability.portal.enable(
    await availability.portal.prepare({
      password,
      origin,
      port,
      access: "full-chat",
    }),
  );
  const partition = "web-portal-" + crypto.randomUUID();
  session
    .fromPartition(partition)
    .webRequest.onBeforeSendHeaders(
      { urls: ["http://127.0.0.1:" + port + "/*"] },
      (details, callback) =>
        callback({
          requestHeaders: {
            ...details.requestHeaders,
            Host: new URL(origin).host,
            Origin: origin,
          },
        }),
    );
  const browser = new BrowserWindow({
    show: false,
    width: 1000,
    height: 850,
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  browser.webContents.setBackgroundThrottling(false);
  const errors = [];
  browser.webContents.on("console-message", (_event, details) => {
    if (details.level === "error") errors.push(details.message);
  });
  const js = (code) => browser.webContents.executeJavaScript(code, true);
  await browser.loadURL("http://127.0.0.1:" + port + "/");
  await js(
    `document.getElementById('password').value=${JSON.stringify(password)};document.getElementById('login').requestSubmit()`,
  );
  await wait(() =>
    js(
      "!!window.inferint?.remote&&typeof setView==='function'&&document.body.dataset.onboarding==='false'",
    ),
  );
  await js(`chatId=${JSON.stringify(chat.id)};setView('web')`);
  await wait(() =>
    js(
      "!![...document.querySelectorAll('#web-research-panel button')].find(b=>b.textContent==='Help from this device')",
    ),
  );
  await js(
    "[...document.querySelectorAll('#web-research-panel button')].find(b=>b.textContent==='Help from this device').click()",
  );
  await wait(() =>
    js("!!document.querySelector('dialog.web-assistance textarea')"),
  );
  assert.equal(
    await js("document.querySelector('dialog.web-assistance a').href"),
    "https://fixture.example.org/protected",
  );
  // Challenge text is rejected without resuming or losing the waiting request.
  await js(
    "document.querySelector('dialog.web-assistance textarea').value='Verify you are human. Checking your browser. Please complete the CAPTCHA.';[...document.querySelectorAll('dialog.web-assistance button')].find(b=>b.textContent==='Share and continue research').click()",
  );
  await wait(() =>
    js(
      "!document.querySelector('dialog.web-assistance button.primary').disabled",
    ),
  );
  assert.equal(
    await js("!!document.querySelector('dialog.web-assistance')"),
    true,
  );
  browser.setContentSize(390,844);
  await wait(()=>js('innerWidth===390'));
  await js("document.querySelector('dialog.web-assistance button.primary').scrollIntoView({block:'center'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  assert.equal(await js("(()=>{const d=document.querySelector('dialog.web-assistance').getBoundingClientRect(),b=document.querySelector('dialog.web-assistance button.primary').getBoundingClientRect();return d.left>=0&&d.right<=innerWidth+1&&b.top>=0&&b.bottom<=innerHeight})()"),true);
  fs.writeFileSync(path.join(root,'portal-web-mobile.png'),(await browser.webContents.capturePage()).toPNG());
  await js(
    "document.querySelector('dialog.web-assistance textarea').value='AUTHORIZED_SHARED_EVIDENCE: the user completed the page on a different device. '.repeat(30);document.querySelector('dialog.web-assistance input[type=checkbox]').checked=true;document.querySelector('dialog.web-assistance button.primary').click()",
  );
  await wait(() => js("!document.querySelector('dialog.web-assistance')"));
  fs.writeFileSync(
    path.join(root, "portal-web-resumed.png"),
    (await browser.webContents.capturePage()).toPNG(),
  );
  assert.deepEqual(errors, []);
  browser.destroy();
  return {
    authenticatedPortal: true,
    remoteChallengeTextRejected: true,
    remoteTextShared: true,
    mobileAssistanceControlsReachable: true,
  };
};
