'use strict';
// UA-T01: canonical projection bridge. Desktop remains the sole owner of
// conversation state; this module mirrors admitted task identities into the
// protected runtime store through the existing runtime RPC contract. Only the
// host orchestrator calls it — the UI never writes the database.
//
// Admission is idempotent for the exact same identity (migration replays and
// restarts are safe); any other conflict is a hard error the caller surfaces.
// A missing or unavailable runtime defers admission (legacy JSON path keeps
// working) instead of failing conversation work; the startup migration
// re-admits later because origin keys are stable.

const ORIGIN_KINDS = new Set(['chat', 'automation', 'project', 'cowork']);

function originKey(kind, chatId, taskId) {
  if (!ORIGIN_KINDS.has(kind)) throw Error('Invalid task origin');
  if (typeof chatId !== 'string' || !chatId.trim())
    throw Error('Invalid conversation identity');
  if (typeof taskId !== 'string' || !taskId.trim())
    throw Error('Invalid task identity');
  return kind + ':' + chatId + ':' + taskId;
}

async function admitChatTask({client, chat, task, kind = 'chat', projectId}) {
  if (!client) return {deferred: true, reason: 'runtime-unavailable'};
  const key = originKey(kind, chat.id, task.id);
  try {
    const admitted = await client.call('taskAdmit', {
      taskId: task.id,
      originKind: kind,
      originKey: key,
      chatId: chat.id,
      projectId: projectId === undefined ? chat.projectId || null : projectId,
      task,
    });
    return {admitted};
  } catch (e) {
    const message = String((e && e.message) || e);
    // The exact same identity already admitted: migration replay is a success.
    if (/already admitted/.test(message) && message.includes(task.id))
      return {duplicate: true};
    // Runtime went away between the availability check and the call: defer.
    if (/runtime is unavailable/.test(message))
      return {deferred: true, reason: 'runtime-unavailable'};
    throw e;
  }
}

// Map existing chat tasks into the projection without changing identity.
// Per-chat failures are isolated and reported, never fatal to startup.
async function migrateChatTasks({client, chats, onDeferred = () => {}}) {
  const result = {migrated: 0, duplicate: 0, deferred: 0, failed: 0};
  for (const chat of chats || []) {
    const task = chat && chat.taskRecord;
    if (!task || task.schema !== 'harbor.task/1') continue;
    try {
      const outcome = await admitChatTask({client, chat, task});
      if (outcome.admitted) result.migrated++;
      else if (outcome.duplicate) result.duplicate++;
      else {
        result.deferred++;
        onDeferred(outcome.reason || 'deferred', chat.id);
      }
    } catch (e) {
      result.failed++;
      onDeferred(String((e && e.message) || e), chat.id);
    }
  }
  return result;
}

module.exports = {admitChatTask, migrateChatTasks, originKey};