'use strict';
const native=require('./native.cjs');
module.exports={id:'ollama',executables:['ollama.exe'],emptyReady:true,capture:ctx=>native.capture({...ctx,kind:'ollama'}),plan:native.plan,verify:native.verify};
