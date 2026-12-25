'use strict';
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.InferintIntent=api;})(typeof window!=='undefined'?window:globalThis,function(){
// Item 7 (mode router): research and scheduling are real subsystems — the
// web research job engine and the durable Automations scheduler. The router
// must recognise them (conservatively: explicit phrases only) so a request
// routes to the right pipeline with a visible plain-English reason instead
// of silently falling into chat. Coding keeps precedence: "research and fix
// the bug in app.ts" is a coding request.
const RESEARCH_PHRASE=/^\s*(?:(?:please|can you|could you|would you|help me|i (?:want|need))\s+)*(?:to\s+)?(?:research|look into|investigate|find out about|do some research on)\b/i;
// "remind me (about) what/where/when/why/how/who ..." is a question, not a job.
const REMINDER_QUESTION=/^\s*(?:please\s+)?remind me\s+(?:about\s+)?(?:what|where|when|why|how|who)\b/i;
const SCHEDULING_PHRASE=/^\s*(?:(?:please|can you|could you|would you)\s+)*(?:remind me\s+(?:to|that|about|every|each|on)\b|schedule\b|\b(?:unattended|recurring|cron)\b|\b(?:run|execute|check|fetch|backup|report|job|task)\b[^\n]*\b(?:every|each)\s+(?:day|morning|evening|night|week|weekend|hour|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\bevery\s+(?:day|morning|evening|night|week|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b[^\n]*\b(?:run|execute|check|fetch|backup|report|job|task|unattended)\b)/i;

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
 if(!coding){
  if(RESEARCH_PHRASE.test(text))return {route:'research',confidence:'heuristic',reason:'This looks like a research request — the research engine will search and save cited sources as a research job. Pin Chat or Coding to override.'};
  if(!REMINDER_QUESTION.test(text)&&SCHEDULING_PHRASE.test(text))return {route:'scheduling',confidence:'heuristic',reason:'This looks like a recurring or unattended job — Automations is the durable scheduler and the router will not guess a schedule from free text. Pin Chat or Coding to override.'};
  return {route:'chat',confidence:'heuristic',reason:'No explicit implementation request detected. You can select Coding to override.'};
 }
 const direct=/^\s*(?:(?:please|can you|could you|would you|help me)\s+)*(?:fix|implement|refactor|debug|patch|edit|modify|update|add|create|write|build|develop|repair|run|test|continue|resume)\b/i.test(text);
 if(!direct||/\b(?:maybe|hypothetically|just discuss|do not execute|don't execute|and also)\b/i.test(text))return {route:'choose',confidence:'ambiguous',reason:'This could be discussion or a coding action. Choose a route before project changes.'};
 return {route:'coding',confidence:'heuristic',reason:'An implementation request and coding terms or filenames were detected.'};
}
// Item 7 (mode router): a research-routed request hands its topic to the web
// research job engine. Strip the leading research phrase so the query is the
// topic, not the verb; if nothing remains, the full text is the query.
function researchQuery(text) {
  const stripped = String(text)
    .replace(
      /^\s*(?:(?:please|can you|could you|would you|help me|i (?:want|need))\s+)*(?:to\s+)?(?:research|look into|investigate|find out about|do some research on)\s*[:—-]?\s*/i,
      '',
    )
    .trim();
  return stripped || String(text).trim();
}
return {codingIntent,analyzeIntent,researchQuery};
});
