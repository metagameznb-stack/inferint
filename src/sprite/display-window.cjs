"use strict";
// The detached display receives images and named animation states only. It has
// no general harness bridge, file chooser, navigation or model-control access.
const path = require("node:path"),
  { pathToFileURL } = require("node:url");
function createDisplayWindow({
  BrowserWindow,
  ipcMain,
  service,
  onError = () => {},
}) {
  let display = null,
    closing = false,
    resizeTimer = null;
  const file = path.join(__dirname, "../renderer/sprite-window.html"),
    url = pathToFileURL(file).href;
  const send = (value) => {
    if (display && !display.isDestroyed())
      display.webContents.send("avatar-display", value);
  };
  const data = () => ({
    settings: service().config,
    active: service().active(),
  });
  function trusted(event) {
    if (event.sender !== display?.webContents || event.senderFrame?.url !== url)
      throw Error("Untrusted avatar display");
  }
  ipcMain.handle("avatar-display-read", (event) => {
    trusted(event);
    return data();
  });
  function sync() {
    if (closing) return;
    const s = service().config,
      wanted = s.enabled && s.activeId && s.position === "window";
    if (!wanted) {
      if (display && !display.isDestroyed()) display.hide();
      send({ kind: "visible", visible: false });
      return;
    }
    if (!display || display.isDestroyed()) {
      display = new BrowserWindow({
        title: "Inferint avatar",
        width: s.windowWidth,
        height: s.windowHeight,
        minWidth: 160,
        minHeight: 180,
        maxWidth: 1920,
        maxHeight: 1920,
        resizable: true,
        show: false,
        autoHideMenuBar: true,
        backgroundColor: "#101721",
        webPreferences: {
          preload: path.join(__dirname, "display-preload.cjs"),
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
        },
      });
      display.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      display.webContents.on("will-navigate", (event) =>
        event.preventDefault(),
      );
      display.webContents.on("will-attach-webview", (event) =>
        event.preventDefault(),
      );
      display.on("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          if (!display || display.isDestroyed()) return;
          const [w, h] = display.getSize();
          try {
            service().save({
              windowWidth: Math.max(160, Math.min(1920, w)),
              windowHeight: Math.max(180, Math.min(1920, h)),
            });
          } catch (e) {
            onError(e);
          }
        }, 250);
      });
      display.on("minimize", () => send({ kind: "visible", visible: false }));
      display.on("restore", () => send({ kind: "visible", visible: true }));
      display.on("closed", () => {
        clearTimeout(resizeTimer);
        display = null;
        if (!closing && service().config.position === "window")
          try {
            service().save({ position: "prompt" });
          } catch (e) {
            onError(e);
          }
      });
      const showReady = () => {
        if (!display || display.isDestroyed()) return;
        const current = service().config;
        if (current.enabled && current.position === "window") {
          display.show();
          send({ kind: "visible", visible: true });
        }
      };
      display.once("ready-to-show", showReady);
      display.loadFile(file).then(showReady).catch(onError);
    } else {
      if (!display.isVisible()) display.show();
      send({ kind: "settings", ...data() });
      send({ kind: "visible", visible: !display.isMinimized() });
    }
  }
  return {
    sync,
    sequence(input) {
      const name = typeof input === "string" ? input : input?.name;
      if (
        !["idle", "talk", "blink", "thinking", "success", "error"].includes(
          name,
        )
      )
        return;
      const durationMs =
        typeof input === "object" && Number.isFinite(input.durationMs)
          ? Math.max(1, Math.min(60000, input.durationMs))
          : null;
      send({ kind: "sequence", name, durationMs });
    },
    window: () => display,
    close() {
      closing = true;
      clearTimeout(resizeTimer);
      ipcMain.removeHandler("avatar-display-read");
      display?.destroy();
      display = null;
    },
  };
}
module.exports = { createDisplayWindow };
