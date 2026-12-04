"use strict";
// Partial output remains checkpoint data; an incomplete reply cannot run tools.
function incomplete(content, reasoning, calls = []) {
  return Object.assign(
    Error(
      "Inference response ended without a completion marker; partial output was retained",
    ),
    {
      code: "INFERENCE_INCOMPLETE",
      partialContent: content,
      partialReasoning: reasoning,
      partialToolCalls: calls,
    },
  );
}
module.exports = { incomplete };
