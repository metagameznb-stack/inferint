"use strict";
// Only chat-facing workflows are transported. Adding a new host administration
// handler never makes it remotely callable merely because it exists in preload.
const fs = require("node:fs"),
  path = require("node:path");
const GROUPS = {
  chat: [
    "bootstrap",
    "new-chat",
    "send",
    "stop",
    "compact",
    "compose-draft",
    "chat-open",
    "save-transcript",
    "session-export",
    "session-import",
    "session-save",
    "session-list",
    "session-preview",
    "session-restore",
    "session-load-native",
    "session-delete",
    "session-status",
    "session-show-attachment",
    "primary-select",
    "chat-history",
  ],
  files: [
    "chat-attachment-add",
    "chat-attachment-reuse",
    "chat-attachment-remove",
    "chat-attachment-preview",
    "chat-attachment-show",
    "chat-visual-add",
    "chat-visual-enable",
    "chat-visual-clear",
    "chat-visual-status",
  ],
  coding: [],
  speech: [],
  vision: [],
  web: [],
  memory: [],
  recovery: [],
  context: [],
  capabilities: [],
  cowork: [],
};
// The explicit prefixes below correspond to existing chat components, not broad
// executable dispatch. The concrete action set is taken from the shipped bridge.
const prefixes = {
  coding: /^(project-|task-|prompt-|repository-|checkpoint-)/,
  speech: /^(speech-|voice-)/,
  vision: /^vision-/,
  web: /^web-/,
  memory: /^memory-/,
  recovery:
    /^(recovery-|execution-recover$|capability-reconcile$|capability-mcp-reconcile$)/,
  context:
    /^(context-|token-|model-idle-|session-|control-|master-prompt-|sprite-)/,
  capabilities: /^(capability-|extension$)/,
  cowork: /^cowork-/,
};
const deny = new Set([
  "speech-import-profile",
  "vision-import-profile",
  "web-helper-folder",
  "web-helper-setup",
  "repository-account",
  "task-create-account",
  "task-delete-account",
]);
const source = fs.readFileSync(path.join(__dirname, "../preload.cjs"), "utf8");
const start = source.indexOf("const allowed = new Set(["),
  end = source.indexOf("]);", start);
for (const m of source.slice(start, end).matchAll(/'([^']+)'/g))
  for (const [group, re] of Object.entries(prefixes))
    if (re.test(m[1]) && !deny.has(m[1])) GROUPS[group].push(m[1]);
const ALLOWED = new Set([
  ...Object.values(GROUPS).flat(),
  "advanced-mode",
  "diagnostics-renderer",
  "capabilities",
  "capability-controls-status",
  "recommendations",
  "execution-background",
  "remote-workspace-download",
  "remote-output-download",
  "worker-status",
  "worker-select",
  "github-status",
  "github-cancel",
  "github-connect",
  "github-select",
  "github-repositories",
  "github-clone",
  "github-disconnect",
]);
const read = (name) =>
  /status$|^(bootstrap|chat-history|chat-open|project-(list|read|readiness|evidence-view)|task-(read|discover-project)|context-(info|measure)|token-(encode|decode)|repository-(status|diff)|checkpoint-list|session-(list|preview)|web-(details|settings)|memory-(list|spaces|notes|search)|vision-(preview|profiles)|cowork-pc-list)$/.test(
    name,
  );
const stream = (name) =>
  /^(voice-listen-ping|speech-frame|cowork-camera-frame|diagnostics-renderer|voice-played|speech-played|compose-draft)$/.test(
    name,
  );
function permits(name) {
  return typeof name === "string" && ALLOWED.has(name) && !deny.has(name);
}
module.exports = { GROUPS, ALLOWED, permits, read, stream };
