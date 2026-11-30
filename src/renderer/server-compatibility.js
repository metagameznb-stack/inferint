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
      details,
    );
    let stopped = false,
      running = false,
      revision = 0;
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
          force: mode === "offline",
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
