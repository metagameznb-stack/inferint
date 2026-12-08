# Platform intelligence

Source: five verified platform findings from native Strix Halo qualification
(2026-12-07..08), filed as issues #1-#5 in this repository. They are encoded
in `src/platform-intelligence.cjs` and surfaced through the recommendation
surfaces so the qualification process and the platform itself stay
resource-aware.

| ID | Issue | Domain | Activates on |
|---|---|---|---|
| apu-unified-memory | #1 | hardware-resource-awareness | AMD GPU whose DRM GTT total exceeds the VRAM carve-out (`unifiedMemory=true` from `gpuReadings`) |
| safe-storage-sync-deprecation | #2 | platform-lifecycle | Electron < 46 at runtime |
| packaged-binary-script-args | #3 | qualification-harness | always (harness guidance) |
| retry-double-fire | #4 | runtime-reliability | always (evidence-reliability guidance) |
| portal-revocation-whitelist | #5 | desktop-portal | always (portal probe guidance) |

## Where it is consumed

- `src/platform.cjs` `gpuReadings` — marks unified-memory APUs from the
  GTT-over-VRAM signature and reports the DMI system product name (never
  claimed as a GPU model). Issue #1 fix.
- `src/optimization/service.cjs` — GPUs whose `unifiedMemory.value === true`
  classify as topology `unified`: no dedicated VRAM pool is created and GPU
  bytes are never added to RAM. The constraint solver's existing
  `uma_residency_unknown` gate then requires residency accounting before
  GPU-offload advice. Issue #1 resource-awareness.
- `src/optimization/suggestions.cjs` — guidance text for
  `uma_residency_unknown`.
- `src/backend-compatibility.cjs` `assess()` — embeds
  `platformIntelligence` (schema `inferint.platform-intelligence/1`) in the
  compatibility contract so recommendations carry the platform findings.
- `scripts/parity/portal-feasibility.py` — revocation whitelist accepts
  `org.freedesktop.DBus.Error.AccessDenied` and
  `org.freedesktop.portal.Error.PermissionDenied` as denial evidence. Issue #5 fix.

## Rules

- Intelligence is advisory. It never grants runtime authority, installs
  anything, or modifies observed evidence.
- Entries are stable and enumerated; adding one requires an issue reference.
- `test/platform-intelligence.test.cjs` guards enumeration, advisory-only
  semantics, APU detection and the no-VRAM-pool rule.
