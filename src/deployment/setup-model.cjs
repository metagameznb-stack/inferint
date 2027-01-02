"use strict";
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const { Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { catalog } = require("../optimization/setup-fit.cjs");
const { readFlag } = require("../runner-settings.cjs");
const { readGguf } = require("../context/metadata.cjs");
const GiB = 1024 ** 3;
const pins = {
  "qwen3-4b": [
    "unsloth/Qwen3-4B-Instruct-2507-GGUF",
    "a06e946bb6b655725eafa393f4a9745d460374c9",
    "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
    "3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597",
    "Qwen/Qwen3-4B-Instruct-2507",
    "qwen3",
  ],
  "qwen25-3b": [
    "Qwen/Qwen2.5-3B-Instruct-GGUF",
    "7dabda4d13d513e3e842b20f0d435c732f172cbe",
    "qwen2.5-3b-instruct-q4_k_m.gguf",
    "626b4a6678b86442240e33df819e00132d3ba7dddfe1cdc4fbb18e0a9615c62d",
    "Qwen/Qwen2.5-3B-Instruct-GGUF",
    "qwen2",
  ],
  "qwen3-06b": [
    "unsloth/Qwen3-0.6B-GGUF",
    "50968a4468ef4233ed78cd7c3de230dd1d61a56b",
    "Qwen3-0.6B-Q4_K_M.gguf",
    "ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a",
    "Qwen/Qwen3-0.6B",
    "qwen3",
  ],
};
function describe(model) {
  const [repo, revision, filename, sha256, licenseRepo, architecture] =
    pins[model.id];
  const research = model.id === "qwen25-3b";
  return {
    ...model,
    repo,
    filename,
    sha256,
    architecture,
    url:
      "https://huggingface.co/" +
      repo +
      "/resolve/" +
      revision +
      "/" +
      filename,
    license: research ? "Qwen Research License" : "Apache 2.0",
    licenseUrl:
      "https://huggingface.co/" +
      licenseRepo +
      "/blob/" +
      (research ? revision : "main") +
      "/LICENSE",
  };
}
const models = catalog.map(describe);
function selected(id) {
  const model = models.find((m) => m.id === id);
  if (!model) throw Error("Choose a listed model.");
  return model;
}
function assess(model, fit) {
  const memoryOK = fit.ram != null && fit.ram >= model.memoryBytes + GiB;
  const diskOK = fit.disk != null && fit.disk >= model.downloadBytes + GiB / 2;
  return {
    memoryOK,
    diskOK,
    fit:
      fit.ram == null
        ? "Available RAM unknown"
        : memoryOK
          ? "Estimated to fit on CPU"
          : "Limited RAM for CPU inference",
  };
}
async function hash(file, signal) {
  const h = createHash("sha256");
  for await (const chunk of fs.createReadStream(file, { signal }))
    h.update(chunk);
  return h.digest("hex");
}
async function directory(root) {
  const dir = path.join(root, "models");
  const stat = await fsp.lstat(dir).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (stat && !stat.isDirectory())
    throw Error("The model folder must be a real directory.");
  return dir;
}
async function candidates(root, profiles, model) {
  const folder = await directory(root);
  const files = new Set([path.join(folder, model.filename)]);
  for (const p of profiles) {
    if (!Array.isArray(p.args) || !p.args.every((a) => typeof a === "string"))
      continue;
    const file = readFlag(p.args, ["--model", "-m"]).value;
    if (file && path.isAbsolute(file) && /\.gguf$/i.test(file)) files.add(file);
  }
  return files;
}
async function existing(root, profiles, model, signal) {
  let conflict = false;
  const files = await candidates(root, profiles, model);
  const [destination] = files;
  for (const file of files) {
    signal.throwIfAborted();
    const stat = await fsp.lstat(file).catch((e) => {
      if (e.code === "ENOENT" || file !== destination) return null;
      throw e;
    });
    if (!stat) continue;
    if (
      stat.isFile() &&
      stat.size === model.downloadBytes &&
      (await hash(file, signal)) === model.sha256
    )
      return file;
    if (file === destination) conflict = true;
  }
  if (conflict)
    throw Error(
      "A different file occupies this model location. Move it or choose another model. No file was overwritten.",
    );
  return null;
}
async function install({
  root,
  profiles = [],
  id,
  model: provided = null,
  inspectFit,
  confirm,
  fetcher = fetch,
  signal = new AbortController().signal,
  progress = () => {},
}) {
  // `provided` lets the currency-adoption handoff pass a descriptor-resolved
  // model straight in; bundled installs keep resolving a pinned catalogue entry
  // via `id`. Everything downstream (reuse check, space gate, consent, download
  // -> size+sha256 verify -> GGUF architecture check -> register) is identical.
  const model = provided ?? selected(id);
  const reuse = await existing(root, profiles, model, signal);
  if (reuse) return { file: reuse, reused: true };
  const folder = await directory(root),
    file = path.join(folder, model.filename);
  const fit = await inspectFit();
  const assessment = assess(model, fit);
  if (!assessment.diskOK)
    throw Error(
      "Check free space on the profile drive. Allow the model size plus 512 MiB, then retry.",
    );
  signal.throwIfAborted();
  if (!(await confirm({ ...model, ...assessment, file })))
    return { cancelled: true };
  signal.throwIfAborted();
  await fsp.mkdir(folder, { recursive: true, mode: 0o700 });
  const temp = path.join(folder, "." + randomUUID() + ".gguf");
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(3600000)]);
  try {
    const disk = await fsp.statfs(folder);
    if (disk.bavail * disk.bsize < model.downloadBytes + GiB / 2)
      throw Error("Free space on the model drive and retry.");
    const response = await fetcher(model.url, {
      signal: bounded,
      credentials: "omit",
    });
    if (!response.ok || !response.body || !response.url?.startsWith("https://"))
      throw Error(
        "Model download unavailable. Check the connection and retry.",
      );
    let size = 0,
      last = -1;
    const started = Date.now();
    const checksum = createHash("sha256");
    const meter = new Transform({
      transform(chunk, encoding, done) {
        size += chunk.length;
        if (size > model.downloadBytes)
          return done(Error("Model is larger than expected."));
        checksum.update(chunk);
        const percent = Math.floor((100 * size) / model.downloadBytes);
        if (percent > last) {
          last = percent;
          const elapsed = Math.max(0.001, (Date.now() - started) / 1000);
          const bytesPerSec = size / elapsed;
          progress({
            percent,
            bytes: size,
            total: model.downloadBytes,
            mbPerSec: bytesPerSec / (1024 * 1024),
            etaSeconds:
              bytesPerSec > 0
                ? Math.round((model.downloadBytes - size) / bytesPerSec)
                : null,
          });
        }
        done(null, chunk);
      },
    });
    await pipeline(
      response.body,
      meter,
      fs.createWriteStream(temp, { flags: "wx", mode: 0o600 }),
      { signal: bounded },
    );
    if (size !== model.downloadBytes || checksum.digest("hex") !== model.sha256)
      throw Error("Incomplete or corrupt model. Retry the download.");
    // Architecture is a claim check, not an identity check: bundled pins always
    // state it; live adoption descriptors may carry null when Hugging Face does
    // not expose the GGUF block. When the claim is unknown there is nothing to
    // contradict — the SHA-256 + size already pin the exact bytes.
    if (model.architecture && readGguf(temp).fields["general.architecture"] !== model.architecture)
      throw Error("Unexpected GGUF architecture.");
    bounded.throwIfAborted();
    // Same-volume link publishes the verified bytes without replacing another file.
    await fsp.link(temp, file);
    return { file, reused: false };
  } catch (e) {
    if (e.code === "ENOSPC" || e.code === "EDQUOT")
      throw Error("The model drive ran out of space. Free space and retry.");
    throw e;
  } finally {
    await fsp.rm(temp, { force: true, maxRetries: 3 });
  }
}
// Map a currency adoption descriptor (from model-currency.adoptionPlans) onto
// the model shape install() consumes, so a dynamic Hugging Face model is adopted
// with the SAME download -> size+sha256 verify -> GGUF-architecture check ->
// register discipline as a bundled pin. The descriptor already carries the
// revision-pinned resolve URL and the file's LFS sha256 captured live from HF.
// memoryBytes reuses the (sourced) file size as the GGUF load estimate; license
// stays unknown (null) where the descriptor does not state it — unknown stays
// unknown, never invented.
function fromAdoption(descriptor) {
  return {
    id: descriptor.repoId + ":" + descriptor.file,
    name: descriptor.file, // consent dialog labels the download by file
    repo: descriptor.repoId,
    revision: descriptor.revision,
    filename: descriptor.file,
    quantization: descriptor.quantization ?? null,
    downloadBytes: descriptor.sizeBytes,
    memoryBytes: descriptor.sizeBytes,
    sha256: descriptor.sha256,
    architecture: descriptor.architecture ?? null,
    url: descriptor.url,
    license: null,
    licenseUrl: null,
  };
}
module.exports = { install, models, selected, assess, existing, fromAdoption };
