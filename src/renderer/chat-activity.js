"use strict";
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.InferintActivity = api;
})(globalThis, () => {
  const number = (v) => (Number.isFinite(v) ? v.toLocaleString() : "unknown");
  const duration = (v) =>
    Number.isFinite(v)
      ? v < 1000
        ? v + " ms"
        : (v / 1000).toFixed(1) + " s"
      : "";
  function collect(messages) {
    const rows = [],
      pending = new Map();
    for (const m of messages) {
      if (m.role === "user") {
        pending.clear();
        continue;
      }
      if (m.role === "tool") {
        const row = pending.get(m.tool_call_id);
        let status =
          m.toolTrace?.failed || m.error || m.status === "failed"
            ? "Failed"
            : "Completed";
        if (
          !m.toolTrace &&
          typeof m.content === "string" &&
          m.content.length < 65536
        ) {
          try {
            if (JSON.parse(m.content)?.error) status = "Failed";
          } catch {}
        }
        const detail = [
          status,
          duration(m.toolTrace?.elapsedMs),
          number(m.content?.length || 0) + " characters",
        ]
          .filter(Boolean)
          .join(" · ");
        if (row) {
          row.detail = detail;
          pending.delete(m.tool_call_id);
        } else rows.push({ name: "Tool result", detail });
        continue;
      }
      const t = m.turnTrace;
      if (t) {
        rows.push({
          name: t.model || "Model request",
          detail: [
            m.status === "writing" ? "Generating" : m.status,
            duration(t.elapsedMs),
            number(t.input) + (t.estimated ? " estimated input" : " input"),
            number(t.reply) + " reserved",
            t.selected + "/" + t.offered + " tools",
            t.compressed ? "Earlier turns summarized" : "",
          ]
            .filter(Boolean)
            .join(" · "),
        });
      }
      for (const call of m.tool_calls || []) {
        const raw = call.function?.name;
        const name =
          typeof raw === "string" && /^[\w.:-]{1,128}$/.test(raw)
            ? raw
            : "Tool";
        const row = { name, detail: "Awaiting result" };
        rows.push(row);
        pending.set(call.id, row);
      }
      if (m.reasoning)
        rows.push({
          name: "Model reasoning",
          detail: number(m.reasoning.length) + " characters",
        });
      if (m.usage)
        rows.push({
          name: "Server usage",
          detail:
            [
              ["prompt_tokens", "input"],
              ["completion_tokens", "output"],
              ["total_tokens", "total"],
            ]
              .filter(([k]) => Number.isFinite(m.usage[k]))
              .map(([k, v]) => number(m.usage[k]) + " " + v)
              .join(" · ") || "Reported",
        });
      for (const omitted of m.omittedSettings || [])
        rows.push({ name: omitted.id, detail: omitted.reason });
      if (m.groundingDraft)
        rows.push({
          name: "Source check",
          detail: "Draft held for verification",
        });
      if (m.error)
        rows.push({
          name: "Request",
          detail: m.status === "interrupted" ? "Interrupted" : "Failed",
        });
    }
    return rows;
  }
  function mount(root) {
    const doc = root.ownerDocument;
    const make = (tag, text) => {
      const n = doc.createElement(tag);
      n.textContent = text;
      return n;
    };
    const summary = make("summary", "Activity"),
      body = make("ol", "");
    root.replaceChildren(summary, body);
    let owner,
      last,
      rows = [];
    const update = () => {
      if (!root.open) {
        body.replaceChildren();
        return;
      }
      body.replaceChildren(
        ...rows
          .slice(-200)
          .reverse()
          .map((row) => {
            const line = make("li", "");
            line.append(make("strong", row.name), make("span", row.detail));
            return line;
          }),
      );
    };
    root.ontoggle = update;
    return (chat) => {
      if (chat?.id !== owner) {
        owner = chat?.id;
        root.open = false;
        last = null;
        body.replaceChildren();
      }
      const messages = chat?.messages || [];
      rows = collect(messages.slice(-200));
      const fingerprint = JSON.stringify(rows);
      if (fingerprint === last) return;
      last = fingerprint;
      root.hidden = !rows.length;
      summary.textContent =
        "Activity · " +
        Math.min(rows.length, 200) +
        (rows.length > 200 ||
        messages.length > 200 ||
        chat?.messageWindow?.before
          ? " recent"
          : "");
      if (rows.length) summary.textContent += " · " + rows.at(-1).name;
      update();
    };
  }
  return { collect, mount };
});
