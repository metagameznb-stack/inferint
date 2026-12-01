"use strict";
// Presentation-only events cannot grant tools, alter a request or trigger generation.
(() => {
  const api = window.inferint,
    $ = (id) => document.getElementById(id);
  let initialized = false,
    state = null,
    player = null,
    host,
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
    controls = {};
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
  function render() {
    if (!state) return;
    const s = state.settings || {};
    host.hidden = !s.enabled || !s.activeId;
    $("view-chat").classList.toggle(
      "sprite-enabled",
      !!s.enabled && !!s.activeId,
    );
    host.className = "sprite-ambient sprite-" + s.position;
    host.style.setProperty("--sprite-size", (s.size || 192) + "px");
    host.style.setProperty("--sprite-opacity", String(s.opacity ?? 0.16));
    $("view-chat").style.setProperty("--sprite-size", (s.size || 192) + "px");
    $("view-chat").classList.toggle(
      "sprite-reserve-side",
      !!s.enabled && !!s.activeId && s.position === "side",
    );
    if (controls.enabled) {
      controls.enabled.checked = !!s.enabled;
      controls.opacity.value = String(s.opacity ?? 0.16);
      controls.position.value = s.position || "corner";
      controls.size.value = String(s.size || 192);
      controls.avatar.replaceChildren(
        new Option("No avatar", ""),
        ...(state.avatars || []).map((a) => new Option(a.name, a.id)),
      );
      controls.avatar.value = s.activeId || "";
      controls.generate.disabled = !!state.job || !state.generator;
      controls.setup.disabled = !!state.job;
      controls.import.disabled = !!state.job;
      controls.cancel.disabled = !state.job;
      statusLine.textContent =
        state.warning ||
        (state.job
          ? "Creating avatar: " + state.job.phase
          : state.generator
            ? "Local workflow: " +
              state.generator.adapter +
              " · " +
              state.generator.endpoint
            : "No local image-generation workflow configured. You can import a sprite sheet now.");
    }
  }
  async function save(patch) {
    state = await call("sprite-settings", patch);
    render();
    await load();
  }
  function reconcile() {
    if (!player) return;
    if (openButton) openButton.hidden = $("view-chat").hidden;
    player.set_visible(visible());
    if (!state?.settings.enabled || !visible()) return;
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
    fields.append(label("Show avatar in chat", controls.enabled));
    controls.avatar = node("select");
    controls.avatar.onchange = () =>
      save({ activeId: controls.avatar.value || null }).catch(fail);
    fields.append(label("Active avatar", controls.avatar));
    controls.position = node("select");
    for (const [value, text] of [
      ["corner", "Corner"],
      ["background", "Ambient background"],
      ["side", "Side panel"],
    ])
      controls.position.append(new Option(text, value));
    controls.position.onchange = () =>
      save({ position: controls.position.value }).catch(fail);
    fields.append(label("Position", controls.position));
    controls.opacity = node("input");
    controls.opacity.type = "range";
    controls.opacity.min = "0";
    controls.opacity.max = ".35";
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
    controls.setup = button("Set up local generator…", async () => {
      await call("sprite-generator-import");
      await refresh();
    });
    imports.append(
      controls.import,
      controls.setup,
      button("Reload active sheet", () => load(true)),
    );
    dialog.append(imports);
    const style = node("textarea");
    style.rows = 2;
    style.maxLength = 500;
    style.placeholder = "Optional style hints";
    dialog.append(label("Create from reference images", style));
    const generation = node("div");
    generation.className = "sprite-actions";
    controls.generate = button("Choose references and create…", async () => {
      statusLine.textContent = "Preparing local avatar generation…";
      await call("sprite-generate", { style: style.value });
      await refresh();
    });
    controls.cancel = button("Cancel creation", async () => {
      await call("sprite-cancel");
      statusLine.textContent =
        "Cancelled waiting. An already-running local job may still finish; its result will not replace this avatar.";
    });
    generation.append(controls.generate, controls.cancel);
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
  const optionsDialog = () => options();
  window.InferintSprite = {
    init,
    selectionChanged() {
      if (!initialized) return;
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
