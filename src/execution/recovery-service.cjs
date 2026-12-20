'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  { atomic } = require('../core.cjs'),
  { fromRecoveryReport } = require('../control/cards.cjs');
const valid = (v) => typeof v === 'string' && /^[a-f0-9-]{36}$/.test(v);
// 1. Recovery summaries are presentation metadata; authoritative ledgers decide
// whether a conversation can continue. This file never authorizes tool replay.
const retained = (chat) => ({
  messages: (chat.messages || []).length,
  toolResults: (chat.messages || []).filter(
    (m) => m.role === 'tool' && m.status === 'complete',
  ).length,
  attachmentReferences:
    (chat.attachments || []).length + (chat.bundleAttachments || []).length,
  summary: !!chat.summary,
});
class RecoveryService {
  constructor({
    store,
    runtime = () => null,
    ownership = () => [],
    journal = () => null,
    capabilities = () => [],
    busy = () => false,
  }) {
    Object.assign(this, {
      store,
      runtime,
      ownership,
      journal,
      capabilities,
      busy,
    });
    this.file = path.join(store.root, 'recovery-report.json');
    this.records = {};
    try {
      if (fs.existsSync(this.file)) {
        if (
          fs.lstatSync(this.file).isSymbolicLink() ||
          fs.statSync(this.file).size > 1024 ** 2
        )
          throw Error('Recovery report storage needs inspection');
        const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (saved.schema !== 'inferint.recovery/1')
          throw Error('Unsupported recovery report');
        this.records = saved.records || {};
      }
    } catch {
      this.records = {};
      this.reportError =
        'The older recovery summary could not be read. Current checkpoint and tool ledgers remain authoritative.';
    }
    this.boot = crypto.randomUUID();
  }
  // 2. Preserve corrupt summaries and bound retention; do not copy private content.
  save() {
    if (this.reportError) return;
    const entries = Object.entries(this.records)
      .filter(([id, r]) => valid(id) && typeof r?.at === 'string')
      .sort((a, b) => b[1].at.localeCompare(a[1].at))
      .slice(0, 500);
    this.records = Object.fromEntries(entries);
    try {
      atomic(this.file, {
        schema: 'inferint.recovery/1',
        records: this.records,
      });
    } catch {
      this.reportError =
        'The recovery summary could not be saved. Checkpoint and tool ledgers remain authoritative.';
    }
  }
  // 3. Freeze the retained counts at restoration, before later replies are added.
  runtimeRestored({ chatId, revision }) {
    this.record(chatId, 'runtime_checkpoint', { revision });
  }
  checkpointRestored(chatId) {
    this.record(chatId, 'saved_checkpoint');
  }
  record(chatId, source, extra = {}) {
    const chat = this.store.state.chats.find((c) => c.id === chatId);
    if (!chat) return;
    this.records[chatId] = {
      at: new Date().toISOString(),
      source,
      boot: this.boot,
      restored: retained(chat),
      ...extra,
    };
    this.save();
  }
  // 4. Native state loading alone does not prove cache reuse. Require telemetry.
  completed(chat, result) {
    const record = this.records[chat.id];
    if (!record) return;
    const cached =
      result.usage?.prompt_tokens_details?.cached_tokens ??
      result.timings?.cache_n;
    record.context =
      typeof cached === 'number' && Number.isFinite(cached) && cached >= 0
        ? cached > 0
          ? {
              state: 'reused',
              text: 'Runner confirmed reuse of ' + cached + ' cached tokens.',
            }
          : {
              state: 'rebuilt',
              text: 'Runner reported rebuilding context from the saved conversation.',
            }
        : {
            state: 'unverified',
            text: 'Conversation continued; the runner did not report cache reuse.',
          };
    this.save();
  }
  reopened() {
    for (const chat of this.store.state.chats)
      if (chat.messages?.length) {
        if (this.records[chat.id]?.boot !== this.boot)
          this.records[chat.id] = {
            at: new Date().toISOString(),
            source: 'saved_conversation',
            boot: this.boot,
            restored: retained(chat),
          };
      }
    this.save();
  }
  // 5. Re-read exact pending records so an owner review immediately takes effect.
  runs(chat) {
    const journal = this.journal();
    if (!journal) return [];
    if (this.indexJournal !== journal) {
      this.indexJournal = journal;
      this.pendingRuns = journal.list().filter((r) => r.pending);
    }
    const ids = new Set(
      (this.pendingRuns || [])
        .filter((r) => r.chatId === chat.id)
        .map((r) => r.id),
    );
    if (chat.taskRecord?.executionRunId)
      ids.add(chat.taskRecord.executionRunId);
    return [...ids].map((id) => journal.read(id)).filter((r) => r.pending);
  }
  // 6. Merge runtime, queue, task, journal and connector blockers. Unknown scope
  // blocks every conversation; a truncated list cannot silently permit execution.
  blockers(chatId, override = null) {
    const chat = this.store.state.chats.find((c) => c.id === chatId);
    if (!chat) throw Error('Conversation not found');
    const blockers = [],
      runtime = this.runtime(),
      recovery = override || runtime?.recovery;
    const owner = this.ownership().find(
      (o) => o.chatId === chatId && !o.running,
    );
    if (owner)
      blockers.push({
        kind: 'checkpoint',
        id: chatId,
        label: 'Runtime checkpoint needs review',
        reason:
          owner.reason ||
          'Restore the protected runtime checkpoint before continuing.',
      });
    if (chat.runtimeExecution && !runtime?.available)
      blockers.push({
        kind: 'checkpoint',
        id: chatId,
        label: 'Protected runtime unavailable',
        reason: 'Restore the runtime/key before continuing this conversation.',
      });
    for (const item of recovery?.items || [])
      if (!item.chatId || item.chatId === chatId)
        blockers.push({
          ...item,
          label:
            item.kind === 'delivery'
              ? 'Saved tool reply needs review'
              : 'Tool outcome is unknown',
          reason:
            item.kind === 'delivery'
              ? 'Inspect the conversation. Retain a verified saved result or explicitly discard its delivery; the external operation is not retried.'
              : 'Inspect actual external effects and record a verified outcome before continuing.',
        });
    if (
      recovery?.truncated &&
      (recovery.globalBlocked || recovery.affectedChatIds?.includes(chatId))
    )
      blockers.push({
        kind: 'capability',
        id: 'more',
        label: 'Additional unresolved records',
        reason:
          'Review the remaining capability and saved-reply records before continuing.',
      });
    if (!this.busy(chatId) && chat.taskRecord?.pending)
      blockers.push({
        kind: 'task',
        id: chat.taskRecord.id,
        callId: chat.taskRecord.pending.callId,
        label: 'Interrupted tool action',
        reason:
          'The task journal has no settled outcome for ' +
          chat.taskRecord.pending.name +
          '.',
      });
    try {
      if (!this.busy(chatId))
        for (const run of this.runs(chat))
          if (
            !blockers.some(
              (b) => b.kind === 'task' && b.callId === run.pending.callId,
            )
          )
            blockers.push({
              kind: 'journal',
              id: run.id,
              pendingId: run.pending.id,
              label: 'Unresolved execution record',
              reason:
                'Inspect and reconcile the journaled action; no replay is authorized.',
            });
    } catch {
      blockers.push({
        kind: 'journal',
        id: chatId,
        label: 'Execution records unavailable',
        reason: 'Repair or inspect the run journal before continuing.',
      });
    }
    for (const c of this.capabilities())
      if (
        c.pendingCall?.status === 'needs_review' &&
        (!c.pendingCall.chatId || c.pendingCall.chatId === chatId)
      )
        blockers.push({
          kind: 'connector',
          id: c.id,
          label: 'Remote connector outcome is unknown',
          reason: c.name + ' · ' + c.pendingCall.tool,
        });
    return blockers;
  }
  // 7. Host entry points call this in addition to native queue/execution gates.
  assertCanContinue(chatId) {
    const blockers = this.blockers(chatId);
    if (blockers.length) {
      const e = Error(
        'Recovery review required: ' +
          blockers[0].label +
          '. ' +
          blockers[0].reason,
      );
      e.code = 'RECOVERY_REQUIRED';
      throw e;
    }
  }
  // 8. Report disk restoration, context rebuild, interruption and external effects
  // separately. Live workspace files are never rolled back by this report.
  status(chatId, override = null) {
    const chat = this.store.state.chats.find((c) => c.id === chatId);
    if (!chat) return null;
    const record = this.records[chatId],
      messages = chat.messages || [],
      native = chat.lastSessionRestore,
      mode = native?.mode,
      pending = {
        state: 'rebuild_pending',
        text: 'Context will be reconstructed on the next request unless compatible native state is explicitly restored.',
      };
    const context =
      mode === 'reused'
        ? { state: 'reused', text: native.message }
        : mode === 'rebuilt'
          ? { state: 'rebuilt', text: native.message }
          : mode === 'native'
            ? {
                state: 'native_loaded',
                text: 'Native state loaded; actual cache reuse is still unverified.',
              }
            : mode === 'unverified'
              ? {
                  state: 'unverified',
                  text: 'Conversation continued; the runner did not report cache reuse.',
                }
              : native
                ? pending
                : record?.context || pending;
    const blockers = this.blockers(chatId, override),
      interrupted = messages.filter((m) => m.status === 'interrupted').length;
    return {
      chatId,
      at: native?.at || record?.at || null,
      reportWarning: this.reportError || null,
      source: chat.sessionOrigin
        ? 'saved_checkpoint'
        : record?.source || 'working_conversation',
      restored: record?.restored || retained(chat),
      context,
      interrupted: {
        replies: interrupted,
        task: ['interrupted', 'recovering'].includes(chat.taskRecord?.status),
      },
      workspace:
        'Workspace files remain as found; review uncertain tool effects before changing them.',
      blockers,
      canContinue: !blockers.length,
    };
  }
  summary() {
    return Object.fromEntries(
      this.store.state.chats.map((c) => [c.id, this.status(c.id)]),
    );
  }
  // Typed control-card projection of the recovery surface: the single typed
  // source the desktop renderer and the portal read from, so both surfaces
  // render identical cards. Defensive — a malformed report never breaks the
  // source; recoveryReports still carries the raw report for the existing path.
  cards() {
    const out = {};
    for (const [id, report] of Object.entries(this.summary())) {
      try {
        out[id] = fromRecoveryReport(report);
      } catch {
        /* omit the typed card for a malformed report; raw report still present */
      }
    }
    return out;
  }
}
module.exports = { RecoveryService };
