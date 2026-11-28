'use strict';
const crypto=require('node:crypto'),{performance}=require('node:perf_hooks');
const {journal,within}=require('./journal.cjs');
function embeddingClass(Base,root) {
  // Decorate the existing application-owned transport. The request, token arrays,
  // identity checks, vector normalization and accepted retrieval recipe are unchanged.
  return class ObservedEmbeddingProvider extends Base {
    async call(route,body,signal) {
      const requestId=crypto.randomUUID(),context={category:'embedding',requestId,model:this.profile.model,modelFingerprint:this.profile.modelArtifact?.sha256 || null,engineFingerprint:this.profile.runtime?.sha256 || null};
      return within(root,context,async()=>{
        const start=performance.now(),kind=route==='/v1/embeddings'?'embedding':route==='/tokenize'?'tokenize':'identity';
        journal(root).append('embedding.request.started',{requestId,category:kind,batchSize:Array.isArray(body?.input)?body.input.length:null,inputTokens:Array.isArray(body?.input)&&body.input.every(Array.isArray)?body.input.reduce((n,a)=>n+a.length,0):null});
        try {const value=await super.call(route,body,signal);journal(root).append('embedding.request.completed',{requestId,category:kind,wallMs:performance.now()-start,success:true,vectorCount:kind==='embedding'&&Array.isArray(value.data)?value.data.length:null,tokenCount:kind==='tokenize'&&Array.isArray(value.tokens)?value.tokens.length:null,scope:'transport-result'});return value;}
        catch(error){journal(root).append('embedding.request.failed',{requestId,category:kind,wallMs:performance.now()-start,success:false,code:signal?.aborted?'cancelled':'embedding_transport_failed'});throw error;}
      });
    }
  };
}
module.exports={embeddingClass};
