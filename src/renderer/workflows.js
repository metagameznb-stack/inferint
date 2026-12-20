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
    activeOperationStatus = error;
    const close = el("button", "Close");
    close.type = "button";
    close.onclick = () => d.close();
    d.append(el("h2", title), error, close);
    d.addEventListener("close", () => {
      if (activeOperationStatus === error) activeOperationStatus = null;
      d.remove();
    });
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
    await o.updateList?.();
  }
  const originLabel = (kind) =>
    ({
      template: "Template",
      repository: "URL · repository",
      article: "URL · article",
      url: "URL",
      "verified-task": "System · verified work",
      "learned-procedure": "System · learned procedure",
      local: "Local import",
      pasted: "Pasted import",
    })[kind] || "Imported skill";
  function progressText(state) {
    const value = state?.workflowStatus;
    if (!value?.busy) return "";
    const p = value.progress || {};
    return (
      (p.stage === "drafting"
        ? "Drafting skill with the primary model…"
        : p.stage === "traversing"
          ? "Traversing repository…"
          : p.stage === "reading"
            ? "Reading linked source text…"
            : "Preparing skill…") +
      (p.directories != null
        ? " " +
          p.directories +
          " directories · " +
          p.files +
          " files · " +
          p.bytes +
          " bytes"
        : "")
    );
  }
  async function newDraft(o) {
    const { d, error } = modal("Draft new skill"),
      fromURL = el("section");
    d.dataset.skillCreation = "true";
    d.append(
      el(
        "p",
        "Start from a blank template or an accessible URL. Both become inactive drafts in this skills list.",
      ),
    );
    button(
      d,
      "Draft from template",
      async () => {
        const value = await o.call("skills-template");
        await refresh(o);
        d.close();
        await review(value.id, o);
      },
      error,
    );
    button(
      d,
      "Draft from URL",
      async () => {
        fromURL.hidden = false;
        url.focus();
      },
      error,
    );
    fromURL.hidden = true;
    const url = field(fromURL, "Skill, repository or article URL", el("input"));
    url.type = "url";
    url.placeholder =
      "https://github.com/owner/repository/tree/main/skills/example";
    const purpose = field(
      fromURL,
      "What should the skill help you do?",
      el("textarea"),
    );
    purpose.rows = 3;
    purpose.maxLength = 4000;
    const skillPath = field(
      fromURL,
      "Optional SKILL.md path inside the repository",
      el("input"),
    );
    skillPath.placeholder = "skills/example/SKILL.md";
    fromURL.append(
      el(
        "p",
        "Repository imports traverse directories and linked text at one pinned commit. If coverage is partial or several skills are found, choose the source before drafting.",
      ),
    );
    button(
      fromURL,
      "Fetch and draft skill",
      async () => {
        error.textContent = "Fetching and inspecting source…";
        const value = await o.call("skills-draft-url", {
          url: url.value.trim(),
          purpose:
            purpose.value.trim() ||
            "Create a reusable skill from the source procedure.",
          ...(skillPath.value.trim()
            ? { skillPath: skillPath.value.trim() }
            : {}),
        });
        await refresh(o);
        d.close();
        await review(value.id, o, purpose.value);
      },
      error,
    );
    button(
      fromURL,
      "Cancel import or drafting",
      () => o.call("skills-cancel"),
      error,
    );
    d.append(fromURL);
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
  async function review(id, o, initialPurpose = "") {
    let a = await o.call("skills-detail", { id });
    const { d, error } = modal("Review skill"),
      body = el("div");
    d.dataset.workflowReview = id;
    d.append(body);
    const show = () => {
      body.replaceChildren();
      body.append(
        el("h3", a.manifest?.name || "Inspected source"),
        el(
          "p",
          a.sourceKind === "template"
            ? "Blank skill template"
            : a.source.repository + " · snapshot " + a.source.commit,
        ),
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
      let partial, multiple;
      if (a.crawl) {
        body.append(
          el("h3", "Repository source coverage"),
          el(
            "p",
            a.crawl.directories +
              " directories · " +
              a.crawl.files +
              " files · " +
              a.crawl.bytes +
              " bytes",
          ),
        );
        if (a.crawl.skillPaths.length > 1) {
          const select = field(body, "Choose a skill source", el("select"));
          for (const path of a.crawl.skillPaths) {
            const option = el("option", path);
            option.value = path;
            select.append(option);
          }
          button(
            body,
            "Inspect selected skill",
            async () => {
              a = await o.call("skills-inspect", {
                id,
                expectedVersion: a.version,
                url: a.source.repository,
                skillPath: select.value,
              });
              show();
              await refresh(o);
            },
            error,
          );
          multiple = field(
            body,
            "Synthesize from all inspected skill definitions instead",
            el("input"),
          );
          multiple.type = "checkbox";
        }
        if (a.crawl.partial) {
          body.append(
            el(
              "p",
              "Some source files were not inspected. Narrow the URL, or explicitly use the inspected subset.",
            ),
          );
          partial = field(body, "Use only the inspected subset", el("input"));
          partial.type = "checkbox";
        }
        const links = el("details");
        links.append(el("summary", "Traversed documentation links"));
        for (const link of a.crawl.links)
          links.append(
            el("p", link.from + " → " + link.target + " · " + link.result),
          );
        body.append(links);
      }
      const builder = el(a.manifest ? "details" : "section");
      if (a.manifest) builder.append(el("summary", "Draft again from source"));
      body.append(builder);
      const purpose = field(
        builder,
        "What should this skill help you do?",
        el("textarea"),
      );
      purpose.rows = 3;
      purpose.maxLength = 4000;
      purpose.value = initialPurpose;
      button(
        builder,
        a.manifest
          ? "Redraft from source with the primary model"
          : "Draft into skill template",
        async () => {
          error.textContent =
            "Building an inactive draft from source evidence…";
          a = await o.call("skills-build", {
            id,
            purpose:
              purpose.value.trim() ||
              "Create a reusable skill from this inspected source.",
            allowPartial: !!partial?.checked,
            allowMultiple: !!multiple?.checked,
          });
          show();
          error.textContent =
            "Draft saved. Review its instructions, source evidence and limitations before activation.";
          await refresh(o);
        },
        error,
      );
      button(
        builder,
        "Cancel workflow operation",
        () => o.call("skills-cancel"),
        error,
      );
      if (a.manifest) {
        const name = field(body, "Skill name", el("input")),
          description = field(body, "When to use it", el("input")),
          instructions = field(body, "Skill instructions", el("textarea"));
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
              expectedVersion: a.version,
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
        const useSkill = button(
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
        useSkill.disabled = !o.chatId;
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
  async function learningPanel(o) {
    const { d, error } = modal("Learning & remembered lessons");
    d.dataset.learningPanel = "true";
    const chat = o.state.chats.find((c) => c.id === o.chatId);
    const status = await o.call("learning-status");
    d.append(
      el(
        "p",
        "Review preferences, project facts and reusable procedures. Only accepted lessons are recalled. Extraction proposes changes for review.",
      ),
    );
    if (!status.available) d.append(el("p", status.message));
    const use = field(
      d,
      "Use approved lessons in local conversations",
      el("input"),
    );
    use.type = "checkbox";
    use.checked = status.use;
    const extract = field(
      d,
      "Propose lessons after completed turns (uses the primary model)",
      el("input"),
    );
    extract.type = "checkbox";
    extract.checked = status.extract;
    const excluded = field(
      d,
      "Exclude this conversation from learning and recall",
      el("input"),
    );
    excluded.type = "checkbox";
    excluded.checked = !!chat?.learningExcluded;
    excluded.disabled = !chat;
    button(
      d,
      "Save learning choices",
      async () => {
        await o.call("learning-configure", {
          use: use.checked,
          extract: extract.checked,
          ...(chat ? { chatId: chat.id, excluded: excluded.checked } : {}),
        });
        await refresh(o);
        error.textContent = "Learning choices saved.";
      },
      error,
    );
    const scope = field(d, "Lesson scope", el("select"));
    if (chat?.projectId) {
      const option = el("option", "This project");
      option.value = "project";
      scope.append(option);
    }
    const personalOption = el("option", "Personal");
    personalOption.value = "personal";
    scope.append(personalOption);
    const context = () => ({
      ...(chat ? { chatId: chat.id } : {}),
      personal: scope.value === "personal",
    });
    const list = el("section");
    list.dataset.learningList = "true";
    d.append(list);
    const editor = el("details");
    editor.append(el("summary", "Remember or correct a lesson"));
    d.append(editor);
    const source = field(
      editor,
      "Evidence from your conversation",
      el("select"),
    );
    const kind = field(editor, "Lesson type", el("select"));
    for (const value of ["preference", "fact", "procedure"]) {
      const option = el("option", value);
      option.value = value;
      kind.append(option);
    }
    const key = field(editor, "Lesson key", el("input"));
    key.placeholder = "project-test-command";
    key.maxLength = 64;
    const text = field(editor, "Lesson text", el("textarea"));
    text.rows = 6;
    text.maxLength = 12000;
    const evidenceText = el("pre");
    editor.append(evidenceText);
    let sources = [];
    source.onchange = () => {
      evidenceText.textContent =
        sources.find((s) => s.id === source.value)?.text || "";
    };
    const reload = async () => {
      const value = await o.call("learning-list", context());
      list.replaceChildren();
      for (const entry of value.entries) {
        const row = el("article"),
          bound = {
            ...(chat ? { chatId: chat.id } : {}),
            personal: entry.scope.projectId === null,
            id: entry.id,
            expectedRevision: entry.revision,
          };
        row.append(
          el(
            "strong",
            entry.key +
              " · " +
              entry.kind +
              " · " +
              entry.status +
              " · r" +
              entry.revision,
          ),
          el("p", entry.scope.projectId ? "Project lesson" : "Personal lesson"),
        );
        if (entry.text) row.append(el("pre", entry.text));
        row.append(el("p", "Evidence: " + entry.source.id));
        if (entry.status === "proposed") {
          const revive = field(
            row,
            "Explicitly restore this previously forgotten lesson",
            el("input"),
          );
          revive.type = "checkbox";
          button(
            row,
            "Accept lesson",
            async () => {
              await o.call("learning-accept", {
                ...bound,
                revive: revive.checked,
              });
              await reload();
              await refresh(o);
            },
            error,
          );
          button(
            row,
            "Reject proposal",
            async () => {
              await o.call("learning-reject", bound);
              await reload();
              await refresh(o);
            },
            error,
          );
        }
        if (["accepted", "proposed"].includes(entry.status)) {
          button(
            row,
            "Propose correction",
            async () => {
              scope.value = entry.scope.projectId ? "project" : "personal";
              await loadSources();
              kind.value = entry.kind;
              key.value = entry.key;
              text.value = entry.text;
              editor.open = true;
              text.focus();
            },
            error,
          );
          if (entry.kind === "procedure")
            button(
              row,
              "Open skill draft",
              async () => {
                const skill = await o.call("learning-skill", bound);
                await refresh(o);
                await review(skill.id, o);
              },
              error,
            );
          button(
            row,
            "Forget lesson and derived selections",
            async () => {
              await o.call("learning-forget", bound);
              await reload();
              await refresh(o);
            },
            error,
          );
        }
        if (entry.status !== "forgotten")
          button(
            row,
            "View lesson history",
            async () => {
              const history = await o.call("learning-history", bound),
                details = modal("Lesson history");
              details.d.append(el("pre", JSON.stringify(history, null, 2)));
            },
            error,
          );
        const outcomes = value.outcomes.filter(
          (outcome) => outcome.entryId === entry.id,
        );
        if (outcomes.length)
          row.append(
            el(
              "p",
              outcomes.length +
                " verified later-use observations. This does not measure whether the lesson caused success.",
            ),
          );
        list.append(row);
      }
      if (!value.entries.length)
        list.append(el("p", "No remembered lessons in this scope."));
      for (const job of value.jobs)
        list.append(
          el(
            "p",
            "Extraction · " +
              job.state +
              (job.message ? " · " + job.message : "") +
              (job.skillErrors?.length
                ? " · Some procedures need manual skill review."
                : ""),
          ),
        );
    };
    const loadSources = async () => {
      sources = chat ? await o.call("learning-sources", context()) : [];
      source.replaceChildren();
      for (const item of sources) {
        const option = el(
          "option",
          item.kind + " · " + item.text.slice(0, 100),
        );
        option.value = item.id;
        source.append(option);
      }
      if (source.lastChild) source.value = source.lastChild.value;
      source.onchange();
    };
    button(
      editor,
      "Save lesson proposal",
      async () => {
        await o.call("learning-propose", {
          ...context(),
          sourceId: source.value,
          kind: kind.value,
          key: key.value.trim(),
          text: text.value,
        });
        await reload();
        error.textContent =
          "Proposal saved. Accept it after review to enable recall.";
      },
      error,
    ).disabled = !chat;
    button(
      d,
      "Extract proposals from the latest eligible sources",
      async () => {
        error.textContent = "Proposing lessons with the primary model…";
        const result = await o.call("learning-extract", { chatId: chat.id });
        await reload();
        await refresh(o);
        error.textContent = result.skipped
          ? "Extraction skipped: " + result.skipped
          : "Proposals ready for review.";
      },
      error,
    ).disabled = !chat;
    button(
      d,
      "Cancel lesson extraction",
      () => o.call("learning-cancel"),
      error,
    );
    button(d, "Refresh lessons", reload, error);
    scope.onchange = async () => {
      try {
        await loadSources();
        await reload();
      } catch (e) {
        error.textContent = e.message;
      }
    };
    if (status.available) {
      await loadSources();
      await reload();
    }
  }
  async function open(o) {
    const { d, error } = modal("Skills & recall");
    d.dataset.skillsPage = "true";
    if (!window.inferint.remote)
      button(d, "Learning & remembered lessons", () => learningPanel(o), error);
    const progress = el("p");
    progress.setAttribute("role", "status");
    activePage = { o, progress };
    d.addEventListener("close", () => {
      if (activePage?.o === o) activePage = null;
    });
    d.append(progress);
    progress.textContent = progressText(o.state);
    button(d, "Draft new skill", () => newDraft(o), error);
    d.append(
      el(
        "p",
        "Template drafts, URL imports and system-written proposals share this list and review flow. Every new skill stays inactive until review.",
      ),
    );
    const imports = el("details");
    imports.append(el("summary", "Other skill import options"));
    d.append(imports);
    const url = field(imports, "Repository or article URL", el("input"));
    url.type = "url";
    url.placeholder = "https://github.com/owner/repository or an article";
    button(
      imports,
      "Inspect source to build a workflow",
      async () => {
        const a = await o.call("skills-inspect", { url: url.value.trim() });
        await refresh(o);
        await review(a.id, o);
      },
      error,
    );
    button(
      imports,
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
        imports,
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
    const paste = field(
      imports,
      "Or paste an existing SKILL.md",
      el("textarea"),
    );
    paste.rows = 4;
    paste.maxLength = 65536;
    button(
      imports,
      "Import pasted skill",
      async () => {
        const a = await o.call("skills-import-text", { text: paste.value });
        await refresh(o);
        await review(a.id, o);
      },
      error,
    );
    const suggest = button(
      d,
      "Suggest a workflow from the verified coding task",
      async () => {
        const a = await o.call("skills-from-task", { chatId: o.chatId });
        await refresh(o);
        await review(a.id, o);
      },
      error,
    );
    suggest.disabled = !o.chatId;
    const chat = o.state.chats.find((c) => c.id === o.chatId),
      learning = field(
        d,
        "Propose a workflow after verified coding tasks (never activate automatically)",
        el("input"),
      );
    learning.type = "checkbox";
    learning.checked = !!chat?.workflowLearning?.enabled;
    const saveLearning = button(
      d,
      "Save learning preference",
      () =>
        o.call("workflow-learning", {
          chatId: o.chatId,
          enabled: learning.checked,
        }),
      error,
    );
    saveLearning.disabled = !o.chatId;
    learning.disabled = !o.chatId;
    const list = el("section");
    list.dataset.skillsList = "true";
    d.insertBefore(list, imports);
    o.updateList = () => {
      list.replaceChildren();
      for (const [taskId, s] of Object.entries(
        o.state.workflowSuggestions || {},
      ).filter(([, s]) => s.chatId === o.chatId && !s.skillId)) {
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
      for (const entry of skillEntries) {
        const row = el("article");
        row.append(
          el(
            "strong",
            entry.name + " · " + entry.status + " · v" + entry.version,
          ),
        );
        const known = entry;
        if (known)
          row.append(
            el(
              "p",
              known.lessonStatus === "proposed"
                ? "System · proposed procedure"
                : originLabel(known.sourceKind),
            ),
            el("p", known.sourceURL),
            el(
              "p",
              known.activeVersion
                ? "Active v" +
                    known.activeVersion +
                    (known.hasDraft ? " · draft v" + known.version : "")
                : "Inactive · v" + known.version,
            ),
            ...(known.partialCoverage
              ? [el("p", "Partial source coverage")]
              : []),
          );
        button(row, "Review skill", () => review(entry.id, o), error);
        if (entry.status === "active")
          button(
            row,
            "Disable skill",
            async () => {
              await o.call("capability-disable", entry.id);
              await refresh(o);
              error.textContent = "Skill disabled.";
            },
            error,
          );
        list.append(row);
      }
      if (!list.children.length)
        list.append(
          el("p", "No skills yet. Choose Draft new skill to get started."),
        );
    };
    let skillEntries = await o.call("skills-list");
    const drawList = o.updateList;
    o.updateList = async () => {
      skillEntries = await o.call("skills-list");
      drawList();
    };
    drawList();
    button(d, "Refresh workflows and suggestions", () => refresh(o), error);
    const clearSkill = button(
      d,
      "Clear selected workflow",
      () => o.call("skills-select", { chatId: o.chatId, id: null }),
      error,
    );
    clearSkill.disabled = !o.chatId;
    d.append(el("h3", "Recall only the conversations you select"));
    if (!o.chatId) {
      d.append(
        el(
          "p",
          "Select a conversation to configure recall, learning suggestions or skill selection.",
        ),
      );
      return;
    }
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
  let options,
    activePage = null,
    activeOperationStatus = null;
  window.InferintWorkflows = {
    render(o) {
      options = o;
      if (activePage) {
        activePage.o.state = o.state;
        activePage.progress.textContent = progressText(o.state);
      }
      if (activeOperationStatus && o.state?.workflowStatus?.busy)
        activeOperationStatus.textContent = progressText(o.state);
      let b = document.getElementById("workflows-open");
      if (!b) {
        b = el("button", "Skills & recall");
        b.id = "workflows-open";
        b.type = "button";
        document.getElementById("composer").before(b);
      }
      b.disabled = false;
      b.onclick = () => open(options).catch((e) => o.notice(e.message));
    },
  };
})();
