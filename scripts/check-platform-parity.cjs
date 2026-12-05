'use strict';
const fs=require('node:fs'),path=require('node:path'),{ROOT,validate}=require('./parity/contract.cjs');
if(require.main===module){try{const result=validate(JSON.parse(fs.readFileSync(path.join(ROOT,'resources/parity/requirements.json'),'utf8')));console.log(JSON.stringify(result,null,2));}catch(error){console.error(error.message);process.exitCode=1;}}
