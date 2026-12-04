/* Small workspace patches and bounded message windows for the browser portal. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.InferintChatState = api;
})(globalThis, function () {
  "use strict";
  function metadata(state, patch) {
    const result = { ...state, ...patch };
    if (patch.chats) {
      const old = new Map((state?.chats || []).map((c) => [c.id, c]));
      result.chats = patch.chats.map((c) => {
        const prior = old.get(c.id),
          same = prior?.messageWindow?.headId === c.messageWindow?.headId;
        return {
          ...prior,
          ...c,
          messages: same ? prior.messages : [],
          messageWindow: {
            ...(same ? prior.messageWindow : {}),
            ...c.messageWindow,
          },
        };
      });
    }
    return result;
  }
  function messages(state, patch) {
    const at = state.chats.findIndex((c) => c.id === patch.chat.id);
    if (at < 0) return false;
    const base = state.chats[at],
      same = base.messageWindow?.headId === patch.window.headId,
      map = new Map((same ? base.messages : []).map((m) => [m.id, m]));
    for (const m of patch.updates) map.set(m.id, m);
    if (patch.order.some((id) => !map.has(id))) return false;
    const older = same
      ? base.messages.filter(
          (m) =>
            Number.isInteger(m._viewIndex) && m._viewIndex < patch.window.start,
        )
      : [];
    state.chats[at] = {
      ...base,
      ...patch.chat,
      messages: [...older, ...patch.order.map((id) => map.get(id))],
      messageWindow: {
        ...patch.window,
        before: older.length ? base.messageWindow.before : patch.window.before,
      },
    };
    return true;
  }
  return { metadata, messages };
});
