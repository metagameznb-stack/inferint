"use strict";
const TOOLS = [
  {
    type: "function",
    function: {
      name: "get_project_checks",
      description:
        "Inspect the host-reviewed project checks, observed current results and blockers. This is read-only and cannot accept a baseline, waive a check or invent manual evidence.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
  },
];
module.exports = { TOOLS };
