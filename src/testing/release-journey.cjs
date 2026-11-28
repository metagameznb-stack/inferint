'use strict';
// Fixed acceptance workflow, reachable only through an isolated packaged self-test.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function completedTurn(chat, question, previousIds, busyIds) {
  if (!chat || busyIds.includes(chat.id)) return null;
  const user = chat.messages.find(m => m.role === 'user' && !previousIds.has(m.id) && (m.displayText ?? m.content) === question), reply = chat.messages.at(-1);
  return user && reply?.role === 'assistant' && reply.status === 'complete' && !previousIds.has(reply.id) && !reply.tool_calls?.length && reply.content?.trim() ? chat : null;
}
async function run({app, win, store, dialog, renderErrors, resources}) {
  const root = store.root, phase = Number(process.env.INFERINT_RELEASE_PHASE);
  if (!app.isPackaged || ![1, 2].includes(phase) ||
      path.resolve(process.env.INFERINT_PACKAGE_TEST_DIR || '.') !== path.resolve(root) ||
      fs.readFileSync(path.join(root, '.isolated-test'), 'utf8') !== 'release-journey-' + app.getVersion())
    throw Error('Use a marked isolated packaged release journey');
  const report = {version: app.getVersion(), packaged: true, phase, realModel: true, passed: false};
  const js = code => win.webContents.executeJavaScript(code, true);
  const call = (name, payload) => js('window.inferint.call(' + JSON.stringify(name) + ',' + JSON.stringify(payload) + ')');
  const wait = async (fn, ms = 120000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) { const value = await fn(); if (value) return value; await pause(150); }
    throw Error('Release journey wait timed out');
  };
  const select = id => js('(async()=>{state=await api.call("bootstrap");chatId=' + JSON.stringify(id) + ';connectionId=state.chats.find(c=>c.id===chatId).connectionId;render();setView("chat");})()');
  const base = 'http://127.0.0.1:19083', model = 'release-qwen';
  const originalOpen = dialog.showOpenDialog, originalSave = dialog.showSaveDialog, originalMessage = dialog.showMessageBox;
  let picks = [], launched = false;
  const project = process.env.INFERINT_RELEASE_PROJECT;
  assert.ok(path.isAbsolute(project || '') && !path.resolve(project).startsWith(path.resolve(root) + path.sep), 'Coding workspace must be outside application data');
  win.webContents.setBackgroundThrottling(false);
  dialog.showOpenDialog = async () => { assert.ok(picks.length, 'Unexpected file selection'); return {canceled: false, filePaths: [picks.shift()]}; };
  dialog.showSaveDialog = async () => ({canceled: false, filePath: path.join(root, 'conversation.inferint-session')});
  dialog.showMessageBox = async () => ({response: 1});
  try {
    const platform = resources.platform, sample = await platform.sample();
    assert.ok(!(await platform.processAt(19083)).pid.value, 'Private test port is occupied');
    const command = process.env.INFERINT_RELEASE_RUNNER, modelFile = process.env.INFERINT_RELEASE_MODEL;
    assert.ok(path.isAbsolute(command || '') && path.isAbsolute(modelFile || ''));
    const pools = require('../optimization/watchdog.cjs').inspect(sample, {}).pools;
    const C = require('../optimization/constraints.cjs'), bytes = fs.statSync(modelFile).size;
    for (const pool of pools) assert.ok((pool.kind === 'vram' ? bytes * 1.25 + 5 * 1024 ** 3 : bytes * 3 + 14 * 1024 ** 3) < C.poolBudget(pool, C.policy({})).usableBytes, 'Protected model load budget');
    report.admission = pools.map(p => ({kind: p.kind, availableBytes: p.availableBytes}));
    await call('advanced-mode', true);
    if (phase === 1) {
      const schedule = await call('optimization-review-status'); assert.equal(schedule.policy.modelReview, true);
      await call('optimization-review-configure', {expectedRevision: schedule.revision, policy: {...schedule.policy, enabled: false}});
      await wait(async () => (await call('optimization-review-status')).phase === 'disabled');
      report.periodicReviewDisabledForControlledBenchmark = true;
    }
    if (phase === 1) {
      const args = ['--model', modelFile, '--alias', model, '--host', '127.0.0.1', '--port', '19083', '--ctx-size', '4096', '--parallel', '1', '--threads', '8', '--threads-batch', '8', '--batch-size', '512', '--ubatch-size', '256', '--n-gpu-layers', '99', '--cache-type-k', 'f16', '--cache-type-v', 'f16', '--kv-offload', '--flash-attn', 'on', '--jinja', '--reasoning', 'off', '--cache-ram', '0', '--ctx-checkpoints', '0', '--slots', '--perf'];
      await call('save-profile', {id: undefined, name: 'Release journey owned model', command, base, runnerKind: 'llama.cpp', recover: false, args});
      const profile = store.state.profiles.find(p => p.base === base); report.profileId = profile.id;
    } else {
      report.profileId = JSON.parse(fs.readFileSync(path.join(root, 'journey-1.json'))).profileId;
      assert.ok(store.state.profiles.some(p => p.id === report.profileId && p.command === command));
    }
    await call('runner', {id: report.profileId, action: 'start'}); launched = true;
    await wait(async () => { try { return (await fetch(base + '/health')).ok; } catch { return false; } });
    const found = await call('discover', {port: 19083});
    assert.equal(found.candidates.length, 1); await call('approve-environment', found.candidates[0].id);
    const state = await call('bootstrap'), connection = state.connections.find(c => c.base === base);
    assert.equal(connection.kind, 'llama.cpp'); assert.ok(connection.models.some(m => m.id === model));
    report.discovery = {kind: connection.kind, model, approved: true};
    if (phase === 1) {
      await call('control-enable', {base, model});
      const generation = await call('control-preview', {base, model, patch: {max_tokens: 256, temperature: 0}});
      await call('control-apply', generation.token);
      const chatId = await call('new-chat', {connectionId: connection.id, model}); await select(chatId);
      const note = path.join(root, 'notes.txt'); fs.writeFileSync(note, 'The source identifier is RELEASE_42.');
      picks = [note, path.join(root, 'spec.pdf'), path.join(process.resourcesPath, 'vision/fixtures/screenshot.png')];
      for (let n = 0; n < 3; n++) await call('chat-attachment-add', {chatId});
      await call('vision-enable', true);
      await call('send', {id: chatId, text: 'List the source identifier, PDF identifier and screenshot error code in one sentence.', mode: 'chat', imageMode: 'ocr', attachmentIds: store.state.chats.find(c => c.id === chatId).composeAttachments});
      const chat = await wait(async () => {const s = await call('bootstrap'), c = s.chats.find(c => c.id === chatId); return c.messages.at(-1)?.role === 'assistant' && c.messages.at(-1)?.status === 'complete' && !s.busyChatIds.includes(c.id) ? c : null;});
      assert.match(chat.messages[0].content, /RELEASE_42/); assert.match(chat.messages[0].content, /PDF_COMPOSER_42/); assert.match(chat.messages[0].content, /E42/);
      assert.ok(chat.messages.at(-1).content.trim()); assert.equal(chat.messages[0].attachments.length, 3);
      report.chat = {chatId, attachments: chat.attachments.map(a => ({id: a.id, sha256: a.sha256, kind: a.kind})), answer: chat.messages.at(-1).content, actualOCR: true, actualPDF: true};
      await call('vision-clear');
      const before = [...store.state.profiles.find(p => p.id === report.profileId).args];
      const plan = await call('optimization-preview', {base, model, mode: 'chat', categories: ['context']});
      report.optimizationPlan = {minimumContext: plan.minimumContext, candidates: plan.candidates};
      const started = await call('optimization-start', {token: plan.token});
      let status = await wait(async () => {const s = await call('optimization-status', {base, model}); return !s.active && s.report?.id === started.id ? s : null;}, 1200000);
      assert.equal(status.report.phase, 'completed', JSON.stringify(status.report));
      assert.deepEqual(store.state.profiles.find(p => p.id === report.profileId).args, before);
      if (status.report.stagingError === 'optimization_model_corroboration_required') {
        assert.equal(status.report.applyAvailable, false); report.defaultCorroborationHoldVerified = true;
        const schedule = await call('optimization-review-status');
        await call('optimization-review-configure', {expectedRevision: schedule.revision, policy: {...schedule.policy, modelReview: false, enabled: false}});
        report.explicitEmpiricalOnlyPolicy = true;
        await call('optimization-suggestion-stage', {id: status.report.suggestionId});
        status = await call('optimization-status', {base, model}); assert.equal(status.report.applyAvailable, true);
      }
      if (status.report.applyAvailable) {
        await call('optimization-apply', {id: started.id});
        status = await wait(async () => {const s = await call('optimization-status', {base, model}); return !s.active ? s : null;}, 600000);
        assert.ok(['applied', 'rolled-back'].includes(status.report.phase), JSON.stringify(status.report));
      }
      report.optimization = status.report;
      // Coding has a larger tool/template workload than this short Chat profile.
      const codingContext = await call('preview-settings', {id: report.profileId, patch: {'model.context_tokens': 8192}});
      await call('apply-settings', codingContext.token); await call('refresh', connection.id); await call('control-enable', {base, model});
      const codingGeneration = await call('control-preview', {base, model, patch: {max_tokens: 512, temperature: 0}}); await call('control-apply', codingGeneration.token);
      report.codingContextTokens = 8192;
      const coding = await call('new-chat', {connectionId: connection.id, model}); await select(coding);
      assert.equal(fs.existsSync(project), false); fs.mkdirSync(project, {recursive: true});
      picks = [path.join(root, 'spec.pdf')]; await call('chat-attachment-add', {chatId: coding});
      const objective = 'Create answer.txt containing exactly 42 with no newline using write_file. Then use finish_task. Follow the attached specification. Do not run any commands yourself.';
      const task = await call('task-create', {chatId: coding, objective, criteria: ['answer.txt contains exactly 42'], plan: ['Write answer.txt', 'Finish and run configured verification']});
      await call('task-configure', {chatId: coding, root: project, enableCoding: true, maxMinutes: 2, commands: [{name: 'check', executable: process.env.INFERINT_TEST_NODE, args: ['-e', "process.exit(require('fs').readFileSync('answer.txt','utf8')==='42'?0:1)"], timeoutMs: 5000}], verifications: [{criterionId: task.criteria[0].id, command: 'check'}]});
      await call('send', {id: coding, text: objective, mode: 'coding', attachmentIds: store.state.chats.find(c => c.id === coding).composeAttachments});
      const finished = await wait(async () => {const s = await call('bootstrap'), c = s.chats.find(c => c.id === coding); return ['complete', 'failed', 'blocked', 'paused'].includes(c.taskRecord?.status) && !s.busyChatIds.includes(c.id) ? c : null;}, 180000);
      assert.equal(finished.taskRecord.status, 'complete', JSON.stringify(finished.taskRecord)); assert.equal(fs.readFileSync(path.join(project, 'answer.txt'), 'utf8'), '42');
      assert.equal(finished.taskRecord.criteria[0].evidence.source, 'command');
      report.coding = {chatId: coding, project, verified: true, outputSha256: require('../observability/journal.cjs').hash(fs.readFileSync(path.join(project, 'answer.txt'), 'utf8'))};
      const saved = await call('session-save', {chatId, name: 'Release journey', includeCache: false}); report.stateId = saved.id;
      const codingSaved = await call('session-save', {chatId: coding, name: 'Verified coding', includeCache: false}); report.coding.stateId = codingSaved.id;
      fs.writeFileSync(note, 'External source changed after ingestion.');
      await select(chatId); report.portableOnly = true;
    } else {
      const prior = JSON.parse(fs.readFileSync(path.join(root, 'journey-1.json'))); assert.equal(prior.passed, true);
      const old = store.state.chats.find(c => c.id === prior.chat.chatId); assert.ok(old); assert.equal(old.messages[0].attachments.length, 3);
      const restored = await call('session-restore', {chatId: old.id, stateId: prior.stateId, useCache: false});
      assert.equal(restored.mode, 'rebuild'); assert.notEqual(restored.chatId, old.id);
      await call('session-export', {chatId: restored.chatId}); picks = [path.join(root, 'conversation.inferint-session')];
      const imported = await call('session-import', {connectionId: connection.id});
      for (const attachment of prior.chat.attachments) {const c = store.state.chats.find(c => c.id === imported.chatId); assert.ok(c.attachments.some(a => a.sha256 === attachment.sha256));}
      const preview = await call('chat-attachment-preview', {chatId: imported.chatId, id: prior.chat.attachments[0].id}); assert.match(preview.text, /RELEASE_42/);
      assert.equal(prior.coding.project, project);
      const output = path.join(project, 'answer.txt'), before = fs.statSync(output).mtimeMs;
      await call('session-restore', {chatId: prior.coding.chatId, stateId: prior.coding.stateId, useCache: false}); assert.equal(fs.statSync(output).mtimeMs, before);
      await select(imported.chatId);
      const previousMessages = store.state.chats.find(c => c.id === imported.chatId).messages, beforeTurns = previousMessages.length, previousIds = new Set(previousMessages.map(m => m.id));
      const question = 'Repeat the source identifier from our earlier conversation.';
      await call('send', {id: imported.chatId, text: question, mode: 'chat', attachmentIds: []});
      const resumed = await wait(async () => {const s = await call('bootstrap'); return completedTurn(s.chats.find(c => c.id === imported.chatId), question, previousIds, s.busyChatIds);});
      assert.match(resumed.messages.at(-1).content, /RELEASE_42/);
      await select(imported.chatId); await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
      assert.ok(await js('document.getElementById("messages").textContent.includes('+JSON.stringify(question)+')'), 'Restored conversation is visible');
      report.restore = {actualProcessRestart: true, portableExportImport: true, originalBytesPreserved: true, codingNotReplayed: true, realFollowup: true, beforeTurns, afterTurns: resumed.messages.length, replyId: resumed.messages.at(-1).id, mode: restored.mode, answer: resumed.messages.at(-1).content};
    }
    await js('document.getElementById("messages").scrollTop=document.getElementById("messages").scrollHeight');
    fs.writeFileSync(path.join(root, 'journey-' + phase + '.png'), (await win.webContents.capturePage()).toPNG());
    assert.deepEqual(renderErrors, []); report.passed = true;
  } catch (error) { report.error = error.stack; throw error; }
  finally {
    if (launched) await call('runner', {id: report.profileId, action: 'stop'}).catch(error => {report.passed = false; report.cleanupError = error.message;});
    dialog.showOpenDialog = originalOpen; dialog.showSaveDialog = originalSave; dialog.showMessageBox = originalMessage;
    fs.writeFileSync(path.join(root, 'journey-' + phase + '.json'), JSON.stringify(report, null, 2));
    if (report.cleanupError) throw Error(report.cleanupError);
  }
}
module.exports = {run, completedTurn};
