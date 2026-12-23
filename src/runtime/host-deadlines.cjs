"use strict";
// The transport must outlive approved work. This value never grants execution
// authority; provider limits and the owner's overall run budget still apply.
const MAX_RUN_MS = 480 * 60000;
function timeoutFor({ method, waitBudgetMs, args }) {
  if (["projectChecks", "capabilityCall", "chatTool"].includes(method)) {
    if (waitBudgetMs !== undefined) {
      if (
        !Number.isSafeInteger(waitBudgetMs) ||
        waitBudgetMs < 1 ||
        waitBudgetMs > MAX_RUN_MS
      )
        throw Error("Invalid approved host wait budget");
      return waitBudgetMs + 15000;
    }
    // The image worker permits 30 minutes per frame. CPU sheets often
    // exceed the generic ten-minute RPC deadline. Leave time for admission
    // and restoration without overriding an explicit owner budget above.
    if (method === "chatTool" && args?.name === "cap_image_generate")
      return (12 * 30 + 20) * 60000;
    return method === "projectChecks" ? 660000 : 600000;
  }
  return [
    "visionResidentDescribe",
    "speechResidentTranscribe",
    "speechResidentSynthesize",
  ].includes(method)
    ? 150000
    : 30000;
}
module.exports = { timeoutFor, MAX_RUN_MS };
