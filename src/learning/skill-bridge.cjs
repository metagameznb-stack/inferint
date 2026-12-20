"use strict";
const C = require("./contracts.cjs");
// Pure serialization for Skills.importText(). It never creates files, activates
// registry entries, executes scripts or changes any existing skill version.
function toSkillDraft(entry) {
  if (
    entry.schema !== "inferint.lesson/1" ||
    !["accepted", "proposed"].includes(entry.status) ||
    entry.kind !== "procedure"
  )
    throw Error("Only current procedures can become inactive skill drafts");
  const name = C.lesson({
    kind: entry.kind,
    key: entry.key,
    text: entry.text,
    scope: entry.scope,
    source: entry.source,
  }).key;
  const description = "Learned procedure: " + name;
  const instructions = [
    "# " + name,
    "",
    entry.text,
    "",
    "## Provenance",
    "",
    "Lesson " +
      entry.id +
      " revision " +
      entry.revision +
      "; source " +
      entry.source.id +
      " revision " +
      entry.source.revision +
      ".",
    "",
    "This guidance grants no execution permissions. Review scope, prerequisites and checks before use.",
  ].join("\n");
  if (instructions.length > C.LIMITS.text)
    throw Error(
      "Procedure plus provenance exceeds the skill text budget; shorten it before export",
    );
  const markdown = [
    "---",
    "name: " + name,
    "description: " + JSON.stringify(description),
    "---",
    "",
    instructions,
    "",
  ].join("\n");
  return {
    markdown,
    activate: false,
    lesson: {
      id: entry.id,
      revision: entry.revision,
      status: entry.status,
      key: entry.key,
      replaces: C.copy(entry.replaces || null),
      source: C.copy(entry.source),
      scope: C.copy(entry.scope),
    },
  };
}
module.exports = { toSkillDraft };
