"use strict";
// U1: navigation inventory. Maps every documented control and panel to its
// DOM location and its path from chat, and flags unreachable, duplicate and
// deeper-than-two-menu paths. An id is reachable when the element exists
// statically in the renderer HTML or a renderer module creates it at runtime;
// an id found in neither is a hard failure. Fields are label help keyed by
// display text, not navigation, and stay in the parity inventory as
// descriptive rows.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");

const ROOT = path.join(__dirname, "../..");
const VOID = new Set([
  "input",
  "br",
  "img",
  "meta",
  "link",
  "hr",
  "source",
  "area",
  "base",
  "col",
  "embed",
  "param",
  "track",
  "wbr",
]);

// Minimal stack parser for the well-formed renderer HTML. Records every
// element id with its ancestor id chain.
function domMap(html) {
  const byId = new Map(),
    duplicates = [];
  const stack = [];
  const re = /<(\/)?([a-zA-Z][a-zA-Z0-9-]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let m;
  while ((m = re.exec(html))) {
    const [, closing, rawTag, attrs] = m;
    const tag = rawTag.toLowerCase();
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i--)
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      continue;
    }
    const id = /\bid="([^"]+)"/.exec(attrs)?.[1] || null;
    if (id) {
      if (byId.has(id)) duplicates.push(id);
      else
        byId.set(id, {
          tag,
          id,
          ancestors: stack.map((s) => s.id).filter(Boolean),
        });
    }
    if (!VOID.has(tag)) stack.push({ tag, id });
  }
  return { byId, duplicates };
}

function isPanel(id, panels) {
  return panels.has(id) || /-panel$|-dialog$/.test(id);
}

function audit({ root = ROOT } = {}) {
  const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
  const help = require(path.join(root, "src/renderer/ui-help.js"));
  const html = read("src/renderer/index.html");
  const { byId, duplicates } = domMap(html);
  const panelIds = new Set(Object.keys(help.panels));
  const views = [...byId.values()]
    .filter((e) => e.tag === "section" && /^view-/.test(e.id))
    .map((e) => e.id)
    .sort();
  // Renderer modules that create elements at runtime (help catalog excluded).
  const jsSources = {};
  for (const file of fs.readdirSync(path.join(root, "src/renderer"))) {
    if (!file.endsWith(".js") || file === "ui-help.js") continue;
    jsSources[file] = read(path.join("src/renderer", file));
  }
  const locate = (id) => {
    const el = byId.get(id);
    if (el) {
      const view =
        [...el.ancestors].reverse().find((a) => /^view-/.test(a)) || null;
      const panel =
        [...el.ancestors].reverse().find((a) => isPanel(a, panelIds)) || null;
      // Depth = navigation containers opened to reach this element: view
      // sections and panel-type elements. Directly under a view = 1, inside a
      // panel of a view = 2, inside a panel of a panel = 3 (a deep path).
      const depth = el.ancestors.filter(
        (a) => /^view-/.test(a) || isPanel(a, panelIds),
      ).length;
      return {
        source: "static:src/renderer/index.html",
        view,
        panel,
        depth,
      };
    }
    for (const [file, text] of Object.entries(jsSources))
      if (text.includes(id))
        return {
          source: "runtime:src/renderer/" + file,
          view: null,
          panel: null,
          depth: null,
        };
    return null;
  };
  const map = {};
  const dead = [];
  for (const id of Object.keys({ ...help.controls, ...help.panels })) {
    const located = locate(id);
    if (!located) dead.push(id);
    else map[id] = located;
  }
  const viewsWithoutHelp = views.filter((v) => !panelIds.has(v));
  const deep = Object.entries(map)
    .filter(([, l]) => l.depth > 2)
    .map(([id]) => id);
  return {
    schema: "inferint.navigation-audit/1",
    views,
    counts: {
      controls: Object.keys(help.controls).length,
      panels: panelIds.size,
      mapped: Object.keys(map).length,
    },
    map,
    flags: { dead, duplicates: [...new Set(duplicates)], viewsWithoutHelp, deep },
  };
}

module.exports = { audit, domMap };

if (require.main === module) {
  const result = audit();
  const hard =
    result.flags.dead.length ||
    result.flags.duplicates.length ||
    result.flags.deep.length;
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  if (process.argv.includes("--check") && hard) {
    process.stderr.write(
      "Navigation audit found unreachable, duplicate or deep paths.\n",
    );
    process.exit(1);
  }
}
