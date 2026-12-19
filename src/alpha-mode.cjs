"use strict";
const path = require("node:path");
// Alpha uses an explicit data home. It never registers the production toast link.
function configuration(argv = process.argv, env = process.env, platform = process.platform) {
  if (require('../package.json').inferintRelease?.profile === 'alpha')
    return { enabled:true, packagedAlpha:true, registerNotificationShortcut:false };
  const enabled = argv.includes("--inferint-alpha");
  if (
    enabled &&
    (!env.INFERINT_DATA_DIR || !path.isAbsolute(env.INFERINT_DATA_DIR))
  )
    throw Error("Use " + (platform === 'win32' ? 'Start-Alpha.cmd' : './launch-inferint.sh') + " so the alpha has its own data folder.");
  return { enabled, registerNotificationShortcut: !enabled };
}
module.exports = { configuration };
