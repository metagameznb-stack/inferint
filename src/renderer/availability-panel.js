"use strict";
// Local setup only. All displayed server/model strings are rendered as text.
window.InferintAvailability = {
  async open({ call, refresh, profiles = [] }) {
    const dialog = document.createElement("dialog");
    dialog.className = "session-dialog";
    const body = document.createElement("div");
    dialog.append(body);
    document.body.append(dialog);
    dialog.showModal();
    dialog.addEventListener("cancel", () => dialog.remove());
    const node = (tag, text) => {
      const n = document.createElement(tag);
      if (text !== undefined) n.textContent = text;
      return n;
    };
    const status = node("p");
    status.setAttribute("role", "status");
    const button = (parent, label, fn) => {
      const b = node("button", label);
      b.type = "button";
      b.onclick = async () => {
        b.disabled = true;
        try {
          await fn();
        } catch (e) {
          status.textContent = e.message;
        } finally {
          b.disabled = false;
        }
      };
      parent.append(b);
      return b;
    };
    const check = (parent, label, value) => {
      const l = node("label", label),
        i = node("input");
      i.type = "checkbox";
      i.checked = value;
      l.prepend(i);
      parent.append(l);
      return i;
    };
    const interval = (parent, value, min, max) => {
      const l = node("label", "Repeat every (minutes)"),
        i = node("input");
      i.type = "number";
      i.min = min;
      i.max = max;
      i.value = value;
      l.append(i);
      parent.append(l);
      return i;
    };
    async function load() {
      const state = await call("availability-status");
      body.replaceChildren(
        node("h2", "Availability, maintenance and remote chat"),
        status,
      );
      status.textContent = "";
      const startup = node("section");
      startup.append(
        node("h3", "1. Automatic startup and crash recovery"),
        node(
          "p",
          "Recommended during setup: enable the independent watchdog to restart Inferint after a crash or when it is no longer running. Optionally start after Windows sign-in and launch an approved related inference server. Interrupted tasks stay paused.",
        ),
        node("p", state.startupNote),
      );
      body.append(startup);
      button(startup, "Configure automatic startup", () =>
        InferintLifecycle.open({ call, refresh, profiles }),
      );
      const care = node("section");
      care.append(
        node("h3", "2. Scheduled maintenance and repair"),
        node(
          "p",
          "Runs while Inferint is open and idle. Missed intervals become one catch-up run. Closing the window can keep Inferint available when automatic startup is enabled. This does not wake a sleeping or signed-out computer.",
        ),
      );
      body.append(care);
      if (state.care.error) care.append(node("p", state.care.error));
      else
        for (const [kind, title, explanation] of [
          [
            "maintenance",
            "Maintenance checks",
            "Check diagnostic storage, runtime availability and startup warnings.",
          ],
          [
            "repair",
            "Safe repair",
            "Repair proven saved-reply acknowledgements only. Unknown actions, application code and server settings require local review.",
          ],
        ]) {
          const j = state.care.jobs[kind],
            box = node("fieldset");
          box.append(node("legend", title), node("p", explanation));
          const enabled = check(
              box,
              "Enable recurring " + title.toLowerCase(),
              j.enabled,
            ),
            minutes = interval(box, j.intervalMinutes, 5, 43200);
          box.append(
            node(
              "p",
              "Next due: " +
                new Date(j.nextDueAt).toLocaleString() +
                (j.lastRun ? " · Last: " + j.lastRun.state : ""),
            ),
          );
          button(box, "Save " + title.toLowerCase() + " schedule", async () => {
            await call("care-configure", {
              kind,
              enabled: enabled.checked,
              intervalMinutes: Number(minutes.value),
              expectedRevision: state.care.revision,
            });
            await load();
          });
          button(box, "Run " + title.toLowerCase() + " now", async () => {
            await call("care-run", { kind });
            await load();
          });
          if (j.lastRun)
            box.append(node("pre", JSON.stringify(j.lastRun.result, null, 2)));
          care.append(box);
        }
      const improve = node("fieldset");
      improve.append(
        node("legend", "Self-improvement reviews"),
        node(
          "p",
          "Use the existing evidence-based optimization reviewer. It can suggest or stage validated improvements; applying settings remains a separate reviewed action. It never rewrites Inferint or grants new tools.",
        ),
      );
      const schedule = state.improvement,
        enabled = check(
          improve,
          "Enable recurring improvement reviews",
          schedule.policy.enabled,
        ),
        minutes = interval(improve, schedule.policy.intervalMinutes, 1, 1440),
        stage = check(
          improve,
          "Allow staging of validated suggestions",
          schedule.policy.stageValidated,
        ),
        model = check(
          improve,
          "Allow bounded review by the already-loaded local model",
          schedule.policy.modelReview,
        );
      improve.append(
        node(
          "p",
          "Next due: " +
            new Date(schedule.nextDueAt).toLocaleString() +
            " · " +
            schedule.phase,
        ),
      );
      button(improve, "Save improvement schedule", async () => {
        await call("optimization-review-configure", {
          expectedRevision: schedule.revision,
          policy: {
            ...schedule.policy,
            enabled: enabled.checked,
            intervalMinutes: Number(minutes.value),
            stageValidated: stage.checked,
            modelReview: model.checked,
          },
        });
        await load();
      });
      button(improve, "Run improvement review now", async () => {
        await call("optimization-review-run");
        await load();
      });
      care.append(improve);
      const remote = node("section");
      remote.append(
        node("h3", "3. Chat from another browser"),
        node(
          "p",
          "The remote device only needs the URL and your portal password. Install Tailscale and sign in on this Inferint computer. Tailscale Funnel publishes a public HTTPS login page; full chat access follows the primary model and includes conversations, files and reviewed tools. Treat the full-access password as access to your working environment.",
        ),
        node(
          "p",
          "A free Personal Tailscale account is available for non-commercial use. Check Tailscale pricing for business use. Inferint, the model server and Tailscale must stay running.",
        ),
      );
      body.append(remote);
      for (const [kind, label] of [
        ["signup", "Create / sign into Tailscale"],
        ["download", "Install Tailscale on this computer"],
        ["funnel", "Funnel setup help"],
        ["pricing", "Check plan terms"],
      ])
        button(remote, label, () => call("remote-setup-link", { kind }));
      remote.append(
        node(
          "p",
          state.portal.enabled
            ? "Portal enabled: " + state.portal.origin
            : "Portal disabled. No remote listener is started until you review and enable it.",
        ),
      );
      if (state.portal.error) remote.append(node("p", state.portal.error));
      const fullAccess = check(
        remote,
        "Full chat: primary model, files, speech, vision, web, co-work and coding",
        state.portal.access === "full-chat" || !state.portal.configured,
      );
      remote.append(
        node(
          "p",
          "Primary model: " +
            (state.primary?.model ||
              "select a model on the Inferint computer") +
            ". Existing text-only portals require a new password and review to gain full access.",
        ),
      );
      const targetBox = node("details");
      targetBox.append(node("summary", "Restricted text-only model selection"));
      const targets = [];
      for (const m of state.models) {
        const i = check(
          targetBox,
          m.label,
          state.portal.targets?.some(
            (t) => t.connectionId === m.connectionId && t.model === m.model,
          ),
        );
        targets.push({ input: i, ...m });
      }
      targetBox.hidden = fullAccess.checked;
      remote.append(targetBox);
      const label = node(
          "label",
          "New portal password / passphrase (at least 14 characters)",
        ),
        password = node("input");
      password.type = "password";
      password.autocomplete = "new-password";
      password.maxLength = 256;
      label.append(password);
      remote.append(label);
      const portLabel = node(
          "label",
          "Local chat port (normally leave unchanged)",
        ),
        port = node("input");
      port.type = "number";
      port.min = 1024;
      port.max = 65535;
      port.value = state.portal.port || 38941;
      portLabel.append(port);
      remote.append(portLabel);
      let token;
      const preview = node("pre");
      remote.append(preview);
      const apply = button(remote, "Enable reviewed remote chat", async () => {
        const r = await call("remote-enable", { token });
        token = null;
        if (r.cancelled) {
          status.textContent = "Remote setup cancelled.";
          apply.hidden = true;
        } else await load();
      });
      apply.hidden = true;
      const invalidate = () => {
        token = null;
        apply.hidden = true;
        preview.textContent = "";
      };
      password.oninput = port.oninput = invalidate;
      fullAccess.onchange = () => {
        targetBox.hidden = fullAccess.checked;
        invalidate();
      };
      for (const t of targets) t.input.onchange = invalidate;
      button(remote, "Review remote chat setup", async () => {
        const secret = password.value;
        password.value = "";
        invalidate();
        const r = await call("remote-prepare", {
          password: secret,
          access: fullAccess.checked ? "full-chat" : "text",
          port: Number(port.value),
          targets: targets
            .filter((t) => t.input.checked)
            .map(({ connectionId, model }) => ({ connectionId, model })),
        });
        token = r.token;
        preview.textContent = r.origin + "\n" + r.effects.join("\n");
        apply.hidden = false;
      });
      button(remote, "Check Tailscale connection", async () => {
        const r = await call("remote-probe");
        status.textContent = "Tailscale connected: " + r.origin;
      });
      button(remote, "Sign out all remote browsers", async () => {
        await call("remote-revoke");
        status.textContent =
          "Remote sessions revoked. Active remote responses were stopped.";
      });
      button(remote, "Disable remote chat", async () => {
        const r = await call("remote-disable");
        await load();
        if (r.warning) status.textContent = r.warning;
      });
      button(body, "Refresh status", load);
      button(body, "Close", () => {
        dialog.close();
        dialog.remove();
      });
    }
    try {
      await load();
    } catch (e) {
      body.replaceChildren(
        node("h2", "Setup needs attention"),
        node("p", e.message),
      );
      button(body, "Close", () => {
        dialog.close();
        dialog.remove();
      });
    }
  },
};
