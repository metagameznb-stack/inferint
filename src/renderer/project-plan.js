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
    async function initial() {
      body.replaceChildren();
      body.append(
        node(
          "p",
          "Submit an idea or specification, then refine observable completion checks. Planning cannot edit project code or run commands.",
        ),
      );
      const name = textField(body, "Project name", "", 150),
        idea = textField(
          body,
          "Idea or specification",
          chat.pendingCodingRequest?.text || "",
          160000,
        );
      if (chat.pendingCodingRequest?.input)
        body.append(
          node(
            "p",
            "The saved request's attached sources will be read through the existing import workflow. Originals and extraction coverage are retained.",
          ),
        );
      button(body, "Create project plan", async () => {
        current = await call("project-start", {
          chatId,
          name: name.value,
          idea: idea.value,
          ...(chat.pendingCodingRequest &&
          idea.value === chat.pendingCodingRequest.text
            ? { requestId: chat.pendingCodingRequest.id }
            : {}),
        });
        render();
        await refresh();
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
      body.append(
        node(
          "h3",
          p.name + " · specification " + p.specRevision + " · " + p.status,
        ),
        node(
          "p",
          "Plan → Build → Review. Milestone execution, code maps and project embeddings arrive in later milestones.",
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
      const form = node("div");
      form.className = "project-fields";
      const fields = {};
      for (const [key, label] of Object.entries(labels))
        fields[key] = textField(form, label, p.spec[key], limits[key]);
      body.append(form);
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
        body.append(card);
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
      body.append(node("h3", "Requirements and completion checks"));
      for (const r of p.spec.requirements) requirement(r);
      button(body, "Add requirement", () => requirement());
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
        body.append(card);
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
      body.append(node("h3", "Open decisions"));
      for (const q of p.spec.questions) question(q);
      button(body, "Add question", () => question());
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
        body.append(card);
        assumptionRows.push({
          card,
          read: () => ({ ...a, text: text.value, accepted: accepted.checked }),
        });
      }
      body.append(node("h3", "Assumptions to review"));
      for (const a of p.spec.assumptions) assumption(a);
      button(body, "Add assumption", () => assumption());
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
      button(body, "Save specification draft", async () => {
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
        p.busy ||
        chat.taskRecord?.status === "complete";
      body.append(
        node("h3", "Brainstorm with your selected model"),
        node(
          "p",
          "Drafts and answers are sent to the selected inference server. This planning request has no tools and cannot accept the spec.",
        ),
      );
      const note = textField(
        body,
        "Planning question, answer or refinement",
        "",
        8000,
      );
      const brainstorm = button(
        body,
        "Draft and ask next questions",
        async () => {
          if (!note.value.trim())
            throw Error("Enter a planning question or refinement");
          const text = note.value;
          await save();
          render();
          thinking = true;
          error.textContent = "Thinking about the specification…";
          try {
            current = await call("project-brainstorm", {
              chatId,
              projectId: p.id,
              expectedRevision: current.revision,
              text,
            });
            if (d.isConnected) {
              render();
              error.textContent = "Proposal ready for review.";
            }
          } finally {
            thinking = false;
            if (d.isConnected) {
              current = await call("project-read", p.id);
              render();
              await refresh();
            }
          }
        },
      );
      brainstorm.disabled = p.busy;
      button(body, "Cancel brainstorming", () => call("project-cancel", p.id));
      if (p.proposal) {
        const proposal = node("details");
        proposal.open = true;
        proposal.append(
          node("summary", "Proposed specification — not applied or accepted"),
          node("p", p.proposal.summary),
        );
        plain(proposal, p.proposal.spec);
        button(proposal, "Use proposal as a new draft", async () => {
          current = await call("project-apply-proposal", {
            projectId: p.id,
            expectedRevision: p.revision,
          });
          render();
          await refresh();
        });
        body.append(proposal);
      }
      const discussion = node("details");
      discussion.append(node("summary", "Planning conversation"));
      for (const turn of p.discussion)
        discussion.append(
          node("h4", turn.role === "user" ? "You" : "Model proposal"),
          node("p", turn.text),
        );
      body.append(discussion);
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
      button(body, "Refresh project", load);
      button(body, "Close planning", close);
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
      b.disabled = context.working || (!chat.projectId && !!chat.taskRecord);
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
