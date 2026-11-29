"use strict";
const { MasterPrompt } = require("./master-prompt.cjs");
function register({ store, handle, busy, onChanged, emit }) {
  const service = new MasterPrompt({ store, busy, onChanged });
  handle("master-prompt-status", () => service.status());
  handle("master-prompt-version", ({ id }) => service.version(id));
  handle("master-prompt-prepare", (input) => service.prepare(input));
  handle("master-prompt-apply", ({ token }) => {
    const result = service.apply(token);
    emit();
    return result;
  });
  return service;
}
module.exports = { register };
