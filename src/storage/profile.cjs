"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const DRAFT_SCHEMA = "inferint.draft/1",
  STATE_SCHEMA = "inferint.state/1",
  MAX_DRAFT = 3 * 1024 ** 2;
const digest = (x) =>
  crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex");
function validateState(state) {
  if (
    state._storage &&
    (state._storage.schema !== STATE_SCHEMA ||
      !Number.isSafeInteger(state._storage.revision) ||
      state._storage.revision < 0 ||
      state._storage.revision >= Number.MAX_SAFE_INTEGER)
  )
    throw Error("This profile has an unsupported storage version or revision");
}
function checkpoint(state, write) {
  const old = state._storage,
    had = Object.hasOwn(state, "_storage");
  validateState(state);
  state._storage = { schema: STATE_SCHEMA, revision: (old?.revision || 0) + 1 };
  try {
    write();
  } catch (error) {
    if (had) state._storage = old;
    else delete state._storage;
    throw error;
  }
}
function validDraft(d) {
  return (
    d &&
    typeof d.text === "string" &&
    d.text.length <= 500000 &&
    Number.isSafeInteger(d.revision) &&
    d.revision > 0 &&
    ["auto", "chat", "coding"].includes(d.mode) &&
    typeof d.sourceTools === "boolean" &&
    ["describe", "ocr"].includes(d.imageMode)
  );
}
function file(root, id) {
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id))
    throw Error("Invalid draft identity");
  const dir = path.join(root, "drafts");
  if (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink())
    throw Error("Draft storage cannot be a link");
  return path.join(dir, id + ".json");
}
function saveDraft(root, chat, atomic) {
  if (!validDraft(chat.composeDraft)) throw Error("Invalid saved draft");
  const target = file(root, chat.id);
  if (fs.existsSync(target)) {
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
      throw Error("Draft storage needs review");
  }
  const record = {
    schema: DRAFT_SCHEMA,
    chatId: chat.id,
    draft: chat.composeDraft,
    sha256: digest(chat.composeDraft),
  };
  const serialized = JSON.stringify(record);
  if (Buffer.byteLength(serialized) > MAX_DRAFT)
    throw Error("Draft is too large");
  atomic(target, record, serialized);
}
function restoreDrafts(root, state) {
  validateState(state);
  const issues = [],
    dir = path.join(root, "drafts");
  if (!fs.existsSync(dir)) return issues;
  if (fs.lstatSync(dir).isSymbolicLink())
    return [
      {
        kind: "draft-storage",
        message:
          "Draft storage is a link and was not read. Saved conversations were retained.",
      },
    ];
  const chats = new Map(state.chats.map((c) => [c.id, c]));
  for (const name of fs.readdirSync(dir)) {
    if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue;
    const id = name.slice(0, -5),
      chat = chats.get(id);
    if (!chat) continue;
    try {
      const target = file(root, id),
        stat = fs.lstatSync(target);
      if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        stat.nlink !== 1 ||
        stat.size > MAX_DRAFT
      )
        throw Error();
      const record = JSON.parse(fs.readFileSync(target, "utf8"));
      if (
        record.schema !== DRAFT_SCHEMA ||
        record.chatId !== id ||
        !validDraft(record.draft) ||
        record.sha256 !== digest(record.draft)
      )
        throw Error();
      if (record.draft.revision > (chat.composeDraft?.revision || 0))
        chat.composeDraft = record.draft;
    } catch {
      issues.push({
        kind: "draft-unreadable",
        chatId: id,
        message:
          "A newer draft could not be read. Its file was preserved; the saved conversation and last checkpoint remain available.",
      });
    }
  }
  return issues;
}
function saveConversation(root, state, chat, workspace, atomic) {
  const dir = path.join(root, "conversation-checkpoints");
  if (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink())
    throw Error("Conversation storage cannot be a link");
  if (!/^[a-f0-9-]{36}$/.test(chat.id))
    throw Error("Invalid conversation identity");
  const target = path.join(dir, chat.id + ".json");
  if (fs.existsSync(target)) {
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
      throw Error("Conversation storage needs review");
  }
  const payload = { chat, workspace },
    record = {
      schema: "inferint.conversation/1",
      chatId: chat.id,
      baseRevision: state._storage?.revision || 0,
      ...payload,
      sha256: digest(payload),
    };
  const serialized = JSON.stringify(record);
  if (Buffer.byteLength(serialized) > 64 * 1024 ** 2)
    throw Error("Conversation checkpoint exceeds its storage budget");
  atomic(target, record, serialized);
}
function restoreConversations(root, state) {
  validateState(state);
  const issues = [],
    dir = path.join(root, "conversation-checkpoints");
  if (!fs.existsSync(dir)) return issues;
  if (fs.lstatSync(dir).isSymbolicLink())
    return [
      {
        kind: "conversation-storage",
        message: "Conversation checkpoint storage is a link and was not read.",
      },
    ];
  const revision = state._storage?.revision || 0;
  for (const name of fs.readdirSync(dir)) {
    if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue;
    const id = name.slice(0, -5);
    try {
      const target = path.join(dir, name),
        stat = fs.lstatSync(target);
      if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        stat.nlink !== 1 ||
        stat.size > 64 * 1024 ** 2
      )
        throw Error();
      const record = JSON.parse(fs.readFileSync(target, "utf8"));
      if (
        record.schema !== "inferint.conversation/1" ||
        record.chatId !== id ||
        record.chat?.id !== id ||
        !Array.isArray(record.chat.messages) ||
        typeof record.chat.connectionId !== "string" ||
        typeof record.chat.model !== "string" ||
        !Number.isSafeInteger(record.baseRevision) ||
        record.baseRevision < 0 ||
        record.sha256 !==
          digest({ chat: record.chat, workspace: record.workspace })
      )
        throw Error();
      if (record.baseRevision < revision) continue;
      if (record.baseRevision !== revision) throw Error();
      const at = state.chats.findIndex((c) => c.id === id);
      if (at < 0) state.chats.unshift(record.chat);
      else state.chats[at] = record.chat;
      if (record.workspace && record.chat.taskRecord?.id) {
        state.taskWorkspaces ||= {};
        state.taskWorkspaces[record.chat.taskRecord.id] = record.workspace;
      }
    } catch {
      issues.push({
        kind: "conversation-unreadable",
        chatId: id,
        message:
          "A conversation checkpoint needs review. Its file was preserved and the last full checkpoint remains available.",
      });
    }
  }
  return issues;
}
// Read newest complete records first, without loading years of audit files.
function logs(root, { limit = 250, maxBytes = 4 * 1024 ** 2 } = {}) {
  const files = fs
      .readdirSync(root)
      .filter((n) => /^actions-.*\.jsonl$/.test(n))
      .sort()
      .reverse(),
    rows = [];
  let budget = maxBytes;
  for (const name of files) {
    if (rows.length >= limit || budget <= 0) break;
    const target = path.join(root, name),
      stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.isSymbolicLink()) continue;
    const fd = fs.openSync(target, "r"),
      chunks = [];
    let position = stat.size,
      newlines = 0;
    try {
      while (position > 0 && newlines <= limit - rows.length && budget > 0) {
        const size = Math.min(16384, position, budget),
          buffer = Buffer.alloc(size);
        position -= size;
        fs.readSync(fd, buffer, 0, size, position);
        chunks.unshift(buffer);
        budget -= size;
        for (const byte of buffer) if (byte === 10) newlines++;
      }
    } finally {
      fs.closeSync(fd);
    }
    let text = Buffer.concat(chunks).toString("utf8");
    if (position > 0) {
      const at = text.indexOf("\n");
      text = at < 0 ? "" : text.slice(at + 1);
    }
    const lines = text.split("\n").filter((l) => l.trim());
    for (const line of lines.reverse()) {
      if (rows.length >= limit) break;
      try {
        rows.push(JSON.parse(line));
      } catch {
        rows.push({
          action: "log.invalid",
          detail: {
            message:
              "An incomplete or invalid audit record was retained on disk.",
          },
        });
      }
    }
  }
  if (budget <= 0 && rows.length < limit)
    rows.push({
      action: "log.display-limit",
      detail: {
        message:
          "Older or oversized audit records were not loaded. Original files remain on disk.",
      },
    });
  return rows.reverse();
}
// Offline consumers must see the same durable updates as the app, without
// opening/auditing a Store or marking live output interrupted.
function read(file) {
  const state = JSON.parse(fs.readFileSync(file, "utf8")),
    root = path.dirname(file);
  if (!Array.isArray(state.chats)) throw Error("Invalid saved conversations");
  const issues = [
    ...restoreConversations(root, state),
    ...restoreDrafts(root, state),
  ];
  if (issues.length)
    throw Error("Saved updates need review before this offline operation");
  return state;
}
module.exports = {
  read,
  checkpoint,
  saveDraft,
  restoreDrafts,
  saveConversation,
  restoreConversations,
  logs,
};
