"use strict";
// Plain-text editor: drafts stay in this dialog until Save. History entries are
// loaded for inspection; selecting one never changes active instructions.
(() => {
  const api = window.inferint;
  const el = (tag, value) => {
    const n = document.createElement(tag);
    if (value !== undefined) n.textContent = value;
    return n;
  };
  let opened = false;
  async function open() {
    if (opened) return;
    opened = true;
    const dialog = el("dialog");
    dialog.className = "session-dialog";
    dialog.id = "master-prompt-dialog";
    dialog.append(
      el("h2", "Master prompt"),
      el(
        "p",
        "Standing instructions shape future chat, coding and conversational voice replies. Built-in defaults remain underneath. These instructions do not grant tool or computer permissions.",
      ),
    );
    const status = el("p"),
      error = el("p");
    status.setAttribute("role", "status");
    error.setAttribute("role", "alert");
    const label = el("label", "Your standing instructions"),
      input = el("textarea");
    input.rows = 12;
    input.maxLength = 16000;
    input.placeholder =
      "Describe how you want your assistant to work: tone, preferred formats, goals and standing constraints.";
    label.append(input);
    const counter = el("p"),
      noteLabel = el("label", "Version note (optional)"),
      note = el("input");
    note.maxLength = 200;
    noteLabel.append(note);
    const details = el("details"),
      summary = el("summary", "Effective base prompt"),
      effective = el("textarea");
    effective.readOnly = true;
    effective.rows = 8;
    effective.setAttribute("aria-label", "Effective base prompt preview");
    details.append(summary, effective);
    const actions = el("div"),
      historyLabel = el("label", "Version history"),
      history = el("select");
    historyLabel.append(history);
    const historyActions = el("div");
    dialog.append(
      status,
      error,
      label,
      counter,
      noteLabel,
      actions,
      details,
      historyLabel,
      historyActions,
    );
    let state,
      dirty = false,
      running = false,
      restoreVersion;
    const button = (host, title, fn) => {
      const b = el("button", title);
      b.type = "button";
      host.append(b);
      b.onclick = async () => {
        if (running) return;
        if (!state && title !== "Close") {
          error.textContent =
            "Wait for the saved instructions to load, or reopen this window.";
          return;
        }
        running = true;
        error.textContent = "";
        dialog
          .querySelectorAll("button,input,select,textarea:not([readonly])")
          .forEach((n) => (n.disabled = true));
        try {
          await fn();
        } catch (e) {
          error.textContent = e.message.replace(
            /^Error invoking remote method '[^']+': Error: /,
            "",
          );
        } finally {
          running = false;
          dialog
            .querySelectorAll("button,input,select,textarea:not([readonly])")
            .forEach((n) => (n.disabled = false));
        }
      };
      return b;
    };
    function preview() {
      counter.textContent =
        input.value.length.toLocaleString() + " / 16,000 characters";
      effective.value = state
        ? state.builtIn +
          (input.value
            ? "\n\nOwner standing instructions:\n" +
              input.value.replace(/\r\n?/g, "\n") +
              "\nEnd of standing instructions."
            : "")
        : "";
    }
    function render(value) {
      state = value;
      input.value = state.text;
      note.value = "";
      dirty = false;
      restoreVersion = undefined;
      status.textContent =
        (state.revision === "built-in"
          ? "Using built-in defaults."
          : "Active version: " + state.revision.slice(0, 8) + ".") +
        " " +
        state.history.length +
        " / " +
        state.maxVersions +
        " saved versions." +
        (state.busy
          ? " Active work must finish before saving."
          : " Changes apply to future model requests.");
      history.replaceChildren();
      for (const v of [
        { id: "built-in", note: "Built-in defaults", created: null },
        ...state.history,
      ]) {
        const option = el(
          "option",
          v.created
            ? new Date(v.created).toLocaleString() +
                " — " +
                (v.note || v.id.slice(0, 8)) +
                (v.id === state.revision ? " (active)" : "")
            : v.note,
        );
        option.value = v.id;
        history.append(option);
      }
      history.value = state.revision;
      preview();
    }
    input.oninput = () => {
      dirty = true;
      restoreVersion = undefined;
      preview();
    };
    note.oninput = () => {
      dirty = true;
    };
    button(actions, "Save new version", async () => {
      const p = await api.call("master-prompt-prepare", {
        expectedRevision: state.revision,
        text: input.value,
        note: note.value,
        ...(restoreVersion === undefined ? {} : { restoreVersion }),
      });
      render(await api.call("master-prompt-apply", { token: p.token }));
      status.textContent =
        "Saved. New requests will use these standing instructions. Earlier versions are retained.";
    });
    button(actions, "Reload saved instructions", async () => {
      if (
        dirty &&
        !window.confirm(
          "Discard the unsaved draft and reload the saved instructions?",
        )
      )
        return;
      render(await api.call("master-prompt-status"));
    });
    button(historyActions, "Load selected version into editor", async () => {
      if (
        dirty &&
        !window.confirm("Replace the unsaved draft with this version?")
      )
        return;
      const v = await api.call("master-prompt-version", { id: history.value });
      input.value = v.text;
      restoreVersion = v.id;
      note.value =
        v.id === "built-in"
          ? "Return to built-in defaults"
          : "Restore version " + v.id.slice(0, 8);
      dirty = true;
      preview();
      status.textContent =
        "Loaded for review. Save new version to activate it; the current prompt has not changed.";
    });
    const close = () => {
      if (!dirty || window.confirm("Discard the unsaved master prompt draft?"))
        dialog.close();
    };
    button(historyActions, "Close", close);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (!running) close();
    });
    dialog.addEventListener("close", () => {
      opened = false;
      dialog.remove();
    });
    document.body.append(dialog);
    dialog.showModal();
    try {
      render(await api.call("master-prompt-status"));
    } catch (e) {
      error.textContent = e.message;
    }
  }
  const footer = document.querySelector("#settings-master-prompt-slot");
  if (footer) {
    const controls = el("div");
    controls.className = "master-prompt-controls";
    const b = el("button", "Master prompt…");
    b.type = "button";
    b.onclick = open;
    controls.append(b);
    footer.append(controls);
  }
  window.InferintMasterPrompt = { open };
})();
