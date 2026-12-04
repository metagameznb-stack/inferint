"use strict";
function current(store) {
  const valid = (p) =>
    p &&
    store.state.connections.some(
      (c) => c.id === p.connectionId && c.models?.some((m) => m.id === p.model),
    );
  if (valid(store.state.primarySelection))
    return { ...store.state.primarySelection };
  const chat = store.state.chats.find((c) => !c.remotePortal && valid(c));
  if (chat) return { connectionId: chat.connectionId, model: chat.model };
  const approved = store.state.environment?.approved?.endpoint?.base;
  const c =
    store.state.connections.find(
      (c) => c.base === approved && c.models?.length,
    ) || store.state.connections.find((c) => c.models?.length);
  return c
    ? {
        connectionId: c.id,
        model: c.models.find((m) => m.loaded !== false)?.id || c.models[0].id,
      }
    : null;
}
function select(store, p, { busy = () => false } = {}) {
  if (
    !p ||
    !store.state.connections.some(
      (c) => c.id === p.connectionId && c.models?.some((m) => m.id === p.model),
    )
  )
    throw Error("Select an available primary model");
  // Changing the active chat preserves its durable content. Runtime/native
  // state belongs to the previous model and must be rebuilt for the new one.
  if (p.chatId !== undefined) {
    const chat = store.state.chats.find(c => c.id === p.chatId);
    if (!chat) throw Error('Conversation not found');
    const changed = chat.connectionId !== p.connectionId || chat.model !== p.model;
    if (changed && (busy(chat.id) || chat.messages.some(m => m.status === 'writing')))
      throw Error('Finish or stop the active work before changing models');
    if (changed) {
      chat.connectionId = p.connectionId;
      chat.model = p.model;
      chat.lastSessionRestore = { at: new Date().toISOString(), mode: 'rebuild', message: 'Model changed. Conversation retained; context will be rebuilt for the selected model.' };
    }
  }
  store.state.primarySelection = {
    connectionId: p.connectionId,
    model: p.model,
  };
  store.save();
  return current(store);
}
module.exports = { current, select };
