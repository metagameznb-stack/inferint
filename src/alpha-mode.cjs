"use strict";
const path = require("node:path");
// Alpha uses an explicit data home. It never registers the production toast link.
function configuration(argv = process.argv, env = process.env) {
  const enabled = argv.includes("--inferint-alpha");
  if (
    enabled &&
    (!env.INFERINT_DATA_DIR || !path.isAbsolute(env.INFERINT_DATA_DIR))
  )
    throw Error("Use Start-Alpha.cmd so the alpha has its own data folder.");
  return { enabled, registerNotificationShortcut: !enabled };
}
module.exports = { configuration };
