"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("avatarDisplay", {
  read: () => ipcRenderer.invoke("avatar-display-read"),
  onEvent: (fn) => {
    ipcRenderer.on("avatar-display", (_event, value) => fn(value));
  },
});
