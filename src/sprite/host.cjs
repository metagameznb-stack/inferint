"use strict";
// Bridge to existing ownership/control/session boundaries. No server is made
// controllable just because discovery found it, and no unfinished tool is replayed.
const { supportsRelease } = require("../control/handoff-access.cjs");
const crypto = require("node:crypto"),
  { setTimeout: delay } = require("node:timers/promises");
const clone = (x) => JSON.parse(JSON.stringify(x)),
  hash = (x) =>
    crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex");
function createHost({
  store,
  control,
  sessions,
  controllers,
  bridge,
  managed,
  stopManaged,
  startManaged,
  pauseBackground = async () => {},
  busy = () => false,
  emit = () => {},
  owned = require("../managed-runner-process.cjs").endpointOwned,
}) {
  const chats = (base) =>
    store.state.chats.filter(
      (c) =>
        store.state.connections.find((x) => x.id === c.connectionId)?.base ===
        base,
    );
  const binding = (e) => {
    const b = store.state.runnerControls?.[e.bindingId];
    if (!b || b.requestOnly || b.base !== e.base || b.model !== e.model || b.kind !== e.kind)
      throw Error("Runner authorization changed");
    return b;
  };
  const api = {
    async quiesce(signal, requestingChatId) {
      await pauseBackground();
      const deadline = Date.now() + 5 * 60 * 1000;
      // A chat awaiting its own tool is idle for inference. It still owns its
      // checkpoint, so capture/release must retain their normal busy checks.
      const active = () => requestingChatId
        ? controllers.size > (controllers.has(requestingChatId) ? 1 : 0) ||
          bridge()?.runningExcept(requestingChatId)
        : controllers.size || bridge()?.running();
      while (active()) {
        signal.throwIfAborted();
        if (Date.now() > deadline)
          throw Error(
            "Current inference did not reach an idle boundary; finish or stop it before generating",
          );
        await delay(100, null, { signal });
      }
      if (
        bridge()
          ?.summary()
          .some((r) => r.conflict || !r.running)
      )
        throw Error(
          "An execution checkpoint needs recovery before model handoff",
        );
      if (control.locks.size)
        throw Error(
          "Finish the current model-control operation before generating",
        );
      if (busy())
        throw Error(
          "Finish the current optimization, configuration or server setup before generating",
        );
      store.save();
    },
    async targets(requestingChatId, shortage = {}) {
      const output = [],
        ownedTargets = [],
        bases = new Set();
      for (const [id, entry] of managed()) {
        if (
          !entry.child?.pid ||
          entry.child.exitCode !== null ||
          entry.child.signalCode !== null
        )
          continue;
        const p = store.state.profiles.find((p) => p.id === id);
        if (
          !p ||
          !["127.0.0.1", "localhost", "[::1]"].includes(
            new URL(p.base).hostname,
          )
        )
          continue;
        if (!(await owned(entry, p.base))) continue;
        ownedTargets.push({
          id: "managed:" + id,
          name: p.name || "Managed inference server",
          mode: "managed",
          profileId: id,
          base: p.base,
        });
      }
      for (const b of Object.values(store.state.runnerControls || {})) {
        if (
          (b.kind === "llama.cpp" &&
            ownedTargets.some((t) => t.base === b.base)) ||
          !["127.0.0.1", "localhost", "[::1]"].includes(
            new URL(b.base).hostname,
          ) ||
          b.requestOnly || b.status === "recovery-required"
        )
          continue;
        const d = control.drivers[b.kind];
        if (!supportsRelease(d))
          continue;
        const obs = await control.sync(b);
        if (!obs?.online || obs.captured.loaded !== true || obs.captured.busy > 0) continue;
        // A known CPU-only model cannot cover a device-only shortfall.
        if (shortage.vramBytes > 0 && !shortage.ramBytes && obs.captured.vramBytes === 0)
          continue;
        output.push({
          id: "native:" + b.id,
          name: b.model + " · " + b.kind,
          mode: "native",
          bindingId: b.id,
          base: b.base,
          model: b.model,
          kind: b.kind,
        });
        bases.add(b.base);
      }
      const targets = [...output, ...ownedTargets.filter((t) => !bases.has(t.base))];
      // Preserve the requesting model if another idle model can make room.
      const requesting = t => chats(t.base).some(c => c.id === requestingChatId &&
        (t.mode === "managed" || c.model === t.model ||
          control.binding?.(t.base, c.model)?.id === t.bindingId));
      return targets.sort((a,b) => Number(requesting(a)) - Number(requesting(b)));
    },
    async capture(target, requestingChatId) {
      const e = {
        ...target,
        checkpoints: [],
        beforeChats: chats(target.base).map((c) => ({
          id: c.id,
          model: c.model,
        })),
      };
      for (const c of chats(target.base)) {
        if (c.id === requestingChatId) {
          // The execution checkpoint contains the in-flight tool call. Saving
          // or restoring an ordinary session here would fork the conversation.
          const runtime = await bridge().handoffCheckpoint(c.id);
          e.checkpoints.push({ chatId: c.id, runtime });
          continue;
        }
        if (controllers.has(c.id) || bridge()?.owns(c.id))
          throw Error("Conversation became active before checkpointing");
        const saved = await sessions.save({
          chatId: c.id,
          name: "Before avatar generation",
          includeCache: true,
        });
        e.checkpoints.push({
          chatId: c.id,
          stateId: saved.id,
          native: saved.native,
        });
      }
      if (target.mode === "managed") {
        const p = store.state.profiles.find((p) => p.id === target.profileId),
          entry = managed().get(p?.id);
        if (!p || !entry || !(await owned(entry, p.base)))
          throw Error("Managed server ownership changed");
        e.profile = clone(p);
        e.profileHash = hash(p);
        e.pid = entry.child.pid;
        e.wasDesired = p.desiredRunning === true;
        const observed = await control.inspect(p.base);
        e.serverKind = observed.kind;
        e.expectedModels = observed.models.map((m) => m.id);
        e.configurationHash = hash(
          require("../runner-settings.cjs").capture(p, observed),
        );
        e.executableHash = await require("./local-assets.cjs").digest(
          p.command,
        );
      } else {
        const b = binding(e),
          obs = await control.sync(b);
        if (
          !obs?.online ||
          obs.captured.loaded !== true ||
          obs.captured.busy > 0
        )
          throw Error("Authorized model is no longer idle and loaded");
        e.before = clone(obs.captured);
        e.beforeStatus = b.status;
        e.authorityHash = hash(b.authority);
        e.approvedAt = b.approvedAt;
        e.fingerprint = obs.fingerprint;
      }
      return e;
    },
    async release(e) {
      for (const c of chats(e.base)) {
        const checkpoint = e.checkpoints.find(cp => cp.chatId === c.id);
        if (!checkpoint) throw Error("Conversation changed before release");
        if (checkpoint.runtime) {
          const current = await bridge().handoffCheckpoint(c.id);
          if (hash(current) !== hash(checkpoint.runtime))
            throw Error("Waiting conversation changed before release");
        } else if (controllers.has(c.id) || bridge()?.owns(c.id)) {
          throw Error("Conversation became busy before release");
        }
      }
      if (e.mode === "managed") {
        const p = store.state.profiles.find((p) => p.id === e.profileId),
          entry = managed().get(e.profileId);
        if (
          !p ||
          hash(p) !== e.profileHash ||
          entry?.child.pid !== e.pid ||
          !(await owned(entry, e.base))
        )
          throw Error("Managed process changed after checkpoint");
        await stopManaged(e.profileId);
      } else {
        const b = binding(e);
        if (
          hash(b.authority) !== e.authorityHash ||
          b.approvedAt !== e.approvedAt
        )
          throw Error("Model authority changed before release");
        const obs = await control.sync(b);
        if (
          !obs?.online ||
          obs.fingerprint !== e.fingerprint ||
          obs.captured.busy > 0
        )
          throw Error("Model changed after checkpoint");
        control.locks.add(e.base);
        const d = control.drivers[b.kind];
        if (d.temporaryUnload) await d.temporaryUnload(b, e.before);
        else {
          await d.execute(b, e.before, {}, "unload");
          await d.verify(
            await control.inspect(b.base),
            b,
            e.before,
            {},
            "unload",
          );
        }
        b.status = "unloaded";
        store.save();
      }
      for (const c of chats(e.base)) {
        sessions.routes.delete(c.id);
        c.lastSessionRestore = {
          at: new Date().toISOString(),
          mode: "pending",
          message:
            "Saved before avatar creation; model restoration is pending.",
        };
      }
      store.save();
      emit();
    },
    async restore(e, checkMemory = async () => {}) {
      if (e.mode === "managed") {
        const p = store.state.profiles.find((p) => p.id === e.profileId);
        if (!p) throw Error("Managed launch profile was removed");
        const comparable = { ...p, desiredRunning: e.profile.desiredRunning };
        if (hash(comparable) !== e.profileHash)
          throw Error(
            "Managed launch profile changed; refusing to replace its configuration",
          );
        if (
          e.configurationHash !==
            hash(
              require("../runner-settings.cjs").capture(comparable, {
                kind: e.serverKind,
              }),
            ) ||
          e.executableHash !==
            (await require("./local-assets.cjs").digest(p.command))
        )
          throw Error(
            "Managed executable or configuration changed during generation",
          );
        const current = managed().get(e.profileId);
        if (current) {
          if (!(await owned(current, e.base)))
            throw Error("Listener ownership changed");
        } else {
          if (
            !(await require("../deployment/providers.cjs").portFree(
              Number(new URL(e.base).port),
            ))
          )
            throw Error("Another process occupies the saved endpoint");
          await checkMemory();
          await startManaged(p);
        }
        const deadline = Date.now() + 180000;
        let c;
        const expected = e.expectedModels || e.beforeChats.map((c) => c.model);
        while (Date.now() < deadline) {
          try {
            c = await control.inspect(e.base);
            if (
              c.kind === e.serverKind &&
              expected.every((model) => c.models.some((m) => m.id === model))
            )
              break;
          } catch {}
          await delay(500);
        }
        if (
          !c ||
          c.kind !== e.serverKind ||
          !expected.every((model) => c.models.some((m) => m.id === model))
        )
          throw Error("Saved server/model did not become ready");
        p.desiredRunning = e.wasDesired;
        store.save();
      } else {
        const b = binding(e),
          d = control.drivers[b.kind];
        if (b.approvedAt !== e.approvedAt)
          throw Error("Model controls were reauthorized during the handoff");
        // Existing exact instances may already be back after a crash. Verify them;
        // never unload a new configuration merely to make an old receipt fit.
        let current = null;
        try {
          current = await d.read(await control.inspect(e.base), b);
        } catch (error) {
          if (!d.temporaryUnload) throw error;
        }
        if (current?.loaded) {
          await d.verify(
            await control.inspect(e.base),
            b,
            e.before,
            {},
            "load",
          );
        } else {
          if (hash(b.authority) !== e.authorityHash)
            throw Error("Authorized model identity changed");
          await checkMemory();
          await d.restore(b, e.before);
          await d.verify(
            await control.inspect(e.base),
            b,
            e.before,
            {},
            "load",
          );
        }
        // Some servers choose placement automatically when reloading.
        // Do not resume a GPU-backed conversation on a confirmed CPU fallback.
        if (e.before.vramBytes > 0) {
          const restored = await d.read(await control.inspect(e.base), b);
          if (restored.vramBytes === 0)
            throw Error("The chat model reloaded on CPU. Free GPU memory and restore GPU placement before resuming.");
        }
        b.status = e.beforeStatus === "unloaded" ? "unloaded" : "ready";
        control.locks.delete(e.base);
        await control.sync(b);
        store.save();
      }
      for (const c of e.checkpoints) {
        if (!store.state.chats.some((chat) => chat.id === c.chatId)) continue;
        if (c.runtime) {
          const chat = store.state.chats.find(row => row.id === c.chatId);
          sessions.routes.delete(c.chatId);
          chat.lastSessionRestore = {
            at: new Date().toISOString(), mode: "rebuild",
            message: "Model restored. Continuing from saved chat history without repeating tools.",
          };
          store.save();
          continue;
        }
        await sessions.restore({
          chatId: c.chatId,
          useCache: c.native?.status === "saved",
        });
      }
      emit();
    },
    failed(e, error) {
      const b = e.bindingId && store.state.runnerControls?.[e.bindingId];
      if (b) b.status = "recovery-required";
      control.locks.delete(e.base);
      store.save();
      store.audit("sprite.restore.failed", {
        target: e.id,
        error: error.message,
      });
      emit();
    },
    finished() {
      emit();
    },
  };
  return api;
}
module.exports = { createHost };
