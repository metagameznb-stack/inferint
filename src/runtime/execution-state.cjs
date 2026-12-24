'use strict';
const crypto = require('node:crypto');
const { hash, validateTask } = require('../tasks/service.cjs');
const { assertApproved } = require('../execution/policy.cjs');
const {
  assertVerification,
} = require('../execution/verification-integrity.cjs');
const { validateConfig } = require('../tasks/workspace.cjs');
const FIELDS = [
  'id',
  'connectionId',
  'model',
  'messages',
  'taskRecord',
  'projectId',
  'projectChecksRequired',
  'summary',
  'lastSystem',
  'lastExecutionMode',
  'lastCompression',
];
const chatMode = (config) => config?.mode === 'chat';
const taskId = (chat) => chat.taskRecord?.id || chat.id;
function validateChat(chat, config) {
  if(chat?.projectChecksRequired!==undefined&&typeof chat.projectChecksRequired!=='boolean')throw Error('Invalid project check policy marker');
  if (
    !chat ||
    !uuid(chat.id) ||
    typeof chat.connectionId !== 'string' ||
    typeof chat.model !== 'string' ||
    !Array.isArray(chat.messages)
  )
    throw Error('Invalid chat execution');
  if (chat.taskRecord) validateTask(chat.taskRecord);
  if (!chatMode(config)) return;
  if (
    Object.keys(config).some(
      (k) =>
        ![
          'mode',
          'text',
          'trackTask',
          'action',
          'connectionId',
          'model',
          'observationOnly',
          'spokenAnswer',
          'input',
          'sourceTools',
          'requestToken',
          'hostContinuation',
          'automation',
        ].includes(k),
    ) ||
    (config.hostContinuation !== undefined &&
      typeof config.hostContinuation !== 'boolean') ||
    (config.requestToken !== undefined &&
      (!uuid(config.requestToken) || config.action !== 'send')) ||
    (config.sourceTools !== undefined &&
      typeof config.sourceTools !== 'boolean') ||
    (config.spokenAnswer !== undefined && typeof config.spokenAnswer !== 'boolean') ||
    (config.observationOnly !== undefined &&
      typeof config.observationOnly !== 'boolean') ||
    typeof config.trackTask !== 'boolean' ||
    !['send', 'compact'].includes(config.action) ||
    typeof config.text !== 'string' ||
    config.text.length > 500000 ||
    (config.action === 'send' && !config.text.trim()) ||
    config.connectionId !== chat.connectionId ||
    config.model !== chat.model
  )
    throw Error('Invalid chat execution configuration');
  if(config.automation!==undefined){require('../automations/definition.cjs').runConfig(config.automation);if(config.trackTask||config.action!=='send'||config.input||config.observationOnly||config.spokenAnswer)throw Error('Scheduled reports require ordinary read-only chat');}
  if (config.input !== undefined) {
    if (config.action !== 'send' || config.observationOnly)
      throw Error('Invalid attachment execution mode');
    require('../chat/attachments.cjs').validateInput(config.input);
  }
}
const MAX = 8 * 1024 ** 2;
const META =
  'chat_id,task_id,epoch,revision,digest,owner,status,mirror_revision,mirror_digest,updated';
const clone = (value) => JSON.parse(JSON.stringify(value));
const owned = (chat) =>
  Object.fromEntries(
    FIELDS.filter((k) => chat[k] !== undefined).map((k) => [k, chat[k]]),
  );
const fingerprint = (chat, config) => hash({ chat: owned(chat), config });
const uuid = (id) => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
function bounded(value) {
  const text = JSON.stringify(value);
  if (Buffer.byteLength(text) > MAX)
    throw Error('Execution checkpoint exceeds 8 MiB; original data preserved');
  return text;
}

class ExecutionRepository {
  constructor(runtime) {
    this.runtime = runtime;
    this.db = runtime.db;
    this.views = new Map();
    this.db.exec(`CREATE TABLE IF NOT EXISTS execution_sessions (
      chat_id TEXT PRIMARY KEY, task_id TEXT NOT NULL, epoch TEXT NOT NULL, revision INTEGER NOT NULL,
      digest TEXT NOT NULL, body TEXT NOT NULL, owner TEXT NOT NULL, status TEXT NOT NULL,
      mirror_revision INTEGER NOT NULL, mirror_digest TEXT NOT NULL, updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS execution_archives (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS task_records (
        task_id TEXT PRIMARY KEY, origin_kind TEXT NOT NULL, origin_key TEXT NOT NULL UNIQUE,
        chat_id TEXT, project_id TEXT, revision INTEGER NOT NULL, status TEXT NOT NULL,
        wait_reason TEXT, step_cursor TEXT, orphaned INTEGER NOT NULL DEFAULT 0,
        body TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS task_records_chat ON task_records(chat_id);
      CREATE TABLE IF NOT EXISTS task_checkpoints (
        checkpoint_id TEXT PRIMARY KEY, task_id TEXT NOT NULL,
        task_revision INTEGER NOT NULL, plan_revision INTEGER,
        body TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS task_checkpoints_task ON task_checkpoints(task_id);`);
  }
  row(chatId) {
    if (!uuid(chatId)) throw Error('Invalid execution conversation');
    return (
      this.db
        .prepare('SELECT ' + META + ' FROM execution_sessions WHERE chat_id=?')
        .get(chatId) || null
    );
  }
  meta(row) {
    if (!row) return null;
    const { body, ...safe } = row;
    return safe;
  }
  list(input) {
    const after = input?.after || '';
    if (after && !uuid(after)) throw Error('Invalid execution cursor');
    return this.db
      .prepare(
        'SELECT ' +
          META +
          ' FROM execution_sessions WHERE chat_id>? ORDER BY chat_id LIMIT 100',
      )
      .all(after);
  }
  aad(row) {
    return ['execution', row.chat_id, row.epoch, row.revision, row.digest].join(
      ':',
    );
  }
  read(chatId) {
    if (!uuid(chatId)) throw Error('Invalid execution conversation');
    const row = this.db
      .prepare('SELECT * FROM execution_sessions WHERE chat_id=?')
      .get(chatId);
    if (!row) throw Error('Runtime checkpoint not found');
    const value = this.runtime.queue.open(row.body, this.aad(row));
    if (
      value.chat.id !== row.chat_id ||
      taskId(value.chat) !== row.task_id ||
      fingerprint(value.chat, value.config) !== row.digest
    )
      throw Error('Execution checkpoint identity changed');
    return { row, value };
  }
  archive(value) {
    const id = crypto.randomUUID();
    bounded(value);
    this.db
      .prepare('INSERT INTO execution_archives VALUES (?,?,?,?)')
      .run(
        id,
        value.chat.id,
        this.runtime.queue.seal(value, 'execution-archive:' + id),
        Date.now(),
      );
    return id;
  }
  // 1. Protected execution acquisition is the final gate before model/tool work.
  acquire({ chat, config, expectedRevision }) {
    this.runtime.queue.assertRecovery(chat?.id);
    this.runtime.queue.requireKey();
    bounded({ chat, config });
    validateChat(chat, config);
    if (
      chatMode(config) &&
      config.requestToken &&
      chat.messages.some((m) => m.id === config.requestToken)
    )
      throw Error(
        'This spoken request is already recorded; review its saved reply instead of replaying it',
      );
    if (!chatMode(config)) {
      validateTask(chat.taskRecord);
      validateConfig(config, {
        dataRoot: require('node:path').dirname(this.runtime.root),
      });
      assertApproved(config);
      assertVerification(config);
    }
    if (
      !chatMode(config) &&
      (!uuid(chat.id) ||
        !uuid(chat.taskRecord.id) ||
        config.chatId !== chat.id ||
        !['planned', 'needs_review'].includes(chat.taskRecord.status) ||
        chat.taskRecord.pending)
    )
      throw Error(
        'Review the task and its approved workspace before runtime execution',
      );
    return this.runtime.transaction(() => {
      const previous = this.row(chat.id);
      if (
        previous?.owner === 'runtime' ||
        (previous?.revision ?? 0) !== expectedRevision
      )
        throw Error(
          'Execution ownership changed; recover or refresh the checkpoint',
        );
      if (previous) {
        const old = this.read(chat.id).value,
          prior = old.chat.taskRecord;
        if (prior && chat.taskRecord && prior.id === chat.taskRecord.id) {
          for (const field of ['rounds', 'actions', 'recoveries'])
            if (chat.taskRecord.usage[field] < prior.usage[field])
              throw Error('A stale checkpoint cannot reset task budgets');
          if (chat.taskRecord.progress.generation < prior.progress.generation)
            throw Error('A stale checkpoint cannot reset task progress');
          if (prior.pending && !chat.taskRecord.pending) {
            try {
              const run =
                new (require('../execution/run-journal.cjs').RunJournal)(
                  require('node:path').dirname(this.runtime.root),
                ).read(prior.executionRunId);
              const begun = run.events.find(
                (event) =>
                  event.type === 'operation_started' &&
                  event.detail?.callId === prior.pending.callId,
              );
              const settled = run.events.find(
                (event) =>
                  event.type === 'operation_settled' &&
                  event.detail?.operationId === begun?.detail?.id,
              );
              if (
                run.taskId !== prior.id ||
                run.chatId !== chat.id ||
                run.pending ||
                !begun ||
                settled?.detail?.source !== 'user'
              )
                throw Error();
            } catch {
              throw Error(
                'Reconcile the previous runtime tool outcome before continuing',
              );
            }
          }
        }
        this.archive(old);
      }
      const value = clone({ chat, config });
      delete value.chat.runtimeExecution;
      const row = {
        chat_id: chat.id,
        task_id: taskId(chat),
        epoch: crypto.randomUUID(),
        revision: 1,
        digest: fingerprint(chat, config),
        owner: 'runtime',
        status: 'starting',
        mirror_revision: 1,
        mirror_digest: fingerprint(chat, config),
        updated: Date.now(),
      };
      this.db
        .prepare(
          'INSERT OR REPLACE INTO execution_sessions(chat_id,task_id,epoch,revision,digest,body,owner,status,mirror_revision,mirror_digest,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        )
        .run(
          row.chat_id,
          row.task_id,
          row.epoch,
          row.revision,
          row.digest,
          this.runtime.queue.seal(value, this.aad(row)),
          row.owner,
          row.status,
          row.mirror_revision,
          row.mirror_digest,
          row.updated,
        );
      this.runtime.event(null, 'execution.acquired', {
        chatId: chat.id,
        epoch: row.epoch,
      });
      return this.meta(row);
    });
  }
  // 2. Epoch and revision checks prevent stale host state overwriting a newer turn.
  write(chatId, epoch, expectedRevision, value, status) {
    bounded(value);
    validateChat(value.chat, value.config);
    if (!chatMode(value.config)) validateTask(value.chat.taskRecord);
    return this.runtime.transaction(() => {
      const row = this.row(chatId);
      if (
        !row ||
        row.owner !== 'runtime' ||
        row.epoch !== epoch ||
        row.revision !== expectedRevision ||
        value.chat.id !== chatId ||
        taskId(value.chat) !== row.task_id
      )
        throw Error('Execution writer is stale');
      const previous = this.read(chatId).value;
      if (hash(previous.config) !== hash(value.config))
        throw Error('Execution configuration is immutable');
      const next = {
        ...row,
        revision: row.revision + 1,
        digest: fingerprint(value.chat, value.config),
        status,
        updated: Date.now(),
      };
      this.db
        .prepare(
          'UPDATE execution_sessions SET revision=?,digest=?,body=?,status=?,updated=? WHERE chat_id=?',
        )
        .run(
          next.revision,
          next.digest,
          this.runtime.queue.seal(value, this.aad(next)),
          next.status,
          next.updated,
          chatId,
        );
      this.runtime.inputs?.acknowledge(chatId,epoch,value.chat.messages);
      return this.meta(next);
    });
  }
  // 3. Convert interrupted runtime ownership to reviewable state, never replay it.
  recover() {
    const results = [];
    for (const row of this.db
      .prepare(
        'SELECT ' + META + " FROM execution_sessions WHERE owner='runtime'",
      )
      .all()) {
      if (!this.runtime.queue.key) {
        results.push({
          ...this.meta(row),
          recoveryError: 'Protected checkpoint key is unavailable',
        });
        continue;
      }
      const { value } = this.read(row.chat_id);
      for (const message of value.chat.messages)
        if (message.status === 'writing') {
          message.status = 'interrupted';
          message.error = 'Runtime execution was interrupted';
        }
      const task = value.chat.taskRecord;
      if (
        task &&
        (!chatMode(value.config) || value.config.trackTask) &&
        ['active', 'recovering', 'planned'].includes(task.status)
      ) {
        task.status = 'interrupted';
        task.reason = task.pending
          ? 'Runtime restarted with an unresolved operation. Reconcile its outcome before continuing.'
          : 'Runtime execution was interrupted. Review the checkpoint before resuming.';
      }
      results.push(
        this.write(row.chat_id, row.epoch, row.revision, value, 'interrupted'),
      );
      // UA-T02 stage 2c: reconcile the canonical projection with the previous
      // owner's epoch. Active/recovering work becomes interrupted; queued
      // (planned) work stays runnable; typed wait states survive untouched for
      // T03 effect-class reconciliation. Terminal rows are never touched.
      if (row.task_id) {
        const projection = this.taskRow(row.task_id);
        if (projection && ['active', 'recovering'].includes(projection.status)) {
          try {
            this.transitionTask(row.task_id, {
              expectedRevision: projection.revision,
              status: 'interrupted',
            });
          } catch (e) {
            results.push({
              ...this.meta(row),
              recoveryError:
                'Projection reconciliation failed: ' + e.message,
            });
          }
        }
      }
    }
    return results;
  }
  signature(meta) {
    this.runtime.queue.requireKey();
    return crypto
      .createHmac('sha256', this.runtime.queue.key)
      .update(
        JSON.stringify([meta.chat_id, meta.epoch, meta.revision, meta.digest]),
      )
      .digest('hex');
  }
  verify(input) {
    if (
      !input ||
      !uuid(input.chatId) ||
      !uuid(input.epoch) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 1 ||
      typeof input.digest !== 'string' ||
      !/^[a-f0-9]{64}$/.test(input.digest)
    )
      throw Error('Invalid checkpoint receipt');
    const expected = this.signature({
      chat_id: input.chatId,
      epoch: input.epoch,
      revision: input.revision,
      digest: input.digest,
    });
    if (
      typeof input.proof !== 'string' ||
      !/^[a-f0-9]{64}$/.test(input.proof) ||
      !crypto.timingSafeEqual(Buffer.from(input.proof), Buffer.from(expected))
    )
      throw Error('Projection receipt does not match a runtime checkpoint');
  }
  openView(chatId) {
    for (const [id, view] of this.views)
      if (view.expires < Date.now()) this.views.delete(id);
    if (this.views.size >= 4)
      throw Error('Runtime checkpoint transfer is busy');
    const { row, value } = this.read(chatId),
      bytes = Buffer.from(bounded(value)),
      ticket = crypto.randomUUID(),
      meta = this.meta(row);
    this.views.set(ticket, { bytes, expires: Date.now() + 15000 });
    return { ticket, bytes: bytes.length, meta, proof: this.signature(meta) };
  }
  chunk({ ticket, offset }) {
    const view = this.views.get(ticket);
    if (
      !view ||
      view.expires < Date.now() ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset >= view.bytes.length
    )
      throw Error('Checkpoint transfer expired or invalid');
    return {
      data: view.bytes.subarray(offset, offset + 32768).toString('base64'),
    };
  }
  closeView(ticket) {
    this.views.delete(ticket);
    return { closed: true };
  }
  mirrorAck(input) {
    this.verify(input);
    return this.runtime.transaction(() => {
      const row = this.row(input.chatId);
      if (!row || row.epoch !== input.epoch || row.revision < input.revision)
        throw Error('Checkpoint changed during projection');
      if (row.mirror_revision <= input.revision)
        this.db
          .prepare(
            'UPDATE execution_sessions SET mirror_revision=?,mirror_digest=? WHERE chat_id=?',
          )
          .run(input.revision, input.digest, input.chatId);
      return this.meta(this.row(input.chatId));
    });
  }
  validProjection(input) {
    this.verify(input);
    const row = this.row(input.chatId);
    if (!row || row.epoch !== input.epoch || row.revision < input.revision)
      throw Error('Projection belongs to another execution');
    return { valid: true };
  }
  release(input) {
    this.verify(input);
    return this.runtime.transaction(() => {
      const row = this.row(input.chatId);
      if (
        !row ||
        row.epoch !== input.epoch ||
        row.revision !== input.revision ||
        row.digest !== input.digest ||
        row.mirror_revision !== row.revision ||
        row.mirror_digest !== row.digest ||
        ['starting', 'running'].includes(row.status)
      )
        throw Error(
          'Runtime ownership cannot be handed off before the final durable projection',
        );
      this.db
        .prepare("UPDATE execution_sessions SET owner='host' WHERE chat_id=?")
        .run(input.chatId);
      this.runtime.event(null, 'execution.released', {
        chatId: input.chatId,
        epoch: input.epoch,
      });
      return this.meta(this.row(input.chatId));
    });
  }
  // 4. Canonical durable task identity (UA-T01). One row per task; runs remain
  // execution_sessions epochs. Origin keys are unique so a conversation or an
  // automation slot admits exactly one task; every mutation is an
  // optimistic-revision CAS and bodies stay sealed like other protected records.
  taskAad(row) {
    return ['task', row.task_id, row.revision].join(':');
  }
  taskRow(taskId) {
    if (!uuid(taskId)) throw Error('Invalid task identity');
    return (
      this.db
        .prepare('SELECT * FROM task_records WHERE task_id=?')
        .get(taskId) || null
    );
  }
  taskMeta(row) {
    if (!row) return null;
    const { body, ...safe } = row;
    return safe;
  }
  readTask(taskId) {
    const row = this.taskRow(taskId);
    if (!row) throw Error('Task not found');
    const value = this.runtime.queue.open(row.body, this.taskAad(row));
    if (value.taskId !== row.task_id) throw Error('Task identity changed');
    return { row, value };
  }
  listTasks(input) {
    const after = input?.after || '';
    if (after && !uuid(after)) throw Error('Invalid task cursor');
    const chatId = input?.chatId ?? null;
    if (chatId !== null && !uuid(chatId))
      throw Error('Invalid task conversation');
    return this.db
      .prepare(
        'SELECT task_id,origin_kind,origin_key,chat_id,project_id,revision,status,wait_reason,step_cursor,orphaned,created,updated FROM task_records WHERE task_id>?' +
          (chatId === null ? '' : ' AND chat_id=?') +
          ' ORDER BY task_id LIMIT 100',
      )
      .all(...(chatId === null ? [after] : [after, chatId]));
  }
  admitTask({
    taskId,
    originKind,
    originKey,
    chatId = null,
    projectId = null,
    task,
    now = Date.now(),
  }) {
    if (!uuid(taskId)) throw Error('Invalid task identity');
    if (!['chat', 'automation', 'project', 'cowork'].includes(originKind))
      throw Error('Invalid task origin');
    if (
      typeof originKey !== 'string' ||
      !originKey.trim() ||
      originKey.length > 400
    )
      throw Error('Invalid task origin key');
    if (chatId !== null && !uuid(chatId))
      throw Error('Invalid task conversation link');
    validateTask(task);
    if (task.id !== taskId) throw Error('Task identity mismatch');
    bounded({ taskId, task });
    this.runtime.queue.requireKey();
    return this.runtime.transaction(() =>
      this.admitTaskCore({ taskId, originKind, originKey, chatId, projectId, task, now }),
    );
  }
  // UA-A01: non-transactional admission core. Callers that already hold the
  // runtime transaction (the automation claim) compose it atomically with
  // their own records; nested BEGIN is illegal. Same rules as admitTask.
  admitTaskCore({
    taskId,
    originKind,
    originKey,
    chatId = null,
    projectId = null,
    task,
    now = Date.now(),
  }) {
    const existing = this.db
      .prepare('SELECT task_id FROM task_records WHERE origin_key=?')
      .get(originKey);
    if (existing)
      throw Error(
        'Task origin already admitted; reuse existing task ' + existing.task_id,
      );
    const row = {
      task_id: taskId,
      origin_kind: originKind,
      origin_key: originKey,
      chat_id: chatId,
      project_id: projectId,
      revision: 1,
      status: task.status || 'planned',
      wait_reason: null,
      step_cursor: null,
      orphaned: 0,
      body: this.runtime.queue.seal({ taskId, task }, [
        'task',
        taskId,
        1,
      ].join(':')),
      created: now,
      updated: now,
    };
    this.db
      .prepare(
        'INSERT INTO task_records(task_id,origin_kind,origin_key,chat_id,project_id,revision,status,wait_reason,step_cursor,orphaned,body,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run(
        row.task_id,
        row.origin_kind,
        row.origin_key,
        row.chat_id,
        row.project_id,
        row.revision,
        row.status,
        row.wait_reason,
        row.step_cursor,
        row.orphaned,
        row.body,
        row.created,
        row.updated,
      );
    this.runtime.event(null, 'task.admitted', { taskId, originKind });
    return this.taskMeta(row);
  }
  // UA-A01: bounded lookup of the canonical task by its unique origin key —
  // the fire -> task association used to settle automation runs.
  taskByOrigin(originKey) {
    if (
      typeof originKey !== 'string' ||
      !originKey.trim() ||
      originKey.length > 400
    )
      throw Error('Invalid task origin key');
    const row = this.db
      .prepare('SELECT task_id FROM task_records WHERE origin_key=?')
      .get(originKey);
    return row ? this.taskRow(row.task_id) : null;
  }
  liveOwners(row) {
    return this.db
      .prepare(
        "SELECT chat_id,task_id,epoch,revision,status,owner,updated FROM execution_sessions WHERE (task_id=? OR chat_id=?) AND owner='runtime' AND status IN ('starting','running')",
      )
      .all(row.task_id, row.chat_id || '');
  }
  // UA-T06 stage 2: commit core shared by transitionTask and acquireRun.
  // Operates on a row already read inside the caller's transaction (nested
  // BEGIN is illegal); same CAS + lifecycle + sealed re-body rules, emits
  // task.transitioned. Returns the fresh task meta.
  commitTransition(row, input = {}) {
    const {
      status,
      waitReason,
      stepCursor,
      task,
      wake,
      now = Date.now(),
    } = input;
    const lifecycle = require('../tasks/lifecycle.cjs');
    if (status !== undefined) lifecycle.assertStatus(status);
    if (task !== undefined && task !== null) validateTask(task);
    const next = {
      ...row,
      revision: row.revision + 1,
      status: status ?? row.status,
      wait_reason: waitReason === undefined ? row.wait_reason : waitReason,
      step_cursor: stepCursor === undefined ? row.step_cursor : stepCursor,
      updated: now,
    };
    if (
      ['complete', 'cancelled'].includes(row.status) &&
      !['complete', 'cancelled'].includes(next.status)
    )
      throw Error('Terminal tasks cannot resume accidentally');
    if (status !== undefined)
      lifecycle.assertTransition(row.status, status, {wake});
    if (next.status === 'blocked')
      lifecycle.assertWaitReason(next.wait_reason);
    const current = this.readTask(row.task_id).value;
    if (task !== undefined && task !== null) {
      if (task.id !== row.task_id) throw Error('Task identity mismatch');
      validateTask(task);
    }
    // Keep the sealed record consistent with the projection column: a status
    // transition that does not carry a full task update still reflects the
    // new status inside the body, so durable readers never see a stale status.
    const bodyTask = task ?? current.task;
    const sealed =
      status !== undefined && bodyTask.status !== next.status
        ? { ...bodyTask, status: next.status }
        : bodyTask;
    next.body = this.runtime.queue.seal(
      { taskId: row.task_id, task: sealed },
      this.taskAad(next),
    );
    const result = this.db
      .prepare(
        'UPDATE task_records SET revision=?,status=?,wait_reason=?,step_cursor=?,orphaned=?,body=?,updated=? WHERE task_id=? AND revision=?',
      )
      .run(
        next.revision,
        next.status,
        next.wait_reason,
        next.step_cursor,
        next.orphaned,
        next.body,
        next.updated,
        row.task_id,
        row.revision,
      );
    if (!result.changes)
      throw Error('Task revision conflict; refresh the projection first');
    this.runtime.event(null, 'task.transitioned', {
      taskId: row.task_id,
      from: row.status,
      to: next.status,
      revision: next.revision,
    });
    // UA-A02 stage 4: a task that really reached the terminal 'complete' state
    // is reported to the event registry by the task-lifecycle producer. The
    // registry's record() opens its own transaction, so the observation is
    // deferred until this transition's transaction commits (nested BEGIN is
    // illegal). Payload is data, never authorization; the host decides what
    // fires. Inert when no producers are attached (eventProducers undefined).
    if (next.status === 'complete' && row.status !== 'complete') {
      const completedTaskId = row.task_id;
      const completedObjective =
        current && current.task && current.task.objective != null
          ? current.task.objective
          : null;
      const completedAt = next.updated;
      const completedRevision = next.revision;
      this.runtime.afterCommit(() => {
        this.runtime.eventProducers?.taskCompletion?.observe(
          { id: completedTaskId, objective: completedObjective },
          { time: completedAt, revision: completedRevision },
        );
      });
    }
    return this.taskMeta(next);
  }
  transitionTask(taskId, input = {}) {
    const { expectedRevision, ownerEpoch } = input;
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
      throw Error('Invalid task revision');
    const lifecycle = require('../tasks/lifecycle.cjs');
    if (input.status !== undefined) lifecycle.assertStatus(input.status);
    if (input.task !== undefined && input.task !== null) validateTask(input.task);
    this.runtime.queue.requireKey();
    return this.runtime.transaction(() => {
      const row = this.taskRow(taskId);
      if (!row) throw Error('Task not found');
      if (row.revision !== expectedRevision)
        throw Error('Task revision conflict; refresh the projection first');
      // UA-T06 stage 2: optional ownership binding. When a live run owns the
      // task, a bound transition must carry its epoch; a stale-epoch writer
      // conflicts instead of clobbering. Omitted binding keeps legacy
      // semantics so restart reconciliation (stage 3) can still settle.
      if (ownerEpoch !== undefined) {
        const live = this.liveOwners(row);
        if (live.length && !live.some((s) => s.epoch === ownerEpoch))
          throw Error(
            'Task ownership changed; the live run owns epoch ' + live[0].epoch,
          );
      }
      return this.commitTransition(row, input);
    });
  }
  // UA-T06 stage 2: unattended ownership acquisition. One fire, one claim:
  // CAS-guarded, lifecycle-authorized wake out of waiting states, live-owner
  // conflict naming the owning epoch (duplicate ticks on the same origin key
  // land here and are refused while the first run is live), and a durable
  // task.run_acquired record persisted before any work starts. Composes the
  // existing authorities; creates no session itself — the fire then starts
  // work through the existing executionStart path with its own sole-owner
  // and revision rules.
  acquireRun(taskId, input = {}) {
    const { expectedRevision, wake, actor, now = Date.now() } = input;
    if (!uuid(taskId)) throw Error('Invalid task identity');
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
      throw Error('Invalid task revision');
    if (typeof actor !== 'string' || !actor.trim() || actor.length > 200)
      throw Error('Invalid run owner actor');
    this.runtime.queue.requireKey();
    return this.runtime.transaction(() => this.acquireRunCore(taskId, input));
  }
  // UA-A01: non-transactional acquisition core (same contract as acquireRun)
  // so the automation claim can compose it atomically with the fire record.
  acquireRunCore(taskId, input = {}) {
    const { expectedRevision, wake, actor, now = Date.now() } = input;
    const row = this.taskRow(taskId);
    if (!row) throw Error('Task not found');
    if (row.revision !== expectedRevision)
      throw Error('Task revision conflict; refresh the projection first');
    const live = this.liveOwners(row);
    if (live.length)
      throw Error(
        'Task already has a live runtime owner; epoch ' +
          live[0].epoch +
          ' must be reconciled before a new run',
      );
    if (['complete', 'cancelled'].includes(row.status))
      throw Error('Terminal tasks cannot resume accidentally');
    let current = row;
    if (['blocked', 'paused'].includes(row.status)) {
      const lifecycle = require('../tasks/lifecycle.cjs');
      lifecycle.assertTransition(row.status, 'planned', { wake });
      current = this.commitTransition(row, { status: 'planned', wake, now });
    }
    if (current.status !== 'planned')
      throw Error('Task is not startable from ' + current.status);
    const started = this.commitTransition(current, {
      status: 'active',
      now,
    });
    this.runtime.event(null, 'task.run_acquired', {
      taskId,
      actor,
      revision: started.revision,
    });
    return this.taskMeta(started);
  }
  // UA-T06 stage 3: startup settlement of claimed-but-unstarted runs. A run
  // claimed by acquireRun whose process died before executionStart leaves the
  // projection active with a claim and NO session row; recover() only iterates
  // session rows, so nothing settles it. Settle exactly those through the
  // existing commit core; tasks with any session belong to the recover()/run
  // path and are skipped, not second-guessed. Requires the protected key
  // (sealed re-body); keyless callers are guarded by the store wrapper.
  reconcileClaims({ now = Date.now() } = {}) {
    const claimed = new Set();
    for (const row of this.db
      .prepare(
        "SELECT detail FROM events WHERE kind='task.run_acquired' ORDER BY seq DESC LIMIT 500",
      )
      .all()) {
      try {
        const detail = JSON.parse(row.detail);
        if (detail && typeof detail.taskId === 'string')
          claimed.add(detail.taskId);
      } catch {}
    }
    if (!claimed.size) return { settled: [] };
    this.runtime.queue.requireKey();
    return this.runtime.transaction(() => {
      const settled = [];
      for (const taskId of claimed) {
        try {
          const row = this.taskRow(taskId);
          if (!row || !['active', 'recovering'].includes(row.status)) continue;
          const session = this.db
            .prepare(
              'SELECT chat_id FROM execution_sessions WHERE task_id=? OR chat_id=? LIMIT 1',
            )
            .get(row.task_id, row.chat_id || '');
          if (session) continue;
          const meta = this.commitTransition(row, {
            status: 'interrupted',
            now,
          });
          settled.push({ taskId, revision: meta.revision });
        } catch (e) {
          settled.push({ taskId, error: String(e.message).slice(0, 200) });
        }
      }
      this.runtime.event(null, 'runtime.claims_reconciled', {
        settled: settled.length,
      });
      return { settled };
    });
  }
  cancelTask(taskId, { expectedRevision, reason, now = Date.now() }) {
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 2000)
      throw Error('Invalid cancellation reason');
    return this.transitionTask(taskId, {
      expectedRevision,
      status: 'cancelled',
      waitReason: reason.trim(),
      now,
    });
  }
  // Conversation removal must never silently delete active work: rows survive,
  // keep their origin provenance and are flagged orphaned for review.
  detachConversation(chatId, now = Date.now()) {
    if (!uuid(chatId)) throw Error('Invalid task conversation');
    return this.runtime.transaction(() => {
      const result = this.db
        .prepare(
          'UPDATE task_records SET orphaned=1,updated=? WHERE chat_id=? AND orphaned=0',
        )
        .run(now, chatId);
      if (result.changes)
        this.runtime.event(null, 'task.conversation_detached', {
          chatId,
          count: result.changes,
        });
      return { detached: result.changes };
    });
  }
  // UA-T02 stage 2b: lifecycle checkpoints. A checkpoint records the resumable
  // state at an exact task revision and is committed BEFORE any lease handoff
  // releases the work (T04 owns lease mechanics; this is its required seam).
  // Bodies stay sealed like every other protected record.
  static CHECKPOINT_LIMITS = Object.freeze({
    completedSteps: 1000,
    artifactHashes: 200,
    pendingOperations: 100,
    contextReferences: 100,
  });
  checkpointMeta(row) {
    if (!row) return null;
    const { body, ...safe } = row;
    return safe;
  }
  commitCheckpoint(taskId, input = {}) {
    const {
      expectedRevision,
      planRevision = null,
      completedSteps = [],
      artifactHashes = [],
      pendingOperations = [],
      contextReferences = [],
      budgetRemaining = null,
      nextStep = null,
      now = Date.now(),
    } = input;
    if (!uuid(taskId)) throw Error('Invalid task identity');
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
      throw Error('Invalid task revision');
    if (planRevision !== null && (!Number.isSafeInteger(planRevision) || planRevision < 0))
      throw Error('Invalid plan revision');
    const limits = ExecutionRepository.CHECKPOINT_LIMITS;
    const strings = (value, limit, label) => {
      if (!Array.isArray(value) || value.length > limit)
        throw Error('Invalid ' + label);
      for (const item of value)
        if (typeof item !== 'string' || !item.trim() || item.length > 400)
          throw Error('Invalid ' + label);
      return value;
    };
    strings(completedSteps, limits.completedSteps, 'completed steps');
    const hashes = strings(artifactHashes, limits.artifactHashes, 'artifact hashes');
    for (const hash of hashes)
      if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('Invalid artifact hash');
    strings(pendingOperations, limits.pendingOperations, 'pending operation references');
    strings(contextReferences, limits.contextReferences, 'context reconstruction references');
    if (nextStep !== null && (typeof nextStep !== 'string' || nextStep.length > 400))
      throw Error('Invalid next eligible step');
    if (
      budgetRemaining !== null &&
      (typeof budgetRemaining !== 'object' || Array.isArray(budgetRemaining))
    )
      throw Error('Invalid remaining budget');
    bounded({ taskId, completedSteps, artifactHashes, pendingOperations, contextReferences });
    this.runtime.queue.requireKey();
    const checkpointId = crypto.randomUUID();
    return this.runtime.transaction(() => {
      const row = this.taskRow(taskId);
      if (!row) throw Error('Task not found');
      if (row.revision !== expectedRevision)
        throw Error('Task revision conflict; checkpoint the current revision before handoff');
      const body = this.runtime.queue.seal(
        {
          taskId,
          completedSteps,
          artifactHashes,
          pendingOperations,
          contextReferences,
          budgetRemaining,
          nextStep,
        },
        ['checkpoint', taskId, checkpointId].join(':'),
      );
      this.db
        .prepare(
          'INSERT INTO task_checkpoints(checkpoint_id,task_id,task_revision,plan_revision,body,created) VALUES (?,?,?,?,?,?)',
        )
        .run(checkpointId, taskId, expectedRevision, planRevision, body, now);
      this.runtime.event(null, 'task.checkpointed', {
        taskId,
        checkpointId,
        revision: expectedRevision,
      });
      return this.checkpointMeta({
        checkpoint_id: checkpointId,
        task_id: taskId,
        task_revision: expectedRevision,
        plan_revision: planRevision,
        created: now,
      });
    });
  }
  checkpoints(taskId) {
    if (!uuid(taskId)) throw Error('Invalid task identity');
    return this.db
      .prepare(
        'SELECT checkpoint_id,task_id,task_revision,plan_revision,created FROM task_checkpoints WHERE task_id=? ORDER BY created,checkpoint_id',
      )
      .all(taskId)
      .map(row => this.checkpointMeta(row));
  }
  readCheckpoint(checkpointId) {
    if (!uuid(checkpointId)) throw Error('Invalid checkpoint identity');
    const row = this.db
      .prepare('SELECT * FROM task_checkpoints WHERE checkpoint_id=?')
      .get(checkpointId);
    if (!row) throw Error('Checkpoint not found');
    const value = this.runtime.queue.open(
      row.body,
      ['checkpoint', row.task_id, row.checkpoint_id].join(':'),
    );
    if (value.taskId !== row.task_id) throw Error('Checkpoint identity changed');
    return { ...this.checkpointMeta(row), value };
  }
}
module.exports = {
  ExecutionRepository,
  owned,
  fingerprint,
  FIELDS,
  MAX,
  chatMode,
};
