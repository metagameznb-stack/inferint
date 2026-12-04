"use strict";
// Publish generated fixture evidence only, never runtime profiles/chat transcripts.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { summarize, qualify } = require("./report.cjs");
const digest = (p) =>
  crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
function exportReport(input, output) {
  const root = path.resolve(input),
    out = path.resolve(output),
    allowed = path.resolve(".cache") + path.sep;
  if (
    !root.startsWith(allowed) ||
    !fs.existsSync(path.join(root, ".project-benchmark"))
  )
    throw Error("Choose a marked benchmark run");
  const report = JSON.parse(fs.readFileSync(path.join(root, "report.json")));
  if (report.pilot)
    throw Error("Pilot evidence cannot be exported as the full comparison");
  const clean = JSON.parse(
    JSON.stringify(report)
      .replaceAll(root.replaceAll("\\", "\\\\"), "<benchmark>")
      .replaceAll(root, "<benchmark>"),
  );
  clean.models = clean.models.map((m) => ({
    ...m,
    launchArguments: m.launchArguments?.map((a, i, all) =>
      ["--slot-save-path", "--chat-template-file"].includes(all[i - 1])
        ? "[local reviewed path]"
        : a,
    ),
  }));
  clean.groups = summarize(clean.results);
  clean.qualification = qualify(clean);
  clean.artifactSha256 = {
    manifest: digest(path.join(root, "manifest.json")),
    report: digest(path.join(root, "report.json")),
    servers: Object.fromEntries(
      clean.models.map((m) => [
        m.id,
        digest(path.join(root, m.id + "-server.log")),
      ]),
    ),
  };
  clean.privateProfilesExcluded = true;
  clean.artifactScope =
    "Generated benchmark fixture results only; no production data or model transcripts";
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(clean, null, 2) + "\n");
  return clean;
}
if (require.main === module) {
  if (process.argv.length !== 4)
    throw Error(
      "Use node scripts/project-benchmark/export.cjs <marked run> <output.json>",
    );
  exportReport(process.argv[2], process.argv[3]);
}
module.exports = { exportReport };
