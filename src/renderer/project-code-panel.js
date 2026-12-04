"use strict";
// Render source and candidate locations as text. None of these controls edits code.
(() => {
  const node = (tag, text) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const labelFor = (value) => ({
    syntax: "Syntax parsed",
    lexical: "Text coverage",
    "lexical-fallback": "Text fallback",
    "lexical-limited": "Limited text coverage",
    "resolved-import": "Local import match",
    "possible-reference": "Possible reference",
    addressed: "Addressed within scope",
    not_needed: "No change needed",
    needs_scope_review: "Needs scope review",
  }[value] || value);
  window.InferintProjectCode = {
    update(states) {
      for (const section of document.querySelectorAll(".project-code-panel")) {
        const state = states[section.dataset.chatId];
        if (!state || !section.dataset.generation) continue;
        const stale =
          state.stale || state.generation !== section.dataset.generation;
        section.dataset.stale = String(stale);
        if (stale) {
          const status = section.querySelector("[role=status]");
          status.textContent =
            state.error && ["deferred", "unavailable"].includes(state.status)
              ? state.error
              : "Source may have changed. Refresh these results before using them.";
          for (const b of section.querySelectorAll(".impact-review"))
            b.disabled = true;
        }
      }
    },
    mount(parent, { chatId, call, reviews = [] }) {
      const section = node("details");
      section.className = "project-code-panel";
      section.dataset.chatId = chatId;
      section.append(node("summary", "Project map and related changes"));
      parent.append(section);
      section.append(
        node(
          "p",
          "Build a local map of the approved project. JavaScript, TypeScript and Python receive syntax analysis; other supported text files provide possible text matches.",
        ),
      );
      const status = node("p"),
        results = node("div"),
        preview = node("pre");
      status.setAttribute("role", "status");
      const run = async (action, args = {}) => {
        status.textContent = "Checking current project source…";
        try {
          const r = await call("project-code", { chatId, action, args });
          if (r.generation) {
            section.dataset.generation = r.generation;
            section.dataset.stale = "false";
          }
          status.textContent = "Current source checked.";
          return r;
        } catch (e) {
          status.textContent = String(e.message).replace(
            /^Error invoking remote method '[^']+': Error: /,
            "",
          );
          throw e;
        }
      };
      const button = (p, label, fn) => {
        const b = node("button", label);
        b.type = "button";
        b.onclick = async () => {
          b.disabled = true;
          try {
            await fn();
          } catch {
          } finally {
            b.disabled = false;
          }
        };
        p.append(b);
        return b;
      };
      const coverage = (r) => {
        const c = r.coverage;
        results.append(
          node(
            "p",
            `${c.indexed} files mapped: ${c.syntax} parsed, ${c.lexical} with text coverage. ${c.excluded} excluded. ${c.limited || c.truncatedSyntax ? "Coverage is limited; some source or references were omitted." : "Within the configured source limits."}`,
          ),
        );
      };
      const excerpt = async (row) => {
        const r = await run("excerpt", {
          path: row.path,
          line: row.line || 1,
          ...(row.sha256 ? { sha256: row.sha256 } : {}),
        });
        preview.textContent =
          r.path + " · lines " + r.line + "–" + r.endLine + "\n" + r.text;
      };
      const location = (row) => {
        const item = node("article");
        item.append(
          node("strong", row.path + ":" + row.line),
          node("p", labelFor(row.kind) + " · " + (row.reason || "Source declaration")),
        );
        if (row.text) item.append(node("pre", row.text));
        button(item, "Read current source", () => excerpt(row));
        results.append(item);
      };
      button(section, "Build or refresh project map", async () => {
        const r = await run("map");
        results.replaceChildren();
        coverage(r);
        for (const f of r.files) {
          const item = node("details");
          item.append(
            node(
              "summary",
              f.path + " · " + f.role + " · " + f.language + " · " + labelFor(f.mode),
            ),
          );
          for (const d of f.definitions)
            button(item, d.name + ":" + d.line, () =>
              excerpt({ ...d, path: f.path, sha256: f.sha256 }),
            );
          for (const i of f.imports)
            item.append(
              node(
                "p",
                "Import " +
                  i.source +
                  " → " +
                  (i.target || "unresolved or external"),
              ),
            );
          results.append(item);
        }
        if (r.filesTruncated)
          results.append(
            node(
              "p",
              "The compact view omits additional files. Search for a name or literal text below.",
            ),
          );
      });
      const label = node("label", "Find a symbol or repeated text"),
        query = node("input");
      query.maxLength = 200;
      label.append(query);
      section.append(label);
      button(section, "Find related references", async () => {
        const r = await run("references", { query: query.value });
        results.replaceChildren();
        coverage(r);
        for (const row of [...r.definitions, ...r.matches]) location(row);
        if (r.truncated)
          results.append(
            node(
              "p",
              "More matches exist. Narrow the query or use the approved file search.",
            ),
          );
      });
      button(section, "Review recent related changes", async () => {
        const r = await run("impact");
        results.replaceChildren();
        coverage(r);
        if (!r.reports.length)
          results.append(
            node(
              "p",
              "No indexed changes recorded yet. Build the map before editing to establish its baseline.",
            ),
          );
        for (const report of r.reports) {
          const box = node("section");
          box.append(
            node(
              "h4",
              report.path +
                " · " +
                report.change +
                (report.stale ? " · refresh required" : ""),
            ),
          );
          for (const row of report.locations) {
            const link = node(
              "p",
              row.path + ":" + row.line + " · " + labelFor(row.kind),
            );
            box.append(link);
            button(box, "Read " + row.path, () => excerpt(row));
          }
          const choice = node("select");
          choice.append(
            new Option("Addressed within scope", "addressed"),
            new Option("No change needed", "not_needed"),
            new Option("Needs scope review", "needs_scope_review"),
          );
          const note = node("textarea");
          note.maxLength = 2000;
          note.setAttribute("aria-label", "Follow-up decision evidence");
          box.append(choice, note);
          const b = button(box, "Record follow-up decision", async () => {
            await run("review", {
              reportId: report.id,
              decision: choice.value,
              note: note.value,
            });
          });
          b.classList.add("impact-review");
          b.disabled = report.stale;
          results.append(box);
        }
      });
      button(section, "Cancel mapping", async () => {
        await call("project-code-cancel", { chatId });
        status.textContent = "Mapping cancellation requested.";
      });
      section.append(status, results, preview);
      if (reviews.length) {
        const history = node("details");
        history.append(node("summary", "Recorded follow-up decisions"));
        for (const review of reviews.slice(-8))
          history.append(
            node(
              "p",
              review.path + " · " + labelFor(review.decision) + " · " + (review.source === "local-user" ? "Your review" : "Model review"),
            ),
            node("p", review.note),
          );
        section.append(history);
      }
    },
  };
})();
