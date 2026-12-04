"use strict";
// Aspect-preserving display scaling. No generation or model access at runtime.
(() => {
  const api = window.avatarDisplay,
    canvas = document.querySelector("canvas"),
    context = canvas.getContext("2d");
  let loaded = null,
    ticket = 0,
    settings = {},
    shown = true,
    requested = { name: "idle", durationMs: null };
  const player = new window.InferintSpritePlayer({
    draw: (frame) => {
      if (!frame) {
        context.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }
      canvas.width = frame.width;
      canvas.dataset.sequence = frame.name;
      canvas.height = frame.height;
      context.imageSmoothingEnabled = settings.upscaling === "smooth";
      context.drawImage(
        frame.image,
        frame.x,
        frame.y,
        frame.width,
        frame.height,
        0,
        0,
        frame.width,
        frame.height,
      );
      canvas.style.imageRendering =
        frame.presentation === "static" || settings.upscaling === "smooth"
          ? "auto"
          : "pixelated";
    },
  });
  function visible() {
    player.set_visible(shown && !document.hidden);
    if (shown && !document.hidden) applySequence();
  }
  function applySequence() {
    if (requested.name === "idle") player.stop();
    else
      player.play_sequence(requested.name, {
        priority: 2,
        durationMs: requested.durationMs,
      });
  }
  async function update(data) {
    settings = data.settings || {};
    canvas.style.opacity = String(settings.opacity ?? 0.9);
    const a = data.active;
    player.enable(!!settings.enabled && settings.position === "window");
    visible();
    if (!a) {
      loaded = null;
      ticket++;
      player.set_sheet(null);
      return;
    }
    if (loaded === a.id) {
      applySequence();
      return;
    }
    const current = ++ticket,
      image = new Image();
    image.src = a.imageData;
    await image.decode();
    if (current !== ticket) return;
    loaded = a.id;
    player.set_sheet({ image, manifest: a.manifest });
    applySequence();
  }
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  player.set_reduced_motion(motion.matches);
  motion.addEventListener("change", () =>
    player.set_reduced_motion(motion.matches),
  );
  document.addEventListener("visibilitychange", visible);
  api.onEvent((event) => {
    if (event.kind === "settings") update(event).catch(fail);
    if (event.kind === "visible") {
      shown = event.visible;
      visible();
    }
    if (event.kind === "sequence") {
      requested = { name: event.name, durationMs: event.durationMs };
      applySequence();
    }
  });
  function fail(e) {
    document.getElementById("hint").textContent =
      "Avatar unavailable: " + e.message;
    player.enable(false);
  }
  window.addEventListener("beforeunload", () => {
    ticket++;
    player.destroy();
  });
  api.read().then(update).catch(fail);
})();
