'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{parseHTML}=require('linkedom');
function fixture(){const {document,window}=parseHTML('<html><body><div id="messages"></div><div id="voice-chat-slot"><section>Voice controls</section></div><form id="composer"><textarea id="input"></textarea><button id="send">Send</button></form></body></html>');
 const selectPrototype=Object.getPrototypeOf(document.createElement('select'));Object.defineProperty(selectPrototype,'value',{configurable:true,get(){return [...this.querySelectorAll('option')].find(o=>o.selected)?.value||this.querySelector('option')?.value||'';},set(value){for(const option of this.querySelectorAll('option'))option.selected=option.value===value;}});
 window.HTMLElement.prototype.showModal=function(){this.open=true;};window.HTMLElement.prototype.close=function(){this.dispatchEvent(new window.Event('close'));};
 const requests=[],speech=[],chat={id:'one',messages:[],attachments:[],composeAttachments:[]},state={chat,view:'chat',canSend:true,busy:false,features:[]};let capture={active:false},controller;
 let playback={active:false};window.InferintSpeech={captureState:()=>capture,cancelCapture:async()=>{speech.push('cancel');capture={active:false};},dictate:async value=>speech.push(value),refresh:async()=>{},playbackState:()=>playback,stopPlayback:async()=>{speech.push('stop-audio');playback={active:false};}};
 const context=vm.createContext({document,window,MutationObserver:window.MutationObserver,Event:window.Event});vm.runInContext(fs.readFileSync(require.resolve('../src/renderer/composer.js'),'utf8'),context);controller=window.InferintComposer;
 controller.init({selection:()=>state,ensureChat:async()=>state.chat.id,error:()=>{},refresh:async()=>controller.render(),call:async(name,p)=>{requests.push({name,p});if(name==='chat-attachment-remove'){chat.composeAttachments=[];return {};}if(name==='chat-attachment-preview'){const a=chat.attachments.find(x=>x.id===p.id);return {kind:a?.kind||'text',name:'notes.txt',text:'<script>not executable</script>',url:a?.kind==='image'?'data:image/png;base64,AA':undefined};}return {cancelled:true};}});
 return {document,window,state,chat,requests,speech,controller,capture:value=>{capture=value;},playback:value=>{playback=value;}};
}
const item={id:'input-1',name:'notes.txt',kind:'text',mime:'text/plain',bytes:4,sha256:'a'.repeat(64)};
test('composer attaches through the scoped file picker and keeps existing voice controls in the form',async()=>{
 const f=fixture();assert.equal(f.document.getElementById('voice-chat-slot').closest('form').id,'composer');assert.equal(f.document.getElementById('composer-voice-controls').open,undefined);await f.document.getElementById('attach-file').onclick();assert.equal(f.requests[0].name,'chat-attachment-add');assert.equal(f.requests[0].p.chatId,'one');assert.equal(f.requests.length,1);
});
test('attachment chips preview inert originals and removal updates the pending draft only',async()=>{
 const f=fixture();f.chat.attachments=[item];f.chat.composeAttachments=[item.id];f.controller.render();assert.equal(f.controller.attachmentIds()[0],item.id);const chip=f.document.querySelector('.attachment-chip');await chip.querySelector('button').onclick();assert.equal(f.document.querySelector('dialog pre').textContent,'<script>not executable</script>');assert.equal(f.document.querySelectorAll('dialog script').length,0);await chip.querySelector('[aria-label]').onclick();assert.equal(f.chat.composeAttachments.length,0);assert.equal(f.requests.at(-1).name,'chat-attachment-remove');
});
test('source records decorate the original question and answer with links without repeating the evidence body',()=>{
 const f=fixture();f.chat.messages=[{id:'u',role:'user',content:'Question plus very long private evidence',displayText:'What is the code?',attachments:[item]},{id:'a',role:'assistant',content:'E42',grounding:{kind:'attachments',sources:[item]}}];const messages=f.document.getElementById('messages');messages.innerHTML='<article data-message-id="u"><div class="content">Question plus very long private evidence</div></article><article data-message-id="a"><div class="content">E42</div></article>';f.controller.decorate();assert.equal(messages.querySelector('.content').textContent,'What is the code?');assert.equal(messages.querySelectorAll('.chat-source-list').length,2);assert.match(messages.querySelector('details').textContent,/private evidence/);f.controller.decorate();assert.equal(messages.querySelectorAll('.chat-source-list').length,2);
});
test('dictation uses the main input, requires explicit speech enablement and cancels on conversation changes',async()=>{
 const f=fixture();assert.equal(f.document.getElementById('composer-dictate').disabled,true);f.state.features=['speech.stt','speech.tts','speech.microphone'].map(id=>({id,effective:true}));f.controller.render();await f.document.getElementById('composer-dictate').onclick();assert.equal(f.speech[0].inputId,'input');assert.equal(f.speech[0].statusId,'composer-status');f.capture({active:true,target:'input'});f.controller.render();assert.equal(f.document.getElementById('send').disabled,true);f.capture({active:false});f.controller.render();assert.equal(f.document.getElementById('send').disabled,false);f.capture({active:true,target:'input'});f.state.chat={id:'two',messages:[]};f.controller.render();assert.ok(f.speech.includes('cancel'));
});
test('attached sources keep unsent question recovery without overwriting current typing',()=>{
 const f=fixture();f.chat.attachments=[item];f.chat.composeAttachments=[item.id];f.chat.pendingAttachmentInput={text:'Unsent question'};f.controller.render();assert.equal(f.document.getElementById('send').disabled,false);f.document.getElementById('input').value='New typing';f.document.getElementById('restore-attachment-question').onclick();assert.equal(f.document.getElementById('input').value,'New typing');f.document.getElementById('input').value='';f.document.getElementById('restore-attachment-question').onclick();assert.equal(f.document.getElementById('input').value,'Unsent question');
});
test('composer exposes cancellation for dictation and direct playback without leaving the conversation',async()=>{
 const f=fixture();f.capture({active:true,target:'input'});f.controller.render();assert.equal(f.document.getElementById('composer-cancel-dictation').hidden,false);await f.document.getElementById('composer-cancel-dictation').onclick();assert.ok(f.speech.includes('cancel'));assert.equal(f.document.getElementById('composer-cancel-dictation').hidden,true);f.playback({pending:true});f.controller.render();assert.equal(f.document.getElementById('composer-stop-audio').hidden,false);await f.document.getElementById('composer-stop-audio').onclick();assert.ok(f.speech.includes('stop-audio'));assert.equal(f.document.getElementById('composer-stop-audio').hidden,true);assert.equal(f.requests.length,0);
});

test('PDF preview offers scoped cached reuse for a follow-up question',async()=>{
 const f=fixture(),pdf={...item,kind:'pdf',mime:'application/pdf',name:'spec.pdf'};f.chat.attachments=[pdf];f.chat.composeAttachments=[pdf.id];f.controller.render();await f.document.querySelector('.attachment-chip button').onclick();const reuse=[...f.document.querySelectorAll('dialog button')].find(b=>b.textContent==='Use in next message');assert.ok(reuse);await reuse.onclick();assert.equal(f.requests.at(-1).name,'chat-attachment-reuse');assert.equal(f.requests.at(-1).p.id,pdf.id);assert.equal(f.requests.at(-1).p.chatId,'one');assert.equal(f.document.querySelector('dialog'),null);
});
test('image sources decorate with a thumbnail and a right-click follow-up menu',async()=>{
 const f=fixture(),img={...item,kind:'image',mime:'image/png',name:'scene.png'};
 f.chat.attachments=[img];f.chat.messages=[{id:'u',role:'user',content:'What is this?',displayText:'What is this?',attachments:[img]}];
 const messages=f.document.getElementById('messages');messages.innerHTML='<article data-message-id="u"><div class="content">What is this?</div></article>';
 f.controller.decorate();
 const button=messages.querySelector('.chat-source-list button'),thumb=button.querySelector('img.chat-image-thumb');
 assert.ok(thumb,'thumbnail placeholder attached');assert.equal(thumb.hidden,true);
 await new Promise(r=>setTimeout(r,0));assert.equal(thumb.hidden,false);assert.equal(thumb.getAttribute('src'),'data:image/png;base64,AA');
 button.dispatchEvent(new f.window.Event('contextmenu',{cancelable:true}));
 const dialog=f.document.querySelector('dialog');assert.ok(dialog,'context menu opened');
 assert.deepEqual([...dialog.querySelectorAll('button')].map(b=>b.textContent),['Describe in detail','Extract text (OCR)','Open original file','Open image studio','Close']);
 await [...dialog.querySelectorAll('button')].find(b=>b.textContent==='Describe in detail').onclick();
 const reuse=f.requests.find(r=>r.name==='chat-attachment-reuse');assert.ok(reuse);assert.equal(reuse.p.id,img.id);assert.equal(reuse.p.chatId,'one');
 assert.match(f.document.getElementById('input').value,/Describe this image in detail/);
 assert.equal(f.document.querySelector('dialog'),null);
});
