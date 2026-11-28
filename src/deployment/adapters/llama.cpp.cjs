'use strict';
const native=require('./native.cjs');
module.exports={id:'llama.cpp',executables:['llama-server.exe'],capture:ctx=>native.capture({...ctx,kind:'llama.cpp'}),plan:native.plan,verify:native.verify};
