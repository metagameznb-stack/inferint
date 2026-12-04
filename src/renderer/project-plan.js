"use strict";
// The Plan UI edits bounded data and invokes explicit host actions. Model output
// is rendered as text; it cannot press Accept or approve execution recipes.
(() => {
  const node = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const labels = {
    title: "Specification title",
    objective: "Objective",
    audience: "Intended users",
    workflow: "User workflow",
    scope: "Included scope",
    exclusions: "Excluded scope",
    constraints: "Constraints",
    environment: "Target environment",
  };
  const limits = {
    title: 150,
    objective: 4000,
    audience: 1000,
    workflow: 2000,
    scope: 3500,
    exclusions: 3500,
    constraints: 3500,
    environment: 1000,
  };
  function textField(parent, label, value = "", max = 2000) {
    const l = node("label", label),
      t = node("textarea");
    t.value = value;
    t.maxLength = max;
    t.rows = 2;
    l.append(t);
    parent.append(l);
    return t;
  }
  function plain(parent, spec) {
    for (const [key, label] of Object.entries(labels))
      if (spec[key]) parent.append(node("h4", label), node("p", spec[key]));
    for (const r of spec.requirements)
      parent.append(
        node(
          "p",
          r.id +
            ": When " +
            r.when +
            ", expect " +
            r.expected +
            ". Check: " +
            r.check +
            (r.reviewer ? "; reviewer: " + r.reviewer : ""),
        ),
      );
    for (const q of spec.questions)
      parent.append(node("p", q.text + " — " + (q.answer || "Unanswered")));
    for (const a of spec.assumptions)
      parent.append(
        node(
          "p",
          (a.accepted ? "Accepted: " : "Proposed assumption: ") + a.text,
        ),
      );
  }
  async function open({ chatId, call, refresh, afterReady }) {
    const state = await call("bootstrap"),
      chat = state.chats.find((c) => c.id === chatId);
    if (!chat) throw Error("Conversation not found");
    const d = node("dialog");
    d.className = "session-dialog project-plan";
    const heading = node("h2", "Plan · Define done before coding"),
      error = node("p"),
      body = node("div");
    error.setAttribute("role", "status");
    d.append(heading, error, body);
    document.body.append(d);
    d.showModal();
    let current = null,
      thinking = false;
    let polling = false;
    const poll = setInterval(async () => {
      if (polling || !current?.executionRunning || !d.isConnected) return;
      polling = true;
      try {
        const next = await call("project-read", current.id);
        if (next.revision !== current.revision || !next.executionRunning) {
          const scroll = d.scrollTop;
          current = next;
          render();
          d.scrollTop = scroll;
          await refresh();
        }
      } catch (e) {
        error.textContent = e.message;
      } finally {
        polling = false;
      }
    }, 1000);
    function button(parent, label, fn) {
      const b = node("button", label);
      b.type = "button";
      b.onclick = async () => {
        b.disabled = true;
        error.textContent = "";
        try {
          await fn();
        } catch (e) {
          error.textContent = String(e.message).replace(
            /^Error invoking remote method '[^']+': Error: /,
            "",
          );
        } finally {
          if (b.isConnected) b.disabled = false;
        }
      };
      parent.append(b);
      return b;
    }
    function close() {
      d.close();
    }
    d.addEventListener(
      "close",
      () => {
        clearInterval(poll);
        if (thinking && current)
          call("project-cancel", current.id).catch(() => {});
        d.remove();
      },
      { once: true },
    );
    async function load() {
      if (!d.isConnected) return;
      current = await call("project-read", current.id);
      render();
      await refresh();
    }
    async function brainstorm(text) {
      thinking = true;
      const revision = current.revision;
      current.busy = true;
      render();
      error.textContent = "Building the specification…";
      try {
        current = await call("project-brainstorm", {
          chatId,
          projectId: current.id,
          expectedRevision: revision,
          text,
        });
      } finally {
        thinking = false;
        if (d.isConnected) {
          current = await call("project-read", current.id);
          render();
          await refresh();
        }
      }
    }
    async function initial() {
      body.replaceChildren();
      body.append(
        node(
          "p",
          "Describe what you want in your own words, paste a specification you already have, or upload one. We will build the spec together and ask only what is missing.",
        ),
      );
      const idea = textField(
        body,
        "Describe your idea or paste an existing specification",
        chat.pendingCodingRequest?.text || "",
        160000,
      );
      const naming = node("details");
      naming.append(node("summary", "Optional project name"));
      body.append(naming);
      const name = textField(naming, "Project name", "", 150);
      const attached = node("p");
      body.append(attached);
      async function sources() {
        const s = await call("bootstrap"),
          c = s.chats.find((c) => c.id === chatId);
        attached.textContent = (c.composeAttachments || [])
          .map((id) => c.attachments.find((a) => a.id === id)?.name)
          .filter(Boolean)
          .join(", ");
      }
      button(body, "Upload an existing specification", async () => {
        await call("chat-attachment-add", { chatId });
        await sources();
        await refresh();
      });
      await sources();
      if (chat.pendingCodingRequest?.input)
        body.append(
          node(
            "p",
            "The saved request's attached sources will be read through the existing import workflow. Originals and extraction coverage are retained.",
          ),
        );
      button(body, "Build my specification", async () => {
        const s = await call("bootstrap"),
          c = s.chats.find((c) => c.id === chatId);
        const text =
          idea.value.trim() ||
          ((c.composeAttachments || []).length
            ? "Build the specification from my attached document."
            : "");
        if (!text)
          throw Error(
            "Describe your idea or attach your existing specification",
          );
        const staged = await call("send", {
          id: chatId,
          text,
          mode: "coding",
          attachmentIds: c.composeAttachments || [],
        });
        current = await call("project-start", {
          chatId,
          name: name.value.trim() || text.replace(/\s+/g, " ").slice(0, 70),
          requestId: staged.requestId,
        });
        render();
        await refresh();
        await brainstorm(
          "Build a draft from my original idea or existing specification. Preserve its requirements and ask the most useful missing questions. Do not start coding.",
        );
      });
      const projects = await call("project-list");
      if (projects.length) {
        const select = node("select");
        select.setAttribute("aria-label", "Existing project");
        for (const p of projects) {
          const option = node("option", p.name + " · " + p.status);
          option.value = p.id;
          select.append(option);
        }
        body.append(node("h3", "Continue an existing project"), select);
        button(body, "Use selected project", async () => {
          current = await call("project-use", {
            chatId,
            projectId: select.value,
          });
          render();
          await refresh();
        });
      }
      button(body, "Close planning", close);
    }
    function render() {
      if (!d.isConnected) return;
      body.replaceChildren();
      const p = current;
      if (p.portability) {
        const notice = node("section");
        notice.className = "project-gaps";
        notice.append(
          node(
            "h3",
            p.status === "accepted"
              ? "Imported project — historical source state"
              : "Imported project — review required",
          ),
          node("p", p.portability.message),
        );
        const history = node("details");
        history.append(
          node("summary", "Historical progress and source receipts"),
          node(
            "pre",
            JSON.stringify(
              {
                progress: p.portability.progress,
                run: p.portability.run,
                previousAcceptance: p.portability.previousAcceptance,
                archive: p.portability.archive,
                sources: p.portability.sources,
              },
              null,
              2,
            ),
          ),
        );
        notice.append(history);
        body.append(notice);
      }
      body.append(
        node(
          "h3",
          p.name + " · specification " + p.specRevision + " · " + p.status,
        ),
        node(
          "p",
          "Plan → Build → Review. Accept the spec, then choose a reviewed milestone plan and stopping point. Maps, project memory and checks use the approved workspace.",
        ),
      );
      if (p.lastPlanningError) body.append(node("p", p.lastPlanningError));
      const gaps = node("section");
      gaps.className = "project-gaps";
      gaps.append(
        node(
          "h3",
          p.status === "accepted"
            ? "Definition of done accepted"
            : p.readiness.ready
              ? "Ready for your review"
              : "Questions to define done",
        ),
      );
      for (const q of p.readiness.questions)
        gaps.append(
          node(
            "p",
            q.question +
              (q.suggested ? " Suggested answer: " + q.suggested : ""),
          ),
        );
      if (p.readiness.remaining)
        gaps.append(
          node(
            "p",
            p.readiness.remaining +
              " further details remain; the next questions appear after you save.",
          ),
        );
      body.append(gaps);
      const conversation = node("section");
      conversation.className = "project-conversation";
      conversation.append(
        node("h3", "Build the spec together"),
        node(
          "p",
          "Reply in ordinary language. Review the resulting draft before accepting it. Detailed fields below are optional.",
        ),
      );
      const turns = node("div");
      turns.setAttribute("aria-live", "polite");
      for (const turn of p.discussion.slice(-12)) {
        const row = node("article");
        row.append(
          node("strong", turn.role === "user" ? "You" : "Planning assistant"),
          node("p", turn.text),
        );
        turns.append(row);
      }
      conversation.append(turns);
      body.insertBefore(conversation, gaps);
      if (!p.proposal) {
        const summary = node("details");
        summary.open = p.status === "accepted";
        summary.append(node("summary", "Current specification"));
        plain(summary, p.spec);
        body.append(summary);
      }
      const manual = node("details");
      manual.className = "project-manual";
      manual.append(
        node("summary", "Optional: edit the detailed specification fields"),
      );
      const editor = node("div");
      manual.append(editor);
      body.append(manual);
      const form = node("div");
      form.className = "project-fields";
      const fields = {};
      for (const [key, label] of Object.entries(labels))
        fields[key] = textField(form, label, p.spec[key], limits[key]);
      editor.append(form);
      const requirementRows = [],
        questionRows = [],
        assumptionRows = [];
      function requirement(r = {}) {
        const card = node("section");
        card.className = "project-requirement";
        card.append(node("h4", r.id || "New requirement"));
        const when = textField(card, "When: action or input", r.when, 1000),
          expected = textField(
            card,
            "Expected observable result",
            r.expected,
            1000,
          ),
          check = textField(card, "How to verify", r.check, 1000),
          method = node("select"),
          l = node("label", "Verification method");
        method.append(
          new Option("Choose a method", ""),
          new Option("Automated check", "automated"),
          new Option("Manual demonstration", "manual"),
        );
        method.value = r.method || "";
        l.append(method);
        card.append(l);
        const reviewer = textField(
          card,
          "Manual reviewer (if applicable)",
          r.reviewer,
          200,
        );
        button(card, "Remove requirement", () => card.remove());
        editor.append(card);
        requirementRows.push({
          card,
          read: () => ({
            ...r,
            when: when.value,
            expected: expected.value,
            check: check.value,
            method: method.value,
            reviewer: reviewer.value,
          }),
        });
      }
      editor.append(node("h3", "Requirements and completion checks"));
      for (const r of p.spec.requirements) requirement(r);
      button(editor, "Add requirement", () => requirement());
      function question(q = { blocking: true }) {
        const card = node("section");
        card.className = "project-requirement";
        const text = textField(card, "Question", q.text, 1500),
          answer = textField(card, "Confirmed answer", q.answer, 2000),
          suggested = textField(
            card,
            "Suggested answer (not confirmed)",
            q.suggested,
            1500,
          ),
          l = node("label", "Must be answered before coding"),
          blocking = node("input");
        blocking.type = "checkbox";
        blocking.checked = q.blocking;
        l.append(blocking);
        card.append(l);
        button(card, "Remove question", () => card.remove());
        editor.append(card);
        questionRows.push({
          card,
          read: () => ({
            ...q,
            text: text.value,
            answer: answer.value,
            suggested: suggested.value,
            blocking: blocking.checked,
          }),
        });
      }
      editor.append(node("h3", "Open decisions"));
      for (const q of p.spec.questions) question(q);
      button(editor, "Add question", () => question());
      function assumption(a = {}) {
        const card = node("section");
        card.className = "project-requirement";
        const text = textField(card, "Assumption", a.text, 1000),
          l = node("label", "I accept this assumption"),
          accepted = node("input");
        accepted.type = "checkbox";
        accepted.checked = !!a.accepted;
        l.append(accepted);
        card.append(l);
        button(card, "Remove assumption", () => card.remove());
        editor.append(card);
        assumptionRows.push({
          card,
          read: () => ({ ...a, text: text.value, accepted: accepted.checked }),
        });
      }
      editor.append(node("h3", "Assumptions to review"));
      for (const a of p.spec.assumptions) assumption(a);
      button(editor, "Add assumption", () => assumption());
      const draft = () => ({
        ...Object.fromEntries(
          Object.entries(fields).map(([k, t]) => [k, t.value]),
        ),
        requirements: requirementRows
          .filter((r) => r.card.isConnected)
          .map((r) => r.read()),
        questions: questionRows
          .filter((r) => r.card.isConnected)
          .map((r) => r.read()),
        assumptions: assumptionRows
          .filter((r) => r.card.isConnected)
          .map((r) => r.read()),
      });
      const save = async () => {
        current = await call("project-save", {
          projectId: p.id,
          expectedRevision: p.revision,
          spec: draft(),
        });
      };
      button(editor, "Save specification draft", async () => {
        await save();
        render();
        await refresh();
      });
      const accept = button(
        body,
        "Accept this definition of done",
        async () => {
          const saved = draft();
          if (JSON.stringify(saved) !== JSON.stringify(p.spec))
            throw Error(
              "Save your draft before accepting the reviewed revision",
            );
          current = await call("project-accept", {
            projectId: p.id,
            expectedRevision: p.revision,
            expectedHash: p.specHash,
          });
          render();
          await refresh();
        },
      );
      accept.disabled = !p.readiness.ready || p.status === "accepted" || p.busy;
      const build = button(
        body,
        "Create task and review coding setup",
        async () => {
          if (JSON.stringify(draft()) !== JSON.stringify(p.spec))
            throw Error(
              "Save and accept your edited draft before creating its task",
            );
          await call("project-task", { chatId, expectedRevision: p.revision });
          await refresh();
          close();
          if (afterReady) await afterReady();
          else {
            const next = await call("bootstrap"),
              c = next.chats.find((c) => c.id === chatId);
            if (c.pendingCodingRequest)
              await window.InferintTasks.fromPrompt({
                chatId,
                requestId: c.pendingCodingRequest.id,
                call,
                refresh,
              });
          }
        },
      );
      build.disabled =
        p.status !== "accepted" ||
        (!!p.plan && !p.planReady) ||
        p.busy ||
        chat.taskRecord?.status === "complete";
      conversation.append(
        node("h3", "Brainstorm with your selected model"),
        node(
          "p",
          "Drafts and answers are sent to the selected inference server. This planning request has no tools and cannot accept the spec.",
        ),
      );
      const note = textField(
        conversation,
        "Your reply or changes to the specification",
        "",
        8000,
      );
      const sendReply = button(
        conversation,
        p.proposal ? "Use this draft and reply" : "Send reply",
        async () => {
          if (!note.value.trim())
            throw Error("Enter a planning question or refinement");
          const text = note.value;
          if (JSON.stringify(draft()) !== JSON.stringify(p.spec))
            throw Error(
              "Save your optional manual edits before sending a reply",
            );
          if (p.proposal)
            current = await call("project-apply-proposal", {
              projectId: p.id,
              expectedRevision: p.revision,
            });
          await brainstorm(text);
        },
      );
      sendReply.disabled = p.busy;
      button(conversation, "Cancel brainstorming", () =>
        call("project-cancel", p.id),
      );
      if (p.proposal) {
        const proposal = node("details");
        proposal.open = true;
        proposal.append(
          node("summary", "Proposed specification — not applied or accepted"),
          node("p", p.proposal.summary),
        );
        if (p.proposal.recovery?.attempts > 1)
          proposal.append(node("p", "The model corrected a validation error after " + p.proposal.recovery.attempts + " attempts. Review this draft before applying it."));
        plain(proposal, p.proposal.spec);
        if (p.proposal.interpretations?.length) {
          proposal.append(
            node("h4", "Review how your reply was understood"),
            node("p", "Using this draft confirms these interpretations:"),
          );
          for (const item of p.proposal.interpretations)
            proposal.append(
              node("p", item.text + " — You said: “" + item.quote + "”"),
            );
        }
        button(proposal, "Use proposal as a new draft", async () => {
          current = await call("project-apply-proposal", {
            projectId: p.id,
            expectedRevision: p.revision,
          });
          render();
          await refresh();
        });
        conversation.insertBefore(proposal, note.parentElement);
      }
      const discussion = node("details");
      discussion.append(node("summary", "Planning conversation"));
      for (const turn of p.discussion)
        discussion.append(
          node("h4", turn.role === "user" ? "You" : "Model proposal"),
          node("p", turn.text),
        );
      if (p.discussion.length > 12) body.append(discussion);
      const sources = node("details");
      sources.append(node("summary", "Original input and source coverage"));
      for (const input of p.inputs) sources.append(node("pre", input.prepared));
      body.append(sources);
      const history = node("details");
      history.append(node("summary", "Specification history"));
      for (const h of [...p.history].reverse()) {
        const item = node("details");
        item.append(
          node(
            "summary",
            "Revision " +
              h.revision +
              (h.acceptance ? " · accepted" : " · draft"),
          ),
        );
        plain(item, h.spec);
        button(
          item,
          "Use revision " + h.revision + " as a new draft",
          async () => {
            current = await call("project-restore", {
              projectId: p.id,
              expectedRevision: p.revision,
              specRevision: h.revision,
            });
            render();
            await refresh();
          },
        );
        history.append(item);
      }
      body.append(history);
      if (p.status === "accepted") {
        const section = node("section");
        section.className = "project-milestones";
        section.append(node("h3", "Milestones and tasks"));
        body.insertBefore(section, build);
        if (!p.plan || !p.planReady) {
          const request = textField(
            section,
            "How should the work be broken down? (optional)",
            "",
            8000,
          );
          button(
            section,
            p.plan ? "Revise the proposed milestones" : "Break into milestones",
            async () => {
              thinking = true;
              const revision = p.revision;
              current.busy = true;
              render();
              try {
                current = await call("project-plan-propose", {
                  chatId,
                  projectId: p.id,
                  expectedRevision: revision,
                  text: request.value,
                });
              } finally {
                thinking = false;
                await load();
              }
            },
          );
        }
        if (p.plan) {
          for (const milestone of p.plan.definition.milestones) {
            const group = node("article");
            group.append(
              node(
                "h4",
                milestone.id +
                  " · " +
                  milestone.title +
                  " · " +
                  milestone.tasks.filter(
                    (t) => p.plan.progress[t.id]?.status === "done",
                  ).length +
                  "/" +
                  milestone.tasks.length +
                  " tasks implemented",
              ),
              node("p", milestone.outcome),
            );
            for (const item of milestone.tasks) {
              const progress = p.plan.progress[item.id];
              group.append(
                node(
                  "p",
                  item.id +
                    " · " +
                    item.title +
                    " · " +
                    (progress?.status || "planned") +
                    " · requirements " +
                    item.requirementIds.join(", ") +
                    (item.dependsOn.length
                      ? " · after " + item.dependsOn.join(", ")
                      : "") +
                    (progress?.evidenceState
                      ? " · checks " + progress.evidenceState
                      : ""),
                ),
              );
              const steps = node("ol");
              for (const step of item.steps) steps.append(node("li", step));
              group.append(steps);
            }
            section.append(group);
          }
          if (!p.planReady)
            button(section, "Accept milestone plan", async () => {
              await call("project-plan-accept", {
                projectId: p.id,
                expectedRevision: p.revision,
                expectedHash: p.planHash,
              });
              await load();
            });
          else {
            section.append(
              node(
                "p",
                p.run?.reason ||
                  "Default: stop after a milestone. A plan does not grant workspace or command authority.",
              ),
            );
            const target = node("select");
            target.setAttribute("aria-label", "Stopping milestone");
            for (const m of p.plan.definition.milestones)
              target.append(new Option(m.id + " · " + m.title, m.id));
            const next = p.workItems?.find((t) => t.status !== "done");
            if (next) target.value = next.milestoneId;
            section.append(target);
            for (const [policy, label] of [
              ["task", "Run one task"],
              ["milestone", "Run to selected milestone"],
              ["all", "Run through the accepted plan"],
            ]) {
              const b = button(section, label, async () => {
                const current = await call("project-read", p.id);
                if (
                  current.specRevision !== p.specRevision ||
                  current.planHash !== p.planHash
                )
                  throw Error(
                    "The accepted plan changed; refresh before running",
                  );
                await call("project-run", {
                  chatId,
                  expectedRevision: current.revision,
                  policy,
                  ...(policy === "milestone"
                    ? { milestoneId: target.value }
                    : {}),
                });
                await load();
              });
              b.disabled =
                p.executionRunning ||
                !chat.taskRecord ||
                !!p.run?.sourceReview ||
                !next;
            }
            if (p.executionRunning) {
              button(section, "Pause after current task", async () => {
                await call("project-pause", { projectId: p.id });
                await load();
              });
              button(section, "Stop now", async () => {
                await call("project-stop", { projectId: p.id });
                await load();
              });
            }
            if (p.run?.sourceReview) {
              section.append(
                node(
                  "p",
                  "Workspace or execution identity changed: " +
                    p.run.sourceReview.root +
                    " · " +
                    p.run.sourceReview.model +
                    ". Inspect the changes before continuing. Earlier checks remain stale; completed actions will not be replayed.",
                ),
              );
              const review = textField(
                section,
                "What source or configuration changes did you review?",
                "",
                2000,
              );
              button(
                section,
                "Acknowledge changes and keep earlier checks stale",
                async () => {
                  await call("project-source-review", {
                    projectId: p.id,
                    expectedRevision: p.revision,
                    expectedSourceHash: p.run.sourceReview.hash,
                    note: review.value,
                  });
                  await load();
                },
              );
            }
            if (
              !p.executionRunning &&
              p.run?.active &&
              p.plan.progress[p.run.active]?.status === "awaiting_review"
            ) {
              const note = textField(
                section,
                "Manual task verification evidence",
                "",
                2000,
              );
              for (const criterion of p.activeCriteria || []) {
                const b = button(
                  section,
                  (criterion.verified
                    ? "Verified: "
                    : "Record manual check: ") + criterion.label,
                  async () => {
                    await call("task-verify", {
                      chatId,
                      criterionId: criterion.id,
                      note: note.value,
                    });
                    await load();
                  },
                );
                b.disabled = criterion.verified;
              }
              button(section, "Record reviewed task result", async () => {
                await call("project-step-complete", {
                  projectId: p.id,
                  expectedRevision: p.revision,
                  note: note.value,
                });
                await load();
              });
            }
          }
        }
      }
      window.InferintProjectCode?.mount(body, {
        chatId,
        call,
        reviews: p.relatedReviews || [],
      });
      window.InferintProjectMemory?.mount(body, { chatId, call });
      window.InferintProjectChecks?.mount(body, {
        chatId,
        call,
        refreshParent: load,
      });
      button(body, "Refresh project", load);
      button(body, "Close planning", close);
      if (p.busy)
        for (const control of body.querySelectorAll(
          "textarea,input,select,button",
        ))
          if (
            !["Cancel brainstorming", "Close planning"].includes(
              control.textContent,
            )
          )
            control.disabled = true;
      if (p.executionRunning)
        for (const control of body.querySelectorAll(
          "textarea,input,select,button",
        ))
          if (
            ![
              "Pause after current task",
              "Stop now",
              "Close planning",
              "Refresh project",
            ].includes(control.textContent)
          )
            control.disabled = true;
    }
    if (chat.projectId) {
      current = await call("project-read", chat.projectId);
      render();
    } else await initial();
  }
  window.InferintProjects = {
    open,
    render(panel, chat, context) {
      if (!chat) return;
      const b = node(
        "button",
        chat.projectId
          ? "Project specification · Plan / Build"
          : "Plan a coding project",
      );
      b.type = "button";
      b.disabled = !chat.projectId && (context.working || !!chat.taskRecord);
      b.onclick = () =>
        open({ chatId: chat.id, ...context }).catch((e) => {
          const p = node("p", e.message);
          p.setAttribute("role", "status");
          panel.append(p);
        });
      panel.append(b);
      if (chat.taskRecord && !chat.projectId)
        panel.append(
          node(
            "p",
            "Existing task workflow retained. Start a new conversation to plan a project.",
          ),
        );
    },
  };
})();
