"use strict";
// Pairs src/native-settings-validation.cjs: the bounded declarative validator,
// rule engine and schema projector for native settings (no downloaded validators,
// no regex execution, no code).
const {test}=require('node:test'),assert=require('node:assert/strict');
const {schema,rules,project}=require('../src/native-settings-validation.cjs');

test('type matching is strict about integers, finiteness and null vs object',()=>{
	schema(4,{type:'integer'});
	assert.throws(()=>schema(4.5,{type:'integer'}),/Invalid native type/);
	assert.throws(()=>schema(Number.MAX_SAFE_INTEGER+2,{type:'integer'}),/Invalid native type/);
	schema(1.5,{type:'number'});
	assert.throws(()=>schema(Infinity,{type:'number'}),/Invalid native type/);
	assert.throws(()=>schema(NaN,{type:'number'}),/Invalid native type/);
	schema(null,{type:'null'});
	assert.throws(()=>schema(undefined,{type:'null'}),/Invalid native type/);
	schema([1],{type:'array'});
	assert.throws(()=>schema({},{type:'array'}),/Invalid native type/);
	schema({},{type:'object'});
	assert.throws(()=>schema([],{type:'object'}),/Invalid native type/);
	assert.throws(()=>schema(null,{type:'object'}),/Invalid native type/);
	schema('x',{type:['string','null']});
	schema(null,{type:['string','null']});
	assert.throws(()=>schema(5,{type:['string','null']}),/Invalid native type/);
	assert.throws(()=>schema(1,{type:'bogus'}),/Unsupported native schema type/);
	assert.throws(()=>schema(1,null),/Invalid native validation schema/);
	assert.throws(()=>schema(1,[]),/Invalid native validation schema/);
});

test('enum and const compare canonically (key order irrelevant)',()=>{
	schema({a:1,b:2},{enum:[{b:2,a:1}]});
	assert.throws(()=>schema({a:1},{enum:[{b:2,a:1}]}),/outside declared choices/);
	schema({x:{b:2,a:1}},{const:{x:{a:1,b:2}}});
	assert.throws(()=>schema(3,{const:4}),/constant mismatch/);
});

test('allOf/anyOf/oneOf enforce their exact acceptance counts',()=>{
	const num={type:'number'},pos={minimum:0},int={type:'integer'};
	schema(2,{allOf:[num,pos]});
	assert.throws(()=>schema(-1,{allOf:[num,pos]}),/violates allOf/);
	schema(2,{anyOf:[num,pos,int]});
	assert.throws(()=>schema('x',{anyOf:[num,int]}),/violates anyOf/);
	schema('x',{oneOf:[num,{type:'string'}]});
	// two passing branches violate oneOf (exactly one required)
	assert.throws(()=>schema(2,{oneOf:[num,int]}),/violates oneOf/);
});

test('numeric, string and array bounds throw with bounded messages',()=>{
	assert.throws(()=>schema(5,{minimum:10}),/numeric boundary/);
	assert.throws(()=>schema(5,{maximum:4}),/numeric boundary/);
	assert.throws(()=>schema(5,{exclusiveMinimum:5}),/numeric boundary/);
	assert.throws(()=>schema(5,{exclusiveMaximum:5}),/numeric boundary/);
	schema(5,{exclusiveMinimum:4,exclusiveMaximum:6});
	assert.throws(()=>schema('ab',{minLength:3}),/string length/);
	assert.throws(()=>schema('abc',{maxLength:2}),/string length/);
	schema('\u{1F44D}\u{1F44D}',{maxLength:2}); // code points, not UTF-16 units
	assert.throws(()=>schema([1,2],{minItems:3}),/array length/);
	assert.throws(()=>schema([1],{maxItems:0}),/array length/);
	assert.throws(()=>schema([1,1],{uniqueItems:true}),/unique/);
	assert.throws(()=>schema([{a:1,b:2},{b:2,a:1}],{uniqueItems:true}),/unique/); // canonical duplicates
	schema([{a:1},{a:2}],{uniqueItems:true});
	assert.throws(()=>schema([{a:1},{a:2}],{items:{properties:{a:{const:1}}}}),/constant mismatch/);
	assert.throws(()=>schema([{}],{items:{required:['a']}}),/Required native field missing/);
});

test('object rules enforce required, properties and additionalProperties',()=>{
	const def={type:'object',required:['a'],properties:{a:{type:'integer'}},additionalProperties:false};
	schema({a:1},def);
	assert.throws(()=>schema({b:1},def),/Required native field missing/);
	assert.throws(()=>schema({a:1,b:2},def),/Unknown native property/);
	schema({a:1,b:'x'},{type:'object',properties:{a:{type:'integer'}},additionalProperties:{type:'string'}});
	assert.throws(()=>schema({a:1,b:2},{type:'object',additionalProperties:{type:'string'}}),/Invalid native type/);
});

test('nesting budget stops runaway recursion',()=>{
	function nest(n){
		if(n===0)return [{type:'object'},{}];
		const [d,v]=nest(n-1);
		return [{type:'object',properties:{self:d}},{self:v}];
	}
	const [def,val]=nest(25);
	assert.throws(()=>schema(val,def),/nesting budget/);
	const [d2,v2]=nest(15);
	schema(v2,d2); // within budget
});

test('rules engine gates on scope, when, exclusivity, dependencies, conflicts and ordering',()=>{
	const spec=(r)=>[r];
	// atMostOne
	assert.throws(()=>rules(spec({scope:'s',atMostOne:['x','y']}),{s:{x:1,y:2}}),/Mutually exclusive/);
	rules(spec({scope:'s',atMostOne:['x','y']}),{s:{x:1}});
	// require
	assert.throws(()=>rules(spec({scope:'s',require:['z']}),{s:{x:1}}),/dependency required/);
	rules(spec({scope:'s',require:['z']}),{s:{z:1}});
	// forbid
	assert.throws(()=>rules(spec({scope:'s',forbid:['z']}),{s:{z:1}}),/conflict/);
	rules(spec({scope:'s',forbid:['z']}),{s:{y:1}});
	// lte ordering
	assert.throws(()=>rules(spec({scope:'s',lte:['a','b']}),{s:{a:5,b:2}}),/ordering/);
	rules(spec({scope:'s',lte:['a','b']}),{s:{a:2,b:5}});
	// when gate: absent key or mismatched equals skips the whole rule
	const gated=spec({scope:'s',when:{key:'mode',equals:'fast'},require:['z']});
	rules(gated,{s:{mode:'slow'}});
	rules(gated,{s:{}});
	assert.throws(()=>rules(gated,{s:{mode:'fast'}}),/dependency required/);
	rules(gated,{s:{mode:'fast',z:1}});
	// nested scope navigation
	rules(spec({scope:'a.b',require:['z']}),{a:{b:{z:1}}});
	assert.throws(()=>rules(spec({scope:'a.b',require:['z']}),{a:{}}),/dependency required/);
	// null values count as absent
	assert.throws(()=>rules(spec({scope:'s',require:['z']}),{s:{z:null}}),/dependency required/);
});

test('project keeps the supported subset and marks anything else incomplete',()=>{
	const p=project({type:'string',minLength:1,description:'d',title:'T'});
	assert.deepEqual(p.schema,{type:'string',minLength:1});
	assert.equal(p.complete,true); // descriptive keys are recognized but not projected
	const q=project({type:'string',pattern:'x'});
	assert.equal(q.complete,false);
	assert.equal(q.schema.pattern,undefined);
	// nullable widens the type union
	assert.deepEqual(project({type:'string',nullable:true}).schema.type,['string','null']);
	// an unsupported type member drops the whole type and marks incomplete
	const u=project({type:['string','bogus']});
	assert.equal(u.complete,false);
	assert.equal(u.schema.type,undefined);
	// prototype-pollution-shaped keys are refused outright (computed keys keep them as own properties)
	assert.throws(()=>project({type:'object',properties:{['__proto__']:{type:'string'}}}),/Unsafe native schema key/);
	assert.throws(()=>project({type:'object',properties:{constructor:{type:'string'}}}),/Unsafe native schema key/);
	// cycles are incomplete, not infinite
	const cyc={type:'object'};cyc.properties={self:cyc};
	const c=project(cyc);
	assert.equal(c.complete,false);
	assert.deepEqual(c.schema.properties.self,{});
	// resolve hook can replace a definition before projection
	assert.deepEqual(project({type:'weird'},d=>d.type==='weird'?{type:'string'}:d).schema,{type:'string'});
	// additionalProperties forms
	assert.equal(project({type:'object',additionalProperties:false}).schema.additionalProperties,false);
	assert.deepEqual(project({type:'object',additionalProperties:{type:'string'}}).schema.additionalProperties,{type:'string'});
	// deep chains past the budget are incomplete, not thrown
	let def={type:'object'};
	for(let i=0;i<20;i++)def={type:'object',properties:{self:def}};
	assert.equal(project(def).complete,false);
	// combinators and items recurse and keep completeness
	const comb=project({anyOf:[{type:'string'},{type:'integer'}],items:{type:'string'}});
	assert.equal(comb.complete,true);
	assert.deepEqual(comb.schema.anyOf.map(x=>x.type),['string','integer']);
	assert.deepEqual(comb.schema.items,{type:'string'});
});