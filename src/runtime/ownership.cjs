'use strict';
// UA-T06 stage 1: consolidated ownership read-model. A READ-ONLY join of the
// existing ownership surfaces — canonical task projection (task_records),
// execution session ownership (execution_sessions), durable admission leases
// (admission_leases) and the in-process live execution registry attached by
// RuntimeExecutionService — so one view answers "who owns this task, in which
// lifecycle state, holding which leases, under which epoch". This layer never
// writes, never authorizes and never replaces a surface above; unknown
// liveness is reported as unknown, never guessed (mirrors reclaimDead
// semantics in leases.cjs).
const {isTerminal} = require('../tasks/lifecycle.cjs');
// Session statuses that mean a runtime owner is actively holding the checkpoint.
const LIVE_SESSION = new Set(['starting', 'running']);
const uuid = (id) => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);

class OwnershipReadModel {
  constructor({executions, leases}) {
    if (!executions || !leases)
      throw Error('Ownership read-model requires the execution repository and admission leases');
    Object.assign(this, {executions, leases});
    this.liveRuns = null;
  }
  // The live registry is the RuntimeExecutionService `active` Map
  // (chatId -> entry with meta.epoch); attaching it makes `live` meaningful.
  // A detached model reports live=null AND liveTracked=false (unknown, not
  // "not running").
  attachLiveRuns(map) {
    this.liveRuns = map;
  }
  detachLiveRuns() {
    this.liveRuns = null;
  }
  liveEpoch(chatId) {
    if (!this.liveRuns || !chatId) return null;
    const entry = this.liveRuns.get(chatId);
    if (!entry) return null;
    return {chatId, epoch: entry.meta?.epoch ?? entry.epoch ?? null, running: true};
  }
  sessions(taskId, chatId) {
    return this.executions.db
      .prepare(
        'SELECT chat_id,task_id,epoch,revision,status,owner,updated FROM execution_sessions WHERE task_id=? OR chat_id=? ORDER BY updated DESC,chat_id',
      )
      .all(taskId, chatId || '');
  }
  // Execution-path leases are owned by the chat id (see execution-service
  // acquire/release); other owners key their leases by task id.
  leasesFor(chatId, taskId) {
    const owner = chatId || taskId;
    return this.leases
      .status()
      .filter((lease) => lease.owner === owner)
      .map((lease) => ({
        leaseId: lease.lease_id,
        kind: lease.kind,
        resourceKey: lease.resource_key,
        epoch: lease.epoch,
        heartbeat: lease.heartbeat,
        acquired: lease.acquired,
      }));
  }
  sessionView(session) {
    if (!session) return null;
    return {
      chatId: session.chat_id,
      taskId: session.task_id,
      epoch: session.epoch,
      revision: session.revision,
      status: session.status,
      owner: session.owner,
      updated: session.updated,
    };
  }
  // UA-T06 stage 2: bounded read-back of recent run claims so a legitimately
  // claimed-but-not-yet-started task is not reported as ownerless. Older
  // claims fall out of the window and re-surface the gap — correct, because a
  // long-claimed task with no session IS an ownership gap.
  claimedTaskIds() {
    const ids = new Set();
    for (const row of this.executions.db
      .prepare(
        "SELECT detail FROM events WHERE kind='task.run_acquired' ORDER BY seq DESC LIMIT 500",
      )
      .all()) {
      try {
        const detail = JSON.parse(row.detail);
        if (detail && typeof detail.taskId === 'string') ids.add(detail.taskId);
      } catch {}
    }
    return ids;
  }
  // Consolidated ownership of one canonical task. Read-only diagnostics
  // (`issues`) surface ownership disagreements without enforcing anything.
  taskOwnership(taskId) {
    const row = this.executions.taskRow(taskId); // validates the identity
    if (!row) return null;
    const sessions = this.sessions(row.task_id, row.chat_id);
    const leases = this.leasesFor(row.chat_id, row.task_id);
    const live = this.liveEpoch(row.chat_id);
    const session = this.sessionView(sessions[0] || null);
    const epochs = new Set(sessions.map((s) => s.epoch));
    const issues = [];
    // 1. A held lease under an epoch this task has no session for is a crash
    // leftover or a foreign holder; reclaimDead remains the authority to act.
    if (sessions.length)
      for (const lease of leases)
        if (!epochs.has(lease.epoch))
          issues.push({
            code: 'lease-epoch-mismatch',
            leaseId: lease.leaseId,
            kind: lease.kind,
            resourceKey: lease.resourceKey,
            leaseEpoch: lease.epoch,
            sessionEpochs: [...epochs],
          });
    // 2. A live runtime session on a terminal task contradicts finality.
    if (isTerminal(row.status))
      for (const s of sessions)
        if (s.owner === 'runtime' && LIVE_SESSION.has(s.status))
          issues.push({
            code: 'terminal-task-live-session',
            chatId: s.chat_id,
            epoch: s.epoch,
            sessionStatus: s.status,
            taskStatus: row.status,
          });
    // 3. An active/recovering projection with no session at all has no owner
    // unless a run claim was recorded (acquireRun persists it before work).
    let runClaimed = false;
    if (['active', 'recovering'].includes(row.status) && !sessions.length) {
      runClaimed = this.claimedTaskIds().has(row.task_id);
      if (!runClaimed)
        issues.push({code: 'active-task-without-session', taskStatus: row.status});
    }
    return {
      taskId: row.task_id,
      originKind: row.origin_kind,
      originKey: row.origin_key,
      chatId: row.chat_id,
      projectId: row.project_id,
      revision: row.revision,
      status: row.status,
      waitReason: row.wait_reason,
      stepCursor: row.step_cursor,
      orphaned: !!row.orphaned,
      created: row.created,
      updated: row.updated,
      session,
      sessionCount: sessions.length,
      leases,
      live,
      liveTracked: this.liveRuns !== null,
      runClaimed,
      issues,
    };
  }
  // Ownership of a conversation session without requiring a task projection
  // (chat-mode runs may not admit a task); same join, no projection issues.
  conversation(chatId) {
    if (!uuid(chatId)) throw Error('Invalid execution conversation');
    const sessions = this.sessions(chatId, chatId);
    return {
      chatId,
      session: this.sessionView(sessions[0] || null),
      sessionCount: sessions.length,
      leases: this.leasesFor(chatId, chatId),
      live: this.liveEpoch(chatId),
      liveTracked: this.liveRuns !== null,
    };
  }
  // Bounded listing over the canonical task projection, cursor-paginated like
  // listTasks (100 per page).
  all({after = ''} = {}) {
    return this.executions.listTasks({after}).map((row) => this.taskOwnership(row.task_id));
  }
}

module.exports = {OwnershipReadModel};