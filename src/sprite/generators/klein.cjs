"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { fork } = require("node:child_process");
const { atomic } = require("../../core.cjs"),
  M = require("../manifest.cjs"),
  W = require("../workflow.cjs");
const RAM = 8192 * 1024 ** 2,
  VRAM = 5120 * 1024 ** 2;
function validate(p) {
  const backendPattern =
    process.platform === "linux" ? /^(?:CPU|ROCm\d+)$/ : /^(?:CPU|Vulkan\d+)$/;
  if (
    p?.schema !== "inferint.sprite-generator/1" ||
    p.adapter !== "klein-local" ||
    typeof p.backend !== "string" ||
    !backendPattern.test(p.backend) ||
    Object.keys(p).some((k) => !["schema", "adapter", "backend"].includes(k))
  )
    throw Error(
      process.platform === "linux"
        ? "Choose an available local Klein CPU or ROCm backend"
        : "Choose an available local Klein CPU or Vulkan backend",
    );
  return { schema: p.schema, adapter: p.adapter, backend: p.backend };
}
async function linuxNativeMatches(job) {
  const found = [];
  let entries;
  try {
    entries = await fs.promises.readdir("/proc");
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const cmdline = await fs.promises.readFile(
        path.join("/proc", entry, "cmdline"),
        "utf8",
      );
      const argv = cmdline.split("\0").filter(Boolean);
      if (
        argv.length &&
        /(^|[\\/])sd-cli(\.exe)?$/i.test(argv[0]) &&
        cmdline.includes(job.directory)
      )
        found.push(Number(entry));
    } catch {}
  }
  return found;
}
function normalize(bytes, nativeImage) {
  const im = nativeImage.createFromBuffer(bytes);
  if (im.isEmpty()) throw Error("Reference image could not be decoded");
  const { width, height } = im.getSize(),
    scale = Math.min(1, 512 / width, 512 / height),
    w = Math.max(1, Math.round(width * scale)),
    h = Math.max(1, Math.round(height * scale));
  const small = im.resize({ width: w, height: h, quality: "best" }),
    bitmap = small.toBitmap(),
    canvas = Buffer.alloc(512 * 512 * 4);
  for (let i = 0; i < canvas.length; i += 4) {
    canvas[i] = 30;
    canvas[i + 1] = 27;
    canvas[i + 2] = 24;
    canvas[i + 3] = 255;
  }
  for (let y = 0; y < h; y++)
    bitmap.copy(
      canvas,
      ((y + Math.floor((512 - h) / 2)) * 512 + Math.floor((512 - w) / 2)) * 4,
      y * w * 4,
      (y + 1) * w * 4,
    );
  return nativeImage
    .createFromBitmap(canvas, { width: 512, height: 512 })
    .toPNG();
}
function pack(directory, nativeImage) {
  const manifest = W.manifest(),
    width = manifest.columns * 256,
    height = manifest.rows * 256,
    atlas = Buffer.alloc(width * height * 4);
  for (let i = 0; i < W.cases.length; i++) {
    const bytes = fs.readFileSync(path.join(directory, i + ".png")),
      im = nativeImage.createFromBuffer(bytes);
    if (
      im.isEmpty() ||
      im.getSize().width !== 512 ||
      im.getSize().height !== 512
    )
      throw Error("Generated frame " + i + " failed image validation");
    const b = im
      .resize({ width: 256, height: 256, quality: "best" })
      .toBitmap();
    for (let y = 0; y < 256; y++)
      b.copy(
        atlas,
        ((Math.floor(i / 4) * 256 + y) * width + (i % 4) * 256) * 4,
        y * 256 * 4,
        (y + 1) * 256 * 4,
      );
  }
  const image = nativeImage.createFromBitmap(atlas, { width, height }).toPNG();
  M.manifest(manifest, { width, height });
  return { image, manifest };
}
function create({ assets, nativeImage, root, styleFile, spawnWorker = fork }) {
  let current = null;
  const workRoot = path.join(root, "sprite-generator", "jobs");
  fs.mkdirSync(workRoot, { recursive: true });
  return {
    validate,
    describe: (p) =>
      "Local Klein · " +
      p.backend +
      " · 12 generated expression frames · 512-pixel generation, 256-pixel cells",
    budget: (p) => ({
      ramBytes: RAM,
      vramBytes: p.backend === "CPU" ? 0 : VRAM,
      device: p.backend,
    }),
    resources: () => assets.hardware(),
    async prepare(profile, { references, signal, progress }) {
      validate(profile);
      await assets.verify({ signal, progress });
      for (const r of references) normalize(r.bytes, nativeImage);
      if (!styleFile || !fs.existsSync(styleFile))
        throw Error("Bundled style reference is missing");
    },
    async options() {
      const setup = assets.status();
      if (!setup.installed) return { setup, options: [] };
      const h = await assets.hardware();
      return {
        setup,
        warning: assets.probeWarning || null,
        options: [
          {
            id: "CPU",
            name: "CPU · image only, slower",
            available: h.ramTotalBytes >= RAM,
            reason: h.ramTotalBytes >= RAM ? null : "Insufficient system RAM for CPU image generation",
            ramBytes: RAM,
            vramBytes: 0,
          },
          ...h.devices.map((d) => ({
            id: d.id,
            name: d.name + (d.id.startsWith("ROCm") ? " · ROCm" : " · Vulkan"),
            available: d.freeBytes !== null && d.totalBytes >= VRAM,
            reason:
              d.freeBytes === null
                ? "Live GPU memory is unavailable"
                : d.totalBytes < VRAM
                  ? "GPU memory is below this recipe's admitted budget"
                  : null,
            ramBytes: RAM,
            vramBytes: VRAM,
            ...d,
          })),
        ],
        hardware: h,
      };
    },
    async generate(profile, { references, style, signal, progress }) {
      const p = validate(profile);
      await assets.verify({ signal, progress });
      signal.throwIfAborted();
      const hardware = await assets.hardware(),
        device = hardware.devices.find((d) => d.id === p.backend);
      if (
        hardware.ramAvailableBytes < RAM ||
        (p.backend !== "CPU" &&
          (!device || device.freeBytes === null || device.freeBytes < VRAM))
      )
        throw Error("Required generation memory is not currently available");
      const directory = path.join(workRoot, crypto.randomUUID());
      fs.mkdirSync(directory);
      const refs = references.map((r, i) => {
        const file = path.join(directory, "reference-" + i + ".png");
        fs.writeFileSync(file, normalize(r.bytes, nativeImage), {
          flag: "wx",
          mode: 0o600,
        });
        return file;
      });
      if (!styleFile || !fs.existsSync(styleFile))
        throw Error("The bundled avatar style reference is missing");
      refs.push(styleFile);
      const args = [
        "--diffusion-model",
        assets.file("diffusion"),
        "--llm",
        assets.file("text"),
        "--vae",
        assets.file("vae"),
        "--backend",
        p.backend,
        "--offload-to-cpu",
        "--threads",
        String(
          Math.max(
            1,
            Math.min(
              8,
              Math.floor(require("node:os").availableParallelism() / 2),
            ),
          ),
        ),
        "--flash-attn",
        "auto",
        "--rng",
        "cpu",
        "--sampling-method",
        "euler",
        "--scheduler",
        "flux2",
        "--cfg-scale",
        "1.0",
        "--steps",
        "4",
        "--seed",
        "271828",
        "-W",
        "512",
        "-H",
        "512",
      ];
      if (p.backend !== "CPU") args.push("--max-vram", "4");
      const job = {
        directory,
        executable: path.join(
          assets.runtime(p.backend === "CPU" ? "cpu" : "vulkan"),
          process.platform === "win32" ? "sd-cli.exe" : "sd-cli",
        ),
        args,
        references: refs,
        frames: W.prompts(style),
      };
      atomic(path.join(directory, "job.json"), {
        ...job,
        created: new Date().toISOString(),
      });
      atomic(path.join(workRoot, "latest.json"), {
        directory,
        status: "running",
      });
      const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
      delete env.NODE_OPTIONS;
      delete env.NODE_TEST_CONTEXT;
      const worker = spawnWorker(
        path.join(__dirname, "../generation-worker.cjs"),
        [],
        {
          execPath: process.execPath,
          execArgv: [],
          windowsHide: true,
          silent: true,
          env,
        },
      );
      current = { worker, directory };
      atomic(path.join(workRoot, "latest.json"), {
        directory,
        status: "running",
        workerPid: worker.pid || null,
      });
      let failure = null,
        completed = false;
      try {
        await new Promise((resolve, reject) => {
          const abort = () => {
            if (worker.connected) worker.send({ type: "cancel" });
          };
          signal.addEventListener("abort", abort, { once: true });
          worker.on("message", (m) => {
            if (m.type === "progress") progress(m.phase);
            if (m.type === "complete") completed = true;
            if (m.type === "failed") failure = m.message;
          });
          worker.once("error", (e) => {
            failure = e.message;
            if (!worker.pid) {
              atomic(path.join(directory, "worker-state.json"), {
                cleaned: true,
                status: "failed",
                error: e.message,
              });
              signal.removeEventListener("abort", abort);
              reject(e);
            }
          });
          // The native child was awaited by the supervisor before its marker. Wait
          // for supervisor exit; Windows IPC disconnect can suppress fork's close.
          worker.once("exit", () => {
            signal.removeEventListener("abort", abort);
            let state;
            try {
              state = JSON.parse(
                fs.readFileSync(path.join(directory, "worker-state.json")),
              );
            } catch {}
            if (!state?.cleaned)
              return reject(
                Object.assign(
                  Error(
                    "Generator exit is unconfirmed; model restoration requires recovery review",
                  ),
                  { code: "SPRITE_WORKER_UNCERTAIN" },
                ),
              );
            if (failure || !completed)
              return reject(Error(failure || "Local generation stopped"));
            resolve();
          });
          worker.stdout?.on("data", () => {});
          worker.stderr?.on("data", (b) => {
            const file = path.join(directory, "supervisor.log");
            if (!fs.existsSync(file) || fs.statSync(file).size < 1024 ** 2)
              fs.appendFileSync(file, b);
          });
          worker.send({ type: "run", job });
          if (signal.aborted) abort();
        });
        signal.throwIfAborted();
        progress("Validating and packing generated frames");
        const result = pack(directory, nativeImage);
        atomic(path.join(workRoot, "latest.json"), {
          directory,
          status: "completed",
        });
        return result;
      } finally {
        current = null;
      }
    },
    async cleanupConfirmed(recover = false) {
      let job;
      try {
        job = JSON.parse(fs.readFileSync(path.join(workRoot, "latest.json")));
      } catch {
        return true;
      }
      if (job.status === "completed") return true;
      if (
        typeof job.directory !== "string" ||
        !/^[a-f0-9-]{36}$/.test(path.relative(workRoot, job.directory))
      )
        return false;
      let state;
      try {
        state = JSON.parse(
          fs.readFileSync(path.join(job.directory, "worker-state.json")),
        );
        if (state.cleaned === true) return true;
      } catch {}
      if (!recover || current) return false;
      // A supervisor killed with its parent might not have written the final marker.
      // Check both its PID and the unique job-directory arguments; never kill a
      // process merely because a stale PID happens to exist in a receipt.
      if (job.workerPid) {
        try {
          process.kill(job.workerPid, 0);
          return false;
        } catch (e) {
          if (e.code !== "ESRCH") return false;
        }
      }
      try {
        let matches;
        if (process.platform === "linux") {
          matches = await linuxNativeMatches(job);
        } else {
          const quoted = "'" + job.directory.replace(/'/g, "''") + "'";
          const text = await assets.execute("powershell.exe", [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "@(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'sd-cli.exe' -and $_.CommandLine -and $_.CommandLine.IndexOf(" +
              quoted +
              ",[StringComparison]::OrdinalIgnoreCase) -ge 0 } | Select-Object ProcessId) | ConvertTo-Json -Compress",
          ]);
          matches = JSON.parse(text || "[]");
        }
        if (Array.isArray(matches) ? matches.length : matches) return false;
        atomic(path.join(job.directory, "worker-state.json"), {
          status: "interrupted",
          cleaned: true,
          recoveredAt: new Date().toISOString(),
          evidence:
            "No supervisor PID or native process with this unique job directory",
        });
        return true;
      } catch {
        return false;
      }
    },
    current: () => current,
  };
}
module.exports = { create, validate, normalize, pack, linuxNativeMatches, RAM, VRAM };
