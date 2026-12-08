'use strict';
// Platform intelligence: verified platform findings (GitHub issues #1-#5, native
// Strix Halo qualification 2026-12-08) encoded as advisory facts.
// Entries inform recommendations and the qualification process; they never grant
// runtime authority, install anything, or modify observed evidence.
const SCHEMA = 'inferint.platform-intelligence/1';

const ENTRIES = [
  {
    id: 'apu-unified-memory',
    issue: 1,
    title: 'Unified-memory APU GPU readings must not be treated as dedicated VRAM',
    category: 'hardware-resource-awareness',
    severity: 'advisory',
    hardwareConditional: true,
    recommendation:
      'On AMD APUs the driver-reported VRAM total is a carve-out of system memory and the GTT total is the real shared pool. Classify such devices as unified memory, never add GTT/VRAM totals to RAM, and require unified memory residency accounting before recommending GPU offload.',
  },
  {
    id: 'safe-storage-sync-deprecation',
    issue: 2,
    title: 'Electron safeStorage synchronous APIs are deprecated and removed in Electron 46',
    category: 'platform-lifecycle',
    severity: 'warning',
    hardwareConditional: false,
    recommendation:
      'Migrate secret storage to the async isEncryptionAvailable/encryptString/decryptString variants before any Electron 46 upgrade. Until then treat synchronous safeStorage use as a distribution-review gate.',
  },
  {
    id: 'packaged-binary-script-args',
    issue: 3,
    title: 'Packaged (renamed) Electron binaries silently ignore script-path arguments',
    category: 'qualification-harness',
    severity: 'advisory',
    hardwareConditional: false,
    recommendation:
      'Headless qualification harnesses must launch node_modules/electron/dist/electron with the script path; a renamed packaged binary launches the full app instead and presents as a silent hang.',
  },
  {
    id: 'retry-double-fire',
    issue: 4,
    title: 'A portal/client retry race can double-fire a generation',
    category: 'runtime-reliability',
    severity: 'advisory',
    hardwareConditional: false,
    recommendation:
      'Treat headless smoke results with more model calls than expected as unreliable; rerun before trusting receipts. Investigate portal retry deduplication before qualifying concurrency claims.',
  },
  {
    id: 'portal-revocation-whitelist',
    issue: 5,
    title: 'Portal revocation probes must accept GNOME AccessDenied as denial evidence',
    category: 'desktop-portal',
    severity: 'advisory',
    hardwareConditional: false,
    recommendation:
      'xdg-desktop-portal-gnome rejects post-Close input with org.freedesktop.DBus.Error.AccessDenied; revocation whitelists that omit it report false revocation-unverified results on real GNOME Wayland.',
  },
];

const byId = new Map(ENTRIES.map(e => [e.id, e]));

// Hardware-conditional activation: which entries the observed platform facts trigger.
function activated(facts = {}) {
  const active = new Set();
  const gpus = Array.isArray(facts.hardware?.gpus) ? facts.hardware.gpus : [];
  if (gpus.some(g => g && g.vendor === 'AMD' && g.unifiedMemory?.value === true)) active.add('apu-unified-memory');
  const electron = typeof process.versions?.electron === 'string' ? Number(process.versions.electron.split('.')[0]) : null;
  if (electron !== null && electron < 46) active.add('safe-storage-sync-deprecation');
  return active;
}

function assess(facts = {}) {
  const active = activated(facts);
  return {
    schema: SCHEMA,
    advisories: ENTRIES.map(({id, issue, title, category, severity, recommendation, hardwareConditional}) => ({
      id, issue, title, category, severity, recommendation, hardwareConditional,
      activated: active.has(id),
    })),
    note: 'Platform intelligence is advisory. It summarizes verified platform findings (issues #1-#5) and shapes recommendations; it is not runtime authority and does not modify observed evidence.',
  };
}

module.exports = {SCHEMA, ENTRIES, assess, activated, byId};
