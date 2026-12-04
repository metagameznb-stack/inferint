"use strict";
const { parentPort } = require("node:worker_threads"),
  { analyze } = require("./analyze.cjs");
parentPort.on("message", (files) => {
  try {
    parentPort.postMessage({ rows: files.map(analyze) });
  } catch {
    parentPort.postMessage({ error: "Source analysis exceeded its bounds" });
  }
});
