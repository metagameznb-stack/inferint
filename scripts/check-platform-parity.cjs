"use strict";
const { validate, evaluateRelease } = require("./parity/contract.cjs");
const { definitions, check } = require("./parity/alpha-inventory.cjs");
const ledger = require("../resources/parity/requirements.json");
function main(args) {
  const summary = validate(ledger);
  const inventory = require("../resources/parity/alpha-inventory.json");
  const defs = definitions();
  if (args.length === 0) {
    check(inventory, defs);
    console.log(
      JSON.stringify(
        { ...summary, inventoryValid: true, rows: defs.length },
        null,
        2,
      ),
    );
    return;
  }
  if (args[0] === "--release" && args.length === 2) {
    // Linux-first qualification (master doc platform policy: Linux first,
    // Windows eventually). Windows joins only via --release-parity when it
    // is actually built and qualified.
    const result = evaluateRelease(inventory, defs, { linux: args[1] });
    console.log(JSON.stringify({ ...summary, ...result }, null, 2));
    if (!result.parityComplete) process.exitCode = 1;
    return;
  }
  if (args[0] === "--release-parity" && args.length === 3) {
    const result = evaluateRelease(inventory, defs, {
      windows: args[1],
      linux: args[2],
    }, { platforms: ["windows", "linux"] });
    console.log(JSON.stringify({ ...summary, ...result }, null, 2));
    if (!result.parityComplete) process.exitCode = 1;
    return;
  }
  throw Error(
    "Usage: node scripts/check-platform-parity.cjs [--release LINUX_SHA256 | --release-parity WINDOWS_SHA256 LINUX_SHA256]",
  );
}
if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(
      JSON.stringify({ parityComplete: false, error: error.message }),
    );
    process.exitCode = 2;
  }
}
