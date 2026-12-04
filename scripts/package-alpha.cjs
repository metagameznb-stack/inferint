"use strict";
// Three explicit operations keep staging, acceptance and distribution reviewable.
// ZIP entries contain bytes. Neither the package nor relocated tests depend on links.
const fs = require("node:fs"),
  path = require("node:path"),
  { pipeline } = require("node:stream/promises");
const { ZipFile } = require("yazl"),
  yauzl = require("yauzl"),
  a = require("./alpha-files.cjs");
const PROJECT = path.resolve(__dirname, "..");
function fresh(root) {
  root = path.resolve(root);
  if (fs.existsSync(root)) throw Error("Choose a new output folder: " + root);
  fs.mkdirSync(root, { recursive: true });
  return root;
}
async function stage(output, { projectRoot = PROJECT } = {}) {
  const project = path.resolve(projectRoot),
    { version, build, profileDirectory } =
      require("./alpha-metadata.cjs").identity(
        JSON.parse(fs.readFileSync(path.join(project, "package.json"))).version,
      );
  const source = path.join(project, "dist-" + version, "win-unpacked"),
    qualification = path.join(project, "docs/qualification-" + version);
  const code = JSON.parse(
      fs.readFileSync(path.join(qualification, "package-integrity.json")),
    ),
    resources = JSON.parse(
      fs.readFileSync(path.join(qualification, "resource-integrity.json")),
    );
  if (
    !code.passed ||
    !resources.passed ||
    code.version !== version ||
    resources.version !== version ||
    resources.spriteStarterPinsIncluded !== true ||
    (await a.hash(path.join(source, "resources/app.asar"))) !==
      code.archiveSha256
  )
    throw Error("Qualify the current archive/resources before staging");
  const starterPins =
    await require("./sprite-release.cjs").verifyStarterResources(
      project,
      path.join(source, "resources"),
    );
  if (resources.spriteStarterFiles !== starterPins.length)
    throw Error(
      "Qualify the current starter resource inventory before staging",
    );
  const parent = path.dirname(path.resolve(output));
  fs.mkdirSync(parent, { recursive: true });
  const disk = fs.statfsSync(parent),
    names = a.files(source),
    bytes = names.reduce(
      (n, f) => n + fs.statSync(a.inside(source, f)).size,
      0,
    );
  if (disk.bavail * disk.bsize < bytes + 2 * 1024 ** 3)
    throw Error(
      "Insufficient space for an independent alpha copy; need " +
        Math.ceil((bytes + 2 * 1024 ** 3) / 1024 ** 3) +
        " GiB free",
    );
  const root = fresh(output);
  for (const name of names) {
    const dest = a.inside(root, "app/" + name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(a.inside(source, name), dest, fs.constants.COPYFILE_EXCL);
  }
  fs.cpSync(path.join(project, "resources/alpha"), root, {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  require("./alpha-metadata.cjs").writeAlphaMetadata(root, version);
  const support = require("./alpha-support.cjs");
  const matrix = support.inventory({ version });
  fs.writeFileSync(
    path.join(root, "SUPPORT_MATRIX.md"),
    support.markdown(matrix),
  );
  fs.writeFileSync(
    path.join(root, "SUPPORT_MATRIX.json"),
    JSON.stringify(matrix, null, 2),
  );
  // Preserve supplied notices from the exact downloaded native distributions.
  const notices = path.join(root, "THIRD_PARTY_NOTICES");
  fs.mkdirSync(notices, { recursive: true });
  const provided = [
    [
      "nemo-speech",
      ".cache/speech/nemo-cpu/nemo-speech-0.3.0-windows-x86_64-cpu/share/licenses/nemo-speech",
    ],
    ["kokoro", ".cache/speech/kokoro/kokoro-int8-multi-lang-v1_0/LICENSE"],
    ["silero", "resources/speech/Silero-LICENSE.txt"],
  ];
  for (const [name, relative] of provided) {
    const src = path.join(project, relative);
    if (!fs.existsSync(src))
      throw Error("Missing supplied third-party notice: " + relative);
    const dst = path.join(
      notices,
      name + (fs.statSync(src).isFile() ? ".txt" : ""),
    );
    fs.cpSync(src, dst, { recursive: true, errorOnExist: true, force: false });
  }
  const escape = (s) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  for (const name of ["README_ALPHA", "SUPPORT_MATRIX"])
    fs.writeFileSync(
      path.join(root, name + ".html"),
      '<!doctype html><meta charset="utf-8"><title>' +
        name +
        "</title><style>body{max-width:1000px;margin:40px auto;padding:0 24px;font:17px/1.6 system-ui}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><pre>" +
        escape(fs.readFileSync(path.join(root, name + ".md"), "utf8")) +
        "</pre>",
    );
  const manifest = {
    schema: "inferint.alpha-package/1",
    version,
    build,
    profileDirectory,
    platform: "win32-x64",
    archiveSha256: code.archiveSha256,
    configuredUserDataIncluded: false,
    independentCopies: true,
    files: await a.inventory(root),
  };
  fs.writeFileSync(
    path.join(root, "package-manifest.json"),
    JSON.stringify(manifest, null, 2),
  );
  fs.writeFileSync(
    path.join(root, "package-manifest.json.sha256"),
    (await a.hash(path.join(root, "package-manifest.json"))) +
      "  package-manifest.json\n",
  );
  return { root, ...(await a.verify(root, manifest)) };
}
async function zip(root, artifact, evidence) {
  root = path.resolve(root);
  const m = JSON.parse(
    fs.readFileSync(path.join(root, "package-manifest.json")),
  );
  await a.verify(root, m);
  for (const phase of [1, 2]) {
    const r = JSON.parse(
      fs.readFileSync(
        path.join(evidence, "alpha-onboarding-" + phase + ".json"),
      ),
    );
    if (
      !r.passed ||
      !r.packaged ||
      !r.realInference ||
      !r.noDeveloperPath ||
      r.version !== m.version ||
      r.appArchiveSha256 !== m.archiveSha256 ||
      (phase === 2 && (!r.savedReplyRetained || !r.newReplyAfterRestart))
    )
      throw Error("Matching packaged onboarding/restart evidence is required");
  }
  const z = new ZipFile(),
    written = pipeline(
      z.outputStream,
      fs.createWriteStream(artifact, { flags: "wx" }),
    );
  for (const name of a.files(root))
    z.addFile(a.inside(root, name), name, { compressionLevel: 1 });
  z.end({ forceZip64Format: true });
  await written;
  const digest = await a.hash(artifact);
  fs.writeFileSync(
    artifact + ".sha256",
    digest + "  " + path.basename(artifact) + "\n",
  );
  console.log(
    JSON.stringify({
      artifact: path.resolve(artifact),
      sha256: digest,
      bytes: fs.statSync(artifact).size,
      physicalMachineQualified: false,
    }),
  );
}
async function extract(artifact, output) {
  const root = fresh(output),
    seen = new Set();
  let bytes = 0;
  await new Promise((resolve, reject) =>
    yauzl.open(artifact, { lazyEntries: true }, (error, z) => {
      if (error) return reject(error);
      const fail = (e) => {
        z.close();
        reject(e);
      };
      z.on("error", fail);
      z.on("end", resolve);
      z.on("entry", (entry) => {
        (async () => {
          const f = a.inside(root, entry.fileName),
            key = entry.fileName.toLowerCase();
          if (
            seen.has(key) ||
            entry.fileName.endsWith("/") ||
            bytes + entry.uncompressedSize > 30 * 1024 ** 3
          )
            throw Error("Invalid or oversized ZIP");
          seen.add(key);
          bytes += entry.uncompressedSize;
          fs.mkdirSync(path.dirname(f), { recursive: true });
          const stream = await new Promise((res, rej) =>
            z.openReadStream(entry, (e, s) => (e ? rej(e) : res(s))),
          );
          await pipeline(stream, fs.createWriteStream(f, { flags: "wx" }));
          z.readEntry();
        })().catch(fail);
      });
      z.readEntry();
    }),
  );
  const manifestFile = path.join(root, "package-manifest.json");
  if (
    fs.readFileSync(manifestFile + ".sha256", "utf8").split(/\s+/)[0] !==
    (await a.hash(manifestFile))
  )
    throw Error("Inventory checksum mismatch");
  console.log(
    JSON.stringify({
      root,
      zipEntries: seen.size,
      ...(await a.verify(root, JSON.parse(fs.readFileSync(manifestFile)))),
    }),
  );
}
if (require.main === module) {
  const [operation, ...args] = process.argv.slice(2);
  if (!{ stage, zip, extract }[operation])
    throw Error(
      "Use stage OUTPUT | zip ROOT ZIP EVIDENCE_PROFILE | extract ZIP OUTPUT",
    );
  ({ stage, zip, extract })
    [operation](...args)
    .then((result) => {
      if (result) console.log(JSON.stringify(result));
    })
    .catch((e) => {
      console.error(e.stack);
      process.exitCode = 1;
    });
}
module.exports = { stage, zip, extract };
