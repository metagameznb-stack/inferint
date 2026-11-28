'use strict';
// Only explicit requests to configure Inferint itself open setup. Discussing a
// service, quoting documentation or asking about another program stays in chat.
function startupIntent(text, mode = 'auto', attachments = []) {
  return (
    mode === 'auto' &&
    !attachments.length &&
    typeof text === 'string' &&
    text.length < 1500 &&
    /\binfer(?:int|ent)\b/i.test(text) &&
    /^\s*(?:(?:please|can you|could you|i want (?:you )?to)\s+)?(?:set\s*up|configure|enable|make|keep|start|run|install)\b/i.test(
      text,
    ) &&
    /\b(?:service|auto(?:matic)?[- ]?restart|start(?:up)? (?:on|at) (?:boot|login|sign[- ]?in)|running (?:in the background|after)|always[- ]?on)\b/i.test(
      text,
    )
  );
}
module.exports = { startupIntent };
