'use strict';
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.InferintIntent=api;})(typeof window!=='undefined'?window:globalThis,function(){
function codingIntent(text,mode='auto'){
 if(!['auto','chat','coding'].includes(mode))throw Error('Unknown prompt mode');
 if(mode!=='auto')return mode==='coding';
 // Route explicit implementation requests conservatively. Chat is always an override.
 if(/^\s*(?:explain|describe|what\b|why\b|how (?:do|does|can|would|should|to)\b|teach|show me (?:an example|how))/.test(text.toLowerCase()))return false;
 if(/^\s*(?:can|could|would) you (?:please )?(?:explain|describe|teach)\b/i.test(text)||/\b(?:just|only) (?:explain|describe|show)\b/i.test(text))return false;
 const action=/\b(fix|implement|refactor|debug|patch|edit|modify|update|add|create|write|build|develop|repair|run|test|continue|resume)\b/i;
 const code=/\b(code|coding|repo(?:sitory)?|codebase|unit tests?|test suite|regression|function|class|endpoint|API|Python|JavaScript|TypeScript|React|CSS|HTML|SQL|script|compiler|compilation|login bug|software bug|bug|failing tests?)\b|\b[\w.-]+\.(?:py|js|jsx|ts|tsx|cjs|mjs|rs|go|java|cpp|cs|html|css|sql|md|json|yaml|yml|toml|ps1|sh)\b/i;
 return action.test(text)&&code.test(text);
}

function analyzeIntent(text,mode='auto'){
 const coding=codingIntent(text,mode);
 if(mode==='chat')return {route:'chat',confidence:'explicit',reason:'Chat was selected; no project tools will be activated.'};
 if(mode==='coding')return {route:'coding',confidence:'explicit',reason:'Coding was selected; approved workspace permissions are required.'};
 if(!coding)return {route:'chat',confidence:'heuristic',reason:'No explicit implementation request detected. You can select Coding to override.'};
 const direct=/^\s*(?:(?:please|can you|could you|would you|help me)\s+)*(?:fix|implement|refactor|debug|patch|edit|modify|update|add|create|write|build|develop|repair|run|test|continue|resume)\b/i.test(text);
 if(!direct||/\b(?:maybe|hypothetically|just discuss|do not execute|don't execute|and also)\b/i.test(text))return {route:'choose',confidence:'ambiguous',reason:'This could be discussion or a coding action. Choose a route before project changes.'};
 return {route:'coding',confidence:'heuristic',reason:'An implementation request and coding terms or filenames were detected.'};
}
return {codingIntent,analyzeIntent};
});
