"use strict";
/* Incremental message DOM with an explicit older-history window. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else root.InferintMessageList = factory;
})(
  globalThis,
  function ({
    container,
    build,
    update = () => false,
    decorate = () => {},
    summary,
    welcome,
    loadPage,
    onError = () => {},
    pageSize = 80,
  }) {
    let chatId = null,
      shown = pageSize,
      cache = new Map(),
      summaryNode = null,
      summaryText = null,
      loading = false;
    const older = container.ownerDocument.createElement("button");
    older.type = "button";
    older.className = "history-older";
    older.textContent = "Load earlier messages";
    function same(a, b) {
      return a && a.length === b.length && a.every((v, i) => v === b[i]);
    }
    function key(m) {
      return [
        m.role,
        m.content,
        m.reasoning,
        m.error,
        m.status,
        m.groundingDraft,
        JSON.stringify(m.usage || null),
        JSON.stringify(m.omittedSettings || null),
        JSON.stringify(m.grounding || null),
      ];
    }
    function render(chat) {
      if (chatId !== chat?.id) {
        chatId = chat?.id;
        shown = pageSize;
        cache = new Map();
        summaryText = null;
        summaryNode = null;
      }
      if (!chat || !chat.messages.length) {
        if (container.firstChild !== welcome || container.children.length !== 1)
          container.replaceChildren(welcome);
        return;
      }
      const stick =
          container.scrollHeight -
            container.scrollTop -
            container.clientHeight <
          160,
        visible = [],
        nodes = [];
      // Inspect only the visible tail plus one older message, not all history
      // on every token. Hidden grounding drafts never become display rows.
      for (
        let i = chat.messages.length - 1;
        i >= 0 && visible.length <= shown;
        i--
      )
        {
          const m=chat.messages[i];
          if(m.groundingDraft||(m.role==="tool"&&!/^(?:cap_web_|cap_image_generate$)/.test(m.toolName||""))||(m.role==="assistant"&&m.tool_calls?.length&&!m.error))continue;
          visible.push(m);
        }
      visible.reverse();
      const start = Math.max(0, visible.length - shown);
      if (start > 0 || chat.messageWindow?.before) {
        older.disabled = loading;
        nodes.push(older);
        older.onclick = async () => {
          if (loading) return;
          loading = true;
          older.disabled = true;
          const height = container.scrollHeight,
            top = container.scrollTop,
            owner = chatId;
          let target = chat;
          try {
            if (start === 0 && chat.messageWindow?.before)
              target = (await loadPage(chat)) || chat;
            if (owner === chatId) {
              shown += pageSize;
              render(target);
              container.scrollTop = top + container.scrollHeight - height;
            }
          } catch (error) {
            onError(error);
          } finally {
            loading = false;
            older.disabled = false;
          }
        };
      }
      if (chat.summary) {
        if (summaryText !== chat.summary) {
          summaryText = chat.summary;
          summaryNode = summary(chat.summary);
        }
        nodes.push(summaryNode);
      }
      const alive = new Set();
      for (const m of visible.slice(start)) {
        alive.add(m.id);
        const k = key(m),
          old = cache.get(m.id);
        let node = old?.node;
        if (!same(old?.key, k)) {
          if (
            !(
              old &&
              m.status === "writing" &&
              same(old.key.slice(3), k.slice(3)) &&
              update(node, m)
            )
          ) {
            const opened = [...(node?.querySelectorAll("details") || [])].map(
              (d) => d.open,
            );
            node = build(m, chat);
            [...node.querySelectorAll("details")].forEach((d, i) => {
              if (opened[i]) d.open = true;
            });
            if (m.status !== "writing") decorate(node, chat);
          }
          cache.set(m.id, { node, key: k });
        }
        nodes.push(node);
      }
      for (const id of cache.keys()) if (!alive.has(id)) cache.delete(id);
      for (let i = 0; i < nodes.length; i++)
        if (container.children[i] !== nodes[i])
          container.insertBefore(nodes[i], container.children[i] || null);
      while (container.children.length > nodes.length)
        container.lastElementChild.remove();
      if (stick && !loading) container.scrollTop = container.scrollHeight;
    }
    return { render, visibleCount: () => cache.size };
  },
);
