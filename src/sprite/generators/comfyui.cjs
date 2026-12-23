"use strict";
// On-demand local generation only. No global queue clearing or global interrupt:
// cancellation removes only this queued prompt and ignores late running outputs.
const crypto = require("node:crypto"),
  os = require("node:os");
const LOCAL_NODES = new Set([
  "LoadImage",
  "ImageScale",
  "ImageScaleBy",
  "ImageBatch",
  "ImageFromBatch",
  "CheckpointLoaderSimple",
  "UNETLoader",
  "CLIPLoader",
  "DualCLIPLoader",
  "VAELoader",
  "CLIPTextEncode",
  "CLIPVisionLoader",
  "CLIPVisionEncode",
  "StyleModelLoader",
  "StyleModelApply",
  "VAEEncode",
  "VAEDecode",
  "EmptyLatentImage",
  "EmptySD3LatentImage",
  "KSampler",
  "KSamplerAdvanced",
  "SamplerCustomAdvanced",
  "KSamplerSelect",
  "BasicScheduler",
  "RandomNoise",
  "BasicGuider",
  "FluxGuidance",
  "ReferenceLatent",
  "ConditioningReferenceLatent",
  "IPAdapter",
  "IPAdapterAdvanced",
  "IPAdapterModelLoader",
  "IPAdapterUnifiedLoader",
  "SaveImage",
  "InferintTinySpriteSheet",
]);
function endpoint(raw) {
  const u = new URL(raw);
  if (
    !["http:", "https:"].includes(u.protocol) ||
    !["127.0.0.1", "[::1]"].includes(u.hostname) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/"
  )
    throw Error(
      "Sprite generation requires a literal loopback ComfyUI URL, such as http://127.0.0.1:8188",
    );
  return u.origin;
}
function validate(p) {
  if (
    p?.schema !== "inferint.sprite-generator/1" ||
    p.adapter !== "comfyui" ||
    Object.keys(p).some(
      (k) =>
        ![
          "schema",
          "adapter",
          "endpoint",
          "workflow",
          "referenceNodes",
          "promptNode",
          "sizeNode",
          "outputNode",
          "budget",
          "strategy",
        ].includes(k),
    )
  )
    throw Error("Use an inferint.sprite-generator/1 ComfyUI profile");
  const base = endpoint(p.endpoint),
    w = structuredClone(p.workflow),
    ids = Object.keys(w || {});
  if (!ids.length || ids.length > 64 || JSON.stringify(w).length > 512 * 1024)
    throw Error("Use an API-format workflow of at most 64 local nodes");
  for (const id of ids) {
    const n = w[id];
    if (
      !/^\d{1,8}$/.test(id) ||
      !n ||
      !LOCAL_NODES.has(n.class_type) ||
      !n.inputs ||
      typeof n.inputs !== "object" ||
      Array.isArray(n.inputs)
    )
      throw Error(
        "Unsupported or non-local workflow node: " + (n?.class_type || id),
      );
    for (const [key, v] of Object.entries(n.inputs)) {
      if (key === "steps" && (!Number.isInteger(v) || v < 1 || v > 40))
        throw Error("Sprite sampling is bounded to 1-40 steps");
      if (key === "batch_size" && v !== 1)
        throw Error("Sprite generation requires batch size 1");
    }
  }
  const refs = p.referenceNodes;
  const strategy = p.strategy || "direct-atlas";
  if (!["direct-atlas", "anchor-rig"].includes(strategy))
    throw Error("Unknown sprite-generation strategy");
  const tinyNodes = ids.filter(
    (id) => w[id].class_type === "InferintTinySpriteSheet",
  );
  if (
    (strategy === "anchor-rig" &&
      (tinyNodes.length !== 1 ||
        p.promptNode !== tinyNodes[0] ||
        p.sizeNode !== tinyNodes[0])) ||
    (strategy === "direct-atlas" && tinyNodes.length)
  )
    throw Error(
      "The tiny anchor rig requires its dedicated strategy and bindings",
    );
  if (
    !Array.isArray(refs) ||
    !refs.length ||
    refs.length > 4 ||
    new Set(refs).size !== refs.length ||
    refs.some((id) => w[id]?.class_type !== "LoadImage")
  )
    throw Error("Bind 1-4 LoadImage nodes for reference conditioning");
  if (
    w[p.promptNode]?.class_type !==
      (strategy === "anchor-rig"
        ? "InferintTinySpriteSheet"
        : "CLIPTextEncode") ||
    typeof w[p.promptNode]?.inputs.text !== "string" ||
    w[p.outputNode]?.class_type !== "SaveImage" ||
    ids.filter((id) => w[id].class_type === "SaveImage").length !== 1 ||
    !Number.isInteger(w[p.sizeNode]?.inputs.width) ||
    !Number.isInteger(w[p.sizeNode]?.inputs.height)
  )
    throw Error(
      "Bind a text prompt, numeric canvas dimensions and one SaveImage output",
    );
  const visited = new Set(),
    visiting = new Set();
  function visit(id) {
    if (visiting.has(id)) throw Error("Workflow contains a cycle");
    if (visited.has(id)) return;
    visiting.add(id);
    for (const v of Object.values(w[id].inputs))
      if (Array.isArray(v)) {
        if (
          v.length !== 2 ||
          typeof v[0] !== "string" ||
          !Object.hasOwn(w, v[0]) ||
          !Number.isInteger(v[1]) ||
          v[1] < 0 ||
          v[1] > 64
        )
          throw Error("Invalid workflow connection");
        visit(v[0]);
      }
    visiting.delete(id);
    visited.add(id);
  }
  visit(p.outputNode);
  if ([...refs, p.promptNode, p.sizeNode].some((id) => !visited.has(id)))
    throw Error(
      "Reference, prompt and canvas nodes must actually feed the selected output",
    );
  const b = p.budget;
  if (strategy === "anchor-rig") {
    const node = w[p.promptNode];
    if (
      ids.length !== refs.length + 2 ||
      ids.some(
        (id) =>
          !refs.includes(id) && id !== p.promptNode && id !== p.outputNode,
      ) ||
      JSON.stringify(w[p.outputNode].inputs.images) !==
        JSON.stringify([p.promptNode, 0])
    )
      throw Error(
        "Tiny sprite profiles contain only explicit references, the anchor rig and its output",
      );
    refs.forEach((id, i) => {
      const imageKey = i === 0 ? "reference" : "reference" + (i + 1),
        maskKey = i === 0 ? "reference_mask" : "mask" + (i + 1);
      if (
        JSON.stringify(node.inputs[imageKey]) !== JSON.stringify([id, 0]) ||
        JSON.stringify(node.inputs[maskKey]) !== JSON.stringify([id, 1])
      )
        throw Error(
          "Every tiny sprite reference and mask must bind its explicit uploaded image",
        );
    });
    for (let i = refs.length + 1; i <= 4; i++)
      if (
        Object.hasOwn(node.inputs, "reference" + i) ||
        Object.hasOwn(node.inputs, "mask" + i)
      )
        throw Error("Undeclared extra reference");
    if (
      !b ||
      b.ramMiB < (b.compute === "gpu" ? 6144 : 10240) ||
      (b.compute === "gpu" && b.vramMiB < 4096)
    )
      throw Error(
        "Tiny sprite memory budgets must retain the qualified headroom",
      );
  }
  if (
    strategy === "anchor-rig" &&
    w[p.promptNode].inputs.compute !== b?.compute
  )
    throw Error("Tiny workflow compute must match its declared budget");
  if (
    !b ||
    Object.keys(b).some((k) => !["ramMiB", "vramMiB", "compute"].includes(k)) ||
    !["cpu", "gpu"].includes(b.compute) ||
    !Number.isInteger(b.ramMiB) ||
    b.ramMiB < 1024 ||
    !Number.isSafeInteger((b.ramMiB + 1024) * 1024 ** 2) ||
    !Number.isInteger(b.vramMiB) ||
    b.vramMiB < 0 ||
    !Number.isSafeInteger((b.vramMiB + 512) * 1024 ** 2) ||
    (b.compute === "cpu" && b.vramMiB !== 0) ||
    (b.compute === "gpu" && b.vramMiB < 1024)
  )
    throw Error(
      "Declare a conservative CPU/GPU memory budget for this workflow",
    );
  return {
    schema: p.schema,
    adapter: p.adapter,
    endpoint: base,
    workflow: w,
    referenceNodes: [...refs],
    promptNode: p.promptNode,
    sizeNode: p.sizeNode,
    outputNode: p.outputNode,
    budget: { ...b },
    strategy,
  };
}
async function body(response, max) {
  if (!response.ok) throw Error("Local image workflow HTTP " + response.status);
  const chunks = [];
  let length = 0;
  for await (const c of response.body) {
    length += c.length;
    if (length > max) {
      await response.body.cancel?.().catch(() => {});
      throw Error("Local generator response exceeds its byte budget");
    }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
function create({
  fetchImpl = fetch,
  freeMemory = () => os.freemem(),
  pollMs = 750,
  maxMs = 600000,
} = {}) {
  const MiB = 1024 ** 2;
  function budget(input) {
    const { budget: b } = validate(input);
    return { ramBytes: (b.ramMiB + 1024) * MiB,
      vramBytes: b.compute === "gpu" ? (b.vramMiB + 512) * MiB : 0,
      device: "comfy-primary" };
  }
  async function inspect(input, route) {
    const p = validate(input);
    const response = await fetchImpl(p.endpoint + route, {
      signal: AbortSignal.timeout(10000), redirect: "error",
    });
    return JSON.parse((await body(response, 8 * MiB)).toString("utf8"));
  }
  async function resources(input) {
    const stats = await inspect(input, "/system_stats");
    const device = stats.devices?.[0];
    if (input.budget.compute === "cpu" && device?.type !== "cpu")
      throw Error("A CPU budget requires a CPU-configured ComfyUI server");
    if (input.budget.compute === "gpu" && (device?.type === "cpu" || !Number.isFinite(device?.vram_total)))
      throw Error("Cannot verify ComfyUI GPU capacity");
    return { ramAvailableBytes: freeMemory(), ramTotalBytes: os.totalmem(),
      devices: [{ id: "comfy-primary", totalBytes: device?.vram_total, freeBytes: device?.vram_free }] };
  }
  async function idle(input) {
    const queue = await inspect(input, "/queue");
    return Array.isArray(queue.queue_running) && !queue.queue_running.length &&
      Array.isArray(queue.queue_pending) && !queue.queue_pending.length;
  }
  async function prepare(input, {references, handoff}) {
    const p = validate(input);
    if (references.length !== p.referenceNodes.length)
      throw Error("This workflow expects exactly " + p.referenceNodes.length + " reference image(s)");
    if (handoff && !await idle(p)) throw Error("Wait for the local ComfyUI queue to become idle");
  }
  async function generate(
    input,
    { references, style, prompt, signal, progress = () => {} },
  ) {
    const p = validate(input);
    if (references.length !== p.referenceNodes.length)
      throw Error(
        "This workflow expects exactly " +
          p.referenceNodes.length +
          " reference image(s)",
      );
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(maxMs)]),
      client = crypto.randomUUID();
    let promptId = null,
      submitting = false;
    const request = async (
      route,
      options = {},
      max = 8 * 1024 ** 2,
      active = deadline,
    ) =>
      body(
        await fetchImpl(p.endpoint + route, {
          ...options,
          redirect: "error",
          signal: AbortSignal.any([active, AbortSignal.timeout(15000)]),
        }),
        max,
      );
    const json = async (route, options, active) =>
      JSON.parse(
        (await request(route, options, 8 * 1024 ** 2, active)).toString("utf8"),
      );
    const post = (data) => ({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    try {
      const stats = await json("/system_stats");
      if (freeMemory() < (p.budget.ramMiB + 1024) * 1024 ** 2)
        throw Error(
          "Insufficient free RAM for the declared sprite-generation budget",
        );
      const device = stats.devices?.[0];
      if (
        p.budget.compute === "gpu" &&
        (!device ||
          !Number.isFinite(device.vram_free) ||
          device.vram_free < (p.budget.vramMiB + 512) * 1024 ** 2)
      )
        throw Error("Insufficient or unknown free VRAM for this workflow");
      if (p.budget.compute === "cpu" && device?.type !== "cpu")
        throw Error("A CPU budget requires a CPU-configured ComfyUI server");
      const workflow = structuredClone(p.workflow);
      progress("uploading references");
      for (let i = 0; i < references.length; i++) {
        deadline.throwIfAborted();
        const r = references[i],
          mime = require("../../vision/image.cjs").header(r.bytes).mime,
          form = new FormData(),
          filename =
            "inferint-sprite-" +
            client +
            "-" +
            i +
            (mime === "image/png" ? ".png" : ".jpg");
        form.append("image", new Blob([r.bytes], { type: mime }), filename);
        form.append("type", "input");
        form.append("subfolder", "inferint-sprites");
        form.append("overwrite", "false");
        const uploaded = await json("/upload/image", {
          method: "POST",
          body: form,
        });
        if (
          uploaded.name !== filename ||
          uploaded.subfolder !== "inferint-sprites" ||
          uploaded.type !== "input"
        )
          throw Error("Unexpected local reference upload identity");
        workflow[p.referenceNodes[i]].inputs.image =
          "inferint-sprites/" + filename;
      }
      workflow[p.promptNode].inputs.text =
        (p.strategy === "anchor-rig"
          ? require("../manifest.cjs").ANCHOR_PROMPT
          : prompt) +
        (style
          ? "\nAdditional style hints: " +
            (p.strategy === "anchor-rig"
              ? style.split(/\s+/).slice(0, 24).join(" ")
              : style)
          : "");
      workflow[p.sizeNode].inputs.width = 1024;
      workflow[p.sizeNode].inputs.height = 512;
      workflow[p.outputNode].inputs.filename_prefix =
        "inferint-sprites/" + client;
      progress("submitting local workflow");
      submitting = true;
      const queued = await json(
        "/prompt",
        post({ prompt: workflow, client_id: client }),
      );
      if (
        typeof queued.prompt_id !== "string" ||
        !/^[a-zA-Z0-9_-]{1,100}$/.test(queued.prompt_id)
      )
        throw Error("Local workflow did not return a valid job identity");
      promptId = queued.prompt_id;
      submitting = false;
      progress("creating sprite sheet");
      while (true) {
        deadline.throwIfAborted();
        const history = (
          await json("/history/" + encodeURIComponent(promptId))
        )[promptId];
        if (history) {
          if (history.status?.status_str === "error")
            throw Error(
              "Local sprite workflow failed; inspect ComfyUI for model/node details",
            );
          if (history.status?.completed) {
            const images = history.outputs?.[p.outputNode]?.images;
            if (!Array.isArray(images) || images.length !== 1)
              throw Error("The workflow must return one PNG sprite atlas");
            const image = images[0];
            if (
              image.type !== "output" ||
              typeof image.filename !== "string" ||
              !/^[a-zA-Z0-9_. -]+\.png$/.test(image.filename) ||
              image.filename.includes("..") ||
              typeof image.subfolder !== "string" ||
              image.subfolder
                .split("/")
                .some((x) => x === ".." || x.includes("\\") || x.includes(":"))
            )
              throw Error("Invalid local output identity");
            const query = new URLSearchParams({
              filename: image.filename,
              subfolder: image.subfolder,
              type: "output",
            });
            progress("validating sprite sheet");
            return await request("/view?" + query, {}, 5 * 1024 ** 2);
          }
        }
        await new Promise((resolve, reject) => {
          const timer = setTimeout(done, pollMs);
          function done() {
            deadline.removeEventListener("abort", abort);
            resolve();
          }
          function abort() {
            clearTimeout(timer);
            deadline.removeEventListener("abort", abort);
            reject(deadline.reason);
          }
          deadline.addEventListener("abort", abort, { once: true });
          if (deadline.aborted) abort();
        });
      }
    } catch (e) {
      if (
        submitting &&
        !promptId &&
        !/^Local image workflow HTTP [45]/.test(e.message)
      )
        throw Error(
          "Local workflow submission outcome is unknown. Check the ComfyUI queue before trying again. " +
            e.message,
        );
      throw e;
    } finally {
      if (deadline.aborted && promptId)
        await json(
          "/queue",
          post({ delete: [promptId] }),
          AbortSignal.timeout(3000),
        ).catch(() => {});
    }
  }
  return {
    validate,
    budget, resources, prepare,
    cleanupConfirmed: (_recover, record) => idle(record.profile),
    generate,
    describe: (p) =>
      "Server: " +
      p.endpoint +
      "\nReference images: " +
      p.referenceNodes.length +
      "\nWorkflow nodes: " +
      Object.keys(p.workflow).length +
      (p.strategy === "anchor-rig"
        ? "\nStrategy: one model anchor and offline animation rig"
        : "\nStrategy: direct atlas generation") +
      "\nDeclared RAM/VRAM budget: " +
      p.budget.ramMiB +
      " / " +
      p.budget.vramMiB +
      " MiB",
  };
}
module.exports = { validate, endpoint, create, LOCAL_NODES };
