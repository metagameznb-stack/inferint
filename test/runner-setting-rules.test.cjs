"use strict";
// Pairs src/runner-setting-rules.cjs: the reviewed exception declarations that
// pin sampling/KV/GPU schemas to their upstream source revisions.
const {test}=require('node:test'),assert=require('node:assert/strict');
const rules=require('../src/runner-setting-rules.cjs');

test('vllm and sglang sampling exceptions pin their own upstream revisions',()=>{
	const v=rules.sampling('vllm'),s=rules.sampling('sglang');
	assert.equal(v.length,6);
	assert.deepEqual(v.map(d=>d.key),['temperature','top_p','min_p','top_k','frequency_penalty','presence_penalty']);
	for(const d of [...v,...s]){assert.equal(d.scope,'request');assert.match(d.source,/^https:\/\/github\.com\//);assert.equal(d.nullable,true);}
	assert.match(v[0].source,/vllm-project\/vllm\/blob\/09cfb1a6033f453bbb666fe01eb94127b5965b32\/vllm\/sampling_params\.py$/);
	assert.match(s[0].source,/sgl-project\/sglang\/blob\/21ef22b439ad573d7c0ead8cd38dc6b8bfdcb179\/python\/sglang\/srt\/sampling\/sampling_params\.py$/);
	// top_k floor differs by engine: vllm allows 0, sglang requires >= 1
	assert.deepEqual(v[3].validation.anyOf,[{const:-1},{type:'integer',minimum:0}]);
	assert.deepEqual(s[3].validation.anyOf,[{const:-1},{type:'integer',minimum:1}]);
	// shared bounds
	assert.equal(v[0].min,0);
	assert.equal(v[1].max,1);
	assert.deepEqual(v[1].validation,{exclusiveMinimum:0});
	assert.equal(v[2].min,0);
	assert.equal(v[2].max,1);
	assert.equal(v[4].min,-2);
	assert.equal(v[4].max,2);
	assert.equal(v[5].min,-2);
	assert.equal(v[5].max,2);
});

test('strata and lmstudio exceptions are startup/model scoped with pinned sources',()=>{
	assert.equal(rules.strata.length,1);
	const st=rules.strata[0];
	assert.equal(st.scope,'startup');
	assert.equal(st.key,'sampling');
	assert.equal(st.type,'object');
	assert.match(st.source,/Niko1221\/Strata\/blob\/8db8753d55850a1e36cf61db19faf8f08fa90f30\/terminal\/serve\/runconfig\.py$/);
	const p=st.validation.properties;
	assert.equal(p.temperature.minimum,0);
	assert.equal(p.top_p.exclusiveMinimum,0);
	assert.equal(p.top_p.maximum,1);
	assert.equal(p.top_k.type,'integer');
	assert.equal(p.top_k.minimum,1);
	assert.equal(p.top_k.maximum,64);
	assert.equal(p.min_p.minimum,0);
	assert.equal(p.min_p.maximum,1);
	const lm=rules.lmstudio[0];
	assert.equal(lm.scope,'model');
	assert.equal(lm.key,'gpu');
	assert.equal(lm.type,'object');
	assert.match(lm.source,/lmstudio-ai\/lmstudio-js\/blob\/b4c6e98fd0de673e391d19db1083ddb02852bc10\//);
	const g=lm.validation.properties;
	assert.deepEqual(g.ratio.anyOf,[{type:'number',minimum:0,maximum:1},{enum:['max','off']}]);
	assert.deepEqual(g.numCpuExpertLayersRatio.anyOf,g.ratio.anyOf);
	assert.equal(g.mainGpu.type,'integer');
	assert.equal(g.mainGpu.minimum,0);
	assert.deepEqual(g.splitStrategy.enum,['evenly','favorMainGpu']);
});