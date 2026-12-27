# Parked work — item 8, chat-host tool dispatch migration (2026-12-27)

**Status: RESOLVED 2026-12-27 (same day) — migration landed; the "gate paradox" was a misdiagnosis.** See the resolution section below; the original parked notes are kept underneath for history.

## Resolution (2026-12-27)

The gate failure was never channels-discord/slack. Those 20 `cancelledByParent`
entries are a PRE-EXISTING, environment-dependent quirk of this box's Node 22:
a clean `51fe1a3` tree cancels the same 10+10 tests and exits 1, while CI on
Node 24.14.0 is green. The earlier session compared `| tail -9` output, which
masks node's real exit code, and misattributed the constant cancellations to
the migration.

The ONE real migration failure was `test/sprite-chat-tool.test.cjs:178`
("desktop chat offers image generation as a write and dispatches only for local
chat"). That test runs the real `callTool` in a `node:vm` sandbox with an
explicit dependency list. The migration added two dependencies
(`buildHostRegistry`, `createToolAuthority`); the sandbox did not provide them,
so the ReferenceError was swallowed by callTool's catch and the test saw
`{error}` with no `artifactId` -> `Invalid artifact` at
`artifact-registry.cjs:67`.

Fix: the sandbox now provides the real modules (same pattern as the existing
`ToolCatalog` injection); the host code under test is unchanged. After the fix
the full gate is byte-identical to the clean baseline: 2413 tests / 2375 pass /
0 fail / 20 cancelled / 18 skipped (the 20 cancellations being the pre-existing
Node-22 channels quirk).

Lesson: when a gate "paradox" appears, capture the real exit code (no pipe) and
the exact failing test names, and diff counts against a clean-tree baseline run
in the same session, before theorizing.

**Follow-up (same day):** the Node-22 cancellation quirk was then root-caused
and FIXED — discord/slack `start()` resolved only through an unref'd probe
poll, so on a quiet event loop the promise stranded and node:test cancelled
the file. Both adapters now settle `start()` directly on the connect signal
(READY/RESUMED / socket open). Full gate on Node 22: 2413/2395/0 fail/
**0 cancelled**, exit 0 — the local gate is now a true signal.

---

## Original parked notes (history)

**Status was: parked by owner decision ("make a note of it and move on").** Not abandoned — resumable with the recipe below.

## What was built (uncommitted, reverted from the working tree)

Migration step 3 of the unified typed tool layer: route `callTool`'s nativeTool/cap_
dispatch in `src/main.cjs` through the single tool authority, mirroring the
execution-host migration that landed in `3ee5fb0`.

The change (inside `callTool`, replacing the inline nativeTool/cap_ branches):

```js
if (nativeTool(name) || name.startsWith('cap_')) {
  const toolRegistry = buildHostRegistry({
    surfaces: [recall, sourcesSvc, skills, memoryBridge, nativeWeb, spriteChatTool].filter(Boolean),
    capabilityBridge,
  });
  const toolAuthority = createToolAuthority({ registry: toolRegistry, validate: false });
  result = JSON.stringify(await toolAuthority.execute(name, args, { /* existing call context */ }));
}
```

`create_file` and `web_*` branches stay inline (migrate later as registry adapters).
`validate: false` preserves each surface's exact argument handling during migration.

## Why it was parked

- Targeted checks all passed: dispatch suites 56/56, `node --check`, and
  `test/channels-discord.test.cjs` **in isolation** with the change applied (0 fail).
- The **full** gate (`TMPDIR=/tmp node --test test/*.test.cjs`) consistently reddened:
  2369 pass / 1 fail vs the 2370/0 baseline at `3ee5fb0`.
- Causality confirmed by stash experiment: without the change the gate was green twice;
  with it, red every run.
- The one failure is always in `channels-discord`/`channels-slack`
  ("Promise resolution still pending / cancelledByParent").

## The unresolved paradox

Those suites never import `src/main.cjs` and run in isolated test processes, so a
`callTool` change should not be able to reach them. Working theory: the channel tests
are timing-sensitive (MockSocket + `reconnectDelayMs`), and the change shifts
full-suite timing enough to trip one — a test-quality artifact, not a logic regression
in the tool path. **Unproven.** Do not re-apply on the theory alone.

## Resume recipe

1. Investigate `test/channels-discord.test.cjs` / `test/channels-slack.test.cjs`
   timing sensitivity under full-suite load; make them deterministic (or confirm
   environmental flakiness and document it).
2. Re-apply the patch above on a stable gate; verify full gate 0 fail.
3. Then migrate the remaining inline branches (`create_file`, `web_*`) as registry
   adapters, and re-enable `validate` per tool once schemas are verified.

## Landed context (for reference)

- `9510acb` — `src/tools/` spine: contract.cjs, registry.cjs, execute.cjs, catalog.cjs + tests.
- `923cc43` — host-bridge.cjs (single registry from live tool surfaces) + tests.
- `3ee5fb0` — execution-host `capabilityCall` routed through the authority; gate green 2370/0.