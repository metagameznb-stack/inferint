"use strict";
// The transport must outlive approved work. This value never grants execution
// authority; provider limits and the owner's overall run budget still apply.
const MAX_RUN_MS = 480 * 60000;
function timeoutFor({ method, waitBudgetMs }) {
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
