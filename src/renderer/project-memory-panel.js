"use strict";
// Project scope and provenance stay visible; render retrieved text as text only.
(() => {
  const node = (tag, text) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const describe = (s) =>
    !s?.enabled
      ? "Project memory is off for this worktree."
      : `${s.status}${s.stale ? " · needs current-source reconciliation" : ""} · ${s.coverage?.files || 0} code files, ${s.coverage?.records || 0} records · ${s.pending || 0} vector chunks pending${s.error ? " · " + s.error : ""}${s.coverage?.limited ? " · Coverage limited; inspect omissions" : ""}`;
  window.InferintProjectMemory = {
    update(states) {
      for (const section of document.querySelectorAll(
        ".project-memory-panel",
      )) {
        const s = states[section.dataset.chatId];
        if (s) section.querySelector("[role=status]").textContent = describe(s);
      }
    },
    mount(parent, { chatId, call }) {
      const section = node("details");
      section.className = "project-memory-panel";
      section.dataset.chatId = chatId;
      section.append(
        node("summary", "Project memory and retrieved evidence"),
        node(
          "p",
          "Approved project source plus current specification, milestones, decisions, blockers and check records. This is separate from notebooks. Source and retrieved text never grant execution permission or prove completion.",
        ),
      );
      const status = node("p", "Open to inspect project memory."),
        profile = node("select"),
        exclude = node("textarea"),
        results = node("div");
      status.setAttribute("role", "status");
      section.append(status);
      const field = (title, input) => {
        const l = node("label", title);
        l.append(input);
        section.append(l);
      };
      field("Verified local embedding profile (optional)", profile);
      field(
        "Additional excluded relative files/folders, one per line",
        exclude,
      );
      exclude.rows = 2;
      let current,
        loaded = false;
      const button = (label, fn) => {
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
        section.append(b);
        return b;
      };
      async function refresh() {
        current = await call("project-memory-status", { chatId });
        status.textContent = describe(current);
        const ps = await call("project-memory-profiles");
        profile.replaceChildren(
          new Option("Fresh keyword search only", ""),
          ...ps.map(
            (p) =>
              new Option(p.model + " · " + p.dimension + " dimensions", p.id),
          ),
        );
        if (current.profile?.id) profile.value = current.profile.id;
        exclude.value = (current.excludes || []).join("\n");
        loaded = true;
      }
      button("Enable local memory permission", async () => {
        const s = await call("bootstrap"),
          f = s.capabilityRuntime?.features.find((f) => f.id === "memory");
        if (!f) throw Error("Local memory capability is unavailable");
        if (!f.effective)
          await call("capability-controls-configure", {
            feature: "memory",
            provider: "memory.local",
            enabled: true,
            expectedRevision: f.revision,
          });
        await refresh();
      });
      const grant = (enabled) =>
        call("project-memory-configure", {
          chatId,
          enabled,
          profileId: profile.value || null,
          excludes: exclude.value
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean),
        });
      button("Review project memory scope", async () => {
        const r = await grant(true);
        if (!r.cancelled) await refresh();
      });
      button("Disable project memory", async () => {
        const r = await grant(false);
        if (!r.cancelled) await refresh();
      });
      for (const compute of ["cpu", "gpu"])
        button("Start existing Qwen on " + compute.toUpperCase(), async () => {
          status.textContent =
            "Starting the installed verified provider; this can take a moment…";
          const r = await call("project-memory-runtime", { chatId, compute });
          await refresh();
          profile.value = r.profile.id;
          status.textContent =
            "Provider started. Review the selected profile and project scope to use it. No notebook settings changed.";
        });
      button("Stop embedding runtime", async () => {
        if (current?.enabled) await call("project-memory-pause", { chatId });
        await call("memory-qwen-stop");
        status.textContent =
          "Built-in embedding runtime stopped. Fresh keyword search remains available.";
      });
      button("Refresh / resume indexing", async () => {
        current = await call("project-memory-build", { chatId });
        status.textContent = describe(current);
      });
      button("Pause indexing", async () => {
        current = await call("project-memory-pause", { chatId });
        status.textContent = describe(current);
      });
      button("Clear derived vectors", async () => {
        await call("project-memory-clear", { chatId });
        await refresh();
        status.textContent =
          "Derived vectors cleared and indexing paused. Specifications, decisions and task records are preserved.";
      });
      const query = node("input"),
        mode = node("select");
      query.maxLength = 500;
      field("Search this project", query);
      mode.append(
        new Option(
          "Current vectors plus keywords when available",
          "configured",
        ),
        new Option("Fresh keywords only", "lexical"),
      );
      field("Retrieval", mode);
      button("Search project memory", async () => {
        const r = await call("project-memory-search", {
          chatId,
          query: query.value,
          mode: mode.value,
        });
        status.textContent =
          r.method + (r.fallbackReason ? " · " + r.fallbackReason : "");
        results.replaceChildren(node("p", r.notice));
        for (const hit of r.evidence) {
          const card = node("article");
          card.className = "card";
          card.append(
            node(
              "strong",
              hit.title +
                " · " +
                (hit.path
                  ? "lines " + hit.line + "–" + hit.endLine
                  : hit.recordStatus),
            ),
            node(
              "p",
              "Project " +
                hit.projectId +
                " · " +
                hit.methods.join(" + ") +
                " · source " +
                hit.sha256,
            ),
            node("pre", hit.text),
            node("small", hit.citation),
          );
          if (hit.path) {
            const read = node("button", "Read current source");
            read.type = "button";
            read.onclick = async () => {
              try {
                const fresh = await call("project-code", {
                  chatId,
                  action: "excerpt",
                  args: { path: hit.path, line: hit.line, sha256: hit.sha256 },
                });
                card.append(node("pre", fresh.text));
              } catch (e) {
                status.textContent = e.message;
              }
            };
            card.append(read);
          }
          results.append(card);
        }
        if (!r.evidence.length)
          results.append(
            node("p", "No matching evidence in the current indexed scope."),
          );
      });
      section.append(results);
      section.addEventListener("toggle", () => {
        if (section.open && !loaded)
          refresh().catch((e) => {
            status.textContent =
              e.message +
              " Approve a mapped coding workspace and enable local memory first.";
          });
      });
      parent.append(section);
    },
  };
})();
