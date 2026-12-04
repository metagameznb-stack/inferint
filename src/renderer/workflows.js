"use strict";
(() => {
  const el = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  function modal(title) {
    const d = el("dialog");
    d.className = "session-dialog workflow-dialog";
    const error = el("p");
    error.setAttribute("role", "status");
    const close = el("button", "Close");
    close.type = "button";
    close.onclick = () => d.close();
    d.append(el("h2", title), error, close);
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    d.showModal();
    return { d, error };
  }
  function button(parent, label, fn, error) {
    const b = el("button", label);
    b.type = "button";
    b.onclick = async () => {
      b.disabled = true;
      try {
        error.textContent = "";
        await fn();
      } catch (e) {
        error.textContent = e.message;
      } finally {
        b.disabled = false;
      }
    };
    parent.append(b);
    return b;
  }
  function field(parent, label, input) {
    const l = el("label", label);
    l.append(input);
    parent.append(l);
    input.setAttribute("aria-label", label);
    return input;
  }
  async function refresh(o) {
    const state = await o.refresh();
    if (state) o.state = state;
    o.updateList?.();
  }
  function report(parent, title, value) {
    const d = el("details");
    d.append(
      el("summary", title + " · " + (value?.status || "not scanned")),
      el("p", value?.coverage || ""),
    );
    for (const f of value?.findings || [])
      d.append(
        el("p", f.severity + " · " + f.path + ":" + f.line + " · " + f.reason),
      );
    parent.append(d);
  }
  async function review(id, o) {
    let a = await o.call("skills-detail", { id });
    const { d, error } = modal("Review workflow"),
      body = el("div");
    d.dataset.workflowReview = id;
    d.append(body);
    const show = () => {
      body.replaceChildren();
      body.append(
        el("h3", a.manifest?.name || "Inspected source"),
        el("p", a.source.repository + " · snapshot " + a.source.commit),
        el("p", a.coverage),
        el(
          "p",
          "Version " +
            a.version +
            (a.activeVersion
              ? " · active version " + a.activeVersion
              : " · inactive"),
        ),
      );
      report(body, "Source warnings", a.sourceSecurity);
      report(body, "Candidate scan", a.security);
      body.append(
        el(
          "p",
          "No scripts are installed or run. A scan can miss harmful behavior. Source text and skills cannot grant permissions.",
        ),
      );
      const source = el("details");
      source.append(el("summary", "Inspected source text"));
      for (const f of a.inspectedFiles || []) {
        const part = el("details");
        part.append(el("summary", f.path), el("pre", f.content));
        source.append(part);
      }
      body.append(source);
      const purpose = field(
        body,
        "What should this workflow help you do?",
        el("textarea"),
      );
      purpose.rows = 3;
      purpose.maxLength = 4000;
      button(
        body,
        "Build a new workflow with the primary model",
        async () => {
          error.textContent =
            "Building an inactive draft from source evidence…";
          a = await o.call("skills-build", { id, purpose: purpose.value });
          show();
          error.textContent =
            "Draft saved. Review its instructions, source evidence and limitations before activation.";
          await refresh(o);
        },
        error,
      );
      button(
        body,
        "Cancel workflow operation",
        () => o.call("skills-cancel"),
        error,
      );
      if (a.manifest) {
        const name = field(body, "Workflow name", el("input")),
          description = field(body, "When to use it", el("input")),
          instructions = field(body, "Workflow instructions", el("textarea"));
        name.value = a.manifest.name;
        description.value = a.manifest.description;
        instructions.value = a.manifest.instructions;
        instructions.rows = 12;
        instructions.maxLength = 12000;
        button(
          body,
          "Save edited draft and scan",
          async () => {
            a = await o.call("skills-save", {
              id,
              manifest: {
                schema: "inferint.capability/2",
                kind: "skill",
                name: name.value,
                description: description.value,
                instructions: instructions.value,
              },
              skillFiles: a.skillFiles || [],
            });
            show();
            await refresh(o);
          },
          error,
        );
        const activate = button(
          body,
          "Review and activate this version",
          async () => {
            if (
              name.value !== a.manifest.name ||
              description.value !== a.manifest.description ||
              instructions.value !== a.manifest.instructions
            )
              throw Error("Save edits before reviewing");
            const r = await o.call("capability-preview", {
              id,
              version: a.version,
            });
            const answer = await o.call("capability-activate", r.token);
            if (!answer.cancelled) {
              a = await o.call("skills-detail", { id });
              show();
              await refresh(o);
            }
          },
          error,
        );
        activate.disabled = a.security?.status === "blocked";
        button(
          body,
          "Use this workflow in the current conversation",
          async () => {
            await o.call("skills-select", {
              chatId: o.chatId,
              id,
              version: a.version,
            });
            await refresh(o);
            error.textContent =
              "Approved workflow selected. Existing tool permissions still apply.";
          },
          error,
        );
        button(
          body,
          "Export this version",
          () => o.call("skills-export", { id, version: a.version }),
          error,
        );
      }
      const versions =
        (o.state.capabilities || []).find((c) => c.id === id)?.versions || [];
      if (versions.length > 1) {
        const pick = field(body, "Saved workflow version", el("select"));
        for (const v of versions) {
          const opt = el("option", "Version " + v);
          opt.value = v;
          pick.append(opt);
        }
        pick.value = String(a.activeVersion || a.version);
        button(
          body,
          "Review and roll back to saved version",
          async () => {
            const r = await o.call("capability-preview", {
              id,
              version: Number(pick.value),
            });
            const result = await o.call("capability-activate", r.token);
            if (!result.cancelled) {
              a = await o.call("skills-detail", { id });
              show();
              await refresh(o);
            }
          },
          error,
        );
      }
    };
    show();
  }
  async function open(o) {
    if (!o.chatId) throw Error("Create or select a conversation first");
    const { d, error } = modal("Workflows & earlier conversations");
    d.append(
      el(
        "p",
        "Import instructions or build your own workflow from a repository or article. Every draft stays inactive until review.",
      ),
    );
    const url = field(d, "Repository or article URL", el("input"));
    url.type = "url";
    url.placeholder = "https://github.com/owner/repository or an article";
    button(
      d,
      "Inspect source to build a workflow",
      async () => {
        const a = await o.call("skills-inspect", { url: url.value.trim() });
        await refresh(o);
        await review(a.id, o);
      },
      error,
    );
    button(
      d,
      "Import an existing skill from this URL",
      async () => {
        const a = await o.call("skills-import-url", { url: url.value.trim() });
        await refresh(o);
        await review(a.id, o);
      },
      error,
    );
    if (!window.inferint.remote)
      button(
        d,
        "Import a local skill folder",
        async () => {
          const a = await o.call("skills-import-folder");
          if (!a.cancelled) {
            await refresh(o);
            await review(a.id, o);
          }
        },
        error,
      );
    const paste = field(d, "Or paste an existing SKILL.md", el("textarea"));
    paste.rows = 4;
    paste.maxLength = 65536;
    button(
      d,
      "Import pasted skill",
      async () => {
        const a = await o.call("skills-import-text", { text: paste.value });
        await refresh(o);
        await review(a.id, o);
      },
      error,
    );
    button(
      d,
      "Suggest a workflow from the verified coding task",
      async () => {
        const a = await o.call("skills-from-task", { chatId: o.chatId });
        await refresh(o);
        await review(a.id, o);
      },
      error,
    );
    const chat = o.state.chats.find((c) => c.id === o.chatId),
      learning = field(
        d,
        "Propose a workflow after verified coding tasks (never activate automatically)",
        el("input"),
      );
    learning.type = "checkbox";
    learning.checked = !!chat?.workflowLearning?.enabled;
    button(
      d,
      "Save learning preference",
      () =>
        o.call("workflow-learning", {
          chatId: o.chatId,
          enabled: learning.checked,
        }),
      error,
    );
    const list = el("section");
    d.append(list);
    o.updateList = () => {
      list.replaceChildren();
      for (const [taskId, s] of Object.entries(
        o.state.workflowSuggestions || {},
      ).filter(([, s]) => s.chatId === o.chatId)) {
        const row = el("article");
        row.append(
          el(
            "p",
            "Task " +
              taskId +
              " · " +
              (s.state === "preparing"
                ? "Proposal preparation was claimed; it is never replayed automatically. Refresh after active work ends."
                : s.state) +
              (s.message ? " · " + s.message : ""),
          ),
        );
        if (s.skillId)
          button(
            row,
            "Review suggested workflow",
            () => review(s.skillId, o),
            error,
          );
        list.append(row);
      }
      for (const entry of (o.state.capabilities || []).filter(
        (e) => e.workflow || e.kind === "skill",
      )) {
        const row = el("article");
        row.append(
          el(
            "strong",
            entry.name + " · " + entry.status + " · v" + entry.version,
          ),
        );
        button(row, "Review workflow", () => review(entry.id, o), error);
        if (entry.status === "active")
          button(
            row,
            "Disable workflow",
            async () => {
              await o.call("capability-disable", entry.id);
              await refresh(o);
              error.textContent = "Workflow disabled.";
            },
            error,
          );
        list.append(row);
      }
    };
    o.updateList();
    button(d, "Refresh workflows and suggestions", () => refresh(o), error);
    button(
      d,
      "Clear selected workflow",
      () => o.call("skills-select", { chatId: o.chatId, id: null }),
      error,
    );
    d.append(el("h3", "Recall only the conversations you select"));
    const chats = field(
      d,
      "Earlier conversations allowed for this chat",
      el("select"),
    );
    chats.multiple = true;
    chats.size = 6;
    for (const c of o.state.chats.filter((c) => c.id !== o.chatId)) {
      const option = el("option", c.title);
      option.value = c.id;
      option.selected = chat?.recall?.chatIds?.includes(c.id) || false;
      chats.append(option);
    }
    const profiles = field(
      d,
      "Optional existing embedding profile",
      el("select"),
    );
    profiles.append(el("option", "Keyword search only"));
    profiles.firstChild.value = "";
    try {
      for (const p of await o.call("recall-profiles")) {
        const option = el("option", p.name || p.model || p.id);
        option.value = p.id;
        option.selected = chat?.recall?.profile?.id === p.id;
        profiles.append(option);
      }
    } catch {
      d.append(
        el(
          "p",
          "Embedding profiles are unavailable. Keyword recall remains available.",
        ),
      );
    }
    const compact = field(
      d,
      "Use on-demand discovery for optional tools (experimental)",
      el("input"),
    );
    compact.type = "checkbox";
    compact.checked = chat?.toolDiscovery === true;
    button(
      d,
      "Save recall and tool choices",
      async () => {
        await o.call("recall-configure", {
          chatId: o.chatId,
          chatIds: [...chats.selectedOptions].map((x) => x.value),
          profileId: profiles.value || null,
          toolDiscovery: compact.checked,
        });
        await refresh(o);
        error.textContent =
          "Choices saved. Unselected conversations are excluded.";
      },
      error,
    );
    button(
      d,
      "Build the next batch of recall vectors",
      async () => {
        const value = await o.call("recall-build", { chatId: o.chatId });
        error.textContent =
          "Vectors ready: " +
          value.ready +
          "/" +
          value.total +
          ". " +
          (value.complete
            ? "Complete."
            : value.note || "Build another batch when idle.");
      },
      error,
    );
    button(
      d,
      "Clear the temporary recall index",
      async () => {
        await o.call("recall-clear", { chatId: o.chatId });
        error.textContent =
          "Temporary index cleared. Source conversations are unchanged.";
      },
      error,
    );
    const query = field(d, "Find an earlier decision", el("input")),
      results = el("section");
    d.append(results);
    button(
      d,
      "Search selected conversations",
      async () => {
        const value = await o.call("recall-search", {
          chatId: o.chatId,
          query: query.value,
        });
        results.replaceChildren(el("p", value.note));
        for (const hit of value.evidence) {
          const row = el("article");
          row.append(
            el("strong", hit.title + " · " + hit.speaker),
            el("p", hit.created || "Time not recorded"),
            el("pre", hit.text),
            el("p", "Message " + hit.messageId + " · hash " + hit.sha256),
          );
          results.append(row);
        }
        if (!value.evidence.length)
          results.append(el("p", "No matching selected messages."));
      },
      error,
    );
  }
  let options;
  window.InferintWorkflows = {
    render(o) {
      options = o;
      let b = document.getElementById("workflows-open");
      if (!b) {
        b = el("button", "Workflows & recall");
        b.id = "workflows-open";
        b.type = "button";
        document.getElementById("composer").before(b);
      }
      b.disabled = !o.chatId;
      b.onclick = () => open(options).catch((e) => o.notice(e.message));
    },
  };
})();
