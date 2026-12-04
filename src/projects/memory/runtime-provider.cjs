"use strict";
const crypto = require("node:crypto");
// No modelResourcesNeed call here: disposable background indexing must never
// release a chat model. Starting a provider remains a separate user action.
function runtimeProvider(controls, qwen) {
  return {
    profiles: () => controls.client.call("memoryProjectProfiles"),
    async embed(profile, kind, text, signal) {
      await controls.authorize("memory", "memory.local");
      await qwen?.assertBuildAllowed(profile.id);
      return controls.client.call(
        "memoryProjectEmbed",
        {
          profileId: profile.id,
          profileHash: profile.profileHash,
          kind,
          text,
          requestId: crypto.randomUUID(),
        },
        { signal },
      );
    },
  };
}
module.exports = { runtimeProvider };
