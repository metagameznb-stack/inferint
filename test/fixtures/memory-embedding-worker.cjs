'use strict';
// Controlled qualification fixture: real HTTP, hashing, SQLite and queue; only
// OS process identity is substituted. This is not a loaded-model qualification.
const provider=require('../../src/memory/embedding-provider.cjs'),Original=provider.LlamaEmbeddingProvider;
provider.LlamaEmbeddingProvider=class extends Original{constructor(profile){super(profile,{processAt:async()=>({pid:{value:123},executable:{value:profile.runtime.path},arguments:{value:['--embedding','--pooling',profile.pooling]}})});}};
require('../../src/runtime/worker.cjs');
