"use strict";
// Owner controls collect observed evidence; retrieved/model text is never an
// approval. All labels, command output and recommendations render as text.
(() => {
  const node = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  window.InferintProjectChecks = {
    update(states) {
      for (const panel of document.querySelectorAll(".project-checks-panel")) {
        const s = states[panel.dataset.projectId];
        if (!s) continue;
        const busy = !!s.busy;
        panel.querySelector("[role=status]").textContent = busy
          ? "Running approved project checks…"
          : s.pending
            ? "Interrupted check needs outcome review"
            : s.error ||
              "Check evidence updated; refresh to recheck current source.";
        if (panel.dataset.busy === "true" && !busy) panel.refreshEvidence?.();
        panel.dataset.busy = String(busy);
      }
    },
    mount(parent, { chatId, call, refreshParent }) {
      const panel = node("details");
      panel.className = "project-checks-panel";
      panel.append(node("summary", "Checks, evidence and blockers (M5)"));
      const status = node("p", "Open to review current checks."),
        content = node("div");
      status.setAttribute("role", "status");
      panel.append(status, content);
      parent.append(panel);
      let state,
        project,
        chat,
        config,
        loaded = false,
        loading = false,
        rows = [];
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
      const input = (parent, label, value = "", tag = "input") => {
        const l = node("label", label),
          n = node(tag);
        n.value = value;
        l.append(n);
        parent.append(l);
        return n;
      };
      const select = (parent, label, values, value) => {
        const n = input(parent, label, "", "select");
        for (const [id, text] of values) n.append(new Option(text, id));
        if (value !== undefined) n.value = value;
        return n;
      };
      async function load() {
        if (loading) return;
        loading = true;
        try {
          const bootstrap = await call("bootstrap");
          chat = bootstrap.chats.find((c) => c.id === chatId);
          project = await call("project-read", chat.projectId);
          config = bootstrap.taskWorkspaces?.[chat.taskRecord?.id];
          state = await call("project-evidence-view", { chatId });
          panel.dataset.projectId = project.id;
          panel.dataset.busy = String(state.busy);
          render();
          loaded = true;
        } catch (e) {
          status.textContent = e.message;
        } finally {
          loading = false;
        }
      }
      panel.refreshEvidence = load;
      function render() {
        content.replaceChildren();
        status.textContent =
          state.error ||
          "Results are rechecked against the current spec, source and approved configuration.";
        content.append(
          node(
            "p",
            state.required
              ? "Current project checks gate coding/completion. Failed, not-run, blocked and stale results never count as a passed requirement."
              : "Legacy project: existing verification remains available. Approving a checks plan opts this project into M5 gates.",
          ),
          node("p", state.notice),
        );
        if (!config) {
          content.append(
            node(
              "p",
              "Configure and approve a coding workspace and its command recipes first.",
            ),
          );
          return;
        }
        if (state.source)
          content.append(
            node(
              "small",
              "Current source " +
                state.source.hash +
                " · " +
                state.source.platform.os +
                " / " +
                state.source.platform.arch,
            ),
          );
        const progress = node("div");
        progress.className = "project-evidence-progress";
        for (const r of state.requirements)
          progress.append(
            node(
              "p",
              r.id +
                " · " +
                r.state.replaceAll("_", " ") +
                " · " +
                r.criterion +
                " · checks " +
                r.checkIds.join(", "),
            ),
          );
        content.append(progress);
        const controls = node("div");
        content.append(controls);
        for (const [phase, label] of [
          ["baseline", "Capture baseline before edits"],
          ["full", "Run all current checks"],
        ])
          button(controls, label, async () => {
            await call("project-evidence-run", { chatId, phase });
            await load();
          });
        button(controls, "Stop checks", async () => {
          await call("project-evidence-stop", { chatId });
        });
        button(controls, "Refresh evidence", load);
        button(
          controls,
          "Apply current evidence to task criteria",
          async () => {
            await call("project-evidence-publish", { chatId });
            await load();
          },
        );
        if (state.pending) {
          const box = node("section");
          box.className = "card";
          box.append(
            node("h4", "Inspect interrupted check effects first"),
            node("pre", JSON.stringify(state.pending, null, 2)),
            node(
              "p",
              "No action will be replayed. Reconciliation does not make the check pass.",
            ),
          );
          const outcome = select(
              box,
              "Inspected outcome",
              [
                ["", "Still unknown"],
                ["completed", "Verified completed"],
                ["not_executed", "Verified not executed"],
              ],
              "",
            ),
            note = input(
              box,
              "What process/output/effects did you inspect?",
              "",
              "textarea",
            );
          button(box, "Review and reconcile outcome", async () => {
            await call("project-evidence-reconcile", {
              chatId,
              revision: state.revision,
              outcome: outcome.value,
              note: note.value,
            });
            await load();
          });
          content.append(box);
        }
        for (const baseline of state.baselines) {
          const b = node("details");
          b.append(
            node(
              "summary",
              "Baseline · " + baseline.state + " · " + baseline.sourceHash,
            ),
            node("pre", JSON.stringify(baseline.results, null, 2)),
          );
          if (baseline.state === "failed" && !baseline.review) {
            const note = input(
              b,
              "Explain the pre-existing failures and why implementation may proceed",
              "",
              "textarea",
            );
            button(b, "Review baseline failures", async () => {
              await call("project-evidence-baseline-review", {
                chatId,
                revision: state.revision,
                runId: baseline.id,
                note: note.value,
              });
              await load();
            });
          }
          if (baseline.review)
            b.append(
              node(
                "p",
                "Baseline acknowledged: " +
                  baseline.review.note +
                  ". Final checks still require current evidence.",
              ),
            );
          content.append(b);
        }
        for (const c of state.checks) {
          const box = node("article");
          box.className = "card project-check-result";
          box.dataset.checkId = c.id;
          box.append(
            node(
              "h4",
              c.id + " · " + c.name + " · " + c.state.replaceAll("_", " "),
            ),
            node(
              "p",
              c.kind +
                " · " +
                c.method +
                " · requirements " +
                c.requirementIds.join(", "),
            ),
          );
          if (c.preExistingFailure)
            box.append(
              node(
                "p",
                "This failure was also observed in the baseline. It remains failed.",
              ),
            );
          if (c.reason) box.append(node("p", c.reason));
          if (c.receipt) {
            const detail = node("details");
            detail.append(
              node("summary", "Observed result, process and artifacts"),
              node("pre", JSON.stringify(c.receipt, null, 2)),
            );
            box.append(detail);
            for (const [kind, label] of [
              ["log", "Open full process log"],
              ["nativeReceipt", "Open native receipt"],
            ])
              if (c.receipt.artifacts?.[kind])
                button(detail, label, async () => {
                  await call("project-evidence-artifact", {
                    chatId,
                    runId: c.receipt.runId,
                    checkId: c.id,
                    kind,
                  });
                });
          }
          const manual = node("details");
          manual.append(
            node(
              "summary",
              c.method === "manual"
                ? "Named manual demonstration / explicit waiver"
                : "Explicit exception (never a tested pass)",
            ),
          );
          if (c.demonstration) manual.append(node("p", c.demonstration));
          const phase = select(
              manual,
              "Evidence phase",
              [
                ["manual", "Current final result"],
                ["baseline", "Before-edit baseline"],
              ],
              "manual",
            ),
            reviewer = input(manual, "Declared reviewer", c.reviewer || ""),
            note = input(
              manual,
              "Observed behaviour, source and result (or exact waiver reason)",
              "",
              "textarea",
            );
          if (c.method === "manual") {
            const outcome = select(
              manual,
              "Observed result",
              [
                ["passed", "Passed observed demonstration"],
                ["failed", "Failed observed demonstration"],
              ],
              "passed",
            );
            button(manual, "Record observed demonstration", async () => {
              await call("project-evidence-attest", {
                chatId,
                revision: state.revision,
                checkId: c.id,
                phase: phase.value,
                outcome: outcome.value,
                reviewer: reviewer.value,
                note: note.value,
                waiver: false,
              });
              await load();
            });
          }
          button(manual, "Review explicit waiver", async () => {
            await call("project-evidence-attest", {
              chatId,
              revision: state.revision,
              checkId: c.id,
              phase: phase.value,
              reviewer: reviewer.value,
              note: note.value,
              waiver: true,
            });
            await load();
          });
          box.append(manual);
          content.append(box);
        }
        if (state.blocker) {
          const b = state.blocker,
            box = node("section");
          box.className = "card project-blocker";
          box.append(
            node("h4", "Decision needed · " + b.kind),
            node("p", b.question),
            node(
              "p",
              "Task " +
                b.taskId +
                " · requirements " +
                b.requirementIds.join(", "),
            ),
            node("p", b.adviceSource + ": " + b.recommendedOption),
            node("p", b.effect),
            node(
              "pre",
              JSON.stringify(
                {
                  attemptedRecovery: b.attemptedRecovery,
                  evidence: b.evidence,
                },
                null,
                2,
              ),
            ),
          );
          const answer = input(box, "Your answer / decision", "", "textarea"),
            amend = input(
              box,
              "This changes the agreed specification; create a draft revision",
            );
          amend.type = "checkbox";
          amend.checked = false;
          button(box, "Review and save answer", async () => {
            const r = await call("project-blocker-answer", {
              chatId,
              projectRevision: state.projectRevision,
              blockerId: b.id,
              taskId: b.taskId,
              answer: answer.value,
              amendSpec: amend.checked,
            });
            status.textContent = r.requiresSpecAcceptance
              ? "Answer saved as a draft. Review and accept the revised specification; no execution restarted."
              : "Decision saved. No execution started.";
            await refreshParent?.();
          });
          content.append(box);
        }
        if (state.decisions?.length) {
          const decisions = node("details");
          decisions.append(
            node(
              "summary",
              "Confirmed blocker decisions (" +
                state.decisionCount +
                " retained)",
            ),
          );
          for (const d of state.decisions)
            decisions.append(
              node("p", d.question + " → " + d.answer),
              node(
                "small",
                "Task " +
                  d.taskId +
                  " · spec revision " +
                  d.specRevision +
                  " · " +
                  d.reviewer,
              ),
            );
          if (state.decisionCount > state.decisions.length)
            decisions.append(
              node(
                "p",
                "Earlier confirmed decisions remain in the durable project record.",
              ),
            );
          content.append(decisions);
        }
        const editor = node("details");
        editor.append(
          node("summary", "Configure reviewed check plan"),
          node(
            "p",
            "Choose existing approved recipes. Focused checks cover each requirement/task; regression checks gate milestones. Smoke means a real bounded app launch/use or a named manual demonstration. Baselines run these recipes before the first coding edit.",
          ),
        );
        content.append(editor);
        const list = node("div");
        editor.append(list);
        rows = [];
        function add(c) {
          const box = node("fieldset"),
            r = {};
          box.append(node("legend", c.name || "New check"));
          r.name = input(box, "Check name", c.name || "");
          r.kind = select(
            box,
            "Role",
            [
              ["focused", "Focused"],
              ["regression", "Regression"],
              ["smoke", "Smoke"],
            ],
            c.kind || "focused",
          );
          r.method = select(
            box,
            "Evidence method",
            [
              ["command", "Approved command exit/result"],
              ["http", "Launch direct server, verify HTTP, confirm stop"],
              ["manual", "Named manual workflow demonstration"],
            ],
            c.method || "command",
          );
          r.command = select(
            box,
            "Approved command",
            [
              ["", "Choose a recipe"],
              ...config.commands.map((c) => [
                c.name,
                c.name + " · " + c.executable + " " + c.args.join(" "),
              ]),
            ],
            c.command || "",
          );
          r.requirementIds = input(
            box,
            "Requirement IDs (comma separated)",
            (
              c.requirementIds || project.spec.requirements.map((r) => r.id)
            ).join(","),
          );
          r.taskIds = input(
            box,
            "Task IDs, blank for all relevant tasks",
            (c.taskIds || []).join(","),
          );
          r.milestoneId = select(
            box,
            "Milestone gate",
            [
              ["", "All milestones"],
              ...(project.plan?.definition.milestones || []).map((m) => [
                m.id,
                m.id + " · " + m.title,
              ]),
            ],
            c.milestoneId || "",
          );
          r.reviewer = input(
            box,
            "Named reviewer for manual observations",
            c.reviewer || "",
          );
          r.demonstration = input(
            box,
            "Actual workflow / observable demonstration",
            c.demonstration || "",
            "textarea",
          );
          r.port = input(box, "HTTP smoke loopback port", c.http?.port || 8085);
          r.port.type = "number";
          r.path = input(box, "HTTP workflow path", c.http?.path || "/");
          r.status = input(
            box,
            "Expected HTTP success status",
            c.http?.status || 200,
          );
          r.status.type = "number";
          r.contains = input(
            box,
            "Expected response text",
            c.http?.contains || "",
          );
          button(box, "Remove this check", () => {
            rows = rows.filter((v) => v !== r);
            box.remove();
          });
          rows.push(r);
          list.append(box);
        }
        if (state.plan) state.plan.definition.checks.forEach(add);
        else {
          const grouped = new Map();
          for (const v of config.verifications) {
            const criterion = chat.taskRecord.criteria.find(
                (c) => c.id === v.criterionId,
              ),
              req = project.spec.requirements.find((r) =>
                criterion?.label.startsWith(r.id + ":"),
              );
            if (req)
              grouped.set(v.command, [
                ...(grouped.get(v.command) || []),
                req.id,
              ]);
          }
          for (const [command, requirementIds] of grouped)
            add({
              name: "Focused " + command,
              kind: "focused",
              method: "command",
              command,
              requirementIds,
            });
          if (!grouped.size)
            for (const req of project.spec.requirements)
              add({
                name: req.id + " acceptance",
                kind: "focused",
                method: req.method === "manual" ? "manual" : "command",
                requirementIds: [req.id],
                reviewer: req.reviewer,
                demonstration: req.check,
              });
          add({
            name: "Milestone regression",
            kind: "regression",
            method: config.commands.length ? "command" : "manual",
            command: config.commands[0]?.name,
          });
          add({
            name: "Runnable workflow smoke",
            kind: "smoke",
            method: "http",
          });
        }
        button(editor, "Add check", () => add({}));
        button(editor, "Review check plan", async () => {
          const csv = (x) =>
            x
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
          const checks = rows.map((r, i) => ({
            id: "C" + String(i + 1).padStart(3, "0"),
            name: r.name.value,
            kind: r.kind.value,
            method: r.method.value,
            command: r.command.value || null,
            requirementIds: csv(r.requirementIds.value),
            taskIds: csv(r.taskIds.value),
            milestoneId: r.milestoneId.value || null,
            reviewer: r.reviewer.value,
            demonstration: r.demonstration.value,
            ...(r.method.value === "http"
              ? {
                  http: {
                    port: Number(r.port.value),
                    path: r.path.value,
                    status: Number(r.status.value),
                    contains: r.contains.value,
                  },
                }
              : {}),
          }));
          const r = await call("project-evidence-configure", {
            chatId,
            definition: { checks },
          });
          if (!r.cancelled) await refreshParent?.();
        });
      }
      panel.addEventListener("toggle", () => {
        if (panel.open && !loaded) load();
      });
    },
  };
})();
