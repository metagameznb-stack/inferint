"use strict";
const crypto = require("node:crypto"),
  view = require("../chat/view.cjs");
function metadata(state) {
  return { ...state, chats: (state.chats || []).map(view.metadata) };
}
function bootstrap(state, chatId) {
  const selected =
    (state.chats || []).find((c) => c.id === chatId) || state.chats?.[0];
  return {
    ...metadata(state),
    chats: (state.chats || []).map((c) =>
      c === selected ? view.page(c) : { ...view.metadata(c), messages: [] },
    ),
  };
}
function signatures(state) {
  return new Map(
    Object.entries(state).map(([k, v]) => [
      k,
      crypto
        .createHash("sha256")
        .update(JSON.stringify(v) ?? "null")
        .digest("hex"),
    ]),
  );
}
function patch(state, before) {
  const after = signatures(state),
    value = {};
  for (const [k, h] of after) if (before?.get(k) !== h) value[k] = state[k];
  return { value, after };
}
module.exports = { metadata, bootstrap, signatures, patch };
