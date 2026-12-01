"use strict";
// Native pickers are the only import boundary. Renderer requests never supply
// arbitrary paths, execute workflow scripts, or enable a cloud image provider.
function registerSpriteDesktop({
  root,
  handle,
  window,
  dialog,
  push,
  nativeImage,
  generators,
}) {
  const { SpriteService, read } = require("./service.cjs");
  let service;
  try {
    service = new SpriteService({
      root,
      generators: generators || {
        comfyui: require("./generators/comfyui.cjs").create(),
      },
      decode: (bytes, info) => {
        const image = nativeImage.createFromBuffer(bytes);
        if (image.isEmpty()) return false;
        const size = image.getSize();
        return size.width === info.width && size.height === info.height;
      },
      changed: (status) => push("sprite", { kind: "status", status }),
    });
  } catch (e) {
    handle("sprite-status", () => ({
      settings: { enabled: false },
      avatars: [],
      warning: "Avatar display unavailable: " + e.message,
    }));
    return { close() {} };
  }
  handle("sprite-status", () => service.status());
  handle("sprite-active", () => service.active());
  handle("sprite-settings", (p) => service.save(p));
  handle("sprite-import", async () => {
    const pick = await dialog.showOpenDialog(window(), {
      title: "Choose a sprite-sheet manifest",
      properties: ["openFile"],
      filters: [{ name: "Sprite sheet JSON", extensions: ["json"] }],
    });
    if (pick.canceled) return { cancelled: true };
    return service.importFile(pick.filePaths[0]);
  });
  handle("sprite-generator-import", async () => {
    const pick = await dialog.showOpenDialog(window(), {
      title: "Choose a local sprite-generation workflow profile",
      properties: ["openFile"],
      filters: [{ name: "Local workflow JSON", extensions: ["json"] }],
    });
    if (pick.canceled) return { cancelled: true };
    const profile = JSON.parse(read(pick.filePaths[0], 512 * 1024)),
      adapter = service.adapter(profile),
      validated = adapter.validate(profile);
    const answer = await dialog.showMessageBox(window(), {
      type: "question",
      title: "Use this local avatar workflow?",
      message: "Save this local sprite-generation workflow?",
      detail:
        (adapter.describe?.(validated) ||
          "Local workflow adapter: " + profile.adapter) +
        "\n\nUse a reference-conditioned workflow you trust. No models, plugins or servers will be installed or started. Generation runs only after you choose reference images and request it.",
      buttons: ["Cancel", "Save local workflow"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (answer.response !== 1) return { cancelled: true };
    return service.configure(validated);
  });
  handle("sprite-generate", async (p) => {
    if (!p || typeof p.style !== "string" || p.style.length > 500)
      throw Error("Use up to 500 style characters");
    if (!service.generationProfile)
      throw Error("Set up a local reference-image workflow first");
    const pick = await dialog.showOpenDialog(window(), {
      title: "Choose 1–4 avatar reference images for the local workflow",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "PNG and JPEG", extensions: ["png", "jpg", "jpeg"] }],
    });
    if (pick.canceled) return { cancelled: true };
    if (pick.filePaths.length < 1 || pick.filePaths.length > 4)
      throw Error("Choose 1–4 reference images");
    const references = pick.filePaths.map((file) => ({
      bytes: read(file, 5 * 1024 ** 2),
    }));
    return service.generate(references, p.style);
  });
  handle("sprite-cancel", () => service.cancel());
  return {
    close: () => service.close(),
    service,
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
    set_sheet(file) {
      return service.importFile(file);
    },
  };
}
module.exports = { registerSpriteDesktop };
