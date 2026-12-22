# UA-T04 4c-2 stage 1.5 — renderer queued-state path (seam notes)

Date: 2026-12-21. Maps the host→renderer path for the admission queue's **queued** state — the
remaining stage 1.5 item (the two correctness pieces landed in `f16025f`). No code changes here;
this is the map that scopes the renderer display.

## The path, traced end to end

1. **Queue origin** — runtime worker: `RuntimeExecutionService` (`src/runtime/execution-service.cjs`)
   over the in-memory `AdmissionQueue` (`src/runtime/admission-queue.cjs`). At the capacity gate,
   `start` enqueues and returns `{queued:true}` (stage 1). The queue is per-worker, in-memory,
   bounded; durable task admission stays T01.
2. **Bridge awareness** — `ExecutionBridge.run()` (`src/runtime/execution-bridge.cjs`): after
   `executionStart`, `if (meta.queued) entry.queued = true` (stage 1.5). The flag lives on the run
   entry held in `this.entries` (chatId → entry).
3. **State projection** — `ExecutionBridge.summary()` (execution-bridge.cjs:92) maps `this.owners`
   to `{chatId, epoch, revision, running: this.entries.has(chatId), conflict, reason}`. This is the
   host's per-chat execution-state surface. **It has no `queued` field today.**
4. **Snapshot** — `snapshot()` (`src/main.cjs:516`) embeds
   `executionOwnership: executionBridge?.summary()` in the renderer projection.
5. **Transport** — two routes, both carry `snapshot()`:
   - `handle('bootstrap', () => snapshot())` (main.cjs:3873) — renderer pulls on demand / after actions.
   - `emit()` (main.cjs:603) → `stateNotifier.request()` → batched publish of `snapshot()` as a
     `state` event (main.cjs:471 `webContents.send('event', …)`). The bridge's `onChange: () => emit()`
     (main.cjs:310) is the push trigger.
6. **Renderer consumption** — `state.executionOwnership` is read in `src/renderer/app.js`:
   - `renderTaskAttention()` (:136) — filters `!item.running` → "Runtime checkpoint needs review" rows.
   - `applyEnvironmentLayout()` (:605) — `!item.running` feeds onboarding / remotePending.
   - Neither renders a "queued" state today.

## Insertion points for the queued display

- **(a) summary()** — add
  `queued: !!this.entries.get(chatId)?.queued && !this.entries.get(chatId)?.epoch`.
  True only while actually waiting; once a start notification sets the epoch it flips false.
- **(b) push timing** — `run()` does **not** call `onChange` when a run is queued; the only `onChange`
  in run() is the `finally` (settle). So a queued run produces no immediate state push and the
  renderer would learn "queued" only at the next event. Add `this.onChange()` right after
  `entry.queued = true` so the display appears without waiting.
- **(c) renderer** — read `executionOwnership` for the active chat; when `queued`, show "queued".
  Natural home: the chat/task status area.

## Facts that constrain the design

- `busyChatIds` (the "working" / stop-button state) comes from `[...controllers.keys()]`
  (main.cjs:576) — input controllers, **not** the execution bridge. "working" and "queued-admission"
  are independent surfaces; do not conflate them.
- The bridge keeps two maps: `entries` (run entry: epoch, queued, config) and `owners`
  (view/guard/meta). `summary()` iterates owners but reads `running` from entries — the `queued`
  field must read entries too.
- `queued-input.js` / `InferintQueuedInput` (`state.queuedInputs`) is a **different concept**:
  messages queued behind a running task ("Adjust this task" / "Do this next"), not admission
  capacity. Do not reuse or alter its semantics.

## Risks / notes

- Timing: without (b), "queued" lags until the next state push.
- Renderer JS is NOT exercised by the node test gate; `node --check` each edited renderer file.
- A restart-surviving (durable) admission queue is a separate decision — it would be a new authority
  and needs owner approval first. This map assumes the in-memory queue.