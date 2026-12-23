"use strict";
// Native pickers own paths. Renderer actions choose catalog IDs and bounded text.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
function registerSpriteDesktop({
  root,
  handle,
  window,
  dialog,
  push,
  nativeImage,
  generators,
  host,
  BrowserWindow,
  ipcMain,
  builtinRoot = path.join(__dirname, "../../resources/sprite/starters"),
  assetOptions = {},
}) {
  const { SpriteService, read } = require("./service.cjs"),
    { LocalAssets } = require("./local-assets.cjs"),
    { Handoff } = require("./handoff.cjs");
  const assets = new LocalAssets({ root, ...assetOptions });
  let service,
    setupController = null,
    setupPromise = null,
    setupReview = false,
    choices = { options: [] },
    customProfile = null;
  let builtins = [];
  try {
    const catalog = JSON.parse(
      read(path.join(builtinRoot, "catalog.json"), 65536),
    );
    builtins = catalog.avatars.map((a) => {
      if (!/^[a-z0-9-]{1,40}$/.test(a.id) || a.file !== a.id + "/manifest.json")
        throw Error("Invalid starter catalog");
      return { id: a.id, name: a.name, file: path.join(builtinRoot, a.file) };
    });
  } catch {}
  const local = require("./generators/klein.cjs").create({
    assets,
    nativeImage,
    root,
    styleFile: path.join(builtinRoot, "style.png"),
  });
  // Only the import dialog can approve lending models to an external
  // workflow. An imported file cannot opt itself in or change the grant.
  const grantFile = path.join(root, "sprite-display", "custom-handoff.json");
  const identity = p => crypto.createHash("sha256").update(JSON.stringify(p)).digest("hex");
  function approved(p) {
    try {
      return JSON.parse(read(grantFile, 1024)).workflow === identity(p);
    } catch { return false; }
  }
  const adapters = {
    comfyui: require("./generators/comfyui.cjs").create(),
    "klein-local": local,
    ...generators,
  };
  function provider(profile) {
    const adapter = service.adapter(profile);
    if (profile.adapter === "comfyui" && !approved(profile))
      throw Error("Reapprove this local workflow before using model handoff");
    return adapter;
  }
  const status = () => ({
    ...service.status(),
    customGeneratorConfigured: !!customProfile,
    customCompute: customProfile?.budget?.compute,
    customHandoff: !!customProfile && approved(customProfile),
    localGenerator: assets.status(),
    generationChoices: choices.options || [],
    generationWarning: choices.warning || null,
  });
  let display = null;
  const changed = () => {
    if (service) {
      push("sprite", { kind: "status", status: status() });
      display?.sync();
    }
  };
  const handoff = host
    ? new Handoff({
        root,
        host,
        resources: p => provider(p).resources(p),
        budget: p => provider(p).budget(p),
        cleanupConfirmed: (recover, record) => {
          if (record.profile?.adapter === "comfyui" && !record.released.length) return true;
          return provider(record.profile).cleanupConfirmed(recover, record);
        },
        onChange: changed,
      })
    : null;
  if (handoff) handoff.supports = p => {
    if (p.adapter === "comfyui" && !approved(p)) return false;
    const adapter = service.adapter(p);
    return ["budget", "resources", "cleanupConfirmed"].every(k => typeof adapter[k] === "function");
  };
  try {
    service = new SpriteService({
      root,
      builtins,
      handoff,
      generators: adapters,
      decode: (bytes, info) => {
        const image = nativeImage.createFromBuffer(bytes);
        if (image.isEmpty()) return false;
        const size = image.getSize();
        return size.width === info.width && size.height === info.height;
      },
      changed,
    });
  } catch (e) {
    handle("sprite-status", () => ({
      settings: { enabled: false },
      avatars: [],
      warning: "Avatar display unavailable: " + e.message,
    }));
    return { close() {}, busy: () => false };
  }
  if (BrowserWindow && ipcMain) {
    display = require("./display-window.cjs").createDisplayWindow({
      BrowserWindow,
      ipcMain,
      service: () => service,
      onError: (e) => {
        service.warning = "Avatar window: " + e.message;
        push("sprite", { kind: "status", status: status() });
      },
    });
    display.sync();
    window()?.once("closed", () => {
      display?.close();
      display = null;
    });
  }
  handle("sprite-window-sequence", (name) => {
    display?.sequence(name);
    return true;
  });
  if (service.generationProfile?.adapter === "comfyui")
    customProfile = service.generationProfile;
  try {
    const p = JSON.parse(
      read(path.join(service.root, "custom-generator.json"), 512 * 1024),
    );
    customProfile = service.adapter(p).validate(p);
  } catch {}
  async function refreshOptions() {
    choices = await local.options();
    changed();
    return { ...choices, ...status() };
  }
  function referencePng(bytes) {
    require("../vision/image.cjs").header(bytes);
    let im = nativeImage.createFromBuffer(bytes);
    if (im.isEmpty()) throw Error("Reference could not be decoded");
    const s = im.getSize(),
      scale = Math.min(1, 512 / s.width, 512 / s.height);
    if (scale < 1)
      im = im.resize({
        width: Math.max(1, Math.round(s.width * scale)),
        height: Math.max(1, Math.round(s.height * scale)),
        quality: "best",
      });
    return im.toPNG();
  }
  async function chooseReference() {
    const pick = await dialog.showOpenDialog(window(), {
      title: "Choose an avatar reference image",
      properties: ["openFile"],
      filters: [{ name: "PNG and JPEG", extensions: ["png", "jpg", "jpeg"] }],
    });
    if (pick.canceled) return { cancelled: true };
    const file = pick.filePaths[0];
    service.setReference(
      referencePng(read(file, 5 * 1024 ** 2)),
      path.basename(file),
    );
    return status();
  }
  async function nativeProfile(backend) {
    await refreshOptions();
    if (!choices.options.some((o) => o.id === backend && o.available))
      throw Error("Choose an available CPU or GPU backend");
    return local.validate({
      schema: "inferint.sprite-generator/1",
      adapter: "klein-local",
      backend,
    });
  }
  handle("sprite-status", status);
  handle("sprite-sheet-preview", id => {
    const { image } = service.load(id);
    return { imageData: "data:image/png;base64," + image.toString("base64") };
  });
  handle("sprite-active", () => service.active());
  handle("sprite-settings", (p) => service.save(p));
  handle("sprite-starter", (id) => service.selectBuiltin(id));
  handle("sprite-reference", chooseReference);
  handle("sprite-reference-preview", () => {
    try {
      return {
        imageData:
          "data:image/png;base64," +
          service.reference().bytes.toString("base64"),
      };
    } catch {
      return null;
    }
  });
  handle("sprite-use-static", () => {
    const r = service.reference();
    return service.importStatic(r.bytes, r.name + " (static)");
  });
  handle("sprite-import", async () => {
    const pick = await dialog.showOpenDialog(window(), {
      title: "Choose a sprite-sheet manifest",
      properties: ["openFile"],
      filters: [{ name: "Sprite sheet JSON", extensions: ["json"] }],
    });
    if (pick.canceled) return { cancelled: true };
    return service.importFile(pick.filePaths[0]);
  });
  handle("sprite-format", () => ({
    schema: require("../../schemas/sprite-sheet.schema.json"),
    example: require("./workflow.cjs").manifest("My avatar"),
    requirements:
      "PNG plus a sibling JSON file. All six sequences are required. Grid cells are equal sized, no gutters. Up to 128 cells, 512 pixels per cell edge and 4096 pixels per sheet edge. Frames are numbered from zero, left to right then top to bottom. PNG up to 5 MiB; JSON up to 64 KiB. The importer checks actual dimensions, frame bounds and decoding. See docs/SPRITE_SHEET_FORMAT.md.",
  }));
  handle("sprite-generation-options", refreshOptions);
  handle("sprite-generation-plan", async (p) => {
    const profile = p?.backend === "custom" && customProfile && approved(customProfile)
      ? customProfile : await nativeProfile(p?.backend);
    return handoff
      ? handoff.preview(profile)
      : {
          requirement: local.budget(profile),
          hardware: await assets.hardware(),
          targets: [],
          needsRelease: false,
        };
  });
  handle("sprite-generator-setup", async () => {
    if (service.job || setupPromise || setupReview)
      throw Error("Finish the current avatar operation first");
    const s = assets.status();
    if (!s.supported) throw Error(s.reason);
    setupReview = true;
    let answer;
    try {
      answer = await dialog.showMessageBox(window(), {
        type: "question",
        title: "Set up optional local avatar generation",
        message: "Prepare the local Klein image generator?",
        detail:
          "About " +
          (s.bytes / 1e9).toFixed(2) +
          " GB of pinned model/runtime files will be downloaded unless verified local copies are available. Models: Apache-2.0; runtime: MIT with included notices. CPU and Vulkan generation are local and optional. Nothing is unloaded during setup. Saved sheets and static images work without this download.",
        buttons: ["Cancel", "Prepare local generator"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
    } finally {
      setupReview = false;
    }
    if (answer.response !== 1) return { cancelled: true };
    if (service.job || setupPromise)
      throw Error("Another avatar operation started during setup review");
    setupController = new AbortController();
    service.job = {
      id: crypto.randomUUID(),
      phase: "Preparing optional generator",
      controller: setupController,
    };
    changed();
    setupPromise = assets.install({
      signal: setupController.signal,
      progress: (phase) => {
        service.job.phase = phase;
        changed();
      },
    });
    try {
      await setupPromise;
      service.warning = null;
      return await refreshOptions();
    } catch (e) {
      service.warning = e.message;
      throw e;
    } finally {
      setupPromise = null;
      setupController = null;
      service.job = null;
      changed();
    }
  });
  handle("sprite-generator-import", async () => {
    if (handoff?.pending() || service.running) throw Error("Finish generation or recovery first");
    const pick = await dialog.showOpenDialog(window(), {
      title: "Choose a local sprite-generation workflow profile",
      properties: ["openFile"],
      filters: [{ name: "Local workflow JSON", extensions: ["json"] }],
    });
    if (pick.canceled) return { cancelled: true };
    const profile = JSON.parse(read(pick.filePaths[0], 512 * 1024));
    if (profile.adapter !== "comfyui")
      throw Error(
        "Custom profile imports use the local ComfyUI adapter; choose built-in CPU/Vulkan options for Klein",
      );
    const adapter = service.adapter(profile),
      validated = adapter.validate(profile),
      answer = await dialog.showMessageBox(window(), {
        type: "question",
        title: "Use this local avatar workflow?",
        message: "Save this local sprite-generation workflow?",
        detail:
          (adapter.describe?.(validated) ||
            "Local workflow adapter: " + profile.adapter) +
          "\n\nSave only keeps existing models loaded. Allow handoff lets this workflow use the saved reference in chat and temporarily unload authorized local models when memory is tight. Inferint restores them after the queue clears. If ComfyUI retains weights, free them there and retry recovery.",
        buttons: ["Cancel", "Save only", "Save and allow handoff"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
    if (![1, 2].includes(answer.response)) return { cancelled: true };
    if (handoff?.pending() || service.running) throw Error("Finish generation or recovery first");
    require("../core.cjs").atomic(grantFile, {workflow: answer.response === 2 ? identity(validated) : null});
    const configured = service.configure(validated);
    customProfile = validated;
    require("../core.cjs").atomic(
      path.join(service.root, "custom-generator.json"),
      validated,
    );
    return configured;
  });
  handle("sprite-generate", async (p) => {
    if (!p || typeof p.style !== "string" || p.style.length > 500)
      throw Error("Use up to 500 style characters");
    let refs;
    if (p.backend && p.backend !== "custom") {
      const profile = await nativeProfile(p.backend);
      refs = [{ bytes: service.reference().bytes }];
      service.configure(profile);
    } else {
      if (customProfile) service.configure(customProfile);
      if (service.generationProfile?.adapter !== "comfyui")
        throw Error("Choose a generation backend and reference image first");
      const pick = await dialog.showOpenDialog(window(), {
        title: "Choose 1–4 avatar reference images for the local workflow",
        properties: ["openFile", "multiSelections"],
        filters: [{ name: "PNG and JPEG", extensions: ["png", "jpg", "jpeg"] }],
      });
      if (pick.canceled) return { cancelled: true };
      if (pick.filePaths.length < 1 || pick.filePaths.length > 4)
        throw Error("Choose 1–4 reference images");
      refs = pick.filePaths.map((f) => ({ bytes: read(f, 5 * 1024 ** 2) }));
    }
    try {
      return await service.generate(refs, p.style);
    } finally {
      await refreshOptions().catch(() => {});
    }
  });
  handle("sprite-cancel", (request) => {
    if (request != null) {
      if (!service.job || request.jobId !== service.job.id)
        throw Error("That image job is no longer active");
      return service.cancel();
    }
    setupController?.abort(Error("Generator setup cancelled"));
    service.cancel();
    return status();
  });
  handle("sprite-recover", async () => {
    if (!handoff) return status();
    await handoff.recover();
    service.warning = null;
    changed();
    return status();
  });
  // UA-I01 stage 2.4: the chat-exposed generation entry. Same authority as
  // the sprite-generate portal action — the saved avatar reference plus an
  // available backend — minus the desktop pickers. Returns the produced
  // avatar id so the chat tool can index the sheet in the artifact registry.
  // Every refusal is honest and actionable; no silent substitution ever.
  async function generateFromChat(style, chatId, compute, signal) {
    if (typeof style !== "string" || !style.trim() || style.length > 500)
      throw Error("Use 1-500 style characters");
    if (service.job || service.running)
      throw Error("Avatar creation is already running");
    let ref;
    try {
      ref = service.reference();
    } catch {
      throw Error(
        "No avatar reference image is set. Choose one in Image Studio before generating from chat.",
      );
    }
    const current = service.generationProfile;
    if (current?.adapter === "comfyui") {
      if (!approved(current)) throw Error("Import the workflow in Image Studio and allow handoff to use it in chat.");
      if (current.referenceNodes.length !== 1) throw Error("This workflow needs multiple references. Run it in Image Studio.");
      if (compute && compute !== current.budget.compute)
        throw Error("This ComfyUI workflow uses " + current.budget.compute.toUpperCase() +
          ". Select a matching workflow and server in Image Studio.");
      signal?.throwIfAborted();
      return generateSheet(ref, style, chatId, current);
    }
    await refreshOptions();
    signal?.throwIfAborted();
    const plan = require("./image-compute.cjs").planImage(choices, current?.backend, compute);
    let backend = plan.backend;
    if (plan.offerCpu) {
      const gpu = backend !== "CPU";
      const answer = await dialog.showMessageBox(window(), {
        type: "question", title: "Image generation",
        message: gpu ? "Use CPU for this image to save GPU memory?" :
          "Only CPU image generation is available. Continue?",
        detail: (gpu ? "GPU generation may need to unload and restore models. " : "") +
          (plan.cpuFits ? "The image fits in available system RAM. " : "Freeing system RAM may require unloading models. ") +
          "A CPU sheet can take tens of minutes. This choice applies to this image only and leaves chat settings unchanged.",
        buttons: gpu ? ["Use CPU for image", "Use GPU for image", "Cancel"] : ["Use CPU for image", "Cancel"],
        defaultId: 0, cancelId: gpu ? 2 : 1, noLink: true,
      });
      signal?.throwIfAborted();
      if (answer.response === 0) backend = "CPU";
      else if (!gpu || answer.response !== 1) throw Error("Image generation cancelled");
    }
    if (current !== service.generationProfile) throw Error("Image workflow changed. Try again.");
    const profile = local.validate({ schema: "inferint.sprite-generator/1", adapter: "klein-local", backend });
    return generateSheet(ref, style, chatId, profile);
  }
  async function generateSheet(ref, style, chatId, profile) {
    const result = await service.generate([{ bytes: ref.bytes }], style, chatId, profile);
    const avatarId = result?.settings?.activeId;
    if (!avatarId)
      throw Error("Generation finished but produced no avatar sheet");
    return { status: result, avatarId, backend: profile.backend || profile.budget.compute.toUpperCase() };
  }
  return {
    service,
    assets,
    local,
    handoff,
    status,
    display,
    generateFromChat,
    busy: () => !!handoff?.active || !!handoff?.pending(),
    inferenceHeld: () =>
      !!handoff?.pending() && handoff.record?.stage !== "waiting",
    assertAction(name) {
      if (
        !this.busy() ||
        name.startsWith("sprite-") ||
        name.endsWith("-status")
      )
        return;
      if (
        /^(send|submit-prompt|project-|prompt-|task-(?:start|answer|resume|run|create)|runner|save-profile|control-|config-native-|optimization-|session-|deployment-|backup-|lifecycle-|master-prompt-|memory-|worker-|connect|refresh|new-chat|delete-chat|chat-|voice-|speech-|vision-|cowork-)/.test(
          name,
        )
      )
        throw Error(
          "Avatar generation is holding inference resources; finish, cancel or recover it first",
        );
    },
    async close() {
      display?.close();
      display = null;
      setupController?.abort(Error("Inferint is closing"));
      await service.close();
      await setupPromise?.catch(() => {});
    },
    play_sequence(name) {
      if (
        !service.config.enabled ||
        ![
          "idle",
          "talk",
          "blink",
          "thinking",
          "working",
          "success",
          "error",
          "warning",
        ].includes(name)
      )
        return false;
      push("sprite", { kind: "sequence", name });
      return true;
    },
    stop() {
      push("sprite", { kind: "stop" });
    },
    set_sheet: (file) => service.importFile(file),
  };
}
module.exports = { registerSpriteDesktop };
