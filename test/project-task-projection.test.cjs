'use strict';
// UA-T01 stage 1c: project-task creation admits into the canonical projection
// before acknowledgement, with full rollback of the local commit on conflict.
// Harness registers the real desktop handlers against fake service/tasks.
const test = require('node:test'), assert = require('node:assert/strict');
const {register} = require('../src/projects/desktop.cjs');

function harness({admitTask, priorTask = null} = {}) {
  const writes = [];
  let saves = 0, changedCount = 0;
  const chat = {
    id: 'c1',
    projectId: 'p1',
    taskRecord: priorTask,
  };
  const project = {id: 'p1', revision: 3, bindings: [{chatId: 'old', taskId: 'old'}]};
  const service = {
    chat: id => (id === chat.id ? chat : (() => { throw Error('nope'); })()),
    get: id => (id === project.id ? JSON.parse(JSON.stringify(project)) : null),
    makeTask(p, tasks) {
      // Mirror ProjectSpecs.makeTask side effects: swap record, push binding, bump revision.
      chat.taskHistory = chat.taskRecord ? [...(chat.taskHistory || []), chat.taskRecord] : chat.taskHistory;
      chat.taskRecord = {schema: 'harbor.task/1', id: 'new-task', status: 'planned'};
      project.bindings.push({chatId: chat.id, taskId: 'new-task'});
      project.revision += 1;
      writes.push(JSON.parse(JSON.stringify(project)));
      return {taskId: 'new-task'};
    },
    write: p => writes.push(JSON.parse(JSON.stringify(p))),
    jobs: new Map(),
    close: () => {},
  };
  const tasks = {chat: id => service.chat(id)};
  const handlers = {};
  const api = register({
    service,
    tasks,
    handle: (name, fn) => { handlers[name] = fn; },
    prepare: async () => ({}),
    complete: async () => ({}),
    changed: () => { changedCount++; },
    coordinator: null,
    admitTask,
    save: () => { saves++; },
  });
  return {
    handlers,
    chat,
    project,
    writes,
    get saves() { return saves; },
    get changedCount() { return changedCount; },
    close: () => api.close(),
  };
}

test('project task admission mirrors identity through the project origin kind', async () => {
  const calls = [];
  const h = harness({admitTask: async (chat, task, kind) => { calls.push({chatId: chat.id, taskId: task.id, kind}); return {admitted: true}; }});
  const result = await h.handlers['project-task']({chatId: 'c1', expectedRevision: 3});
  assert.deepEqual(result, {taskId: 'new-task'});
  assert.deepEqual(calls, [{chatId: 'c1', taskId: 'new-task', kind: 'project'}]);
  assert.equal(h.changedCount, 1);
  h.close();
});

test('admission conflict rolls back record, history, bindings and revision before propagating', async () => {
  const prior = {schema: 'harbor.task/1', id: 'prior-task', status: 'complete'};
  const h = harness({
    priorTask: prior,
    admitTask: async () => { throw Error('Task origin already admitted; reuse existing task some-other-id'); },
  });
  await assert.rejects(
    () => h.handlers['project-task']({chatId: 'c1', expectedRevision: 3}),
    /already admitted/,
  );
  // Local commit fully undone.
  assert.equal(h.chat.taskRecord.id, 'prior-task');
  assert.equal(h.chat.taskHistory, undefined, 'history rollback removes the appended entry');
  const last = h.writes[h.writes.length - 1];
  assert.equal(last.revision, 3, 'project revision restored');
  assert.equal(last.bindings.length, 1, 'pushed binding removed');
  assert.equal(last.bindings[0].taskId, 'old');
  assert.equal(h.saves, 1, 'store save attempted for the rollback');
  assert.equal(h.changedCount, 0, 'no UI churn on failure');
  h.close();
});

test('deferred admission (runtime unavailable) keeps the legacy path working', async () => {
  const h = harness({admitTask: async () => ({deferred: true, reason: 'runtime-unavailable'})});
  const result = await h.handlers['project-task']({chatId: 'c1', expectedRevision: 3});
  assert.deepEqual(result, {taskId: 'new-task'});
  assert.equal(h.chat.taskRecord.id, 'new-task');
  assert.equal(h.saves, 0, 'no rollback save when admission merely deferred');
  h.close();
});

test('without an admission hook the handler behaves exactly as before', async () => {
  const h = harness({admitTask: undefined});
  const result = await h.handlers['project-task']({chatId: 'c1', expectedRevision: 3});
  assert.deepEqual(result, {taskId: 'new-task'});
  assert.equal(h.chat.taskRecord.id, 'new-task');
  h.close();
});