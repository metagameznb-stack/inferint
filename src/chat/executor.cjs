'use strict';
const crypto = require('node:crypto');
const core = require('../core.cjs');
const {TaskService} = require('../tasks/service.cjs');
const {OutputGuard} = require('../tasks/output-guard.cjs');
const {planTurn,summary:fitSummary}=require('./turn-plan.cjs');
const {compress} = require('../context/compression.cjs');
const {taskTypeFor} = require('../context/schema.cjs');
const {RunJournal} = require('../execution/run-journal.cjs');
const {AnswerGrounding} = require('./grounding.cjs');

// One chat loop for every client. The broker supplies current authority and secrets;
// only the runtime persists execution state and acknowledges saved tool replies.
class ChatExecutor {
  constructor(options) { Object.assign(this, options); }
  async compact(chat, context, system, signal) {
    const {connection, key, tools, generation} = context;
    const result = await compress({chat, connection, history: core.conversationHistory, system, signal, tools,
      measure: (messages, activeTools) => this.ask('measure', {messages, tools: activeTools}),
      complete: (messages, options) => core.complete(connection, key, messages, {...options, generation: {temperature: .2,...(generation?.nativeSettings?{nativeSettings:generation?.nativeSettings}:{})}, reasoningEffort: 'none'}),
      checkpoint: () => this.archive(), progress: this.progress,
      reservedReply: core.chatBudget([], '', connection.context, system, generation.max_tokens).maxTokens});
    signal.throwIfAborted();
    chat.summary = result.summary; chat.messages = result.messages;
    chat.lastCompression = {at: new Date().toISOString(), before: result.before, after: result.after, archive: result.archive};
    this.store.save(); return chat.lastCompression;
  }
  async run({chatId, trackTask, signal}) {
    const chat = this.store.state.chats.find(c => c.id === chatId);
    const tasks = trackTask ? new TaskService({store: this.store, externalOwner: () => true}) : null;
    const invoke = (name, ...args) => tasks?.[name](chatId, ...args);
    const grounding = this.config.input ? new (require('./attachment-grounding.cjs').AttachmentAnswerGrounding)(this.config.input.attachments,{chat,question:this.config.input.text,sourceTools:this.config.sourceTools===true}) : this.config.observationOnly ? new (require('./visual-grounding.cjs').VisualAnswerGrounding)() : new AnswerGrounding(chat, this.config.text);
    const spoken = new (require('./spoken-answer.cjs').SpokenAnswer)(this.config);
    let beganReply = false, user, journal, runId;
    const perform = async (call, context, {automatic = false, purpose = 'context'} = {}) => {
      signal.throwIfAborted();
      if (!context.tools.some(t => t.function.name === call.function.name)) throw Error('The model requested a tool that was not offered');
      let args; try {args = JSON.parse(call.function.arguments);} catch {args = null;}
      if (invoke('beforeTool', {callId: call.id, name: call.function.name, args, effect: grounding.has(call.function.name) ? 'read' : context.effects?.[call.function.name] || 'write'}) === false) throw Error(tasks.record(chatId).reason);
      if (automatic) {
        chat.messages.push({id: crypto.randomUUID(), role: 'assistant', content: '', status: 'complete', tool_calls: [call], groundingAutomatic: true});
        this.store.save();
        await this.ask('checkpointReady', {});
      }
      const operationId = crypto.randomUUID(), toolStarted=Date.now();
      if (runId) journal.pending(runId, {id: operationId, callId: call.id, name: call.function.name, started: new Date().toISOString()});
      let response;
      if (!args) response = {content: JSON.stringify({error: 'Malformed tool arguments'})};
      else if (grounding.has(call.function.name)) {
        try {response = {content: JSON.stringify(call.function.name === 'cap_answer_check' ? grounding.check(args) : call.function.name === 'cap_ui_help' ? grounding.uiHelp(args) : grounding.historySearch(args))};}
        catch (error) {response = {content: JSON.stringify({error: error.message})};}
      } else {
        try {response = await this.ask('chatTool', {name: call.function.name, args, callId: call.id});}
        catch (error) {
          if (signal.aborted || !/^cap_(?:memory|web)_/.test(call.function.name)) throw error;
          response = {content: JSON.stringify({error: error.message, unavailable: true})};
        }
      }
      grounding.observe(call.function.name, args, response.content, purpose);
      if (grounding.active && user && !user.groundingQuestion) user.groundingQuestion = grounding.question.slice(0, 500);
      let parsed; try {parsed = JSON.parse(response.content);} catch {}
      const runtimeDelivery = response.delivery ? this.deliveryMarker(response.delivery, response.content) : null;
      chat.messages.push({id: crypto.randomUUID(), role: 'tool', content: response.content, tool_call_id: call.id, status: 'complete', toolTrace:{elapsedMs:Date.now()-toolStarted,automatic,failed:!!parsed?.error||!!parsed?.permissionDenied}, ...(runtimeDelivery ? {runtimeDelivery} : {}), ...(call.function.name.startsWith('cap_web_') ? {toolName: call.function.name, ...(args && typeof args.query === 'string' && args.query ? {webQuery: args.query.slice(0, 300)} : {})} : {}), ...(call.function.name === 'cap_image_generate' ? {toolName: call.function.name} : {})});
      this.store.save();
      if (response.delivery) await this.ask('capabilityAck', response.delivery);
      if (runId) journal.settled(runId, operationId, {error: !!parsed?.error});
      invoke('afterTool', {callId: call.id, result: response.content, error: parsed?.error || null});
      if (call.function.name.startsWith('cap_web_') && parsed?.status === 'needs_input') {
        invoke('interrupted', 'Web research is waiting for browser assistance. Complete the page with the in-chat assistance popup, then resume research.');
        chat.messages.push({id: crypto.randomUUID(), role: 'assistant', content: 'This research needs browser assistance. Use the assistance popup in this conversation to open the requested page, finish the login or verification, and continue the research here. Confidence remains low until this check is completed.', status: 'complete', webAssist: {jobId: parsed.jobId || null, handoffId: parsed.handoffId || null, url: parsed.url || null, reason: parsed.reason || null}});
        this.store.save(); return {waiting: {jobId: parsed.jobId, tracked: !!tasks}};
      }
      if (parsed?.permissionDenied) throw Error('Hosted MCP invocation declined. Choose a new approach or review permissions before continuing.');
      return null;
    };
    const automaticChecks = async () => {
      for (let i = 0; i < 5; i++) {
        const live = await this.ask('resolve', {}), context = {...live, tools: grounding.tools(live.tools)};
        const action = grounding.next(context.tools); if (!action) break;
        const call = {id: crypto.randomUUID(), type: 'function', function: {name: action.name, arguments: JSON.stringify(action.args)}};
        const waiting = await perform(call, context, {automatic: true, purpose: action.purpose});
        if (waiting) return waiting;
      }
      return null;
    };
    try {
      if (this.config.action !== 'compact') invoke('begin');
      if (tasks && chat.taskRecord && this.config.action !== 'compact') {
        journal = new RunJournal(this.store.root);
        runId = journal.begin({chatId, taskId: chat.taskRecord.id, policy: {revision: 'chat-execution/1', owner: 'local-owner', runtime: {pid: process.pid}}});
        tasks.change(chatId, task => {task.executionRunId = runId;});
      }
      let context = await this.ask('resolve', {});
      const system = context.system + (invoke('instructions') || '');
      if (this.config.action === 'compact') return {compression: await this.compact(chat, context, system, signal)};
      // Safe handoff (docs/secrets-policy.md): user-pasted credentials are vaulted at
      // ingest; persisted history keeps non-secret [[vault:...]] references.
      user = {id: this.config.requestToken||crypto.randomUUID(), role: 'user', content: core.sanitizeInput(this.config.text), status: 'complete', ...(this.config.hostContinuation?{hostContinuation:true}:{}), ...(this.config.input?{displayText:core.sanitizeInput(this.config.input.text),attachments:this.config.input.attachments}:{}), ...(grounding.active ? {groundingQuestion: grounding.question.slice(0, 500)} : {})};
      chat.messages.push(user); chat.lastSystem = system; chat.lastExecutionMode = 'chat'; this.store.save();
      if (grounding.active && context.tools.some(t => t.function.name === 'cap_memory_search')) {
        const call = {id: crypto.randomUUID(), type: 'function', function: {name: 'cap_memory_search', arguments: JSON.stringify({query: grounding.question.trim().slice(0, 500)})}};
        grounding.automatic.add('memory');
        await perform(call, {...context, tools: grounding.tools(context.tools)}, {automatic: true});
      }
      for (let round = 0; round < Math.min(grounding.active ? 12 : 6, this.config.automation?.maxRounds || 12); round++) {
        signal.throwIfAborted();
        if (invoke('round') === false) throw Error(tasks.record(chatId).reason);
        await this.boundary?.();
        // Revalidate changes to provider, tools and runner controls each round.
        context = await this.ask('resolve', {});
        context = {...context, tools: spoken.attempts || context.connection.modelTools===false ? [] : grounding.tools(context.tools)};
        const {connection: c, key, generation} = context;
        const fullPrompt=system+(invoke('guidance')||'')+'\n'+grounding.instructions()+'\n'+spoken.instructions();
        const plan=async(afterCompression=false)=>{
          const history=core.conversationHistory(chat);
          return planTurn({context,history,system:fullPrompt,text:this.config.text,
            flexible:round===0&&!trackTask&&!spoken.active&&!this.config.input&&!this.config.automation&&!this.config.observationOnly&&
              !chat.workflowSelection&&!chat.toolDiscovery&&!chat.taskRecord&&!require('./turn-plan.cjs').pendingTools(history),
            active:grounding.active, turns:afterCompression?1:history.filter(m=>m.role==='user').length,
            taskType:taskTypeFor({taskRecord:chat.taskRecord,mode:chat.lastExecutionMode}),
            measure:(messages,tools)=>this.ask('measure',{messages,tools})});
        };
        let choice=await plan(),compressed=false;
        if(choice.report.compress){
          try {
            await this.compact(chat,{...context,tools:choice.tools},choice.prompt,signal);
            compressed=true;
          } catch (error) {
            signal.throwIfAborted();
            if (!choice.report.fits || !error.message.startsWith('Compressed history still does not fit or did not reduce context.')) throw error;
          }
          choice=await plan(true);
        }
        if(!choice.report.fits)throw Error(fitSummary(choice.report));
        const {tools,reply,prompt,report}=choice;
        const nativeOptions=await this.ask('sessionOptions',{system:prompt});
        context={...context,tools};
        const build=()=>[{role:'system',content:core.resolveInput(prompt)},...core.conversationHistory(chat,{resolveSecrets:true})];
        const message = {id: crypto.randomUUID(), role: 'assistant', content: '', reasoning: '', status: 'writing',
          turnTrace:{...report,compressed,model:c.model,started:Date.now()}};
        chat.messages.push(message); beganReply = true; this.store.save();
        // Publish the empty message before deltas, so the first tokens have a UI target.
        await this.ask('checkpointReady', {});
        const guard = new OutputGuard(); let lastSave = Date.now(), result;
        try {
          // Point of use: vault references resolve to real values only in this request.
          result = await core.complete(c, key, build(), {...nativeOptions, maxTokens: reply, generation, tools, signal,
            onDelta: delta => {
              const loop = (delta.text && guard.observe('answer', delta.text)) || (delta.reasoning && guard.observe('reasoning', delta.reasoning));
              if (loop) {this.cancel(Error(loop.message)); throw Error(loop.message);}
              if (delta.text) message.content += delta.text;
              if (delta.reasoning) message.reasoning += delta.reasoning;
              this.delta({chatId, id: message.id, ...delta});
              if (Date.now() - lastSave > 500) {this.store.save(); lastSave = Date.now();}
            }});
        } catch (error) {message.status = signal.aborted || error.code === 'INFERENCE_INCOMPLETE' ? 'interrupted' : 'failed'; message.error = error.message; this.store.save(); throw error;}
        // Backstop: if the model echoes a credential back, it is vaulted before persisting.
        message.content = core.sanitizeInput(message.content);
        if (message.reasoning) message.reasoning = core.sanitizeInput(message.reasoning);
        if(result.omittedSettings?.length)message.omittedSettings=result.omittedSettings;
        message.turnTrace.elapsedMs=Date.now()-message.turnTrace.started;
        if(report.mode!=='full')(message.omittedSettings??=[]).push({id:'Optional tools',reason:fitSummary(report)});
        Object.assign(message, {status: spoken.active && !result.tool_calls.length ? 'writing' : 'complete', usage: result.usage, timings: result.timings, clientDecodeTokensPerSecond: result.clientDecodeTokensPerSecond, inputMeasurement: choice.count});
        if (result.tool_calls.length) message.tool_calls = result.tool_calls;
        this.store.save();
        if (!result.tool_calls.length) {
          if(await this.boundary?.())continue;
          if (grounding.needsRescue()) {
            // Retain the draft in the protected checkpoint, but do not use it as evidence or final history.
            message.groundingDraft = true; message.status = 'failed'; message.error = 'Unverified draft replaced while checking sources'; this.store.save();
            grounding.rescue(); const waiting = await automaticChecks(); if (waiting) return waiting;
            continue;
          }
          if (spoken.active) {
            const missing = spoken.missing(message.content);
            message.spokenAnswerCheck = spoken.metadata(missing);
            if (missing.length) {
              message.groundingDraft = true; message.status = 'failed';
              message.error = 'Spoken answer omitted a requested source field'; this.store.save();
              if (!spoken.attempts) {spoken.repair(missing); continue;}
              const error = Error('The spoken answer is incomplete after one repair. Review the question and source before retrying; no incomplete answer was played.');
              error.code = 'SPOKEN_ANSWER_INCOMPLETE'; throw error;
            }
            message.status = 'complete'; this.store.save();
          }
          const provenance = grounding.finish(message.content);
          if (provenance) {
            const {footer, ...metadata} = provenance; message.grounding = metadata; message.content += footer;
            this.delta({chatId, id: message.id, text: footer}); this.store.save();
          }
          invoke('proposed'); return {completion: {usage: result.usage, timings: result.timings}};
        }
        for (const call of result.tool_calls) {
          const waiting = await perform(call, context); if (waiting) return waiting;
        }
        const waiting = await automaticChecks(); if (waiting) return waiting;
      }
      throw Error('Tool round limit reached');
    } catch (error) {
      invoke('interrupted', error.message);
      if (!beganReply && user) {user.status = 'failed'; user.error = error.message; this.store.save();}
      throw error;
    } finally {
      if (runId) {const task = tasks.record(chatId); journal.finish(runId, ['complete', 'blocked', 'needs_review'].includes(task.status) ? task.status : 'interrupted', task.reason);}
    }
  }
}
module.exports = {ChatExecutor};
