'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { RecoveryService } = require('../src/execution/recovery-service.cjs'),
  { RunJournal } = require('../src/execution/run-journal.cjs');
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-recovery-')),
    chat = {
      id: crypto.randomUUID(),
      messages: [
        { role: 'user', status: 'complete', content: 'PRIVATE_USER_TEXT' },
        {
          role: 'assistant',
          status: 'interrupted',
          content: 'Saved partial reply',
        },
        { role: 'tool', status: 'complete', content: 'Saved tool result' },
      ],
      summary: 'Saved summary',
      attachments: [{ id: 'reference' }],
    },
    other = { id: crypto.randomUUID(), messages: [] },
    store = { root, state: { chats: [chat, other] } },
    runtime = { available: true, recovery: { items: [] } },
    journal = new RunJournal(root),
    service = new RecoveryService({
      store,
      runtime: () => runtime,
      journal: () => journal,
    });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, chat, other, store, runtime, journal, service };
}
test('recovery reports retained data, interrupted output and pending rebuild without claiming KV reuse', (t) => {
  const f = fixture(t);
  f.service.runtimeRestored({ chatId: f.chat.id, revision: 3 });
  f.service.reopened();
  let r = f.service.status(f.chat.id);
  assert.equal(r.source, 'runtime_checkpoint');
  assert.deepEqual(r.restored, {
    messages: 3,
    toolResults: 1,
    attachmentReferences: 1,
    summary: true,
  });
  assert.equal(r.interrupted.replies, 1);
  assert.equal(r.context.state, 'rebuild_pending');
  assert.equal(r.canContinue, true);
  f.chat.lastSessionRestore = { mode: 'native' };
  assert.equal(f.service.status(f.chat.id).context.state, 'native_loaded');
  f.chat.lastSessionRestore = {
    mode: 'reused',
    message: 'Runner reused 42 cached tokens',
  };
  assert.equal(f.service.status(f.chat.id).context.state, 'reused');
  assert.equal(
    fs.readFileSync(f.service.file, 'utf8').includes('PRIVATE_USER_TEXT'),
    false,
  );
});
test('unknown effects block only their conversation; unknown scope and truncated scoped records fail closed', (t) => {
  const f = fixture(t);
  f.runtime.recovery = {
    items: [{ kind: 'capability', id: 'job', chatId: f.chat.id }],
  };
  assert.throws(
    () => f.service.assertCanContinue(f.chat.id),
    /Recovery review/,
  );
  f.service.assertCanContinue(f.other.id);
  f.runtime.recovery.items[0].chatId = null;
  assert.throws(
    () => f.service.assertCanContinue(f.other.id),
    /Recovery review/,
  );
  f.runtime.recovery = {
    items: [],
    truncated: true,
    affectedChatIds: [f.chat.id],
  };
  assert.equal(f.service.status(f.chat.id).canContinue, false);
  assert.equal(f.service.status(f.other.id).canContinue, true);
});
test('orphan journal actions require explicit matching reconciliation and live work is not mislabeled interrupted', (t) => {
  const f = fixture(t),
    run = f.journal.begin({
      chatId: f.chat.id,
      taskId: crypto.randomUUID(),
      policy: { revision: 'test', owner: 'user' },
    });
  f.journal.pending(run, {
    id: crypto.randomUUID(),
    callId: 'call',
    name: 'write_file',
  });
  f.journal.finish(run, 'interrupted', 'Lost tool result');
  assert.equal(f.service.status(f.chat.id).blockers[0].kind, 'journal');
  const pending = f.journal.read(run).pending;
  f.journal.settled(run, pending.id, { source: 'user', outcome: 'completed' });
  f.service.assertCanContinue(f.chat.id);
  f.chat.taskRecord = {
    id: crypto.randomUUID(),
    pending: { callId: 'call', name: 'command' },
  };
  f.service.busy = () => true;
  assert.equal(f.service.status(f.chat.id).blockers.length, 0);
  f.service.busy = () => false;
  assert.equal(f.service.status(f.chat.id).blockers[0].kind, 'task');
});
test('damaged presentation metadata is preserved while authoritative tool blockers still apply', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.service.file, 'broken summary');
  const service = new RecoveryService({
    store: f.store,
    runtime: () => ({
      available: true,
      recovery: {
        items: [{ kind: 'capability', id: 'unknown', chatId: f.chat.id }],
      },
    }),
  });
  service.reopened();
  assert.ok(service.status(f.chat.id).reportWarning);
  assert.equal(fs.readFileSync(service.file, 'utf8'), 'broken summary');
  assert.throws(() => service.assertCanContinue(f.chat.id), /Recovery review/);
});

test('restored counts remain fixed after continuation and context labels require valid telemetry', (t) => {
  const f = fixture(t);
  f.service.runtimeRestored({ chatId: f.chat.id, revision: 2 });
  f.chat.messages.push({
    role: 'assistant',
    status: 'complete',
    content: 'New response after restart',
  });
  f.service.completed(f.chat, {
    usage: { prompt_tokens_details: { cached_tokens: 0 } },
  });
  assert.equal(f.service.status(f.chat.id).restored.messages, 3);
  assert.equal(f.service.status(f.chat.id).context.state, 'rebuilt');
  f.service.completed(f.chat, {
    usage: { prompt_tokens_details: { cached_tokens: -1 } },
  });
  assert.equal(f.service.status(f.chat.id).context.state, 'unverified');
  f.service.completed(f.chat, {
    usage: { prompt_tokens_details: { cached_tokens: 22 } },
  });
  assert.equal(f.service.status(f.chat.id).context.state, 'reused');
  const reopened = new RecoveryService({
    store: f.store,
    runtime: () => f.runtime,
  });
  reopened.reopened();
  assert.equal(reopened.status(f.chat.id).context.state, 'rebuild_pending');
  assert.equal(reopened.status(f.chat.id).restored.messages, 4);
});

test('missing protected execution authority and unreadable journal block continuation even without a queued effect', (t) => {
  const f = fixture(t);
  f.chat.runtimeExecution = { revision: 1 };
  f.runtime.available = false;
  assert.equal(f.service.status(f.chat.id).blockers[0].kind, 'checkpoint');
  assert.throws(
    () => f.service.assertCanContinue(f.chat.id),
    /runtime unavailable/,
  );
  delete f.chat.runtimeExecution;
  f.runtime.available = true;
  f.service.journal = () => ({
    list() {
      throw Error('Damaged run record');
    },
  });
  assert.equal(f.service.status(f.chat.id).blockers[0].kind, 'journal');
  assert.throws(
    () => f.service.assertCanContinue(f.chat.id),
    /Execution records unavailable/,
  );
});
test('cards() projects the recovery surface to typed control cards', (t) => {
  const f = fixture(t);
  f.runtime.recovery = {
    items: [{ kind: 'capability', id: 'job', chatId: f.chat.id }],
  };
  const report = f.service.status(f.chat.id);
  assert.equal(report.canContinue, false);
  assert.ok(report.blockers.length >= 1);
  const cards = f.service.cards();
  const card = cards[f.chat.id];
  assert.equal(card.kind, 'recovery');
  assert.equal(card.chatId, f.chat.id);
  assert.equal(card.canContinue, false);
  assert.equal(card.pending.length, report.blockers.length);
  assert.deepEqual(
    card.pending.map((p) => p.kind),
    report.blockers.map((b) => b.kind),
  );
  assert.equal(cards[f.other.id].canContinue, true);
  assert.equal(cards[f.other.id].pending.length, 0);
});
