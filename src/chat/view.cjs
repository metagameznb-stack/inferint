"use strict";
// Read-only, bounded message projections. Full history stays in the host store.
const crypto = require("node:crypto");
const LIMIT = 80,
  MAX_BYTES = 2 * 1024 ** 2;
function revision(message) {
  // Do not retain another serialized copy of every viewed conversation.
  return crypto.createHash("sha256").update(JSON.stringify(message)).digest("hex");
}
function metadata(chat) {
  const { messages = [], archives, ...rest } = chat;
  return {
    ...rest,
    messageWindow: {
      total: messages.length,
      headId: messages[0]?.id || null,
      archiveCount: archives?.length || 0,
    },
  };
}
function page(chat, { before = null, limit = LIMIT } = {}) {
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 200 ||
    (before !== null && typeof before !== "string")
  )
    throw Error("Invalid history page");
  const all = chat.messages || [],
    end = before === null ? all.length : all.findIndex((m) => m.id === before);
  if (end < 0) throw Error("History changed; reopen this conversation");
  let start = end,
    bytes = 0;
  while (start > 0 && end - start < limit) {
    const size = Buffer.byteLength(JSON.stringify(all[start - 1]));
    if (start < end && bytes + size > MAX_BYTES) break;
    if (size > 8 * 1024 ** 2)
      throw Error(
        "This message is too large to display; export the conversation to inspect it",
      );
    bytes += size;
    start--;
  }
  return {
    ...metadata(chat),
    messages: all
      .slice(start, end)
      .map((m, i) => ({
        ...m,
        _viewRevision: revision(m),
        _viewIndex: start + i,
      })),
    messageWindow: {
      ...metadata(chat).messageWindow,
      start,
      end,
      before: start ? all[start]?.id : null,
    },
  };
}
function sync(chat, { known = [] } = {}) {
  if (
    !Array.isArray(known) ||
    known.length > 200 ||
    known.some(
      (r) =>
        !r ||
        typeof r.id !== "string" ||
        typeof r.revision !== "string" ||
        r.revision.length > 64,
    )
  )
    throw Error("Invalid history revision");
  const result = page(chat),
    seen = new Map(known.map((r) => [r.id, r.revision]));
  return {
    chat: metadata(chat),
    window: result.messageWindow,
    order: result.messages.map((m) => m.id),
    updates: result.messages.filter((m) => seen.get(m.id) !== m._viewRevision),
  };
}
module.exports = { LIMIT, metadata, page, sync };
