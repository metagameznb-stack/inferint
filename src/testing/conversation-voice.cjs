'use strict';
const assert=require('node:assert/strict');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function qualify({js,call,wait,chatId,win,root}){
 await call('speech-enable',true);await call('speech-prepare',{chatId});
 await js('setView("chat");document.getElementById("input").value="KEEP_TYPED_DRAFT";document.getElementById("voice-start").click()');
 await wait(()=>js('window.InferintConversationVoice.state().active'));
 const down=()=>js('document.getElementById("voice-talk").dispatchEvent(new KeyboardEvent("keydown",{key:" ",bubbles:true}));true'),up=()=>js('document.getElementById("voice-talk").dispatchEvent(new KeyboardEvent("keyup",{key:" ",bubbles:true}));true');
 await down();await wait(()=>js('window.InferintSpeech.captureState().active&&!window.InferintSpeech.captureState().pending'));await pause(3500);await up();
 await wait(()=>js('window.InferintSpeech.playbackState().scope==="voice"&&window.InferintSpeech.playbackState().active'));
 if(win&&root)await require('node:fs/promises').writeFile(require('node:path').join(root,'conversation-voice.png'),(await win.webContents.capturePage()).toPNG());
 const first=await js('window.InferintConversationVoice.state()');assert.ok(first.transcript.length>10);assert.ok(first.messageId);assert.equal(await js('document.getElementById("input").value'),'KEEP_TYPED_DRAFT');assert.equal(await js('window.InferintSpeech.captureState().active'),false);
 // Pressing Talk cancels audio before the next microphone stream is opened.
 await down();await wait(()=>js('window.InferintSpeech.captureState().active&&!window.InferintSpeech.captureState().pending'));assert.equal(await js('window.InferintSpeech.playbackState().active'),false);await js('document.getElementById("voice-stop").click()');await wait(()=>js('!window.InferintConversationVoice.state().active&&!window.InferintSpeech.captureState().active'));await up();const stopped=await call('bootstrap'),before=stopped.chats.find(c=>c.id===chatId).messages.length;
 await pause(250);assert.equal((await call('bootstrap')).chats.find(c=>c.id===chatId).messages.length,before);
 // A fresh complete turn returns to Ready after actual audio acknowledgements.
 await js('document.getElementById("voice-start").click()');await wait(()=>js('window.InferintConversationVoice.state().active'));await down();await wait(()=>js('window.InferintSpeech.captureState().active&&!window.InferintSpeech.captureState().pending'));await pause(3500);await up();await wait(()=>js('window.InferintConversationVoice.state().phase==="ready"&&!!window.InferintConversationVoice.state().messageId'));
 await down();await wait(()=>js('window.InferintSpeech.captureState().active'));await js('setView("speech")');await wait(()=>js('!window.InferintConversationVoice.state().active&&!window.InferintSpeech.captureState().active'));await up();
 const final=(await call('bootstrap')).chats.find(c=>c.id===chatId),users=final.messages.filter(m=>m.role==='user'),answers=final.messages.filter(m=>m.role==='assistant'&&m.status==='complete');assert.equal(users.length,2);assert.equal(answers.length,2);assert.ok(answers.every(m=>/local voice reply/.test(m.content)));await js('setView("cowork")');
 return {passed:true,recordedFakeMicrophone:true,physicalDevice:false,hostTranscript:true,normalChatPersistence:true,automaticSpeech:true,interruptByTalk:true,stopDiscardsHeldTurn:true,lateReleaseRejected:true,typedDraftPreserved:true,playbackReturnsReady:true,viewChangeStopsCapture:true,completedTurns:2};
}
module.exports={qualify};
