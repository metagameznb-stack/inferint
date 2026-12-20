'use strict';
(()=>{
 const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
 let options,owner=null,pending=false,modeOwner=null,modeByChat=new Map();
 const $=id=>document.getElementById(id),selected=()=>options.selection(),refs=()=>{const c=selected().chat;return (c?.composeAttachments||[]).map(id=>c.attachments?.find(a=>a.id===id)).filter(Boolean);};
 function message(text){$('composer-status').textContent=text||'';}
 async function visualPicker(){
  const dialog=node('dialog');dialog.className='attachment-dialog';dialog.append(node('h3','Visual input'),node('p','Choose a source for this conversation. Each question takes a fresh sample; selecting a source does not authorize visual actions.'));
  const url=node('input');url.type='url';url.placeholder='https://example.com';url.setAttribute('aria-label','Browser address');dialog.append(url);
  const windows=node('select');windows.setAttribute('aria-label','Selected screen window');dialog.append(windows);
  const add=async kind=>{const chatId=await options.ensureChat();for(const a of refs().filter(a=>a.kind==='visual'))await options.call('chat-attachment-remove',{chatId,id:a.id,keepSource:true});await options.call('chat-visual-add',{chatId,kind});await options.refresh();dialog.close();$('composer-visual-controls').open=true;message('Visual source attached. Send a question or start voice conversation.');};
  const action=(label,fn)=>{const button=node('button',label);button.type='button';button.onclick=()=>operation(fn);dialog.append(button);};
  action('Use webcam',async()=>{await options.ensureChat();await options.call('chat-visual-enable','camera');$('composer-visual-controls').open=true;await window.InferintCapture.start({composer:true});if(window.InferintCapture.state().active)await add('camera');});
  action('List windows',async()=>{await options.call('chat-visual-enable','pc');const list=await options.call('cowork-pc-list');windows.replaceChildren();for(const item of list){const option=node('option',item.title);option.value=item.id;windows.append(option);}});
  action('Use selected window',async()=>{if(!windows.value)throw Error('List and choose a window first');await options.call('cowork-pc-select',{id:windows.value});await add('pc');});
  action('Open browser source',async()=>{await options.call('chat-visual-enable','browser');await options.call('cowork-browser-open',{url:url.value});await add('browser');});
  action('Use video file',async()=>{await options.call('chat-visual-enable','video');const result=await options.call('cowork-video-open');if(!result?.cancelled)await add('video');});
  action('Stop visual source',async()=>{await window.InferintCapture?.stop();await options.call('cowork-stop');await options.call('cowork-video-stop');dialog.close();message('Visual capture stopped. Remove an expired source before sending.');});
  const close=node('button','Close');close.type='button';close.onclick=()=>dialog.close();dialog.append(close);dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);dialog.showModal();
 }
 async function operation(fn){if(pending)return;pending=true;render();try{await fn();}catch(error){message(error.message);options.error?.(error.message);}finally{pending=false;render();}}
 async function preview(chatId,source){
  try{const data=await options.call('chat-attachment-preview',{chatId,id:source.id}),dialog=node('dialog');dialog.className='attachment-dialog';dialog.append(node('h3',data.name));
   if(data.kind==='image'&&/^data:image\/(png|jpeg);base64,/.test(data.url||'')){const image=node('img');image.src=data.url;image.alt=data.name;dialog.append(image);}else dialog.append(node('pre',data.text||''));
   const folder=node('button','Show file'),close=node('button','Close');folder.type=close.type='button';folder.hidden=data.kind==='visual';folder.onclick=()=>options.call('chat-attachment-show',{chatId,id:source.id}).catch(error=>message(error.message));if(data.kind==='pdf'){const reuse=node('button','Use in next message');reuse.type='button';reuse.onclick=()=>operation(async()=>{await options.call('chat-attachment-reuse',{chatId,id:source.id});dialog.close();await options.refresh();message('PDF queued again. Cached pages will be reused for your next question.');});dialog.append(reuse);}close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove());dialog.append(folder,close);document.body.append(dialog);dialog.showModal();
  }catch(error){message(error.message);options.error?.(error.message);}
 }
 const thumbCache=new Map();
 function thumbnail(button,chat,a){const key=chat.id+':'+a.id;if(thumbCache.has(key))return;thumbCache.set(key,true);
  const img=node('img');img.className='chat-image-thumb';img.alt='';img.hidden=true;button.prepend(img);
  options.call('chat-attachment-preview',{chatId:chat.id,id:a.id}).then(data=>{if(data&&data.url){img.src=data.url;img.hidden=false;}}).catch(()=>{img.remove();thumbCache.delete(key);});}
 function followupPrompt(imageMode){return imageMode==='ocr'?'Extract all text from this image verbatim. If it contains no text, describe what the image shows.':'Describe this image in detail. If the image contains text, transcribe it, then explain what it shows.';}
 async function imageFollowup(chat,a,imageMode){await options.call('chat-attachment-reuse',{chatId:chat.id,id:a.id});await options.refresh();
  const mode=$('attachment-image-mode');if(mode)mode.value=imageMode;
  $('input').value=followupPrompt(imageMode);
  const form=$('composer');if(form.requestSubmit)form.requestSubmit();else if(form.onsubmit)form.onsubmit(new Event('submit',{cancelable:true}));}
 function imageMenu(chat,a){const dialog=node('dialog');dialog.className='attachment-dialog';dialog.append(node('h3',a.name||'Image'));
  const act=(label,fn)=>{const b=node('button',label);b.type='button';b.onclick=async()=>{if(dialog.open)dialog.close();dialog.remove();try{await fn();}catch(e){message(e.message);options.error?.(e.message);}};dialog.append(b);};
  act('Describe in detail',()=>imageFollowup(chat,a,'describe'));
  act('Extract text (OCR)',()=>imageFollowup(chat,a,'ocr'));
  act('Open original file',()=>options.call('chat-attachment-show',{chatId:chat.id,id:a.id}));
  act('Open image studio',()=>options.openImageStudio?.());
  const close=node('button','Close');close.type='button';close.onclick=()=>{if(dialog.open)dialog.close();dialog.remove();};dialog.append(close);
  document.body.append(dialog);dialog.showModal();}
 function decorate(){if(!options)return;const chat=selected().chat;if(!chat)return;for(const el of $('messages').querySelectorAll('[data-message-id]')){
  const m=chat.messages.find(m=>m.id===el.dataset.messageId);if(!m)continue;const sources=m.attachments||m.grounding?.attachmentSources||(m.grounding?.kind==='attachments'?m.grounding.sources:null);if(!sources?.length||el.querySelector('.chat-source-list'))continue;
  if(typeof m.displayText==='string')el.querySelector('.content').textContent=m.displayText;
  const list=node('div');list.className='chat-source-list';list.append(node('small',m.role==='user'?'Attached sources':'Sources used'));
  for(const a of sources){const button=node('button',a.name);button.type='button';button.onclick=()=>preview(chat.id,a);
   if(a.kind==='image'){thumbnail(button,chat,a);button.addEventListener('contextmenu',e=>{e.preventDefault();imageMenu(chat,a);});}
   list.append(button);}el.append(list);
  if(m.role==='user'){const evidence=node('details');evidence.className='attachment-evidence';evidence.append(node('summary','Evidence sent with this question'),node('pre',m.content));el.append(evidence);}
 }}
 function render(){if(!options)return;const s=selected(),chat=s.chat,id=chat?.id||null,capture=window.InferintSpeech?.captureState(),items=refs(),images=items.some(a=>a.kind==='image'),features=s.features||[];
  if(owner!==id){if(owner&&window.InferintCapture?.state().owner==='chat')window.InferintCapture.stop().catch(()=>{});if(owner&&capture?.target==='input'&&(capture.active||capture.pending))window.InferintSpeech.cancelCapture().catch(()=>{});owner=id;message('');}
  if(modeOwner!==id){if(modeOwner)modeByChat.set(modeOwner,$('attachment-image-mode').value);modeOwner=id;$('attachment-image-mode').value=chat?.composeDraft?.imageMode||modeByChat.get(id)||'describe';$('composer-source-tools').checked=!!chat?.composeDraft?.sourceTools;}
  const recording=!!(capture?.active||capture?.pending||capture?.finishing),locked=pending||s.busy||recording,speech=['speech.stt','speech.tts','speech.microphone'].every(id=>features.find(f=>f.id===id)?.effective),vision=images||items.some(a=>a.kind==='pdf');
  $('composer-visual-source').disabled=locked;$('composer-visual-clear').disabled=locked;$('composer-visual-clear').hidden=!chat?.composeVisual;$('composer-visual-label').textContent=chat?.composeVisual?'Selected visual source: '+chat.composeVisual.label+' · fresh samples per question':'';$('composer-source-tools').disabled=locked;
  $('attach-file').disabled=locked;$('composer-dictate').disabled=locked||!speech||recording&&capture.target!=='input';$('composer-dictate').textContent=recording&&capture.target==='input'?'Finish dictation':'Dictate';
  $('composer-voice').disabled=pending||!speech||s.busy&&$('voice-stop')?.hidden!==false;
  $('composer-cancel-dictation').hidden=!recording||capture?.target!=='input';const playback=window.InferintSpeech?.playbackState?.();$('composer-stop-audio').hidden=!playback?.active&&!playback?.pending;
  $('composer-enable-speech').hidden=speech;$('composer-enable-speech').disabled=locked;$('composer-enable-vision').hidden=!vision||!!features.find(f=>f.id==='vision.image')?.effective;$('composer-enable-vision').disabled=locked;
  $('attachment-image-mode').hidden=!images;$('attachment-image-mode').disabled=locked;
  $('send').disabled=(s.canSend===false&&!s.busy)||pending||recording||(s.busy&&items.length>0);
  const list=$('composer-attachments'),revision=JSON.stringify([id,items.map(a=>[a.id,a.name]),locked]);if(list.dataset.revision!==revision){list.dataset.revision=revision;list.replaceChildren();for(const a of items){const chip=node('span');chip.className='attachment-chip';const view=node('button',a.name),remove=node('button','Remove');view.type=remove.type='button';view.onclick=()=>preview(id,a);remove.setAttribute('aria-label','Remove '+a.name);remove.disabled=locked;remove.onclick=()=>operation(async()=>{await options.call('chat-attachment-remove',{chatId:id,id:a.id});await options.refresh();});chip.append(view,remove);list.append(chip);}}
  $('restore-attachment-question').hidden=!chat?.pendingAttachmentInput&&!chat?.pendingVoiceInput;
  $('restore-attachment-question').disabled=locked;
  decorate();
 }
 function init(value){options=value;const form=$('composer'),toolbar=node('div'),list=node('div'),status=node('p'),help=node('small'),imageMode=node('select');toolbar.className='composer-tools';list.id='composer-attachments';status.id='composer-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');help.textContent='PDF up to 2 GiB (processing depends on available resources) · Office/audio (20 MiB; audio up to 10 min) · text/code · PNG/JPEG · up to 8 files. Large PDFs use indexed excerpts; scanned pages require vision. Figures/layout are not interpreted.';
  const button=(id,label,fn)=>{const b=node('button',label);b.id=id;b.type='button';b.onclick=fn;toolbar.append(b);return b;};
  button('attach-file','Attach file or image',()=>operation(async()=>{const chatId=await options.ensureChat();const result=await options.call('chat-attachment-add',{chatId});await options.refresh();if(!result.cancelled)message('Attached '+result.name+'. Add a question and send.');}));
  button('composer-visual-source','Camera / screen / video',()=>visualPicker());
  button('composer-visual-clear','Detach visual source',()=>operation(async()=>{await options.call('chat-visual-clear',{chatId:selected().chat.id});await options.refresh();message('Visual source detached.');}));const visualLabel=node('p');visualLabel.id='composer-visual-label';status.after?.(visualLabel);toolbar.append(visualLabel);
  const tools=node('input'),toolsLabel=node('label');tools.type='checkbox';tools.id='composer-source-tools';toolsLabel.append(tools,document.createTextNode(' Use enabled tools with sources'));toolsLabel.title='Allows currently enabled research and tools for this source question. Source excerpts may be sent to those services; existing permissions still apply.';tools.onchange=()=>{options.saveDraft?.().catch(error=>message(error.message));window.InferintConversationVoice?.stop().catch(()=>{});};toolbar.append(toolsLabel);
  button('composer-dictate','Dictate',()=>operation(async()=>{await options.ensureChat();await window.InferintSpeech.dictate({inputId:'input',statusId:'composer-status'});}));
  button('composer-voice','Voice conversation',()=>operation(async()=>{await options.ensureChat();$('composer-voice-controls').open=true;if(!$('voice-start').hidden)$('voice-start').click();else $('voice-talk').focus();}));
  button('composer-cancel-dictation','Cancel dictation',async()=>{try{await window.InferintSpeech.cancelCapture();message('Dictation cancelled. Your typed draft is retained.');}catch(error){message(error.message);}render();});
  button('composer-stop-audio','Stop audio',async()=>{try{await window.InferintSpeech.stopPlayback();message('Audio stopped.');}catch(error){message(error.message);}render();});
  button('composer-enable-speech','Enable speech',()=>operation(async()=>{await options.call('speech-enable',true);await window.InferintSpeech.refresh();await options.refresh();message('Speech enabled. Dictate, start voice conversation or read an answer aloud.');}));
  button('composer-enable-vision','Enable vision',()=>operation(async()=>{await options.call('vision-enable',true);await options.refresh();message('Vision enabled. Your existing model and compute preferences are retained.');}));
  button('restore-attachment-question','Restore unsent question',()=>{const draft=selected().chat?.pendingAttachmentInput||selected().chat?.pendingVoiceInput,text=draft?.text;if(!text)return;if($('input').value.trim()&&$('input').value!==text){message('Your current draft is not empty. Save or clear it before restoring the unsent question.');return;}$('input').value=text;$('input').dispatchEvent(new Event('input',{bubbles:true}));$('input').focus();});
  imageMode.id='attachment-image-mode';imageMode.setAttribute('aria-label','Image attachment analysis');for(const [value,label]of [['describe','Ask about image'],['ocr','Extract image text (OCR)']]){const option=node('option',label);option.value=value;imageMode.append(option);}imageMode.onchange=()=>{if(owner)modeByChat.set(owner,imageMode.value);options.saveDraft?.().catch(error=>message(error.message));window.InferintConversationVoice?.stop().catch(()=>{});};toolbar.append(imageMode);
  const voice=$('voice-chat-slot');form.prepend(toolbar,list,status,help);if(voice){const details=node('details');details.id='composer-voice-controls';details.append(node('summary','Voice controls and settings'),voice);form.prepend(details);}
  const visual=node('details'),slot=node('div');visual.id='composer-visual-controls';slot.id='composer-camera-preview-slot';visual.append(node('summary','Visual source preview'),slot);form.prepend(visual);
  window.addEventListener('inferint-camera-status',event=>{if(selected().view==='chat')message(event.detail);});
  window.addEventListener('inferint-capture',render);window.addEventListener('inferint-playback',render);window.addEventListener('inferint-speech-status',event=>{if(selected().view==='chat')message(event.detail.text);});
  new MutationObserver(decorate).observe($('messages'),{childList:true});render();
 }
 window.InferintComposer={init,render,decorate,attachmentIds:()=>refs().map(a=>a.id),imageMode:()=>$('attachment-image-mode')?.value||'describe',sourceTools:()=>!!$('composer-source-tools')?.checked,visualKind:()=>refs().find(a=>a.kind==='visual')?.sourceKind||selected().chat?.composeVisual?.kind||null};
})();
