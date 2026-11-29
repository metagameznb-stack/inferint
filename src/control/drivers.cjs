"use strict";
// Native protocol algorithms remain unchanged; adapter descriptors own dispatch.
function createDrivers(
  context,
  { registry = require("../runner-adapters.cjs") } = {},
) {
  let native;
  return registry.controls({
    ...context,
    native: () =>
      (native ??= require("./native-drivers.cjs").createDrivers(context)),
  });
}
module.exports = { createDrivers };
