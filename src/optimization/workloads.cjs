'use strict';
const {hash}=require('../observability/journal.cjs');
const PROMPTS={chat:[
 'Explain how a hash table resolves collisions. Include worked examples, resizing and practical tradeoffs. Write at least 500 words.',
 'Describe a practical backup and restoration procedure, including verification, failure handling and recovery. Write at least 500 words.',
 'Explain how an operating system schedules CPU work, with examples of contention and latency. Write at least 500 words.'
],coding:[
 'Implement and explain a Python LRU cache. Include its interface, operations, examples and complexity. Write at least 500 words.',
 'Implement and explain a Python parser for a small key-value configuration format. Include validation and examples. Write at least 500 words.',
 'Explain and implement a bounded work queue in Python. Include backpressure, shutdown and error handling. Write at least 500 words.'
]};
const EXTRA_GATES=['prefill','output_agreement','calibration','single_lever'];
function workload(mode,context){
 if(!Object.hasOwn(PROMPTS,mode)||!Number.isSafeInteger(context)||context<2048||context>16384)throw Error('Choose Chat or Coding on a 2K–16K single-user context');
 const contract={schema:'inferint.optimization-workload/1',workload:mode,contextTokens:context,maxTokens:256,repetitions:6,warmups:1,concurrency:1,temperature:0,seed:42,mode:'cold',systemPrompt:'You are a helpful assistant. Follow the user instructions exactly.',prompts:PROMPTS[mode],capacityDepths:[.05,.5,.9],capacityFractions:[.5,.95],qualityPolicy:'exact-synthetic-and-greedy-agreement/1',implementation:require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync(require.resolve('./benchmark.cjs'))).digest('hex')};
 return {...contract,hash:hash(contract)};
}
function candidates(current){
 // No allocation growth: generation/prompt threads decrease; all tensor shapes stay fixed.
 const key='threads',n=current[key];if(!Number.isInteger(n)||n<2)return [];
 return [...new Set([Math.max(1,Math.floor(n*.75)),Math.max(1,Math.floor(n*.5))])].filter(v=>v<n).map(v=>({[key]:v}));
}
module.exports={workload,candidates,EXTRA_GATES};
