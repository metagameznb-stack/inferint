"use strict";
// Pairs src/runner-native-contracts.cjs: version-qualified llama.cpp, Ollama
// and LM Studio native contracts (tokenizer routing, sampling widening, slots,
// model limits) plus the shared Strata dashboard rows.
const {test}=require('node:test'),assert=require('node:assert/strict');
const contracts=require('../src/runner-native-contracts.cjs');

test('llama.cpp contracts widen only on the qualified b11960 build',()=>{
	const qualified=contracts.cpp({version:'b11960-abc',props:{total_slots:4}});
	assert.equal(qualified.slots,4);
	assert.equal(qualified.contextSemantics,'total');
	assert.deepEqual(qualified.sampling,['temperature','top_p','top_k','min_p','repeat_penalty','repeat_last_n','presence_penalty','frequency_penalty','seed']);
	assert.deepEqual(qualified.kvFormats,['f16','q8_0','q4_0']);
	assert.equal(qualified.nativeSlotProtocol,'llama.cpp.slot/b11960');
	assert.equal(qualified.dependencyCalibration,true);
	assert.equal(qualified.kvControl,true);
	const legacy=contracts.cpp({version:'b11950'});
	assert.deepEqual(legacy.sampling,['temperature','top_p']);
	assert.deepEqual(legacy.kvFormats,['f16']);
	assert.equal(legacy.nativeSlotProtocol,null);
	assert.equal(legacy.dependencyCalibration,false);
	assert.equal(legacy.slots,1); // no props -> single slot
	assert.equal(legacy.nativeSlotFamily,'llama.cpp.slot');
	assert.deepEqual(legacy.slotRequest,{field:'id_slot',cacheField:'cache_prompt'});
	assert.equal(legacy.toolTemplateMeasurement,true);
	// dashboard rows are shared and version-independent
	for(const c of [qualified,legacy]){
		assert.equal(c.dashboard.slots,true);
		assert.deepEqual(c.dashboard.skipRows,['context.per_slot','runner.parallel']);
		assert.ok(c.dashboard.flags.length>25);
		assert.ok(c.dashboard.flags.every(f=>Array.isArray(f)&&f.length===3&&typeof f[0]==='string'&&typeof f[1]==='string'&&Array.isArray(f[2])));
	}
	assert.equal(qualified.dashboard.perSlot,true);
});

test('llama.cpp tokenizer contract routes through the runner without inference',async()=>{
	const c=contracts.cpp({version:'b11950'});
	const calls=[];
	const request=async(path,body)=>{calls.push([path,body]);return {tokens:[1,2],content:'text',prompt:' templated '};};
	assert.deepEqual(await c.tokenizer.encode(request,'hi'),[1,2]);
	assert.deepEqual(calls[0],['/tokenize',{content:'hi',add_special:false,parse_special:false}]);
	await c.tokenizer.encode(request,'hi',{special:true});
	assert.equal(calls[1][1].parse_special,true);
	assert.equal(await c.tokenizer.decode(request,[1,2]),'text');
	assert.deepEqual(calls[2],['/detokenize',{tokens:[1,2]}]);
	const tokens=await c.tokenizer.measure(request,[{role:'user',content:'x'}],[],{model:'m'});
	assert.deepEqual(tokens,[1,2]);
	assert.equal(calls[3][0],'/apply-template');
	assert.equal(calls[3][1].model,'m');
	assert.equal(calls[3][1].add_generation_prompt,true);
	assert.equal(calls[3][1].tools,undefined); // empty tool list is omitted
	assert.equal(calls[4][1].content,' templated ');
	await c.tokenizer.measure(request,[],[{name:'t'}],{model:'m'});
	assert.equal(calls[5][0],'/apply-template');
	assert.deepEqual(calls[5][1].tools,[{name:'t'}]);
	// a non-string template result is refused, never guessed
	const bad=async()=>({prompt:42});
	await assert.rejects(()=>c.tokenizer.measure(bad,[{role:'user',content:'x'}],[],{model:'m'}),/Template unavailable/);
});

test('ollama contract exposes tokenizer only for qwen2/gpt2 metadata and resolves model limits defensively',()=>{
	const model='m';
	const bare=contracts.ollama({native:{},models:[{id:model,ollama:{modelLimit:8192}}]},{model});
	assert.equal(bare.tokenizer,undefined);
	assert.deepEqual(bare.modelAliases,[]);
	assert.equal(bare.targetModel,model);
	assert.equal(bare.modelLimit,8192); // inventory miss -> saved-connection fallback
	assert.equal(bare.modelFields,null);
	assert.equal(bare.modelFieldsSource,'Ollama /api/show model_info');
	assert.equal(bare.toolOverheadUnmeasured,true);
	const shown=contracts.ollama({native:{shows:{[model]:{model_info:{'tokenizer.ggml.pre':'qwen2','tokenizer.ggml.model':'gpt2'}}}}},{model,binding:{authority:{nativeSettingsModel:{instanceId:'inst-1'}}}});
	assert.deepEqual(shown.tokenizer,{routes:['/api/show'],localBpe:true});
	assert.deepEqual(shown.modelAliases,['inst-1']);
	assert.equal(shown.targetModel,'inst-1');
	assert.equal(shown.modelLimit,null); // empty inventory and no models list -> null
	assert.deepEqual(shown.modelFields,{'tokenizer.ggml.pre':'qwen2','tokenizer.ggml.model':'gpt2'});
	// targetModel falls back to the optimization instance, then the model id
	const opt=contracts.ollama({native:{}},{model,binding:{authority:{optimization:{instanceId:'opt-1'}}}});
	assert.equal(opt.targetModel,'opt-1');
	// foreign tokenizer metadata does not claim local BPE
	const foreign=contracts.ollama({native:{shows:{[model]:{model_info:{'tokenizer.ggml.pre':'llama'}}}}},{model});
	assert.equal(foreign.tokenizer,undefined);
});

test('lmstudio contract resolves the model limit by key or loaded instance',()=>{
	const model='m';
	const c={native:{lmModels:{models:[{key:'k1',max_context_length:4096},{key:'k2',max_context_length:2048,loaded_instances:[{id:model}]}]}}};
	const byKey=contracts.lmstudio(c,{model,binding:{authority:{modelKey:'k1'}}});
	assert.equal(byKey.modelLimit,4096);
	const byInstance=contracts.lmstudio(c,{model});
	assert.equal(byInstance.modelLimit,2048); // matched via loaded_instances id
	assert.deepEqual(byInstance.modelAliases,[]); // no instanceId -> nothing to alias
	assert.equal(byInstance.targetModel,model);
	// aliases are string-filtered; targetModel keeps the raw authority value
	const withId=contracts.lmstudio(c,{model,binding:{authority:{instanceId:7}}});
	assert.deepEqual(withId.modelAliases,[]);
	assert.equal(withId.targetModel,7);
	// unknown key and no loaded instance for this model -> null
	assert.equal(contracts.lmstudio(c,{model:'other',binding:{authority:{modelKey:'nope'}}}).modelLimit,null);
});

test('strata contract exposes the shared dashboard rows',()=>{
	const s=contracts.strata();
	assert.equal(s.dashboard.slots,true);
	assert.equal(s.dashboard.nativeContext,true);
	assert.deepEqual(s.dashboard.skipRows,['context.per_slot','runner.parallel']);
	assert.ok(s.dashboard.flags.length>25);
	assert.equal(s.dashboard.perSlot,undefined); // strata is not per-slot
});