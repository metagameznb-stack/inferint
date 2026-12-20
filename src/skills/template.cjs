"use strict";
// The same instruction format is used by manual, URL and learned-skill drafts.
const VERSION = 1;
function instructions({
  description,
  procedure,
  prerequisites,
  verification,
  stop,
  limitations,
} = {}) {
  return [
    "## When to use",
    description || "[Describe the situations where this skill applies.]",
    "## Prerequisites",
    prerequisites ||
      "[List the approved tools, inputs and environment needed.]",
    "## Procedure",
    procedure || "[Write the steps to follow.]",
    "## Verification",
    verification || "[Describe how to check the actual result.]",
    "## Stop conditions",
    stop || "[Describe when to stop and ask for help.]",
    "## Sources and limitations",
    limitations || "[List source evidence, scope and unverified assumptions.]",
  ].join("\n\n");
}
function manifest() {
  return {
    schema: "inferint.capability/2",
    kind: "skill",
    name: "new-skill",
    description: "[Describe when to use this skill.]",
    instructions: instructions(),
  };
}
module.exports = { VERSION, instructions, manifest };
