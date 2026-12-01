"use strict";
// Explicit setup only. Runtime generation never downloads weights or executes a
// repository-supplied model script. All model files are immutable hash pins.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { pipeline } = require("node:stream/promises"),
  { Transform } = require("node:stream");
const root = path.resolve(__dirname, ".."),
  lock = require("../resources/sprite/bk-sdm-tiny.lock.json");
async function hash(file) {
  const h = crypto.createHash("sha256");
  for await (const b of fs.createReadStream(file)) h.update(b);
  return h.digest("hex");
}
function inside(base, relative) {
  if (
    typeof relative !== "string" ||
    relative.includes("\\") ||
    relative.includes(":") ||
    relative.split("/").some((p) => !p || p === "." || p === "..")
  )
    throw Error("Unsafe model path");
  const f = path.resolve(base, ...relative.split("/"));
  if (!f.startsWith(base + path.sep))
    throw Error("Model escapes its directory");
  return f;
}
async function prepare() {
  const base = path.join(root, ".cache/sprite-generator"),
    model = path.join(
      base,
      "models",
      lock.id + "-" + lock.revision.slice(0, 12),
    );
  fs.mkdirSync(model, { recursive: true });
  const missing = [];
  for (const pin of lock.files) {
    const file = inside(model, pin.file);
    if (fs.existsSync(file)) {
      if (
        fs.lstatSync(file).isSymbolicLink() ||
        fs.statSync(file).size !== pin.bytes ||
        (await hash(file)) !== pin.sha256
      )
        throw Error("Existing model file differs from its pin: " + pin.file);
    } else missing.push(pin);
  }
  const disk = fs.statfsSync(base);
  if (
    disk.bavail * disk.bsize <
    missing.reduce((n, f) => n + f.bytes, 0) + 2 * 1024 ** 3
  )
    throw Error("Insufficient disk headroom for the optional sprite model");
  for (const pin of missing) {
    const file = inside(model, pin.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = file + ".partial-" + crypto.randomUUID();
    let bytes = 0;
    const digest = crypto.createHash("sha256");
    console.log(
      "Downloading pinned sprite component: " +
        pin.file +
        " (" +
        pin.bytes +
        " bytes)",
    );
    try {
      const response = await fetch(
        "https://huggingface.co/" +
          lock.repository +
          "/resolve/" +
          lock.revision +
          "/" +
          pin.file,
        { signal: AbortSignal.timeout(20 * 60 * 1000) },
      );
      if (!response.ok) throw Error("Model download HTTP " + response.status);
      await pipeline(
        response.body,
        new Transform({
          transform(chunk, _e, done) {
            bytes += chunk.length;
            if (bytes > pin.bytes)
              return done(Error("Model response exceeds pinned size"));
            digest.update(chunk);
            done(null, chunk);
          },
        }),
        fs.createWriteStream(temp, { flags: "wx", mode: 0o600 }),
      );
      if (bytes !== pin.bytes || digest.digest("hex") !== pin.sha256)
        throw Error("Downloaded model failed its pin: " + pin.file);
      fs.renameSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
  const plugin = path.join(base, "comfy/custom_nodes/inferint_sprite");
  fs.mkdirSync(plugin, { recursive: true });
  for (const name of ["__init__.py", "rig.py"])
    fs.copyFileSync(
      path.join(root, "resources/sprite/comfy-node", name),
      path.join(plugin, name),
    );
  fs.writeFileSync(
    path.join(plugin, "model-root.json"),
    JSON.stringify(
      {
        schema: "inferint.sprite-local-model/1",
        modelDirectory: model,
        lock,
        receiptDirectory: path.join(base, "receipts"),
      },
      null,
      2,
    ),
  );
  for (const name of ["input", "output", "temp", "user"])
    fs.mkdirSync(path.join(base, "comfy", name), { recursive: true });
  fs.mkdirSync(path.join(base, "receipts"), { recursive: true });
  const report = {
    schema: "inferint.tiny-sprite-setup/1",
    model: lock.id,
    revision: lock.revision,
    files: lock.files.length,
    bytes: lock.files.reduce((n, f) => n + f.bytes, 0),
    allPinsVerified: true,
    safetyCheckerRetained: true,
    modelDirectory: model,
    comfyBase: path.join(base, "comfy"),
    plugin,
  };
  fs.writeFileSync(
    path.join(base, "setup.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report));
}
prepare().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
