"use strict";
// Presentation-only events cannot grant tools, alter a request or trigger generation.
(() => {
  const api = window.inferint,
    $ = (id) => document.getElementById(id);
  let initialized = false,
    state = null,
    player = null,
    host,
    promptRow,
    messageStage,
    canvas,
    context,
    openButton,
    dialog,
    statusLine,
    selection = () => ({}),
    snapshot = () => ({}),
    loaded = null,
    epoch = 0,
    lastReply = null,
    lastChat = null,
    speaking = false,
    controls = {},
    selectedBackend = "",
    planEpoch = 0,
    referenceKey = null;
  const node = (tag, text) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const fail = (e) => {
    if (statusLine)
      statusLine.textContent = String(e?.message || e).replace(
        /^Error invoking remote method '[^']+': Error: /,
        "",
      );
  };
  async function call(name, p) {
    return api.call(name, p);
  }
  function visible() {
    const chat = $("view-chat");
    return (
      !document.hidden &&
      !chat.hidden &&
      (chat.checkVisibility
        ? chat.checkVisibility({ visibilityProperty: true })
        : chat.getClientRects().length > 0)
    );
  }
  function draw(frame) {
    host.dataset.sequence = frame?.name || "";
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!frame) return;
    canvas.style.imageRendering =
      frame.presentation === "static" || state?.settings.upscaling === "smooth"
        ? "auto"
        : "pixelated";
    if (canvas.width !== frame.width || canvas.height !== frame.height) {
      canvas.width = frame.width;
      canvas.height = frame.height;
      context.imageSmoothingEnabled = false;
    }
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
  }
  function label(text, input) {
    const l = node("label", text);
    l.append(input);
    return l;
  }
  function button(text, fn) {
    const b = node("button", text);
    b.type = "button";
    b.onclick = () => Promise.resolve().then(fn).catch(fail);
    return b;
  }
  async function refresh() {
    state = await call("sprite-status");
    render();
    await load();
  }
  async function load(force = false) {
    if (!state?.settings.enabled || !state.settings.activeId) {
      epoch++;
      loaded = null;
      player.enable(false);
      player.set_sheet(null);
      return;
    }
    if (!force && loaded === state.settings.activeId) return;
    const ticket = ++epoch,
      active = await call("sprite-active");
    if (ticket !== epoch || !active) return;
    const image = new Image();
    image.src = active.imageData;
    await image.decode();
    if (
      ticket !== epoch ||
      !state.settings.enabled ||
      state.settings.activeId !== active.id
    )
      return;
    loaded = active.id;
    player.set_sheet({ image, manifest: active.manifest });
    player.enable(true);
    player.set_visible(visible());
    reconcile();
  }
  function showChatProgress() {
    const box = $("image-job-status");
    if (!box || !state || api.remote) return;
    const { job, handoff } = state;
    const restoring = handoff?.stage === "restoring";
    const recovery = handoff?.needsRecovery;
    const visible = recovery || (job?.chatId && job.chatId === selection().chatId);
    box.hidden = !visible;
    if (!visible) { box.replaceChildren(); return; }
    const text = recovery ? "Model recovery required. " + (handoff.error || "Check the previous image job.")
      : restoring ? "Restoring inference models and chat context…"
      : job.cancelling ? "Stopping image generation and checking cleanup…"
      : "Image generation" + (job.backend ? " · " + job.backend : "") + " · " + job.phase;
    if (box.dataset.message === text && box.childNodes.length) return;
    box.dataset.message = text;
    box.replaceChildren(node("span", text));
    if (recovery) box.append(button("Review recovery", () => optionsDialog()));
  }
  function render() {
    if (!state) return;
    showChatProgress();
    const s = state.settings || {};
    host.hidden = !s.enabled || !s.activeId || s.position === "window";
    const parent =
      s.position === "prompt"
        ? promptRow
        : s.position === "background"
          ? messageStage
          : $("view-chat");
    if (host.parentElement !== parent) parent.prepend(host);
    promptRow.classList.toggle(
      "sprite-with-prompt",
      !!s.enabled && !!s.activeId && s.position === "prompt",
    );
    messageStage.classList.toggle(
      "sprite-with-background",
      !!s.enabled && !!s.activeId && s.position === "background",
    );
    $("view-chat").classList.toggle(
      "sprite-enabled",
      !!s.enabled && !!s.activeId,
    );
    host.className = "sprite-ambient sprite-" + s.position;
    host.style.setProperty("--sprite-size", (s.size || 192) + "px");
    host.style.setProperty("--sprite-opacity", String(s.opacity ?? 0.9));
    $("view-chat").style.setProperty("--sprite-size", (s.size || 192) + "px");
    $("view-chat").classList.toggle(
      "sprite-reserve-side",
      !!s.enabled && !!s.activeId && s.position === "side",
    );
    if (controls.enabled) {
      controls.enabled.checked = !!s.enabled;
      controls.opacity.value = String(s.opacity ?? 0.9);
      controls.position.value = s.position || "prompt";
      controls.upscaling.value = s.upscaling || "pixelated";
      controls.size.value = String(s.size || 192);
      controls.avatar.replaceChildren(
        new Option("No avatar", ""),
        ...(state.avatars || []).map((a) => new Option(a.name, a.id)),
      );
      controls.avatar.value = s.activeId || "";
      const choices = [...(state.generationChoices || [])];
      if (
        state.customGeneratorConfigured ||
        state.generator?.adapter === "comfyui"
      )
        choices.push({
          id: "custom",
          name: "Custom local ComfyUI workflow" + (state.customCompute ? " · " + state.customCompute.toUpperCase() : ""),
          available: true,
        });
      if (!choices.some((o) => o.id === selectedBackend && o.available))
        selectedBackend =
          (state.generator?.adapter === "comfyui" && "custom") ||
          choices.find((o) => o.available && o.id === state.generator?.backend)
            ?.id ||
          choices.find((o) => o.available && /^(Vulkan|ROCm)/.test(o.id))?.id ||
          choices.find((o) => o.available)?.id ||
          "";
      controls.backend.replaceChildren(
        new Option("Choose a generation backend", ""),
        ...choices.map((o) => {
          const option = new Option(
            o.name + (o.available ? "" : " · unavailable"),
            o.id,
          );
          option.disabled = !o.available;
          option.title = o.reason || "";
          return option;
        }),
      );
      controls.backend.value = selectedBackend;
      controls.backend.disabled = !!state.job;
      controls.generate.disabled =
        !!state.job ||
        !!state.handoff?.needsRecovery ||
        !selectedBackend ||
        (selectedBackend !== "custom" && !state.reference?.ready);
      controls.generate.textContent =
        selectedBackend === "custom"
          ? "Choose references and create…"
          : "Generate sprite sheet";
      controls.setup.disabled = !!state.job;
      controls.import.disabled = !!state.job;
      controls.cancel.disabled = !state.job;
      controls.install.disabled =
        !!state.job || state.localGenerator?.supported === false;
      controls.install.textContent = state.localGenerator?.installed
        ? "Verify optional generator…"
        : "Prepare optional local generator…";
      controls.reference.disabled = !!state.job;
      controls.static.disabled = !!state.job || !state.reference?.ready;
      controls.starter.disabled = !!state.job;
      controls.useStarter.disabled = !!state.job;
      controls.recover.hidden = !state.handoff?.needsRecovery;
      controls.recover.disabled = !!state.job;
      controls.referenceLabel.textContent =
        state.reference?.name ||
        "No reference selected. A picture can be used directly without a generation model.";
      if (state.reference?.key !== referenceKey) {
        referenceKey = state.reference?.key;
        call("sprite-reference-preview")
          .then((p) => {
            if (p?.imageData) {
              controls.referencePreview.src = p.imageData;
              controls.referencePreview.hidden = false;
            } else {
              controls.referencePreview.removeAttribute("src");
              controls.referencePreview.hidden = true;
            }
          })
          .catch(fail);
      }
      statusLine.textContent =
        state.warning ||
        (state.handoff?.needsRecovery && state.handoff.error) ||
        (state.job
          ? "Creating avatar: " + state.job.phase
          : state.generator
            ? "Local workflow: " +
              state.generator.adapter +
              " · " +
              (state.generator.backend || state.generator.endpoint)
            : "Choose a starter avatar, use a static picture or import a sheet. Local generation is optional.");
    }
  }
  async function refreshGeneration() {
    state = await call("sprite-generation-options");
    render();
    await refreshPlan();
  }
  async function refreshPlan() {
    const ticket = ++planEpoch;
    if (!controls.plan) return;
    const cpu = state?.generationChoices?.find(o => o.id === "CPU" && o.available);
    controls.cpu.hidden = !cpu || !selectedBackend || selectedBackend === "CPU" || selectedBackend === "custom";
    controls.cpu.disabled = !!state?.job;
    controls.cpu.textContent = "Use CPU for images (slower)";
    if (!selectedBackend) {
      controls.plan.textContent =
        state?.localGenerator?.reason ||
        "Generation setup is optional. No model is required for saved avatars or static images.";
      return;
    }
    if (selectedBackend === "custom" && !state.customHandoff) {
      controls.plan.textContent =
        "This workflow keeps inference models loaded. Import it again and choose Save and allow handoff to free memory when needed.";
      return;
    }
    controls.plan.textContent = "Checking current resources…";
    try {
      const p = await call("sprite-generation-plan", {
        backend: selectedBackend,
      });
      if (ticket !== planEpoch) return;
      if (!controls.cpu.hidden && p.hardware?.ramAvailableBytes >= cpu.ramBytes && p.needsRelease)
        controls.cpu.textContent = "Use CPU for images without unloading models";
      const gib = (n) => (n / 1024 ** 3).toFixed(1) + " GiB";
      controls.plan.textContent =
        "Needs " +
        gib(p.requirement.ramBytes) +
        " free system memory" +
        (p.requirement.vramBytes
          ? " and " + gib(p.requirement.vramBytes) + " free GPU memory"
          : "") +
        ". " + (!p.requirement.vramBytes ? "Only the image runs on CPU. Chat keeps its configured backend. " : "") +
        "Affected conversations are saved before models are released. " +
        (p.needsRelease
          ? p.targets.length
            ? "May temporarily release: " +
              p.targets.map((t) => t.name).join(", ") +
              ". Models and compatible context are restored afterward."
            : "Not enough free memory, and no authorized models are available to release. Choose another backend or free memory."
          : "Current free memory is sufficient; no inference model needs unloading.") +
        " Generated expressions should be previewed before use.";
    } catch (e) {
      if (ticket === planEpoch)
        controls.plan.textContent = String(e.message || e);
    }
  }
  async function save(patch) {
    state = await call("sprite-settings", patch);
    render();
    await load();
    if (player?.sheet) player.stop();
  }
  function reconcile() {
    if (!player) return;
    if (openButton) openButton.hidden = $("view-chat").hidden;
    player.set_visible(visible());
    if (
      !state?.settings.enabled ||
      (!visible() && state.settings.position !== "window")
    )
      return;
    if (speaking) {
      player.play_sequence("talk", { priority: 3 });
      return;
    }
    const s = snapshot(),
      id = selection().chatId;
    if (s.busyChatIds?.includes(id)) player.play_sequence("thinking");
    else player.play_sequence("idle");
  }
  function replyEvent(s) {
    const id = selection().chatId,
      c = s.chats?.find((c) => c.id === id),
      m = c?.messages?.at(-1);
    if (id !== lastChat) {
      lastChat = id;
      lastReply =
        m?.role === "assistant" && m.status !== "writing" ? m.id : null;
      return;
    }
    if (m?.role !== "assistant" || m.status === "writing") return;
    if (m.id === lastReply) return;
    lastReply = m.id;
    if (m.status !== "complete") {
      player.play_sequence("error", { priority: 4 });
      return;
    }
    const signal =
      /\[\[sprite:(idle|talk|blink|thinking|working|success|error|warning)\]\]/.exec(
        String(m.content || "").slice(-512),
      );
    player.play_sequence(signal?.[1] || "success", {
      priority: 2,
      durationMs: signal ? 3000 : null,
    });
  }
  function received(event) {
    if (!player) return;
    if (event.type === "sprite") {
      if (event.data.kind === "sequence") {
        if (state?.settings.enabled)
          player.play_sequence(event.data.name, {
            priority: 2,
            durationMs: 3000,
          });
        return;
      }
      if (event.data.kind === "stop") {
        player.stop();
        return;
      }
      state = event.data.status;
      render();
      load().catch(fail);
      return;
    }
    if (!state?.settings.enabled) return;
    const id = selection().chatId;
    if (event.type === "delta" && event.data.chatId === id && event.data.text)
      player.play_sequence("talk", { priority: 1, durationMs: 1200 });
    else if (event.type === "error")
      player.play_sequence("error", { priority: 4 });
    else if (event.type === "state") {
      reconcile();
      replyEvent(event.data);
    } else if (event.type === "task-attention-open")
      player.play_sequence("warning", { priority: 4 });
  }
  function options() {
    if (dialog) {
      dialog.showModal();
      return;
    }
    dialog = node("dialog");
    dialog.className = "session-dialog sprite-options";
    dialog.append(node("h2", "Optional avatar display"));
    const note = node(
      "p",
      "Off by default. The display plays saved frames locally; it never generates images while chatting.",
    );
    note.className = "sprite-note";
    dialog.append(note);
    const fields = node("div");
    fields.className = "sprite-controls";
    controls.enabled = node("input");
    controls.enabled.type = "checkbox";
    controls.enabled.onchange = () =>
      save({ enabled: controls.enabled.checked }).catch(fail);
    fields.append(label("Enable avatar display", controls.enabled));
    controls.avatar = node("select");
    controls.avatar.onchange = () =>
      save({ activeId: controls.avatar.value || null }).catch(fail);
    fields.append(label("Active avatar", controls.avatar));
    controls.starter = node("select");
    for (const a of state?.builtins || [])
      controls.starter.append(new Option(a.name, a.id));
    controls.useStarter = button("Use starter avatar", async () => {
      await call("sprite-starter", controls.starter.value);
      await refresh();
    });
    fields.append(
      label("Included starter avatars", controls.starter),
      controls.useStarter,
    );
    controls.position = node("select");
    for (const [value, text] of [
      ["prompt", "Frame beside the prompt"],
      ["window", "Separate resizable window"],
      ["background", "Transparent conversation background"],
      ["corner", "Corner"],
      ["side", "Side panel"],
    ])
      controls.position.append(new Option(text, value));
    controls.position.onchange = () => {
      save({ position: controls.position.value })
        .then(() => {
          if (controls.position.value === "window")
            call("sprite-window-sequence", player?.name || "idle").catch(fail);
        })
        .catch(fail);
    };
    fields.append(label("Display layout", controls.position));
    controls.upscaling = node("select");
    controls.upscaling.append(
      new Option("Sharp pixels (nearest-neighbor)", "pixelated"),
      new Option("Smooth enlargement", "smooth"),
    );
    controls.upscaling.onchange = () =>
      save({ upscaling: controls.upscaling.value }).catch(fail);
    fields.append(
      label("Upscaling (keeps image proportions)", controls.upscaling),
    );
    controls.opacity = node("input");
    controls.opacity.type = "range";
    controls.opacity.min = "0";
    controls.opacity.max = "1";
    controls.opacity.step = ".01";
    controls.opacity.onchange = () =>
      save({ opacity: Number(controls.opacity.value) }).catch(fail);
    fields.append(
      label("Opacity (background is capped for readability)", controls.opacity),
    );
    controls.size = node("input");
    controls.size.type = "range";
    controls.size.min = "64";
    controls.size.max = "384";
    controls.size.step = "16";
    controls.size.onchange = () =>
      save({ size: Number(controls.size.value) }).catch(fail);
    fields.append(label("Size", controls.size));
    dialog.append(fields);
    const imports = node("div");
    imports.className = "sprite-actions";
    controls.import = button("Import sprite sheet…", async () => {
      await call("sprite-import");
      await refresh();
    });
    controls.setup = button("Import advanced ComfyUI workflow…", async () => {
      const imported = await call("sprite-generator-import");
      if (imported?.cancelled) return;
      selectedBackend = "custom";
      await refresh();
      await refreshPlan();
    });
    imports.append(
      controls.import,
      controls.setup,
      button("Reload active sheet", () => load(true)),
      button("View sprite-sheet JSON requirements", async () => {
        const f = await call("sprite-format"),
          d = node("dialog");
        d.className = "session-dialog sprite-options";
        d.append(
          node("h2", "Sprite-sheet format"),
          node("p", f.requirements),
          node("pre", JSON.stringify(f.example, null, 2)),
          button("Close format", () => {
            d.close();
            d.remove();
          }),
        );
        document.body.append(d);
        d.showModal();
      }),
    );
    dialog.append(imports);
    dialog.append(node("h3", "Use your own reference picture"));
    controls.reference = button("Choose reference image…", async () => {
      await call("sprite-reference");
      await refresh();
      await refreshPlan();
    });
    controls.static = button("Use reference as static avatar", async () => {
      await call("sprite-use-static");
      await refresh();
    });
    const pictures = node("div");
    pictures.className = "sprite-actions";
    pictures.append(controls.reference, controls.static);
    dialog.append(pictures);
    controls.referenceLabel = node("p");
    controls.referenceLabel.className = "sprite-note";
    controls.referencePreview = node("img");
    controls.referencePreview.className = "sprite-reference-preview";
    controls.referencePreview.alt = "Selected avatar reference";
    controls.referencePreview.hidden = true;
    dialog.append(controls.referenceLabel, controls.referencePreview);
    controls.install = button("Prepare optional local generator…", async () => {
      await call("sprite-generator-setup");
      await refreshGeneration();
    });
    controls.backend = node("select");
    controls.backend.onchange = () => {
      selectedBackend = controls.backend.value;
      render();
      refreshPlan().catch(fail);
    };
    dialog.append(
      node("h3", "Generate an animated sprite sheet"),
      controls.install,
      label("Generation backend and hardware", controls.backend),
    );
    controls.plan = node("p");
    controls.plan.className = "sprite-note";
    controls.cpu = button("Use CPU for images (slower)", async () => {
      selectedBackend = "CPU";
      render();
      await refreshPlan();
    });
    controls.cpu.hidden = true;
    dialog.append(controls.plan, controls.cpu);
    const style = node("textarea");
    style.rows = 2;
    style.maxLength = 500;
    style.placeholder = "Optional style hints";
    dialog.append(label("Create from reference images", style));
    const generation = node("div");
    generation.className = "sprite-actions";
    controls.generate = button("Choose references and create…", async () => {
      statusLine.textContent = "Preparing local avatar generation…";
      await call("sprite-generate", {
        style: style.value,
        backend: selectedBackend || undefined,
      });
      await refresh();
    });
    controls.cancel = button("Cancel creation", async () => {
      if (!state?.job) return;
      await call("sprite-cancel", { jobId: state.job.id });
      statusLine.textContent =
        "Cancelled waiting. An already-running local job may still finish; its result will not replace this avatar.";
    });
    generation.append(controls.generate, controls.cancel);
    controls.recover = button(
      "Restore models from interrupted generation",
      async () => {
        await call("sprite-recover");
        await refreshGeneration();
      },
    );
    generation.append(controls.recover);
    dialog.append(generation);
    const preview = node("div");
    preview.className = "sprite-actions";
    for (const name of [
      "idle",
      "talk",
      "blink",
      "thinking",
      "success",
      "error",
    ])
      preview.append(
        button("Preview " + name, () =>
          player.play_sequence(name, { priority: 5, durationMs: 2000 }),
        ),
      );
    dialog.append(preview);
    statusLine = node("p");
    statusLine.setAttribute("role", "status");
    dialog.append(
      statusLine,
      button("Close", () => dialog.close()),
    );
    document.body.append(dialog);
    render();
    dialog.showModal();
  }
  function init(options = {}) {
    if (initialized) return;
    initialized = true;
    selection = options.selection || selection;
    snapshot = options.snapshot || snapshot;
    const chat = $("view-chat");
    promptRow = node("div");
    promptRow.className = "sprite-composer-row";
    const composer = $("composer");
    composer.before(promptRow);
    promptRow.append(composer);
    messageStage = node("div");
    messageStage.className = "sprite-message-stage";
    const messages = $("messages");
    messages.before(messageStage);
    messageStage.append(messages);
    host = node("div");
    host.className = "sprite-ambient";
    host.setAttribute("aria-hidden", "true");
    host.hidden = true;
    canvas = node("canvas");
    canvas.width = 128;
    canvas.height = 128;
    host.append(canvas);
    chat.prepend(host);
    context = canvas.getContext("2d");
    player = new window.InferintSpritePlayer({ draw });
    // Forward state changes even when this chat view is hidden. The separate
    // window owns its own visible-frame timer, including one-shot expiration.
    const relay = () => {
      if (state?.settings.position === "window")
        call("sprite-window-sequence", {
          name: player.name,
          durationMs: Number.isFinite(player.until)
            ? Math.max(1, player.until - performance.now())
            : null,
        }).catch(fail);
    };
    const play = player.play_sequence.bind(player),
      stop = player.stop.bind(player);
    player.play_sequence = (...args) => {
      const accepted = play(...args);
      if (accepted) relay();
      return accepted;
    };
    player.stop = () => {
      stop();
      relay();
    };
    const open = button("Avatar", () => {
      optionsDialog();
    });
    open.title = "Optional local avatar display";
    openButton = open;
    document.querySelector(".header-actions").append(open);
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    player.set_reduced_motion(motion.matches);
    motion.addEventListener("change", () =>
      player.set_reduced_motion(motion.matches),
    );
    new MutationObserver(() => reconcile()).observe(chat, {
      attributes: true,
      attributeFilter: ["hidden"],
    });
    new MutationObserver(() => reconcile()).observe(document.body, {
      attributes: true,
      attributeFilter: ["data-onboarding"],
    });
    document.addEventListener("visibilitychange", reconcile);
    window.addEventListener("inferint-playback", (event) => {
      const active = !!(event.detail?.active || event.detail?.pending);
      if (active === speaking) return;
      speaking = active;
      if (!active) player.stop();
      reconcile();
    });
    window.addEventListener("beforeunload", () => {
      epoch++;
      player.destroy();
    });
    api.onEvent(received);
    refresh().catch(fail);
  }
  const optionsDialog = () => {
    options();
    refreshGeneration().catch(fail);
  };
  window.InferintSprite = {
    init,
    selectionChanged() {
      if (!initialized) return;
      showChatProgress();
      reconcile();
      const s = snapshot();
      replyEvent(s);
    },
    play_sequence: (name) =>
      player?.play_sequence(name, { priority: 2, durationMs: 3000 }),
    stop: () => player?.stop(),
    set_sheet: () => load(true),
    controls: () => state?.settings,
    status: () => ({
      enabled: !!state?.settings.enabled,
      sequence: player?.name,
      animating: player?.timer !== null && !!player,
      sheetLoaded: !!player?.sheet,
    }),
  };
})();
