"use strict";
const C = require("./contracts.cjs");
function register({ runtime, handle, authorize = () => {} }) {
  const fields = {
    "learning-status": [],
    "learning-configure": ["use", "extract", "chatId", "excluded"],
    "learning-list": ["chatId", "personal"],
    "learning-sources": ["chatId", "personal"],
    "learning-propose": [
      "chatId",
      "personal",
      "sourceId",
      "kind",
      "key",
      "text",
    ],
    "learning-accept": [
      "chatId",
      "personal",
      "id",
      "expectedRevision",
      "revive",
    ],
    "learning-reject": ["chatId", "personal", "id", "expectedRevision"],
    "learning-forget": ["chatId", "personal", "id", "expectedRevision"],
    "learning-history": ["chatId", "personal", "id", "expectedRevision"],
    "learning-skill": ["chatId", "personal", "id", "expectedRevision"],
    "learning-extract": ["chatId"],
    "learning-cancel": [],
  };
  const bind = (name, fn) =>
    handle(name, (p) => {
      authorize();
      p = p ?? {};
      C.exact(p, fields[name]);
      for (const key of ["personal", "revive"])
        if (p[key] !== undefined && typeof p[key] !== "boolean")
          throw Error("Invalid learning review choice");
      return fn(p);
    });
  bind("learning-status", () => runtime.status());
  bind("learning-configure", (p) => runtime.configure(p));
  bind("learning-list", (p) => runtime.list(p));
  bind("learning-sources", (p) =>
    runtime.sources(p.chatId, p.personal === true),
  );
  bind("learning-propose", (p) => runtime.propose(p));
  bind("learning-accept", (p) => runtime.review("accept", p));
  bind("learning-reject", (p) => runtime.review("reject", p));
  bind("learning-forget", (p) => runtime.review("forget", p));
  bind("learning-history", (p) => runtime.history(p));
  bind("learning-skill", (p) => runtime.draftSkill(p));
  bind("learning-extract", (p) => runtime.extract(p.chatId));
  bind("learning-cancel", () => runtime.cancel());
}
module.exports = { register };
