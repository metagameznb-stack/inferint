"use strict";
// Electron's sandbox preload cannot require application modules. Generate its
// literal inventory from the reviewed contract, and verify it in tests.
const fs = require("node:fs"),
  path = require("node:path"),
  { desktopNames } = require("../src/contracts/actions.cjs");
const file = path.join(__dirname, "../src/preload.cjs"),
  source = fs.readFileSync(file, "utf8");
const next = source.replace(
  /const allowed = new Set\(\[[\s\S]*?\]\);/,
  "const allowed = new Set([\n" +
    desktopNames.map((n) => "  '" + n + "'").join(",\n") +
    "\n]);",
);
if (next === source && !source.includes("const allowed = new Set(["))
  throw Error("Preload inventory marker missing");
fs.writeFileSync(file, next);
