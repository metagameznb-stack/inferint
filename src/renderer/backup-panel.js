"use strict";
(() => {
  const api = window.inferint;
  const element = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const prompt = element("section");
  prompt.id = "backup-repository-prompt";
  prompt.className = "card";
  prompt.setAttribute("aria-label", "Set up a private backup repository");
  prompt.hidden = true;
  prompt.append(
    element("strong", "Prepare a private backup repository"),
    element(
      "p",
      "Choose a private GitHub repository for your Inferint setup. You can do this later. Repository setup does not upload your data.",
    ),
  );
  const host = document.querySelector("main header");
  host?.after(prompt);
  let current,
    opening = false;
  async function refresh() {
    current = await api.call("backup-destination-status");
    return current;
  }
  function button(parent, label, action, error) {
    const node = element("button", label);
    node.type = "button";
    node.onclick = async () => {
      node.disabled = true;
      try {
        if (error) error.textContent = "";
        await action();
      } catch (failure) {
        if (error)
          error.textContent = failure.message.replace(
            /^Error invoking remote method '[^']+': Error: /,
            "",
          );
      } finally {
        node.disabled = false;
      }
    };
    parent.append(node);
    return node;
  }
  const promptError = element("p");
  promptError.setAttribute("role", "status");
  button(prompt, "Set up private repository", () => open(), promptError);
  button(
    prompt,
    "Not now",
    async () => {
      current = await api.call("backup-destination-defer");
      prompt.hidden = true;
    },
    promptError,
  );
  prompt.append(promptError);

  async function open() {
    if (opening) return;
    opening = true;
    const dialog = element("dialog");
    dialog.id = "backup-repository-dialog";
    dialog.className = "session-dialog";
    dialog.append(
      element("h2", "Private backup repository"),
      element(
        "p",
        "Create a separate private repository or choose one you can write to. Repository setup saves a destination; no backup is uploaded by this step.",
      ),
    );
    const account = element("p"),
      accounts = element("div"),
      fields = element("div"),
      result = element("p"),
      error = element("p");
    result.setAttribute("role", "status");
    error.setAttribute("role", "alert");
    dialog.append(account, accounts, fields, result, error);
    const accountLine = () => {
      account.textContent = current?.account
        ? "GitHub account: " + current.account.login
        : "Sign in to GitHub to choose your backup repository.";
      if (current?.destination) {
        result.textContent =
          "Selected repository: " +
          current.destination.fullName +
          (current.lastBackup
            ? ". Last verified upload: " +
              new Date(current.lastBackup.verifiedAt).toLocaleString() +
              "."
            : ". No backup has been uploaded yet.");
        if (!current.accountMatches)
          result.textContent +=
            " Reconnect its GitHub account before using this destination.";
      }
    };
    const addField = (text, type = "text") => {
      const label = element("label", text + " "),
        input = element(type === "select" ? "select" : "input");
      if (type !== "select") input.type = type;
      label.append(input);
      fields.append(label, element("br"));
      return input;
    };
    const mode = addField("Repository", "select");
    for (const [value, label] of [
      ["create", "Create a private repository"],
      ["existing", "Use an existing private repository"],
    ]) {
      const option = element("option", label);
      option.value = value;
      mode.append(option);
    }
    const name = addField("New repository name");
    name.value = "inferint-backup";
    name.maxLength = 100;
    const existing = addField("Existing owner/repository");
    existing.placeholder = "your-account/inferint-backup";
    existing.maxLength = 140;
    if (current?.destination) {
      mode.value = "existing";
      existing.value = current.destination.fullName;
    }
    const updateFields = () => {
      name.parentElement.hidden = mode.value !== "create";
      existing.parentElement.hidden = mode.value !== "existing";
    };
    mode.onchange = updateFields;
    updateFields();
    const connect = button(
      dialog,
      "Sign in with GitHub",
      async () => {
        error.textContent = "Complete sign-in in your browser.";
        const signedIn = await api.call("github-connect");
        if (!dialog.open) return;
        accounts.replaceChildren();
        const select = element("select");
        select.setAttribute("aria-label", "GitHub account");
        for (const login of signedIn.accounts) {
          const option = element("option", login);
          option.value = login;
          select.append(option);
        }
        accounts.append(select);
        button(
          accounts,
          "Use this account",
          async () => {
            await api.call("github-select", select.value);
            if (!dialog.open) return;
            await refresh();
            accountLine();
            await snapshots.refresh(current);
            accounts.replaceChildren();
            error.textContent = "";
          },
          error,
        );
        error.textContent = "Choose the account for your backup repository.";
      },
      error,
    );
    connect.disabled = !current?.available;
    if (!current?.available)
      dialog.append(
        element(
          "p",
          "Browser sign-in requires Git and Git Credential Manager. You can return to this setup later.",
        ),
      );
    const save = button(
      dialog,
      "Review repository setup",
      async () => {
        const review = await api.call("backup-destination-prepare", {
          mode: mode.value,
          name: name.value.trim(),
          fullName: existing.value.trim(),
        });
        if (!dialog.open) return;
        fields
          .querySelectorAll("input,select")
          .forEach((node) => (node.disabled = true));
        try {
          const applied = await api.call("backup-destination-apply", {
            token: review.token,
          });
          if (!dialog.open || applied.cancelled) return;
          current = applied;
          mode.value = "existing";
          existing.value = current.destination.fullName;
          updateFields();
          prompt.hidden = true;
          accountLine();
          result.textContent =
            "Private repository verified: " +
            current.destination.fullName +
            (current.lastBackup
              ? ". Last verified upload: " +
                new Date(current.lastBackup.verifiedAt).toLocaleString() +
                "."
              : ". No backup has been uploaded yet.");
          await snapshots.refresh(current);
        } finally {
          fields
            .querySelectorAll("input,select")
            .forEach((node) => (node.disabled = false));
        }
      },
      error,
    );
    save.id = "backup-repository-review";
    const snapshots = window.InferintBackupSnapshots(
      dialog,
      error,
      async () => {
        await refresh();
        accountLine();
      },
    );
    button(
      dialog,
      "Not now",
      async () => {
        await api.call("backup-destination-defer");
        prompt.hidden = true;
        dialog.close();
      },
      error,
    );
    button(dialog, "Close", () => dialog.close(), error);
    dialog.addEventListener("close", () => {
      opening = false;
      dialog.remove();
      api.call("github-cancel").catch(() => {});
    });
    document.body.append(dialog);
    dialog.showModal();
    try {
      await refresh();
      if (dialog.open) {
        accountLine();
        connect.disabled = !current.available;
        await snapshots.refresh(current);
      }
    } catch (failure) {
      error.textContent = failure.message;
    }
  }
  const sidebar = document.querySelector("#settings-backup-slot");
  if (sidebar) {
    const controls = element("div");
    controls.className = "backup-repository-controls";
    sidebar.append(controls);
    button(
      controls,
      "Backup and restore…",
      async () => {
        await refresh();
        await open();
      },
      promptError,
    );
  }
  window.InferintBackup = {
    open,
    render(status, { eligible = false } = {}) {
      current = status || current;
      prompt.hidden = !eligible || !current?.shouldPrompt;
    },
  };
})();
