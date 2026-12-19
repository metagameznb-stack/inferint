"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const {
  ROOT,
  reference,
  validate,
  linuxOnlyChecks,
  sourceDigest,
} = require("./contract.cjs");
const ledger = require("../../resources/parity/requirements.json");
const help = require("../../src/renderer/ui-help.js");
const file = path.join(ROOT, "resources/parity/alpha-inventory.json");
const schema = "inferint.alpha-inventory/1";
const read = (name) =>
  fs.readFileSync(reference(name), "utf8").replace(/\r\n/g, "\n");
const key = (text) => sourceDigest(Buffer.from(text)).slice(0, 12);

function definitions() {
  validate(ledger);
  const rows = [];
  const add = (id, group, source, description) =>
    rows.push({ id, group, source, description });
  const parity = "resources/parity/requirements.json";
  for (const r of ledger.requirements)
    add(
      r.id,
      "requirement",
      parity,
      r.title + " — " + r.acceptance.join(" / "),
    );
  for (const w of ledger.workflows) add(w.id, "workflow", parity, w.acceptance);
  for (const c of ledger.windowsOnlyChecks)
    add(
      c.id,
      "windows-check",
      c.file,
      c.name + " / Linux: " + c.linuxAcceptance,
    );
  for (const c of linuxOnlyChecks())
    add("LINUX-" + key(c.file + "\0" + c.name), "linux-check", c.file, c.name);
  const plan = "docs/plans/2026-12-18-alpha-acceptance.md";
  for (const line of read(plan).split("\n")) {
    const match = line.match(/^(?:\| |- )\[[ xX]\] ([A-Z]\d+) (.+)$/);
    if (!match) continue;
    const [, id, body] = match;
    add(
      id,
      "ticket",
      plan,
      body.replace(/ \| [^|]+ \| /, " — ").replace(/ \|$/, ""),
    );
  }
  for (const [id, title] of Object.entries({
    local: "Guided local runtime and model installation (O4–O7)",
    launch: "Review alternate port, verify owned llama.cpp reply and stop (O7)",
    model: "Review model license, fit, download and reuse (O6)",
    fit: "Estimate local model fit from available RAM, GPU memory and profile disk space (O4)",
    discovery: "Discover and approve a running server (O1)",
    port: "Connect through a manually specified port (O1)",
    executable: "Choose an existing executable and review its launch profile",
    remote: "Authenticate to a remote HTTPS server (O8)",
    startup: "Configure optional automatic startup and recovery",
    availability: "Configure maintenance or browser access",
    cancel: "Cancel discovery and restore the approved environment",
  }))
    add("setup-" + id, "first-run", "src/renderer/index.html", title);
  const section = read("README.md")
    .split("\n## Feature inventory\n")[1]
    ?.split("\n## Recent improvements")[0];
  assert(section, "Missing README feature inventory");
  let topic;
  for (const m of section.matchAll(/^### (.+)$|^- (.+(?:\n  .+)*)/gm)) {
    if (m[1]) {
      topic = m[1];
      continue;
    }
    const text = m[2].replace(/\n +/g, " ").trim();
    add(
      "feature-" + key(topic + "\0" + text),
      "feature",
      "README.md",
      topic + " — " + text,
    );
  }
  for (const group of ["controls", "panels", "fields"]) {
    for (const [name, value] of Object.entries(help[group])) {
      const slug = /^[a-z0-9_-]+$/i.test(name) ? name : key(name);
      add(
        group + "-" + slug,
        group,
        "src/renderer/ui-help.js",
        name + " — " + [value].flat().join(" / "),
      );
    }
  }
  // Include controls outside the shared help catalog, keeping portal IDs separate.
  for (const [surface, source] of Object.entries({
    desktop: "src/renderer/index.html",
    portal: "src/remote/web/index.html",
    installer: "src/deployment/setup.html",
    browser: "src/web/browser-helper/popup.html",
    sprite: "src/renderer/sprite-window.html",
  })) {
    const html = read(source);
    for (const [, tag, attrs, rawLabel] of html.matchAll(
      /<(button|input|select|textarea)\b([^>]*)>([^<]*)/gi,
    )) {
      const id = attrs.match(/\bid="([^"]+)"/)?.[1];
      if (!id || (surface === "desktop" && Object.hasOwn(help.controls, id)))
        continue;
      const label =
        attrs.match(/aria-label="([^"]+)"/)?.[1] ||
        (tag === "button" && rawLabel.trim()) ||
        id;
      add(surface + "-" + id, "surface", source, surface + " — " + label);
    }
  }
  assert.equal(
    new Set(rows.map((r) => r.id)).size,
    rows.length,
    "Duplicate inventory ID",
  );
  return rows;
}

function build(defs, previous = { schema, rows: [] }) {
  assert.equal(previous.schema, schema);
  const old = new Map(previous.rows.map((row) => [row.id, row]));
  assert.equal(old.size, previous.rows.length, "Duplicate stored ID");
  const empty = () => ({ result: "unknown", evidence: [] });
  const rows = defs.map((def) => {
    const prior = old.get(def.id);
    old.delete(def.id);
    if (!prior) return { ...def, windows: empty(), linux: empty() };
    const { windows, linux, ...saved } = prior;
    if (windows?.result !== "unknown" || linux?.result !== "unknown")
      assert.deepEqual(
        saved,
        def,
        "Review recorded results before changing " + def.id,
      );
    return { ...def, windows, linux };
  });
  assert(
    !old.size,
    "Review removed or renamed IDs before refreshing: " +
      [...old.keys()].join(", "),
  );
  return { schema, rows };
}

function check(data, defs, root = ROOT) {
  assert.deepEqual(data, build(defs, data), "Inventory out of date");
  for (const row of data.rows)
    for (const os of ["windows", "linux"]) {
      const cell = row[os],
        label = row.id + " " + os;
      assert(
        ["unknown", "pass", "fail", "blocked", "skipped"].includes(
          cell?.result,
        ),
        label,
      );
      assert(Array.isArray(cell.evidence), label);
      assert(
        cell.result === "unknown" || cell.evidence.length > 0,
        "Missing evidence for " + label,
      );
      for (const receipt of cell.evidence)
        assert(fs.statSync(reference(receipt, root)).isFile(), label);
    }
  return Object.fromEntries(
    [...new Set(defs.map((r) => r.group))].map((group) => [
      group,
      defs.filter((r) => r.group === group).length,
    ]),
  );
}

if (require.main === module) {
  const defs = definitions();
  const saved = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : undefined;
  const write = process.argv.includes("--refresh");
  const data = write ? build(defs, saved) : saved;
  assert(data, "Missing alpha inventory");
  const counts = check(data, defs);
  if (write) fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  console.log({ total: data.rows.length, ...counts });
}
module.exports = { definitions, build, check };
