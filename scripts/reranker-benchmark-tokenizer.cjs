'use strict';
const fs=require('node:fs'),path=require('node:path');
const {Tokenizer}=require(path.resolve(__dirname,'../.cache/embedding-benchmark/rerankers/js-tokenizer/node_modules/@huggingface/tokenizers'));
const directory=process.argv[2],spec=JSON.parse(fs.readFileSync(path.join(directory,'tokenizer.json'),'utf8')),tok=new Tokenizer(spec,JSON.parse(fs.readFileSync(path.join(directory,'tokenizer_config.json'),'utf8')));
function pair(query,document){const a=tok.tokenize(query,{add_special_tokens:false}).slice(0,220),b=tok.tokenize(document,{add_special_tokens:false}).slice(0,220),processed=tok.post_processor.post_process(a,b,true),ids=[...processed.tokens,...(processed.tokens_pair||[])].map(token=>tok.token_to_id(token));
 // HF's RobertaProcessing emits all-zero type IDs; tokenizers.js 0.2.0 emits
 // 0/1 segments. Preserve the publisher/Python format used in evaluation.
 const types=spec.post_processor.type==='RobertaProcessing'?Array(ids.length).fill(0):processed.token_type_ids||Array(ids.length).fill(0);
 return {ids,types};}
module.exports={pair};
if(require.main===module){let raw='';process.stdin.on('data',chunk=>raw+=chunk);process.stdin.on('end',()=>process.stdout.write(JSON.stringify(JSON.parse(raw).map(([q,d])=>pair(q,d)))));}
