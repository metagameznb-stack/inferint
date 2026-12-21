# UA-A02 stage 3 seam notes — host plumbing: producer registration + event RPC

Date: 2026-12-21. Baseline HEAD `9b56a88` (main; A02 stages 1-2 CI-green).
Gate baseline 1928/1910/0/18 exit 0.

## Mandate

Expose the qualified stage 1/2 registry mechanics to the host layer with a
minimal, fail-closed surface:

1. Producer registration at runtime bootstrap (host-owned, one-shot).
2. An event-recording RPC on the runtime worker surface.

## Wiring map (verified)

| Layer | File | Role |
|---|---|---|
| Runtime worker RPC surface | `src/runtime/worker.cjs` methods map (L76) | `automationStatus/Save/Claim/Finish/…` → `store.automations.*`; every call wrapped in observability `within()`; unknown methods rejected (`Unsupported runtime method`) |
| Worker boot | `worker.cjs` L41 `exact(value, [...])` init allowlist; L128 `new RuntimeStore({root, policy, assetKey})` | init payload is exact-allowlisted; malformed boot fails closed |
| Desktop IPC | `src/automations/desktop.cjs` `register()` | renderer-facing handlers; `rpc: controls.client.call` → worker |
| Registry | `src/automations/events.cjs` (stages 1-2) | `registerProducer` (in-memory allowlist), `record` (policy rejections returned) |

## Design

1. **`AutomationRecords.registerEventProducers(list)`** (runtime.cjs) —
   bootstrap boundary: array, ≤8 entries, each `{id, types}` (registry
   validates id/type bounds, duplicates throw). Delegates to
   `events.registerProducer`; a malformed or duplicate producer list FAILS
   BOOT (fail-closed like every other init error) — a bad producer list can
   never silently disable triggers or half-register.
2. **worker.cjs**:
   - init allowlist gains `eventProducers` (optional);
   - after store construction: `store.automations.registerEventProducers(value.eventProducers || [])`;
   - methods map gains `automationEventRecord: p => store.automations.events.record(p)` —
     the ONLY new RPC. No registration RPC exists: producers are bootstrap-only,
     host-owned; the renderer/model can never widen the allowlist. No renderer
     IPC handler is added either — event recording is host→worker internal
     (permission surface stays minimal; diagnostics reads ride L02 later).
3. **main.cjs untouched**: no real event producers exist in the app yet (no
   file watcher / structured event sources). The plumbing accepts producers
   via the init payload when a future ticket has a real source; until then the
   feature is inert by design — recorded honestly, not fabricated.

## Invariants pinned by tests

- Valid producer list registers; matching event records through the same
  registry the tests already qualified.
- Malformed lists (non-array, >8, bad entries, unknown keys ignored? NO —
  entry shape is `{id, types}`; registry rejects bad ids/types) throw at
  registration → boot fails.
- Duplicate producer ids throw.
- With no producers registered (default), every record is
  `unregistered_producer` — the inert default is fail-closed.
- Event payloads via the store-level path stay inert data (stages 1-2 pins
  carry over; the RPC adds no new trust).

## Evidence plan

- `test/automation-events-host.test.cjs`: registration boundary (valid →
  record works; malformed → throws; duplicate → throws; default inert →
  unregistered_producer), worker init allowlist shape pinned by direct
  inspection + one boot-path assertion if cheaply possible (no worker spawn
  exists in the suite — the methods map follows the identical pattern of the
  20 sibling RPCs; store-level helper carries the testable logic).
- Adjacent: automation-events, automation-events-trigger, automations suites.
- Full pinned gate; CI watcher; ledger in same commit.