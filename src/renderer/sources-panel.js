"use strict";
// Sources panel (data-source add-on): the human surface for configuring the
// read-only data connectors (Obsidian vault, SQLite, CSV) the assistant can
// search through cap_source_search. Lists configured sources with kind/path,
// an add form (id, kind, path) and remove. It shares one SourceConfig with the
// chat tool (cap_source_configure), so add/remove/list behave identically
// wherever they are invoked. Paths are shown verbatim; nothing secret is
// involved — these are local folders/files the assistant reads on demand.
(() => {
  const api = window.inferint;
  const KINDS = [
    { id: "vault", label: "Obsidian vault", hint: "A folder of Markdown notes (YAML frontmatter optional)" },
    { id: "sqlite", label: "SQLite database", hint: "Path to a .db / .sqlite file" },
    { id: "csv", label: "CSV file", hint: "Path to a .csv file" },
  ];
  const element = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  let container = null;
  let notice = null;
  let rows = [];

  async function refresh() {
    if (!container) return;
    rows = await api.call("sources-list");
    render();
  }

  function render() {
    if (!container) return;
    container.replaceChildren();
    if (!rows.length) {
      const empty = element("p", "No data sources configured yet. Add one below — the assistant can search these read-only when you ask about them.");
      empty.className = "muted";
      container.append(empty);
    }
    for (const row of rows) container.append(sourceCard(row));
    container.append(addForm());
  }

  function sourceCard(row) {
    const card = element("section");
    card.className = "card";
    const head = element("div");
    head.append(element("strong", row.kind), element("span", " " + row.id));
    card.append(head);
    card.append(element("p", row.path));
    const controls = element("div");
    controls.className = "row";
    const remove = element("button", "Remove");
    remove.type = "button";
    remove.onclick = async () => {
      remove.disabled = true;
      try {
        await api.call("sources-configure", { action: "remove", id: row.id });
        await refresh();
      } catch (e) {
        if (notice) notice(e.message);
        remove.disabled = false;
      }
    };
    controls.append(remove);
    card.append(controls);
    return card;
  }

  function addForm() {
    const card = element("section");
    card.className = "card";
    card.append(element("strong", "Add a data source"));
    const form = element("div");
    form.className = "row";

    const id = element("input");
    id.type = "text";
    id.placeholder = "Id (e.g. notes)";
    id.setAttribute("aria-label", "Id");
    const kind = element("select");
    kind.setAttribute("aria-label", "Kind");
    for (const k of KINDS) {
      const opt = element("option", k.label);
      opt.value = k.id;
      kind.append(opt);
    }
    const srcPath = element("input");
    srcPath.type = "text";
    srcPath.placeholder = "Path (folder or file)";
    srcPath.setAttribute("aria-label", "Path");
    const hint = element("p", KINDS[0].hint);
    hint.className = "muted";
    kind.onchange = () => { hint.textContent = (KINDS.find((k) => k.id === kind.value) || KINDS[0]).hint; };

    const add = element("button", "Add source");
    add.type = "button";
    add.onclick = async () => {
      add.disabled = true;
      try {
        await api.call("sources-configure", { action: "add", id: id.value.trim(), kind: kind.value, path: srcPath.value.trim() });
        id.value = "";
        srcPath.value = "";
        await refresh();
      } catch (e) {
        if (notice) notice(e.message);
      } finally {
        add.disabled = false;
      }
    };
    form.append(id, kind, srcPath, add);
    card.append(form, hint);
    return card;
  }

  window.InferintSources = {
    render(host, deps) {
      container = host;
      notice = deps.notice || (() => {});
      refresh().catch((e) => notice(e.message));
    },
    refresh: () => refresh().catch(() => {}),
  };
})();