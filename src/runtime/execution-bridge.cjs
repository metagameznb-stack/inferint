'use strict';
const {
  owned,
  fingerprint,
  FIELDS,
  MAX,
  chatMode,
} = require('./execution-state.cjs');
const clone = (value) => JSON.parse(JSON.stringify(value));

class ExecutionBridge {
  constructor({
    controls,
    store,
    host,
    onChange = () => {},
    onDelta = () => {},
    onProgress = () => {},
    onAttention = () => {},
    onRecovered = () => {},
  }) {
    Object.assign(this, {
      controls,
      store,
      host,
      onChange,
      onDelta,
      onProgress,
      onAttention,
      onRecovered,
    });
    this.client = controls.client;
    this.entries = new Map();
    this.owners = new Map();
    this.conflicts = new Map();
    this.projecting = false;
    this.client.executionHost = (message, signal) =>
      this.request(message, signal);
    this.client.executionListeners.add((message) => this.event(message));
    const save = store.save.bind(store);
    store.save = () => {
      if (!this.projecting)
        for (const [chatId, entry] of this.owners) {
          const chat = store.state.chats.find((c) => c.id === chatId),
            config = this.configFor(chat, entry.view?.config);
          if ((chat ? fingerprint(chat, config) : null) !== entry.guard) {
            if (entry.view) {
              if (chat) {
                for (const field of FIELDS) delete chat[field];
                Object.assign(chat, clone(owned(entry.view.chat)));
                if (!chatMode(entry.view.config))
                  store.state.taskWorkspaces[entry.view.chat.taskRecord.id] =
                    clone(entry.view.config);
              } else {
                store.state.chats.unshift(clone(entry.view.chat));
              }
            }
            throw Error(
              'Conversation and task state are owned by the runtime; recover its checkpoint before editing',
            );
          }
        }
      return save();
    };
  }
  configFor(chat, candidate) {
    return chatMode(candidate)
      ? candidate
      : chat && this.store.state.taskWorkspaces?.[chat.taskRecord?.id];
  }
  currentFingerprint(chatId) {
    const chat = this.store.state.chats.find((c) => c.id === chatId);
    return chat
      ? fingerprint(
          chat,
          this.configFor(chat, this.owners.get(chatId)?.view?.config),
        )
      : null;
  }
  owns(id) {
    return this.owners.has(id);
  }
  runningExcept(chatId) {
    return this.entries.size > (this.entries.has(chatId) ? 1 : 0);
  }
  running() {
    return this.entries.size > 0;
  }
  backgroundEligible() {
    return (
      this.entries.size > 0 &&
      [...this.entries.values()].every((entry) => !chatMode(entry.config))
    );
  }
  summary() {
    return [...this.owners].map(([chatId, entry]) => ({
      chatId,
      epoch: entry.meta?.epoch,
      revision: entry.meta?.revision,
      running: this.entries.has(chatId),
      // Alpha contract §4 (slice 1): a run waiting for admission capacity is
      // queued, not started — no epoch exists until a slot actually frees.
      queued: !!this.entries.get(chatId)?.queued && !this.entries.get(chatId)?.epoch,
      conflict: this.conflicts.has(chatId),
      reason: this.conflicts.get(chatId) || null,
    }));
  }
  async records() {
    const all = [];
    let after = null;
    for (;;) {
      const page = await this.client.call('executionList', { after });
      all.push(...page);
      if (page.length < 100) break;
      after = page.at(-1).chat_id;
    }
    return all;
  }
  receipt(view) {
    return {
      chatId: view.meta.chat_id,
      epoch: view.meta.epoch,
      revision: view.meta.revision,
      digest: view.meta.digest,
      proof: view.proof,
    };
  }
  // 1. Mirror a verified runtime checkpoint into the host conversation view.
  async project(view, { force = false } = {}) {
    if (
      view.value.chat.id !== view.meta.chat_id ||
      fingerprint(view.value.chat, view.value.config) !== view.meta.digest
    )
      throw Error('Transferred execution checkpoint identity changed');
    const id = view.meta.chat_id,
      current = this.store.state.chats.find((c) => c.id === id),
      currentConfig = this.configFor(current, view.value.config);
    const actual = current ? fingerprint(current, currentConfig) : null,
      previous = this.owners.get(id);
    let authenticProjection = false;
    const marker = current?.runtimeExecution;
    if (marker?.digest === actual && marker.epoch === view.meta.epoch) {
      try {
        await this.client.call('executionProjectionValid', {
          chatId: id,
          epoch: marker.epoch,
          revision: marker.revision,
          digest: marker.digest,
          proof: marker.proof,
        });
        authenticProjection = true;
      } catch {}
    }
    if (
      !force &&
      !authenticProjection &&
      actual !== view.meta.mirror_digest &&
      actual !== view.meta.digest &&
      actual !== previous?.guard
    ) {
      this.owners.set(id, {
        meta: view.meta,
        view: current
          ? clone({ chat: current, config: currentConfig })
          : view.value,
        guard: actual,
      });
      this.conflicts.set(
        id,
        'Saved conversation differs from the runtime checkpoint. Review both before restoring.',
      );
      this.onAttention(id);
      this.onChange();
      return false;
    }
    this.projecting = true;
    try {
      let chat = current;
      if (!chat) {
        chat = clone(view.value.chat);
        this.store.state.chats.unshift(chat);
      } else {
        for (const field of FIELDS) delete chat[field];
        Object.assign(chat, clone(owned(view.value.chat)));
      }
      if (!chatMode(view.value.config)) {
        this.store.state.taskWorkspaces ||= {};
        this.store.state.taskWorkspaces[chat.taskRecord.id] = clone(
          view.value.config,
        );
      }
      chat.runtimeExecution = {
        epoch: view.meta.epoch,
        revision: view.meta.revision,
        digest: view.meta.digest,
        proof: view.proof,
      };
      if(typeof this.store.saveConversation==='function')this.store.saveConversation(chat,chatMode(view.value.config)?undefined:this.store.state.taskWorkspaces[chat.taskRecord.id]);
      else this.store.save();
      this.owners.set(id, {
        meta: view.meta,
        view: clone(view.value),
        guard: fingerprint(chat, view.value.config),
      });
      this.conflicts.delete(id);
    } finally {
      this.projecting = false;
    }
    await this.client.call('executionMirrorAck', this.receipt(view));
    this.onChange();
    return true;
  }
  // 2. Startup recovers only compatible projections; conflicts remain owned/blocked.
  async recover() {
    for (const row of await this.records())
      if (row.owner === 'runtime') {
        try {
          const view = await this.client.executionView(row.chat_id);
          if (await this.project(view)) {
            await this.client.call('executionRelease', this.receipt(view));
            this.owners.delete(row.chat_id);
            this.onRecovered({
              chatId: row.chat_id,
              revision: view.meta.revision,
            });
          }
        } catch {
          const current = this.store.state.chats.find(
              (c) => c.id === row.chat_id,
            ),
            config =
              current &&
              this.store.state.taskWorkspaces?.[current.taskRecord?.id];
          this.owners.set(row.chat_id, {
            meta: row,
            view: current ? clone({ chat: current, config }) : null,
            guard: current ? fingerprint(current, config) : null,
          });
          this.conflicts.set(
            row.chat_id,
            'Protected runtime checkpoint is unavailable. Restore its key or repair storage before continuing.',
          );
          this.onAttention(row.chat_id);
        }
      }
    this.onChange();
    return this.summary();
  }
  // 3. Explicit conflict restore preserves a protected backup and rechecks identity.
  async restore(chatId, expectedDigest) {
    if (this.entries.has(chatId))
      throw Error('Stop execution before reviewing a checkpoint');
    const current = this.store.state.chats.find((c) => c.id === chatId),
      config = this.configFor(current, this.owners.get(chatId)?.view?.config);
    if ((current ? fingerprint(current, config) : null) !== expectedDigest)
      throw Error('Conversation changed during recovery review');
    const view = await this.client.executionView(chatId);
    let backup = null;
    if (current) {
      const bytes = Buffer.from(JSON.stringify({ chat: current, config }));
      backup = await this.client.importAsset(
        {
          ownerId: 'execution-recovery',
          audienceId: 'local-owner',
          mime: 'application/json',
          sourceRef: 'recovery:' + chatId,
          bytes: bytes.length,
        },
        [bytes],
      );
    }
    await this.project(view, { force: true });
    await this.client.call('executionRelease', this.receipt(view));
    this.owners.delete(chatId);
    this.onRecovered({ chatId, revision: view.meta.revision });
    this.onChange();
    return { restored: true, backupAssetId: backup?.id || null };
  }
  async request(message, signal) {
    const entry = this.entries.get(message.chatId);
    if (
      !entry ||
      (entry.epoch && entry.epoch !== message.epoch) ||
      message.taskId !== entry.taskId
    )
      throw Error('Execution broker scope is stale');
    if (message.method === 'checkpointReady') {
      await this.pull(entry);
      return { ready: true };
    }
    if (
      ![
        'resolve',
        'projectCode',
        'projectChecks',
        'measure',
        'capabilityCall',
        'capabilityAck',
        'sessionOptions',
        'chatTool',
      ].includes(message.method)
    )
      throw Error('Unsupported execution broker request');
    const dispatch = () => this.host({
      chatId: message.chatId,
      taskId: entry.taskId,
      config: entry.config,
      method: message.method,
      args: message.args,
      signal: AbortSignal.any([signal, entry.signal]),
    });
    if (message.method !== 'chatTool' || !chatMode(entry.config) ||
        message.args?.name !== 'cap_image_generate') return dispatch();
    // The provider stream has ended and the runtime has persisted the tool
    // request. Only this broker call may lend its model to another workload.
    if (entry.waitingTool) throw Error('A model handoff is already pending');
    entry.waitingTool = message.args.callId;
    try {
      return await dispatch();
    } finally {
      delete entry.waitingTool;
    }
  }
  async handoffCheckpoint(chatId) {
    const entry = this.entries.get(chatId);
    if (!entry?.waitingTool) throw Error('Conversation is not waiting for generation');
    await this.pull(entry);
    const owner = this.owners.get(chatId);
    const chat = owner?.view?.chat;
    const last = chat?.messages.findLast(m => m.role === 'assistant');
    if (this.entries.get(chatId) !== entry || entry.signal.aborted ||
        this.conflicts.has(chatId) || !owner?.meta?.epoch ||
        owner.meta.epoch !== entry.epoch || chat.model !== entry.config.model ||
        chat.connectionId !== entry.config.connectionId || last?.status !== 'complete' ||
        !last.tool_calls?.some(c => c.id === entry.waitingTool && c.function.name === 'cap_image_generate') ||
        chat.messages.some(m => m.role === 'tool' && m.tool_call_id === entry.waitingTool))
      throw Error('Cannot verify the waiting tool checkpoint');
    return { epoch: owner.meta.epoch, revision: owner.meta.revision,
      digest: owner.meta.digest, callId: entry.waitingTool };
  }
  event(message) {
    const entry = this.entries.get(message.chatId);
    if (!entry || (entry.epoch && entry.epoch !== message.epoch)) return;
    entry.epoch ||= message.epoch;
    if (message.type === 'execution-delta') {
      const projected = this.owners.get(message.chatId);
      if (
        projected?.meta?.revision <= message.revision &&
        this.store.state.chats
          .find((c) => c.id === message.chatId)
          ?.messages.some((m) => m.id === message.data.id)
      )
        this.onDelta(message.data);
      return;
    }
    if (message.type === 'execution-progress') return this.onProgress(message);
    if (message.type === 'execution-admission-stale') {
      // UA-T04 4c-2 stage 1.5: a queued admission was dropped as stale before it
      // started. Settle the waiting run so it does not hang on a checkpoint that
      // will never exist.
      if (entry.queued && !entry.epoch)
        entry.stopped({ failure: 'Queued execution became stale; it was not started' });
      return;
    }
    if (message.type === 'execution-stopped') {
      entry.stopped(message);
      return;
    }
    if (message.type === 'execution-changed') {
      entry.dirty = true;
      this.pull(entry).catch((error) => {
        entry.failure = error;
        entry.cancel.abort(error);
      });
    }
  }
  async pull(entry) {
    if (entry.pulling) return entry.pulling;
    entry.pulling = (async () => {
      do {
        entry.dirty = false;
        const view = await this.client.executionView(entry.chatId);
        if (!(await this.project(view)))
          throw Error('Runtime projection needs conflict review');
      } while (entry.dirty);
    })();
    try {
      await entry.pulling;
    } finally {
      entry.pulling = null;
    }
  }
  async run(chatId, { signal, chatRequest = null }) {
    if (this.owns(chatId) || this.entries.has(chatId))
      throw Error(
        'Recover the runtime-owned checkpoint before starting another run',
      );
    const chat = this.store.state.chats.find((c) => c.id === chatId),
      config = chatRequest
        ? {
            mode: 'chat',
            ...chatRequest,
            connectionId: chat?.connectionId,
            model: chat?.model,
          }
        : this.store.state.taskWorkspaces?.[chat?.taskRecord?.id];
    if (!chat || !config)
      throw Error('Configure an approved coding task first');
    this.store.save();
    const value = clone({ chat, config }),
      cancel = new AbortController(),
      combined = AbortSignal.any([signal, cancel.signal]);
    // Item 18: YOLO is a policy flag over the same authorities, evaluated at
    // execution time. The bridge (main process) stamps the owner's current
    // flag onto the task execution config at admission; the worker applies
    // best-effort semantics to that run only. Chat-mode configs keep their
    // strict key whitelist — the flag rides only on coding (segmented) runs,
    // which is where best-effort semantics apply.
    if (chat.taskRecord && config.mode !== 'chat')
      value.config = {...value.config, yolo: !!this.store.state.yolo};
    const entry = {
      chatId,
      taskId: chat.taskRecord?.id || chat.id,
      config: clone(config),
      signal: combined,
      cancel,
      epoch: null,
      dirty: false,
      pulling: null,
      stopped: null,
      failure: null,
    };
    const done = new Promise((resolve) => {
      entry.stopped = resolve;
    });
    this.entries.set(chatId, entry);
    this.owners.set(chatId, {
      view: value,
      guard: fingerprint(chat, config),
      meta: null,
    });
    const onAbort = () => {
      const stopOnce = () => this.client.call('executionStop', { chatId, epoch: entry.epoch,
        cause: combined.reason?.name==='TimeoutError'||combined.reason?.code==='EXECUTION_TIMEOUT'?'deadline':'cancelled' });
      if (entry.epoch)
        stopOnce().catch(() => stopOnce().catch((stopError) => {
          // A stop the runtime never received must not pass silently: retry
          // once, then record the failure so the run outcome carries the
          // reason and the UI is alerted that the run may outlive cancellation.
          entry.failure = entry.failure || 'Stop request could not be delivered to the runtime: ' + String(stopError?.message || stopError).slice(0, 160);
          this.onAttention(chatId);
        }));
      else if (entry.queued) {
        // UA-T04 4c-2 stage 1.5: aborted while still queued for capacity —
        // cancel the waiting admission and settle the run; it never acquired
        // a checkpoint, so there is nothing to stop, only un-enqueue.
        this.client.call('executionAdmissionCancel', { chatId }).catch(() => {});
        entry.stopped({ failure: 'Execution cancelled before it started' });
      }
    };
    combined.addEventListener('abort', onAbort);
    const disconnected = () => {
      cancel.abort(
        Error('Runtime disconnected; checkpoint recovery is required'),
      );
      entry.stopped({
        failure: 'Runtime disconnected; restart to recover its checkpoint',
      });
    };
    this.client.child.once('exit', disconnected);
    try {
      const bytes = Buffer.from(JSON.stringify(value));
      if (bytes.length > MAX)
        throw Error('Execution checkpoint exceeds the migration limit');
      const asset = await this.client.importAsset(
        {
          ownerId: 'execution-input',
          audienceId: 'local-owner',
          mime: 'application/json',
          sourceRef: 'execution:' + chatId,
          bytes: bytes.length,
        },
        [bytes],
        { signal: combined },
      );
      const existing = (await this.records()).find((r) => r.chat_id === chatId);
      const meta = await this.client.call('executionStart', {
        assetId: asset.id,
        expectedRevision: existing?.revision || 0,
      });
      entry.epoch = meta.epoch;
      if (meta.queued) {
        entry.queued = true; // UA-T04 4c-2: waiting for capacity, not started yet
        // Alpha contract §4 (slice 1): push the queued state immediately —
        // without this the display would lag until the next state event.
        this.onChange();
      }
      if (combined.aborted) onAbort();
      const outcome = await done;
      if (entry.queued && !entry.epoch) {
        // UA-T04 4c-2 stage 1.5: the run was queued and settled (cancelled, or
        // dropped stale) before it ever acquired a session — there is no
        // checkpoint to view or release. The catch block cleans up ownership.
        throw Error(outcome.failure || 'Execution was cancelled before it started');
      }
      await entry.pulling;
      const view = await this.client.executionView(chatId);
      if (!(await this.project(view)))
        throw Error('Runtime checkpoint needs recovery review');
      await this.client.call('executionRelease', this.receipt(view));
      this.owners.delete(chatId);
      if (outcome.failure) throw Error(outcome.failure);
      if (entry.failure) throw entry.failure;
      return {
        chatId,
        runtimePid: this.controls.snapshot.processId,
        status: view.value.chat.taskRecord?.status || 'complete',
        result: outcome.result,
      };
    } catch (error) {
      try {
        const row = (await this.records()).find((r) => r.chat_id === chatId);
        if (!row || row.owner === 'host') this.owners.delete(chatId);
      } catch {}
      this.onAttention(chatId);
      throw error;
    } finally {
      combined.removeEventListener('abort', onAbort);
      this.client.child.removeListener('exit', disconnected);
      this.entries.delete(chatId);
      this.onChange();
    }
  }
}
module.exports = { ExecutionBridge };
