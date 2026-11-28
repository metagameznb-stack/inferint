'use strict';
const fs=require('node:fs'),path=require('node:path');
const {Tokenizer}=require(path.resolve(__dirname,'../.cache/embedding-benchmark/rerankers/js-tokenizer/node_modules/@huggingface/tokenizers'));
const directory=process.argv[2],tok=new Tokenizer(JSON.parse(fs.readFileSync(path.join(directory,'tokenizer.json'),'utf8')),JSON.parse(fs.readFileSync(path.join(directory,'tokenizer_config.json'),'utf8')));
let raw='';process.stdin.on('data',chunk=>raw+=chunk);process.stdin.on('end',()=>process.stdout.write(JSON.stringify(JSON.parse(raw).map(text=>tok.encode(text,{add_special_tokens:true}).ids))));
