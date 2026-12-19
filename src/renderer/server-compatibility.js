(function () {
  "use strict";
  const el = (tag, text) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    return n;
  };
  function mount(root, { connection, connections, call, refresh, openWeb }) {
    root.className = "compatibility-panel";
    root.dataset.connectionId = connection.id;
    const heading = el("h4", "Server compatibility"),
      model = el("select"),
      hint = el("input"),
      reviewer = el("select"),
      offline = el("button", "Check offline"),
      online = el("button", "Research gaps online"),
      cancel = el("button", "Cancel check"),
      reset = el("button", "Clear fitted adapter"),
      assistance = el("button", "Open web assistance"),
      status = el("p"),
      rows = el("div"),
      controls = el("section"),
      controlsHeading = el("h4", "Model limits and settings"),
      readSettings = el("button", "Refresh model/settings"),
      nativeSettings = el("button", "Review and stage native settings"),
      controlStatus = el("p"),
      controlRows = el("div"),
      details = el("details"),
      report = el("pre");
    model.setAttribute("aria-label", "Model to test");
    for (const m of connection.models || []) {
      const o = el("option", m.id);
      o.value = m.id;
      model.append(o);
    }
    hint.placeholder = "Server/project name for research (optional)";
    hint.setAttribute("aria-label", "Server name for research");
    hint.maxLength = 100;
    const automatic = el(
      "option",
      "Automatically select a loaded local reviewer",
    );
    automatic.value = "";
    reviewer.append(automatic);
    for (const c of connections || [])
      if (
        ["localhost", "127.0.0.1", "[::1]"].includes(new URL(c.base).hostname)
      )
        for (const m of c.models || [])
          if (m.loaded === true) {
            const o = el("option", c.kind + " · " + m.id);
            o.value = JSON.stringify([c.id, m.id]);
            reviewer.append(o);
          }
    reviewer.setAttribute("aria-label", "Local reviewer model");
    details.append(
      el("summary", "Compatibility evidence and adapter definition"),
      report,
    );
    controls.append(
      controlsHeading,
      el(
        "p",
        "Read-only metadata and documented controls. Discovery does not enable MTP, allocate a larger context or load a draft model.",
      ),
      readSettings,
      nativeSettings,
      controlStatus,
      controlRows,
    );
    controls.dataset.role = "model-settings";
    root.append(
      heading,
      el(
        "p",
        "Known adapters are preferred. Unknown servers use small test requests. Offline checks stay within the connected server; online fitting also uses enabled web research and a loaded local model.",
      ),
      model,
      offline,
      online,
      cancel,
      reset,
      hint,
      reviewer,
      status,
      assistance,
      rows,
      controls,
      details,
    );
    let stopped = false,
      running = false,
      revision = 0,
      inventoryRevision = "";
    const show = (value) => {
      const r = value.record;
      status.textContent =
        (value.known ? "Included native adapter. " : "") +
        (r
          ? ({ 1: "Included adapter", 2: "Offline check", 3: "Online check" }[
              r.stage
            ] || "Compatibility") +
            " · " +
            ({
              "known-adapter": "Known server",
              compatible: "Checks passed",
              partial: "Some features verified",
              cached: "Saved check reused",
              "needs-input": "Waiting for browser help",
              failed: "Check could not complete",
              unresolved: "No compatible recipe found",
              "needs-fitting": "Choose a model and check compatibility",
              "invalid-record": "Saved check needs attention",
              cleared: "Fitted adapter cleared",
              running: "Checking",
              cancelled: "Cancelled",
              unavailable: "Required service unavailable",
            }[r.status] || r.status.replaceAll("-", " "))
          : "Not checked") +
        (r?.active && !value.current
          ? " · saved evidence needs checking again"
          : "");
      rows.replaceChildren(
        ...(r?.tests || []).map((t) =>
          el(
            "p",
            (value.library.find((item) => item.id === t.id)?.label || t.id) +
              ": " +
              ({
                supported: "Passed",
                unknown: "Not established",
                unauthorized: "Permission needed",
              }[t.status] || t.status) +
              (t.reason ? " — " + t.reason : ""),
          ),
        ),
        ...(r?.notes || []).map((n) => el("p", n)),
      );
      report.textContent = JSON.stringify(r || {}, null, 2);
      offline.disabled = online.disabled = !!value.busy || running;
      cancel.disabled = !value.busy && !running;
      reset.disabled = !!value.busy || (!r?.active && !r?.invalid);
      readSettings.disabled = nativeSettings.disabled = !!value.busy || running;
      const inventory = value.discovery,
        nextInventoryRevision = JSON.stringify(inventory),
        expanded = new Set(
          [...controlRows.querySelectorAll("details[open]")].map(
            (d) => d.dataset.category,
          ),
        );
      // Unchanged polling must not close evidence, move focus or reset scrolling.
      if (inventory && nextInventoryRevision !== inventoryRevision) {
        const initialized = !!inventoryRevision;
        inventoryRevision = nextInventoryRevision;
        controlRows.replaceChildren();
        const identityLabels = {
          build: "Build",
          protocol: "Protocol",
          model: "Model",
          architecture: "Architecture",
          quantization: "Quantization",
          tokenizer: "Tokenizer",
        };
        const identityText = Object.entries(inventory.identity || {})
          .map(([key, fact]) => {
            const value = Array.isArray(fact.value)
              ? fact.value.join(", ")
              : String(fact.value);
            return (identityLabels[key] || key) + ": " + value;
          })
          .join(" · ");
        controlStatus.textContent =
          (identityText ? identityText + " · " : "") +
          inventory.nativeSettingCount +
          " native setting definitions · " +
          (inventory.checkedAt
            ? "last server report " +
              new Date(inventory.checkedAt).toLocaleTimeString()
            : "report time unavailable") +
          ". Documented support and configured values do not verify an effect.";
        for (const category of [
          ...new Set(inventory.features.map((f) => f.category)),
        ]) {
          const group = el("details");
          group.dataset.category = category;
          group.open =
            expanded.has(category) ||
            (!initialized &&
              ["Context", "Thinking", "Speculation"].includes(category));
          group.append(el("summary", category));
          for (const f of inventory.features.filter(
            (f) => f.category === category,
          )) {
            const row = el("article"),
              value =
                f.value == null
                  ? "Not reported"
                  : typeof f.value === "object"
                    ? JSON.stringify(f.value).slice(0, 240)
                    : typeof f.value === "number"
                      ? f.value.toLocaleString()
                      : String(f.value);
            row.dataset.capability = f.id;
            row.append(
              el("strong", f.label),
              el(
                "p",
                value +
                  " · " +
                  ({
                    unknown: "Not established",
                    documented: "Option documented",
                    advertised: "Advertised",
                    configured: "Configured",
                    observed: "Reported",
                    "advertised-unsupported": "Reported unavailable",
                  }[f.status] || f.status),
              ),
            );
            if (f.modelSupport)
              row.append(
                el(
                  "small",
                  "Selected-model MTP support: " +
                    ({
                      unknown: "unknown",
                      advertised: "predictor support reported",
                      "reported-absent": "no predictor layers reported",
                    }[f.modelSupport] || f.modelSupport),
                ),
              );
            if (f.options?.length)
              row.append(
                el("p", "Advertised choices: " + f.options.join(", ")),
              );
            if (f.control?.reason) row.append(el("p", f.control.reason));
            if (f.evidence.length || f.settings.length) {
              const source = el("details");
              source.append(
                el("summary", "Sources, values and native setting names"),
                el(
                  "pre",
                  JSON.stringify(
                    {
                      observations: f.evidence,
                      nativeSettings: f.settings,
                      current: f.current,
                    },
                    null,
                    2,
                  ),
                ),
              );
              row.append(source);
            }
            group.append(row);
          }
          controlRows.append(group);
        }
      }
      assistance.hidden = r?.status !== "needs-input";
      if (r?.status === "needs-input")
        rows.append(
          el(
            "p",
            "Complete the requested browser step in Web research, read the discovered pages, then choose Research gaps online again. The saved research job will be reused.",
          ),
        );
    };
    const load = async () => {
      const seq = ++revision;
      try {
        const result = await call("runner-compatibility-status", {
          connectionId: connection.id,
          model: model.value,
        });
        if (!stopped && seq === revision) show(result);
      } catch (e) {
        if (!stopped) status.textContent = e.message;
      }
    };
    const run = async (mode) => {
      if (running) return;
      running = true;
      offline.disabled = online.disabled = true;
      cancel.disabled = false;
      status.textContent = "Checking compatibility…";
      const selected = model.value,
        [reviewerConnectionId, reviewerModel] = reviewer.value
          ? JSON.parse(reviewer.value)
          : [];
      try {
        await call("runner-compatibility-run", {
          connectionId: connection.id,
          model: selected,
          mode,
          force: mode === "offline" || connection.kind !== "openai-compatible",
          serverHint: hint.value,
          reviewerConnectionId,
          reviewerModel,
        });
        await refresh();
      } catch (e) {
        status.textContent = e.message;
      } finally {
        running = false;
        await load();
      }
    };
    offline.onclick = () => run("offline");
    online.onclick = () => run("online");
    cancel.onclick = async () => {
      await call("runner-compatibility-cancel", {
        connectionId: connection.id,
      });
      await load();
    };
    reset.onclick = async () => {
      await call("runner-compatibility-reset", {
        connectionId: connection.id,
        model: model.value,
      });
      await refresh();
      await load();
    };
    model.onchange = load;
    readSettings.onclick = async () => {
      readSettings.disabled = true;
      try {
        await call("runner-settings-discover", {
          connectionId: connection.id,
          model: model.value,
        });
        await refresh();
        await load();
      } catch (e) {
        controlStatus.textContent = e.message;
        readSettings.disabled = false;
      }
    };
    nativeSettings.onclick = async () => {
      try {
        const catalog = await call("runner-settings-catalog", {
          connectionId: connection.id,
          model: model.value,
        });
        const dialog = el("dialog"),
          close = el("button", "Close"),
          body = el("section");
        dialog.style = "width:min(1000px,92vw);max-height:88vh;overflow:auto";
        dialog.append(
          el("h3", "Server-specific settings for " + model.value),
          el(
            "p",
            "Token budgets and context remain subject to existing control/resource checks. A staged value is not an applied or verified effect.",
          ),
          close,
          body,
        );
        document.body.append(dialog);
        const controller = window.InferintResources.mountNative(body, {
          call,
          base: connection.base,
          model: model.value,
          catalog,
        });
        dialog.addEventListener("close", () => {
          controller.stop();
          dialog.remove();
        });
        close.onclick = () => dialog.close();
        dialog.showModal();
      } catch (e) {
        controlStatus.textContent = e.message;
      }
    };
    assistance.hidden = true;
    assistance.onclick = () => openWeb?.();
    const timer = setInterval(() => {
      if (!root.isConnected) {
        stopped = true;
        clearInterval(timer);
      } else if (!root.closest(".view")?.hidden) load();
    }, 2500);
    load();
    return {
      update(next) {
        connection = next;
        const selected = model.value,
          ids = (next.models || []).map((m) => m.id);
        if (
          JSON.stringify([...model.options].map((o) => o.value)) !==
          JSON.stringify(ids)
        ) {
          model.replaceChildren(
            ...ids.map((id) => {
              const option = el("option", id);
              option.value = id;
              return option;
            }),
          );
          if (ids.includes(selected)) model.value = selected;
        }
      },
      stop() {
        stopped = true;
        clearInterval(timer);
      },
    };
  }
  window.InferintServerCompatibility = { mount };
})();
