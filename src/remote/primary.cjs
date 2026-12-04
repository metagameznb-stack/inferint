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
  const hadSelection = Object.hasOwn(store.state, 'primarySelection'), previousSelection = store.state.primarySelection;
  let rollbackChat = null;
  // Changing the active chat preserves its durable content. Runtime/native
  // state belongs to the previous model and must be rebuilt for the new one.
  if (p.chatId !== undefined) {
    const chat = store.state.chats.find(c => c.id === p.chatId);
    if (!chat) throw Error('Conversation not found');
    const changed = chat.connectionId !== p.connectionId || chat.model !== p.model;
    if (changed && (busy(chat.id) || chat.messages.some(m => m.status === 'writing')))
      throw Error('Finish or stop the active work before changing models');
    if (changed) {
      const before = { connectionId: chat.connectionId, model: chat.model, lastSessionRestore: chat.lastSessionRestore }, hadRestore = Object.hasOwn(chat, 'lastSessionRestore');
      rollbackChat = () => {chat.connectionId = before.connectionId;chat.model = before.model;if(hadRestore)chat.lastSessionRestore = before.lastSessionRestore;else delete chat.lastSessionRestore;};
      chat.connectionId = p.connectionId;
      chat.model = p.model;
      chat.lastSessionRestore = { at: new Date().toISOString(), mode: 'rebuild', message: 'Model changed. Conversation retained; context will be rebuilt for the selected model.' };
    }
  }
  store.state.primarySelection = {
    connectionId: p.connectionId,
    model: p.model,
  };
  try { store.save(); }
  catch (error) {
    rollbackChat?.();
    if (hadSelection) store.state.primarySelection = previousSelection; else delete store.state.primarySelection;
    throw error;
  }
  return current(store);
}
// Opening a desktop conversation also selects the model shown in its picker.
// Missing/offline model records never silently replace the shared primary.
function followConversation(store, chatId) {
  const chat = store.state.chats.find(c => c.id === chatId);
  if (!chat) throw Error('Conversation not found');
  const available = store.state.connections.some(c => c.id === chat.connectionId && c.models?.some(m => m.id === chat.model));
  const before = current(store);
  const selected = store.state.primarySelection;
  if (!available || selected?.connectionId === chat.connectionId && selected?.model === chat.model) return before;
  return select(store, { connectionId: chat.connectionId, model: chat.model });
}
module.exports = { current, select, followConversation };
