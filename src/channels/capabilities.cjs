'use strict';
// Capability honesty registry (master doc item 6, step 4): documented facts
// about what each platform's API actually allows. A flag here is a claim about
// the PLATFORM, not about Inferint's implementation. Adapters must never
// promise an operation the registry marks unsupported, and the service rejects
// such operations with an honest error instead of failing silently.
//
// These are platform API facts as of 2026-12. Limits change — re-verify against
// current platform docs before relying on a flag in production.

const CAPABILITIES = Object.freeze(['inbound', 'outbound', 'files', 'approvals', 'edit', 'receipts']);

const PLATFORMS = Object.freeze({
  telegram: Object.freeze({
    label: 'Telegram (Bot API)',
    inbound: true, outbound: true, files: true, approvals: true, edit: true, receipts: false,
    notes: 'Updates via webhook or long-polling; sendDocument bot upload cap 50 MB; inline-keyboard callback buttons for approvals; editMessageText on own messages; no delivery/read receipts; ~30 msg/s global and 1 msg/s per chat rate limits.',
  }),
  discord: Object.freeze({
    label: 'Discord (Bot API)',
    inbound: true, outbound: true, files: true, approvals: true, edit: true, receipts: false,
    notes: 'Gateway websocket inbound; message components (buttons) for approvals; attachments 8 MB default (25 MB on servers with Boost); per-route rate limits; no delivery receipts; interactions require an application.',
  }),
  slack: Object.freeze({
    label: 'Slack (Events + Web API)',
    inbound: true, outbound: true, files: true, approvals: true, edit: true, receipts: false,
    notes: 'Message events inbound; chat.postMessage outbound; files.upload; Block Kit action buttons for approvals; per-method rate limits; free-tier event scopes are limited; no delivery receipts.',
  }),
  email: Object.freeze({
    label: 'Email (IMAP/SMTP)',
    inbound: true, outbound: true, files: true, approvals: false, edit: false, receipts: false,
    notes: 'IMAP polling/IDLE inbound, SMTP outbound, MIME attachments; no interactive approval controls — replies are plain text; MDN/read receipts are server-dependent and unreliable; OAuth2 is increasingly required by providers.',
  }),
  teams: Object.freeze({
    label: 'Microsoft Teams (Bot Framework/Graph)',
    inbound: true, outbound: true, files: true, approvals: true, edit: true, receipts: false,
    notes: 'Bot Framework inbound; adaptive cards for approvals; Graph drive uploads for files; Graph throttling applies; channel/team scoping differs; consumer accounts are limited.',
  }),
  whatsapp: Object.freeze({
    label: 'WhatsApp (Cloud API)',
    inbound: true, outbound: true, files: true, approvals: true, edit: false, receipts: true,
    notes: 'Webhook inbound; a 24-hour customer service window governs free-form outbound; pre-approved message templates outside it; template buttons for limited approvals; media API for files; read receipts via flag; sent messages cannot be edited; business verification required.',
  }),
});

function platform(id) {
  const row = PLATFORMS[id];
  if (!row) throw Error('Unknown channel platform: ' + String(id));
  return row;
}

function capabilities(id) {
  const row = platform(id);
  return Object.fromEntries(CAPABILITIES.map((c) => [c, row[c] === true]));
}

function supported(id, capability) {
  if (!CAPABILITIES.includes(capability)) throw Error('Unknown channel capability: ' + String(capability));
  return platform(id)[capability] === true;
}

// Honest refusal: the caller gets the platform's documented limit, not a crash.
function assertSupported(id, capability) {
  if (!supported(id, capability)) {
    const row = platform(id);
    throw Error(row.label + ' does not support ' + capability + ' — ' + row.notes);
  }
}

module.exports = { PLATFORMS, CAPABILITIES, platform, capabilities, supported, assertSupported };