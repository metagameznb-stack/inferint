"use strict";
// All snapshot data is rendered as text. A recovered instruction is never code
// or HTML and cannot activate itself from the backup preview.
(() => {
  const api = window.inferint;
  const date = (value) => new Date(value).toLocaleString();
  const snapshotDate = (id) =>
    date(
      id.slice(0, 4) +
        "-" +
        id.slice(4, 6) +
        "-" +
        id.slice(6, 8) +
        "T" +
        id.slice(9, 11) +
        ":" +
        id.slice(11, 13) +
        ":" +
        id.slice(13, 15) +
        "." +
        id.slice(15, 18) +
        "Z",
    );
  window.InferintBackupSnapshots = function mount(parent, error, changed) {
    const el = (tag, text) => {
      const n = document.createElement(tag);
      if (text !== undefined) n.textContent = text;
      return n;
    };
    const section = el("section");
    section.id = "backup-snapshots";
    section.append(
      el("h3", "Setup backups"),
      el(
        "p",
        "Save resource settings, your active master prompt, connection references and selected instruction-only skills. Chats, attachments, memory, credentials, model weights and installed programs are excluded. Selected text is readable to anyone with access to this private repository.",
      ),
    );
    const status = el("p");
    status.setAttribute("role", "status");
    const pending = el("div"),
      form = el("div"),
      list = el("div"),
      preview = el("div");
    const label = el("label", "Backup name "),
      name = el("input");
    name.value = "My setup";
    name.maxLength = 100;
    label.append(name);
    const refsLabel = el("label"),
      refs = el("input");
    refs.type = "checkbox";
    refs.checked = true;
    refsLabel.append(
      refs,
      document.createTextNode(
        " Include connection references and generation presets (restored as review files)",
      ),
    );
    const skills = el("fieldset");
    skills.append(el("legend", "Skills to include (optional)"));
    const note = el("p");
    form.append(label, refsLabel, skills, note);
    section.append(status, pending, form, list, preview);
    parent.append(section);
    let selected = null,
      running = false,
      currentDestination = null;
    async function run(action) {
      if (running) return;
      running = true;
      error.textContent = "";
      section.querySelectorAll("button").forEach((b) => (b.disabled = true));
      try {
        await action();
      } catch (e) {
        error.textContent = e.message.replace(
          /^Error invoking remote method '[^']+': Error: /,
          "",
        );
      } finally {
        await refresh().catch(() => {});
        running = false;
        section.querySelectorAll("button").forEach((b) => (b.disabled = false));
      }
    }
    function button(host, text, action, id) {
      const b = el("button", text);
      b.type = "button";
      if (id) b.id = id;
      b.onclick = () => run(action);
      host.append(b);
      return b;
    }
    function showPreview(title, value, actionText, action) {
      preview.replaceChildren(el("h4", title));
      const snapshot = value.snapshot || value,
        data = snapshot.payload;
      preview.append(
        el(
          "p",
          snapshot.name +
            ": resource safety settings" +
            (data.masterPrompt ? ", the active master prompt, " : ", ") +
            data.connections.length +
            " connection references, " +
            data.presets.length +
            " generation presets and " +
            data.skills.length +
            " instruction-only skills.",
        ),
      );
      for (const effect of value.effects || []) preview.append(el("p", effect));
      if (value.currentResourcePolicy)
        preview.append(
          el(
            "p",
            "Memory reserve: " +
              Math.round(value.currentResourcePolicy.reserveFraction * 100) +
              "% now → " +
              Math.round(data.resourcePolicy.reserveFraction * 100) +
              "% after restore. The full policy is shown below.",
          ),
        );
      const body = el("textarea");
      body.readOnly = true;
      body.rows = 12;
      body.value = JSON.stringify(value, null, 2);
      body.setAttribute("aria-label", title + " full contents");
      preview.append(body);
      button(preview, actionText, action, "backup-reviewed-action");
      button(preview, "Discard review", () => {
        preview.replaceChildren();
        selected = null;
      });
      preview.scrollIntoView({ block: "start" });
      body.focus({ preventScroll: true });
    }
    async function refresh(destination = currentDestination) {
      currentDestination = destination;
      section.hidden = !destination?.destination || !destination.accountMatches;
      if (section.hidden) return;
      const data = await api.call("backup-sources");
      status.textContent = data.lastBackup
        ? "Last verified upload: " +
          data.lastBackup.name +
          " — " +
          date(data.lastBackup.verifiedAt) +
          ". This does not include changes made afterward."
        : "No backup has been uploaded yet.";
      if (data.lastRestore)
        status.textContent +=
          " Last restore: resource settings" +
          (data.lastRestore.masterPromptApplied ? " and master prompt" : "") +
          " applied; " +
          data.lastRestore.inactiveSkillsForReview +
          " inactive skills saved for review at " +
          date(data.lastRestore.restoredAt) +
          ".";
      const checked = new Set(
        [...skills.querySelectorAll("input:checked")].map((n) => n.value),
      );
      skills.replaceChildren(el("legend", "Skills to include (optional)"));
      for (const skill of data.skills) {
        const row = el("label"),
          input = el("input");
        input.type = "checkbox";
        input.value = skill.id;
        input.checked = checked.has(skill.id);
        row.append(input, document.createTextNode(" " + skill.name));
        skills.append(row);
      }
      if (!data.skills.length)
        skills.append(
          el("p", "No registered instruction-only skills are available."),
        );
      note.textContent =
        "Limit: 512 KiB per snapshot, 32 selected skills, 200 snapshots per repository. " +
        (data.unavailableSkills
          ? data.unavailableSkills + " unreadable capabilities were omitted."
          : "");
      pending.replaceChildren();
      if (data.pendingUpload) {
        pending.append(
          el(
            "p",
            "An upload is unverified. Verify it before making another backup. No automatic upload retry will occur.",
          ),
        );
        button(pending, "Verify pending upload", async () => {
          await api.call("backup-verify-pending");
          await changed();
          await refresh();
        });
        button(pending, "Clear unverified attempt…", async () => {
          await api.call("backup-clear-pending");
          await refresh();
        });
      }
    }
    button(
      form,
      "Review new backup",
      async () => {
        selected = await api.call("backup-preview", {
          name: name.value.trim(),
          includeReferences: refs.checked,
          skillIds: [...skills.querySelectorAll("input:checked")].map(
            (n) => n.value,
          ),
        });
        const review = selected;
        showPreview(
          "Review upload to " +
            review.repository +
            " (" +
            review.bytes.toLocaleString() +
            " bytes)",
          review.snapshot,
          "Upload reviewed backup…",
          async () => {
            const result = await api.call("backup-upload", {
              token: review.token,
            });
            if (result.cancelled) return;
            preview.replaceChildren(
              el(
                "p",
                "Uploaded and read back successfully. The exact reviewed bytes were verified.",
              ),
            );
            selected = null;
            await changed();
            await refresh();
          },
        );
      },
      "backup-new-review",
    );
    button(
      form,
      "Refresh saved backups",
      async () => {
        const data = await api.call("backup-list");
        list.replaceChildren(
          el("h4", "Saved backups"),
          el(
            "p",
            "Showing " +
              data.entries.length +
              " of " +
              data.total +
              " snapshots, newest first.",
          ),
        );
        for (const entry of data.entries) {
          const row = el("div");
          row.className = "backup-snapshot-row";
          row.append(
            el(
              "span",
              snapshotDate(entry.id) +
                " · " +
                entry.bytes.toLocaleString() +
                " bytes ",
            ),
          );
          button(row, "Review restore", async () => {
            selected = await api.call("backup-restore-preview", entry);
            const review = selected;
            showPreview(
              "Review restore from " + review.repository,
              {
                effects: review.effects,
                currentResourcePolicy: review.beforePolicy,
                currentMasterPrompt: review.beforeMasterPrompt,
                snapshot: review.snapshot,
              },
              "Restore reviewed setup…",
              async () => {
                const result = await api.call("backup-restore", {
                  token: review.token,
                });
                if (result.cancelled) return;
                preview.replaceChildren(
                  el(
                    "p",
                    "Reviewed settings restored, including the master prompt when present. Connection references, presets and skills were saved as review files. Skills remain inactive.",
                  ),
                );
                selected = null;
                button(preview, "Open recovered files", () =>
                  api.call("backup-open-restored"),
                );
                await refresh();
              },
            );
          });
          list.append(row);
        }
      },
      "backup-list-refresh",
    );
    // These inputs invalidate the visible review instead of appearing to update
    // an already-issued ticket. The backend independently checks source changes.
    form.addEventListener("input", () => {
      if (selected) {
        preview.replaceChildren(
          el("p", "Selection changed. Review again before proceeding."),
        );
        selected = null;
      }
    });
    section.hidden = true;
    return { refresh };
  };
})();
