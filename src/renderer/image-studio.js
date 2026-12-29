"use strict";
// Image studio — the dedicated image creation workspace (advanced location).
// Doubles as the avatar creation workflow for the same generation pipeline via
// the mode toggle. Every action runs through the existing sprite IPC, so the
// local Klein workflow and ComfyUI backend behave identically to the desktop
// mascot workflow: same reference images, same job model, same library.
window.InferintImageStudio = (function () {
  let options = {
    call: async () => {
      throw Error("Image studio is not wired");
    },
    notice: () => {},
  };
  let mode = "image",
    status = null,
    opts = null,
    busy = false,
    backend = "",
    promptText = "",
    planText = "";
  const $ = (id) => document.getElementById(id);
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function button(label, onclick, disabled) {
    const b = el("button", null, label);
    b.type = "button";
    b.onclick = onclick;
    if (disabled) b.disabled = true;
    return b;
  }
  let epoch = 0,
    planEpoch = 0,
    stopping = null,
    preview = null;
  const blocked = () =>
    busy || !!status?.job || !!status?.handoff?.needsRecovery;
  async function refresh() {
    const ticket = ++epoch;
    const result = await options.call("sprite-generation-options");
    const current = result?.settings
      ? result
      : await options.call("sprite-status");
    if (ticket !== epoch) return;
    opts = result;
    status = current;
    render();
    await refreshPlan();
  }
  function choices() {
    const list = [...(opts?.generationChoices || [])];
    if (
      status?.customGeneratorConfigured ||
      status?.generator?.adapter === "comfyui"
    )
      list.push({
        id: "custom",
        name:
          "ComfyUI · " +
          (status.customCompute?.toUpperCase() || "local workflow"),
        available: true,
      });
    return list;
  }
  function currentBackend() {
    const list = choices().filter((o) => o.available !== false);
    const saved =
      status?.generator?.adapter === "comfyui"
        ? "custom"
        : status?.generator?.backend;
    return (
      list.find((o) => o.id === backend)?.id ||
      list.find((o) => o.id === saved)?.id ||
      list.find((o) => /^(ROCm|Vulkan)/.test(o.id))?.id ||
      list[0]?.id ||
      ""
    );
  }
  async function run(fn) {
    if (busy) return;
    busy = true;
    render();
    try {
      await fn();
    } catch (error) {
      options.notice(error.message);
    } finally {
      busy = false;
      try {
        await refresh();
      } catch (error) {
        render();
        options.notice(error.message);
      }
    }
  }
  async function cancel(id) {
    if (!id || id !== status?.job?.id || stopping === id) return;
    stopping = id;
    render();
    try {
      await options.call("sprite-cancel", { jobId: id });
    } catch (error) {
      stopping = null;
      options.notice(error.message);
      render();
    }
  }
  const gib = (n) =>
    Number.isFinite(n) ? (n / 1024 ** 3).toFixed(1) + " GiB" : "unknown";
  function describePlan(plan) {
    const b = plan?.requirement,
      h = plan?.hardware;
    if (!b || !h)
      return (
        plan?.summary ||
        plan?.text ||
        plan?.reason ||
        "Memory plan unavailable."
      );
    const device = h.devices?.find((d) => d.id === b.device);
    const lines = [
      "RAM needed " +
        gib(b.ramBytes) +
        " · available " +
        gib(h.ramAvailableBytes) +
        ".",
    ];
    if (b.vramBytes)
      lines.push(
        "GPU memory needed " +
          gib(b.vramBytes) +
          " · available " +
          gib(device?.freeBytes) +
          ".",
      );
    else
      lines.push(
        "Only the image runs on CPU. A full sheet can take tens of minutes. Chat keeps its configured backend.",
      );
    if (!plan.needsRelease)
      lines.push("No model needs unloading at current usage.");
    else if (plan.targets?.length)
      lines.push(
        "May temporarily unload " +
          plan.targets.map((t) => t.name).join(", ") +
          ". Inferint restores released models afterward.",
      );
    else
      lines.push(
        "No authorized models can be released. Free memory or choose another backend.",
      );
    return lines.join(" ");
  }
  async function refreshPlan() {
    const ticket = ++planEpoch,
      id = currentBackend();
    if (status?.job || status?.handoff?.needsRecovery) return;
    planText = "Checking available memory…";
    if ($("studio-plan")) $("studio-plan").textContent = planText;
    let text;
    try {
      if (!id)
        text =
          opts?.localGenerator?.reason || "Choose an available image backend.";
      else if (id === "custom" && !status?.customHandoff)
        text =
          "This workflow keeps models loaded. Import with handoff enabled to allow temporary unloading.";
      else
        text = describePlan(
          await options.call("sprite-generation-plan", { backend: id }),
        );
    } catch (error) {
      text = error.message;
    }
    if (ticket !== planEpoch || id !== currentBackend() || status?.job) return;
    planText = text;
    if (!status?.handoff?.needsRecovery && $("studio-plan"))
      $("studio-plan").textContent = text;
  }
  function generatorCard(panel) {
    const card = el("section", "card");
    card.append(el("h3", null, "Generation workflow"));
    const generator = status && status.generator;
    card.append(
      el(
        "p",
        "muted",
        generator
          ? "Saved workflow · " +
              generator.adapter +
              (generator.backend ? " · " + generator.backend : "") +
              (generator.endpoint ? " · " + generator.endpoint : "")
          : "No generation backend is configured yet. Local generation is optional — starters, references and imports never need a model.",
      ),
    );
    if (opts && opts.generationWarning)
      card.append(el("p", "muted", opts.generationWarning));
    if (opts?.localGenerator?.reason && !opts.localGenerator.installed)
      card.append(el("p", "muted", opts.localGenerator.reason));
    const row = el("div", "form-row");
    const select = el("select");
    select.id = "studio-backend";
    const list = choices(),
      id = currentBackend();
    select.disabled = blocked();
    select.setAttribute("aria-label", "Image backend");
    for (const choice of list) {
      const option = el(
        "option",
        null,
        choice.name || choice.label || choice.id,
      );
      option.value = choice.id;
      option.disabled = choice.available === false;
      if (option.disabled)
        option.textContent += " · " + (choice.reason || "Unavailable");
      select.append(option);
      if (choice.id === id) option.selected = true;
    }
    if (list.length) {
      select.onchange = () => {
        backend = select.value;
        render();
        return refreshPlan();
      };
      row.append(select);
      if (
        id &&
        id !== "custom" &&
        id !== "CPU" &&
        list.some((o) => o.id === "CPU" && o.available)
      )
        row.append(
          button(
            "Use CPU for images",
            () => {
              backend = "CPU";
              render();
              return refreshPlan();
            },
            blocked(),
          ),
        );
    }
    card.append(row);
    const plan = el(
      "p",
      "muted",
      status?.handoff?.needsRecovery
        ? status.handoff.error || "Restore models before starting another job."
        : planText,
    );
    plan.id = "studio-plan";
    plan.setAttribute("role", "status");
    card.append(plan);
    const actions = el("div", "profile-actions");
    if (
      opts?.localGenerator &&
      !opts.localGenerator.installed &&
      opts.localGenerator.supported !== false
    )
      actions.append(
        button(
          "Prepare optional local generator…",
          () => run(() => options.call("sprite-generator-setup")),
          blocked(),
        ),
      );
    if (status?.handoff?.needsRecovery)
      actions.append(
        button(
          "Restore models from interrupted generation",
          () => run(() => options.call("sprite-recover")),
          busy || !!status.job,
        ),
      );
    const job = status?.job;
    if (job) {
      const restoring = status.handoff?.stage === "restoring";
      const cancelling = job.cancelling || stopping === job.id;
      const phase = restoring
        ? "Restoring models and chat context…"
        : cancelling
          ? "Stopping and checking cleanup…"
          : job.phase;
      card.append(
        el("p", null, [job.backend, phase].filter(Boolean).join(" · ")),
      );
      actions.append(
        button("Cancel", () => cancel(job.id), cancelling || restoring),
      );
    }
    if (actions.childNodes.length) card.append(actions);
    panel.append(card);
  }
  function referenceCard(panel) {
    const card = el("section", "card");
    card.append(el("h3", null, "Reference image"));
    const reference = status && status.reference;
    card.append(
      el(
        "p",
        "muted",
        reference?.ready
          ? "Saved reference · " + reference.name
          : "Klein uses one saved reference. Custom workflows ask for their reference images when you start generation.",
      ),
    );
    const actions = el("div", "profile-actions");
    actions.append(
      button("Choose reference image…", () =>
        run(() => options.call("sprite-reference")),
      ),
    );
    actions.append(
      button(
        "Use reference as static avatar",
        () => run(() => options.call("sprite-use-static")),
        !reference?.ready,
      ),
    );
    card.append(actions);
    const preview = el("img");
    preview.id = "studio-reference-preview";
    preview.alt = "Selected reference";
    preview.hidden = true;
    card.append(preview);
    if (blocked())
      for (const b of actions.querySelectorAll("button")) b.disabled = true;
    panel.append(card);
    if (reference?.ready && !status?.job)
      options
        .call("sprite-reference-preview")
        .then((row) => {
          const target = $("studio-reference-preview");
          if (target === preview && row && row.imageData) {
            target.src = row.imageData;
            target.hidden = false;
          }
        })
        .catch(() => {});
  }
  function imageMode(panel) {
    const card = el("section", "card");
    card.append(el("h3", null, "Create from a prompt and reference"));
    const prompt = el("textarea");
    prompt.disabled = blocked();
    prompt.id = "studio-prompt";
    prompt.rows = 2;
    prompt.maxLength = 500;
    prompt.placeholder =
      "Describe the image to create (style hints, subject, mood)…";
    prompt.value = promptText;
    prompt.oninput = () => {
      promptText = prompt.value;
    };
    card.append(prompt);
    card.append(
      el(
        "p",
        "muted",
        "The reference image carries the subject; the prompt shapes style and detail. Generation runs locally with your configured backend.",
      ),
    );
    const actions = el("div", "profile-actions");
    const id = currentBackend();
    actions.append(
      button(
        busy
          ? "Generating…"
          : id === "custom"
            ? "Choose references and generate…"
            : "Generate image",
        () =>
          run(() =>
            options.call("sprite-generate", { style: promptText, backend: id }),
          ),
        blocked() || !id || (id !== "custom" && !status?.reference?.ready),
      ),
    );
    card.append(actions);
    panel.append(card);
  }
  function avatarMode(panel) {
    const card = el("section", "card");
    card.append(el("h3", null, "Avatar creation"));
    card.append(
      el(
        "p",
        "muted",
        "The same workflow as the desktop mascot: pick a starter, choose a reference, import a sheet, or generate an animated sprite sheet from references plus style hints.",
      ),
    );
    const builtins = (status && status.builtins) || [];
    if (builtins.length) {
      const grid = el("div", "profile-actions");
      for (const item of builtins)
        grid.append(
          button(item.name, () =>
            run(() => options.call("sprite-starter", item.id)),
          ),
        );
      card.append(grid);
    }
    const actions = el("div", "profile-actions");
    actions.append(
      button("Import avatar sheet…", () =>
        run(() => options.call("sprite-import")),
      ),
    );
    actions.append(
      button("Import generator profile…", () =>
        run(async () => {
          const result = await options.call("sprite-generator-import");
          if (!result?.cancelled) {
            backend = "custom";
            mode = "image";
          }
        }),
      ),
    );
    card.append(actions);
    for (const b of card.querySelectorAll("button")) b.disabled = blocked();
    panel.append(card);
  }
  function library(panel) {
    const avatars = (status && status.avatars) || [];
    if (!avatars.length) return;
    const card = el("section", "card");
    card.append(el("h3", null, "Library"));
    const grid = el("div", "extension-grid");
    for (const avatar of avatars) {
      const item = el("article", "card");
      if (avatar.imageData) {
        const img = el("img");
        img.src = avatar.imageData;
        img.alt = avatar.name || "avatar";
        img.className = "studio-preview";
        item.append(img);
      }
      item.append(el("strong", null, avatar.name || avatar.id));
      const active = status.settings?.activeId === avatar.id;
      if (active || avatar.active) item.append(el("span", "tag", "Active"));
      if (!avatar.imageData && !window.inferint?.remote) {
        const show = async () => {
          if (!item.isConnected) return;
          const data =
            preview?.id === avatar.id
              ? preview.data
              : await options.call("sprite-sheet-preview", avatar.id);
          if (
            !item.isConnected ||
            !data?.imageData ||
            item.querySelector("img")
          )
            return;
          if (active) preview = { id: avatar.id, data };
          const img = el("img", "studio-preview");
          img.src = data.imageData;
          img.alt = avatar.name || "Generated sheet";
          item.prepend(img);
        };
        if (active && !status.job)
          Promise.resolve()
            .then(show)
            .catch((e) => options.notice(e.message));
        else
          item.append(
            button("Preview", () =>
              show().catch((e) => options.notice(e.message)),
            ),
          );
      }
      grid.append(item);
    }
    card.append(grid);
    panel.append(card);
  }
  function render() {
    const panel = $("image-studio-panel");
    if (!panel) return;
    panel.replaceChildren();
    const intro = el("div", "section-intro");
    intro.append(el("h2", null, "Image studio."));
    intro.append(
      el(
        "p",
        null,
        status && status.warning
          ? status.warning
          : "Generate a sprite sheet from a reference image or choose an avatar from your library.",
      ),
    );
    panel.append(intro);
    const toggle = el("div", "profile-actions");
    toggle.id = "studio-modes";
    for (const [id, label] of [
      ["image", "Image creation"],
      ["avatar", "Avatar creation"],
    ]) {
      const b = button(label, () => {
        mode = id;
        render();
      });
      b.dataset.mode = id;
      b.setAttribute("aria-pressed", String(mode === id));
      if (mode === id) b.className = "primary";
      toggle.append(b);
    }
    panel.append(toggle);
    generatorCard(panel);
    if (mode === "image") {
      imageMode(panel);
      referenceCard(panel);
    } else {
      avatarMode(panel);
      referenceCard(panel);
    }
    library(panel);
  }
  function init(value) {
    options = value || options;
    render();
    refreshPlan().catch(() => {});
  }
  function prefill(text) {
    mode = "image";
    promptText = String(text == null ? "" : text).slice(0, 500);
    render();
  }
  function event(data) {
    if ((data?.kind || data?.type) !== "status" || !data.status) return;
    const finished = status?.job && !data.status.job;
    status = data.status;
    if (status.generationChoices) opts = status;
    if ($("view-studio")?.hidden) return;
    render();
    if (finished && !busy && !status.handoff?.needsRecovery) refreshPlan();
  }
  return { init, refresh, render, event, prefill, mode: () => mode };
})();
