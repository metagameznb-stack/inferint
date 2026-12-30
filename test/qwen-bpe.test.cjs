"use strict";
// Pairs src/context/qwen-bpe.cjs: tokenizer metadata validation, the byte-level
// BPE counter, and the cached local estimator used for token counting.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {counter,localEstimator}=require('../src/context/qwen-bpe.cjs');

function symbols(){
	const out=[];let next=256;
	for(let i=0;i<256;i++){
		if(i<33||(i>126&&i<161)||i===173)out.push(String.fromCodePoint(next++));
		else out.push(String.fromCodePoint(i));
	}
	return out;
}
function baseInfo(extra={}){
	return {
		'tokenizer.ggml.pre':'qwen2',
		'tokenizer.ggml.model':'gpt2',
		'tokenizer.ggml.merges':extra.merges||[],
		'tokenizer.ggml.tokens':symbols().concat(extra.tokens||[]),
	};
}

test('counter rejects foreign or malformed tokenizer metadata',()=>{
	assert.throws(()=>counter({...baseInfo(),'tokenizer.ggml.pre':'llama'}),/Unrecognized tokenizer metadata/);
	assert.throws(()=>counter({...baseInfo(),'tokenizer.ggml.model':'llama'}),/Unrecognized tokenizer metadata/);
	assert.throws(()=>counter({...baseInfo(),'tokenizer.ggml.merges':'nope'}),/Unrecognized tokenizer metadata/);
	assert.throws(()=>counter({...baseInfo(),'tokenizer.ggml.tokens':'nope'}),/Unrecognized tokenizer metadata/);
	assert.throws(()=>counter({...baseInfo(),'tokenizer.ggml.merges':new Array(300001).fill('x')}),/Unrecognized tokenizer metadata/);
	assert.throws(()=>counter({...baseInfo(),'tokenizer.ggml.tokens':new Array(350001).fill('x')}),/Unrecognized tokenizer metadata/);
	assert.throws(()=>counter({...baseInfo(),'tokenizer.ggml.tokens':symbols().slice(0,255)}),/Incomplete tokenizer vocabulary/);
});

test('counter rejects merges that are not in-vocabulary byte pairs',()=>{
	const info=baseInfo({tokens:['HI']});
	assert.throws(()=>counter({...info,'tokenizer.ggml.merges':[42]}),/Invalid tokenizer merge/);
	assert.throws(()=>counter({...info,'tokenizer.ggml.merges':['a '.repeat(512)+'HI']}),/Invalid tokenizer merge/); // >1024 chars
	assert.throws(()=>counter({...info,'tokenizer.ggml.merges':[' HI']}),/Invalid tokenizer merge/); // leading space
	assert.throws(()=>counter({...info,'tokenizer.ggml.merges':['HI']}),/Invalid tokenizer merge/); // no space
	assert.throws(()=>counter({...info,'tokenizer.ggml.merges':['a b']}),/Invalid tokenizer merge/); // result 'ab' not in vocab
	assert.throws(()=>counter({...info,'tokenizer.ggml.merges':['H  I']}),/Invalid tokenizer merge/); // double space -> 'H I' not in vocab
	// a merge whose result IS in the vocabulary constructs cleanly
	assert.doesNotThrow(()=>counter({...info,'tokenizer.ggml.merges':['H I']}));
});

test('counter merges in rank order and bounds long pieces',()=>{
	// 'A B' ranked before 'AB C' -> 'ABC' collapses to one token
	const first=counter(baseInfo({tokens:['AB','ABC'],merges:['A B','AB C']}));
	assert.equal(first('ABC'),1);
	// only 'B C' is a merge -> 'ABC' stays two tokens (A + BC)
	const second=counter(baseInfo({tokens:['BC'],merges:['B C']}));
	assert.equal(second('ABC'),2);
	// no merges at all -> raw byte symbols
	const none=counter(baseInfo());
	assert.equal(none('HI'),2);
});

test('counter caches pieces and counts oversized bytes literally',()=>{
	const count=counter(baseInfo({tokens:['HI'],merges:['H I']}));
	assert.equal(count(''),0);
	assert.equal(count('HI'),1);
	assert.equal(count('HI\nHI'),3); // pieces 'HI', '\n', 'HI' — repeated pieces counted consistently
	assert.equal(count('a'.repeat(200)),200); // >128 bytes counted literally
});

test('localEstimator returns bounded estimates and caches /api/show per model identity',async()=>{
	const info=baseInfo({tokens:['HI'],merges:['H I']});
	const c={base:'http://127.0.0.1:11434',model:'m',version:'v1',native:{tags:{models:[{name:'m',digest:'d1'},{name:'m2',digest:'d2'}]}}};
	const calls=[];
	const request=async(conn,path,body)=>{calls.push([conn.model,path,body]);return {model_info:info};};
	const estimate=localEstimator();
	// no digest -> null without any request
	assert.equal(await estimate({...c,native:{tags:{models:[{name:'m'}]}}},'HI',request),null);
	assert.equal(calls.length,0);
	// oversized serialized request -> null
	assert.equal(await estimate(c,'x'.repeat(262145),request),null);
	assert.equal(calls.length,0);
	// happy path: 1 counted token -> ceil(1*1.12)+192
	const out=await estimate(c,'HI',request);
	assert.equal(out.tokens,Math.ceil(1.12)+192);
	assert.equal(out.estimated,true);
	assert.match(out.source,/Ollama \/api\/show/);
	assert.deepEqual(calls[0],['m','/api/show',{model:'m',verbose:true}]);
	// same identity -> cached, no second request
	await estimate(c,'HI',request);
	assert.equal(calls.length,1);
	// different model identity -> fresh request
	await estimate({...c,model:'m2'},'HI',request);
	assert.equal(calls.length,2);
	// failing probe degrades to null
	const broken=localEstimator();
	assert.equal(await broken({...c,native:{tags:{models:[{name:'m',digest:'dx'}]}}},'HI',async()=>{throw Error('down');}),null);
});